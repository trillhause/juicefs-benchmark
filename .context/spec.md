# Project Spec: "Cloud-Native Virtual Disk" (JuiceFS + GCS)

> **Purpose:** This specification document is designed for an AI coding agent to build a functional "Toy" proof-of-concept. It covers the infrastructure, the filesystem setup, and the dual-interface requirement with detailed implementation guidance.

---

## 1. Project Overview

The goal is to create a system where Google Cloud Storage (GCS) is the "Source of Truth" for a filesystem. This filesystem must be accessible via:
1. **POSIX mount** (via Docker container with SSH access)
2. **REST API + Web Interface** (for remote clients without filesystem access)

The system supports instant **Copy-on-Write (CoW) snapshots** using JuiceFS's clone functionality.

### Tech Stack

* **Storage Engine:** JuiceFS (Community Edition)
* **Data Backend:** Google Cloud Storage (GCS)
* **Metadata Engine:** SQLite (local file for prototype; PostgreSQL in production)
* **Interface 1 (POSIX):** Docker container with FUSE mount, SSH access for standard filesystem operations
* **Interface 2 (Web):** Next.js + Tailwind CSS (frontend & API routes), AWS S3 SDK for file operations
* **S3 Gateway:** JuiceFS S3 Gateway (MinIO-based) exposing filesystem via S3-compatible API
* **Deployment:** Docker Compose for JuiceFS mounter and S3 Gateway, Next.js runs on host

---

## 2. Architecture Overview

### System Design

```
┌─────────────────────────────────────────────────────────┐
│              Google Cloud Storage (GCS)                  │
│                (juicefs-toy-bucket)                     │
│            - Data chunks (deduplicated)                  │
└──────────────┬──────────────────────────┬───────────────┘
               │                          │
               │ (Direct access)          │ (Direct access)
               │                          │
     ┌─────────▼──────────┐    ┌─────────▼──────────────┐
     │ JuiceFS Mounter    │    │ JuiceFS S3 Gateway     │
     │   (Docker)         │    │   + Admin API          │
     │                    │    │   (Docker)             │
     │ - FUSE mount       │    │                        │
     │ - /mnt/jfs         │    │ Port 9000: S3 API      │
     │ - Caching enabled  │    │ Port 9001: Admin API   │
     │ - Privileged       │    │ - No mount needed      │
     └─────────┬──────────┘    │ - No cache (direct)    │
               │                └─────────┬──────────────┘
               │                          │
               │ (Both read/write)        │
               │                          │
      ┌────────▼──────────────────────────▼────────┐
      │     SQLite metadata.db (./data/)           │
      │  - File structure, permissions, mappings   │
      └────────────────────────────────────────────┘

              INTERFACE 1                    INTERFACE 2
              POSIX Mount                    S3 + Admin APIs
                   │                              │
         ┌─────────▼──────────┐        ┌─────────▼──────────┐
         │  SSH/Docker Exec   │        │   Next.js App      │
         │                    │        │   (Host/Port 3000) │
         │  docker exec ...   │        │                    │
         │  cd /mnt/jfs/data  │        │  Calls:            │
         │  touch file.txt    │        │  → localhost:9000  │
         │  mkdir dirs/       │        │    (S3 API)        │
         │                    │        │  → localhost:9001  │
         │  Uses POSIX mount  │        │    (Admin API)     │
         │  at /mnt/jfs       │        │                    │
         └────────────────────┘        │  Never touches     │
                                       │  /mnt/jfs mount    │
                                       └────────────────────┘
```

**Critical Architecture Notes:**
- **Two Independent JuiceFS Clients:**
  - Mounter: Provides POSIX mount at `/mnt/jfs`
  - S3 Gateway: Provides S3 API (9000) + Admin API (9001)
- **Both connect directly to GCS and metadata.db**
- **They do NOT communicate with each other**
- **Two Completely Separate Interfaces:**
  - Interface 1: POSIX via SSH → accesses `/mnt/jfs` mount
  - Interface 2: Next.js → calls ports 9000+9001 → NEVER touches mount
- **Data consistency via shared metadata.db**

### Key Architectural Decisions

1. **Independent Client Architecture (CRITICAL):**
   - **JuiceFS Mounter** and **S3 Gateway** are both independent JuiceFS clients
   - Both connect directly to GCS object storage (no intermediary)
   - Both connect directly to metadata.db (SQLite database)
   - They do NOT communicate with each other at all
   - S3 Gateway does NOT need or use the FUSE mount
   - Consistency guaranteed by JuiceFS's metadata coordination

2. **Dual-Access Pattern:**
   - **POSIX Interface:** Docker container with FUSE mount at `/mnt/jfs`
   - **S3 Interface:** S3 Gateway exposes filesystem via S3-compatible API
   - Both see the same data because they share metadata and object storage
   - Changes from either interface visible immediately to the other

3. **S3 Gateway Operation:**
   - Runs `juicefs gateway sqlite3:///data/metadata.db 0.0.0.0:9000`
   - Built on MinIO library (S3-compatible)
   - Translates S3 API calls → JuiceFS operations → metadata.db + GCS
   - Exposes filesystem as single S3 bucket (keys = paths: `data/file.txt`)
   - No privileged mode needed (doesn't use FUSE)

4. **Hybrid Snapshot Approach:**
   - File operations (upload, list, delete) use S3 Gateway API
   - Snapshot operations (create, delete) use `juicefs snapshot` commands via Docker exec
   - Reason: JuiceFS snapshot/clone commands not exposed through S3 Gateway
   - Snapshots visible to both interfaces after creation

5. **Concurrency Model:**
   - No application-level locking
   - JuiceFS handles concurrency at metadata layer
   - Both clients can read/write simultaneously
   - Metadata transactions ensure consistency
   - SQLite write locking managed by JuiceFS internally

6. **Metadata Coordination:**
   - SQLite `metadata.db` stored in `./data/` directory
   - Both services access same file
   - JuiceFS client library handles concurrent access safely
   - Production: Use PostgreSQL/MySQL for true multi-node concurrency

7. **Error Handling Philosophy:**
   - Fail fast: Return errors immediately on mount/GCS failures
   - No retry logic, no queuing, no health checks
   - Let filesystem operations fail naturally with standard error codes

---

## 3. Infrastructure Requirements

### A. GCS Configuration

* **Bucket:** Create a GCS bucket (e.g., `juicefs-toy-bucket`)
* **Service Account:** JSON key file with `roles/storage.admin` permissions
* **Credentials Format:** Extract `client_email` and `private_key` from JSON into separate `.env` variables

### A2. S3 Gateway Configuration

* **Port:** 9000 (default MinIO port)
* **Authentication:** MINIO_ROOT_USER and MINIO_ROOT_PASSWORD environment variables
* **Development Mode:** No authentication enforcement (set simple credentials for SDK compatibility)
* **Endpoint:** `http://localhost:9000` (accessed by Next.js app)

### B. Metadata Storage

* **File:** `./data/metadata.db` (SQLite)
* **Location:** Project directory for easy backup and visibility
* **Access:** Shared between JuiceFS mounter and Next.js app (via filesystem read access)

### C. Directory Structure

```
juice-fs/
├── data/
│   └── metadata.db          # SQLite database
├── mnt/
│   └── jfs/                 # Bind mount point
│       ├── data/            # Main working directory (full directory tree support)
│       └── snapshots/       # Snapshot clones
├── webapp/
│   ├── app/
│   │   ├── api/            # Next.js API routes
│   │   └── page.tsx        # React UI
│   ├── package.json
│   └── tailwind.config.js
├── docker-compose.yml
├── .env
└── spec.md
```

---

## 4. Component Specifications

### Component 1: JuiceFS Mounter (Docker)

**Purpose:** Bridges GCS and local filesystem via FUSE mount.

**Container Requirements:**
- Runs in `--privileged` mode (required for FUSE)
- Uses official JuiceFS image or Alpine + JuiceFS binary
- Bind mount: `./mnt/jfs:/mnt/jfs:shared` (propagate mount to host)
- Volume mount: `./data:/data` (for metadata.db)

**Initialization (Auto-format on First Run):**
```bash
# Check if metadata.db exists, if not format the volume
if [ ! -f /data/metadata.db ]; then
  juicefs format \
    --storage gs \
    --bucket ${GCS_BUCKET} \
    --access-key ${GCS_CLIENT_EMAIL} \
    --secret-key ${GCS_PRIVATE_KEY} \
    sqlite3:///data/metadata.db \
    toyfs
fi

# Mount the filesystem
juicefs mount sqlite3:///data/metadata.db /mnt/jfs --allow-other
```

**Directory Structure Initialization:**
```bash
# After mount succeeds, ensure directories exist
mkdir -p /mnt/jfs/data
mkdir -p /mnt/jfs/snapshots
```

**Environment Variables (from .env):**
- `GCS_BUCKET`: Bucket name
- `GCS_CLIENT_EMAIL`: From service account JSON
- `GCS_PRIVATE_KEY`: From service account JSON (private_key field)

---

### Component 2: JuiceFS S3 Gateway + Admin API (Docker)

**Purpose:** Independent JuiceFS client providing S3-compatible API access to the filesystem AND admin operations (snapshots).

**CRITICAL: How It Works**
- S3 Gateway is a **standalone JuiceFS client** (like the mounter)
- Connects directly to `metadata.db` and GCS
- Does NOT access or require the FUSE mount at `/mnt/jfs`
- Does NOT communicate with the mounter container
- Uses MinIO library to translate S3 API → JuiceFS operations
- **Includes admin API** for operations not in S3 spec (snapshots)

**Container Requirements:**
- **Custom Dockerfile** extending `juicedata/juicefs` image
- Adds Node.js + Express for admin API server
- Startup order: Either can format first (idempotent formatting)
- No privileged mode required (doesn't use FUSE)
- Exposes **port 9000** for S3 API (file operations)
- Exposes **port 9001** for Admin API (snapshot operations)
- Requires GCS credentials (same as mounter)

**Two Services in One Container:**

1. **S3 Gateway (Port 9000) - File Operations**
```bash
export MINIO_ROOT_USER=${S3_ACCESS_KEY}
export MINIO_ROOT_PASSWORD=${S3_SECRET_KEY}

# Start S3 Gateway - connects directly to metadata and GCS
juicefs gateway \
  --storage gs \
  --bucket ${GCS_BUCKET} \
  --access-key ${GCS_CLIENT_EMAIL} \
  --secret-key ${GCS_PRIVATE_KEY} \
  --access-log /dev/stdout \
  --no-banner \
  sqlite3:///data/metadata.db \
  0.0.0.0:9000 &
```

2. **Admin API (Port 9001) - Snapshot Operations**
```javascript
// admin-api.js - Simple Express server
const express = require('express');
const { execSync } = require('child_process');

const app = express();
app.use(express.json());

// POST /snapshot - Create snapshot
app.post('/snapshot', (req, res) => {
  const { name } = req.body;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  const snapshotName = name ? `${name}-${timestamp}` : `snapshot-${timestamp}`;

  try {
    execSync(`juicefs snapshot /data /snapshots/${snapshotName}`);
    res.json({ success: true, snapshot: snapshotName });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

app.listen(9001, '0.0.0.0', () => console.log('Admin API on :9001'));
```

**Key Features:**
- **S3 API (9000):** Standard S3 operations (GET, PUT, DELETE, LIST)
- **Admin API (9001):** JuiceFS-specific operations (snapshot create/delete)
- Built on MinIO library (S3-compatible)
- Exposes JuiceFS filesystem as single S3 bucket
- S3 object keys represent filesystem paths
  - Example: S3 key `data/file.txt` → JuiceFS path `/data/file.txt`
- No caching (direct GCS access for all operations)

**Environment Variables (from .env):**
- `GCS_BUCKET`: GCS bucket name (same as mounter)
- `GCS_CLIENT_EMAIL`: GCS service account email
- `GCS_PRIVATE_KEY`: GCS service account private key
- `S3_ACCESS_KEY`: MinIO access key for S3 API authentication
- `S3_SECRET_KEY`: MinIO secret key for S3 API authentication

**Note:** Development mode: Admin API on localhost only (no auth). Production should use proper authentication and PostgreSQL for metadata.

---

### Component 3: POSIX Interface (SSH/Docker Exec)

**Purpose:** Provide direct filesystem access for agents, automation, and manual testing.

**Access Method:**
```bash
docker exec -it juicefs-mounter sh
cd /mnt/jfs/data
# Use standard POSIX commands: touch, mkdir, cp, mv, rm, cat, etc.
```

**Usage Examples:**
```bash
# Create files and directories
touch /mnt/jfs/data/example.txt
mkdir -p /mnt/jfs/data/projects/subfolder
echo "Hello World" > /mnt/jfs/data/projects/hello.txt

# Changes are immediately visible to GCS and Web UI
ls -lah /mnt/jfs/data

# Snapshots are also accessible via POSIX
ls /mnt/jfs/snapshots/
cat /mnt/jfs/snapshots/snapshot-name-2026-01-14-153045/file.txt
```

**Key Features:**
- Full directory tree support (nested directories)
- Standard POSIX semantics
- Real-time visibility: changes immediately reflected in Web UI
- No custom scripts needed - use familiar Unix commands

---

### Component 4: Web Interface (Next.js + Tailwind)

**Purpose:** Provide remote API access and user-friendly web UI for clients without filesystem mount.

#### 4A. Technology Stack

- **Framework:** Next.js 14+ (App Router)
- **Styling:** Tailwind CSS (clean, modern UI)
- **API:** Next.js API routes (no separate Express server)
- **File Operations:** AWS S3 SDK (`@aws-sdk/client-s3`) connecting to JuiceFS S3 Gateway
- **Snapshot Operations:** Node.js `child_process.execSync` for `juicefs snapshot` commands

#### 4B. S3 Client Configuration

```typescript
import { S3Client } from "@aws-sdk/client-s3";

const s3Client = new S3Client({
  endpoint: process.env.S3_GATEWAY_ENDPOINT || "http://localhost:9000",
  region: "us-east-1", // Dummy region (required by SDK but not used)
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY!,
    secretAccessKey: process.env.S3_SECRET_KEY!,
  },
  forcePathStyle: true, // Required for MinIO/JuiceFS S3 Gateway
});

// Bucket name is arbitrary (S3 Gateway exposes single bucket)
const BUCKET_NAME = "juicefs";
```

**Key Configuration Notes:**
- `forcePathStyle: true` is required for MinIO-based gateways
- `region` can be any value (not used by JuiceFS)
- Bucket name is arbitrary - S3 Gateway treats all requests as accessing `/mnt/jfs`

#### 4C. API Specifications

All file APIs use AWS S3 SDK to communicate with JuiceFS S3 Gateway at `http://localhost:9000`.

##### **GET /api/files**
List files in the main data directory.

**Query Parameters:**
- `path` (optional): Subdirectory path relative to `data/` (default: `data/`)

**Response:**
```json
{
  "success": true,
  "path": "/",
  "files": [
    {
      "name": "example.txt",
      "type": "file",
      "size": 1234,
      "modified": "2026-01-14T15:30:45.000Z"
    },
    {
      "name": "projects",
      "type": "directory",
      "size": 0,
      "modified": "2026-01-14T14:20:10.000Z"
    }
  ]
}
```

**Implementation with S3 SDK:**
```typescript
import { ListObjectsV2Command } from "@aws-sdk/client-s3";

const prefix = path ? `data/${path}/` : "data/";
const command = new ListObjectsV2Command({
  Bucket: BUCKET_NAME,
  Prefix: prefix,
  Delimiter: "/", // Only list immediate children (not recursive)
});

const response = await s3Client.send(command);

// Combine files and directories
const files = [
  // Directories (CommonPrefixes)
  ...(response.CommonPrefixes || []).map(p => ({
    name: p.Prefix!.split('/').slice(-2)[0],
    type: "directory",
    size: 0,
    modified: new Date().toISOString(),
  })),
  // Files (Contents)
  ...(response.Contents || []).map(obj => ({
    name: obj.Key!.split('/').pop()!,
    type: "file",
    size: obj.Size || 0,
    modified: obj.LastModified?.toISOString() || new Date().toISOString(),
  })),
];
```

**Implementation Notes:**
- Use `ListObjectsV2Command` with `Delimiter: "/"` for directory-like listing
- `Prefix` determines the path (e.g., `data/projects/`)
- `CommonPrefixes` returns subdirectories
- `Contents` returns files
- No pagination (return all files - add pagination in production)
- Sort by name

---

##### **POST /api/upload**
Upload one or multiple files to the data directory.

**Request:** `multipart/form-data`
- `files`: One or more file uploads
- `path` (optional): Target subdirectory (default: root)

**Behavior:**
- Auto-rename on conflict: If file exists, append `_1`, `_2`, etc.
- Example: `file.txt` → `file_1.txt` → `file_2.txt`
- Target "directory" is implied by S3 key prefix (no need to create explicitly)

**Response:**
```json
{
  "success": true,
  "uploaded": [
    {
      "original": "document.pdf",
      "saved": "document.pdf",
      "path": "/projects/document.pdf",
      "size": 52341
    },
    {
      "original": "report.txt",
      "saved": "report_1.txt",
      "path": "/reports/report_1.txt",
      "size": 8192
    }
  ]
}
```

**Implementation with S3 SDK:**
```typescript
import { PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";

// For each file in the multipart upload
const prefix = path ? `data/${path}/` : "data/";
let finalName = originalName;
let counter = 1;

// Check for conflicts and auto-rename
while (true) {
  const key = `${prefix}${finalName}`;
  try {
    await s3Client.send(new HeadObjectCommand({ Bucket: BUCKET_NAME, Key: key }));
    // File exists, try next name
    const nameParts = originalName.split('.');
    const ext = nameParts.length > 1 ? `.${nameParts.pop()}` : '';
    const base = nameParts.join('.');
    finalName = `${base}_${counter}${ext}`;
    counter++;
  } catch (err) {
    // File doesn't exist, use this name
    break;
  }
}

// Upload file
const uploadCommand = new PutObjectCommand({
  Bucket: BUCKET_NAME,
  Key: `${prefix}${finalName}`,
  Body: fileBuffer, // or stream
  ContentType: file.type,
});

await s3Client.send(uploadCommand);
```

**Implementation Notes:**
- No file size limits (trust JuiceFS/GCS capacity)
- Use streaming with `Body: readableStream` for large files
- `HeadObjectCommand` checks if file exists (throws 404 if not)
- S3 automatically handles "directory" creation via key prefixes

---

##### **DELETE /api/files**
Delete a file or directory.

**Request:** `DELETE /api/files?path=/projects/old-file.txt`

**Query Parameters:**
- `path` (required): File or directory path relative to `data/`

**Response:**
```json
{
  "success": true,
  "deleted": "/projects/old-file.txt"
}
```

**Implementation with S3 SDK:**
```typescript
import { DeleteObjectCommand, DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

const key = `data/${path}`;

// First check if it's a directory (has children with this prefix)
const listCommand = new ListObjectsV2Command({
  Bucket: BUCKET_NAME,
  Prefix: `${key}/`,
  MaxKeys: 1,
});

const listResult = await s3Client.send(listCommand);

if (listResult.Contents && listResult.Contents.length > 0) {
  // It's a directory - delete all objects with this prefix
  const allObjects = await listAllObjects(BUCKET_NAME, `${key}/`);

  // Batch delete (max 1000 per request)
  const deleteCommand = new DeleteObjectsCommand({
    Bucket: BUCKET_NAME,
    Delete: {
      Objects: allObjects.map(obj => ({ Key: obj.Key })),
    },
  });

  await s3Client.send(deleteCommand);
} else {
  // It's a file - single delete
  const deleteCommand = new DeleteObjectCommand({
    Bucket: BUCKET_NAME,
    Key: key,
  });

  await s3Client.send(deleteCommand);
}
```

**Implementation Notes:**
- For files: Use `DeleteObjectCommand`
- For directories: List all objects with prefix, then use `DeleteObjectsCommand` (batch delete)
- `DeleteObjectsCommand` supports up to 1000 objects per request
- S3 delete is idempotent (no error if object doesn't exist)
- Return 404 if path doesn't exist (check with HeadObject first)

---

##### **GET /api/snapshots**
List all available snapshots.

**Response:**
```json
{
  "success": true,
  "snapshots": [
    {
      "name": "before-refactor-2026-01-14-153045",
      "created": "2026-01-14T15:30:45.000Z",
      "size": 1048576
    },
    {
      "name": "pre-deployment-2026-01-13-091522",
      "created": "2026-01-13T09:15:22.000Z",
      "size": 2097152
    }
  ]
}
```

**Implementation with S3 SDK:**
```typescript
import { ListObjectsV2Command } from "@aws-sdk/client-s3";

// List all snapshot directories
const command = new ListObjectsV2Command({
  Bucket: BUCKET_NAME,
  Prefix: "snapshots/",
  Delimiter: "/",
});

const response = await s3Client.send(command);

const snapshots = (response.CommonPrefixes || []).map(p => {
  const name = p.Prefix!.replace('snapshots/', '').replace('/', '');
  return {
    name,
    created: new Date().toISOString(), // Extract from name if timestamp format
    size: 0, // Size calculation expensive, optional
  };
});
```

**Implementation Notes:**
- Use `ListObjectsV2Command` with `Prefix: "snapshots/"` and `Delimiter: "/"`
- `CommonPrefixes` returns snapshot directories
- Size calculation requires recursively listing all objects (expensive, skip for now)
- Creation time can be extracted from snapshot name if it includes timestamp

---

##### **POST /api/snapshots**
Create a new snapshot (CoW clone).

**Request:**
```json
{
  "name": "before-refactor"  // Optional custom name
}
```

**Behavior:**
- Always append timestamp: `{name}-{timestamp}` or `snapshot-{timestamp}` if no name provided
- Example: `"before-refactor"` → `"before-refactor-2026-01-14-153045"`
- Synchronous: Block until `juicefs clone` completes
- Clone entire `/mnt/jfs/data` tree to `/mnt/jfs/snapshots/{name}`
- Reject if snapshot name already exists (return 409 Conflict)

**Response:**
```json
{
  "success": true,
  "snapshot": {
    "name": "before-refactor-2026-01-14-153045",
    "path": "/mnt/jfs/snapshots/before-refactor-2026-01-14-153045",
    "created": "2026-01-14T15:30:45.000Z"
  }
}
```

**Implementation (Admin API Approach):**
```typescript
import { ListObjectsV2Command } from "@aws-sdk/client-s3";

const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
const snapshotName = name ? `${name}-${timestamp}` : `snapshot-${timestamp}`;

// Check if snapshot already exists via S3 API (optional - admin API also checks)
const checkCommand = new ListObjectsV2Command({
  Bucket: BUCKET_NAME,
  Prefix: `snapshots/${snapshotName}/`,
  MaxKeys: 1,
});

const checkResult = await s3Client.send(checkCommand);
if (checkResult.Contents && checkResult.Contents.length > 0) {
  return res.status(409).json({ success: false, error: 'Snapshot already exists' });
}

// Call Admin API to create snapshot
const adminApiUrl = process.env.ADMIN_API_URL || 'http://localhost:9001';
const response = await fetch(`${adminApiUrl}/snapshot`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: name || '' }),
});

if (!response.ok) {
  const error = await response.json();
  return res.status(response.status).json({ success: false, error: error.message });
}

const result = await response.json();
return res.json({
  success: true,
  snapshot: {
    name: result.snapshot,
    path: `/snapshots/${result.snapshot}`,
    created: new Date().toISOString(),
  },
});
```

**Important Notes:**
- Snapshot creation uses Admin API (port 9001) running inside S3 Gateway container
- Admin API executes `juicefs snapshot /data /snapshots/{name}` internally
- No Docker socket access needed from Next.js app
- Synchronous operation (blocks until snapshot completes)
- Webapp only communicates with S3 Gateway ecosystem (S3 API + Admin API)
- Snapshot appears immediately in S3 Gateway after creation (no cache invalidation needed)

---

##### **DELETE /api/snapshots/:name**
Delete a snapshot.

**Request:** `DELETE /api/snapshots/before-refactor-2026-01-14-153045`

**Response:**
```json
{
  "success": true,
  "deleted": "before-refactor-2026-01-14-153045"
}
```

**Implementation with S3 SDK:**
```typescript
import { DeleteObjectsCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";

const snapshotName = params.name;
const prefix = `snapshots/${snapshotName}/`;

// List all objects in this snapshot
const listCommand = new ListObjectsV2Command({
  Bucket: BUCKET_NAME,
  Prefix: prefix,
});

const objects = [];
let continuationToken = undefined;

// Paginate through all objects
do {
  const listResult = await s3Client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET_NAME,
      Prefix: prefix,
      ContinuationToken: continuationToken,
    })
  );

  if (listResult.Contents) {
    objects.push(...listResult.Contents);
  }

  continuationToken = listResult.NextContinuationToken;
} while (continuationToken);

if (objects.length === 0) {
  return res.status(404).json({ success: false, error: 'Snapshot not found' });
}

// Batch delete (max 1000 per request)
for (let i = 0; i < objects.length; i += 1000) {
  const batch = objects.slice(i, i + 1000);
  const deleteCommand = new DeleteObjectsCommand({
    Bucket: BUCKET_NAME,
    Delete: {
      Objects: batch.map(obj => ({ Key: obj.Key })),
    },
  });

  await s3Client.send(deleteCommand);
}
```

**Implementation Notes:**
- List all objects with `snapshots/{name}/` prefix
- Use `DeleteObjectsCommand` for batch deletion (max 1000 objects per request)
- Paginate through results if snapshot has more than 1000 files
- Return 404 if no objects found with this prefix

---

##### **GET /api/snapshots/:name/files**
Browse files within a specific snapshot.

**Query Parameters:**
- `path` (optional): Subdirectory within snapshot (default: root)

**Response:**
```json
{
  "success": true,
  "snapshot": "before-refactor-2026-01-14-153045",
  "path": "/",
  "files": [
    {
      "name": "old-version.txt",
      "type": "file",
      "size": 2048,
      "modified": "2026-01-14T15:30:45.000Z"
    }
  ]
}
```

**Implementation with S3 SDK:**
```typescript
import { ListObjectsV2Command } from "@aws-sdk/client-s3";

const snapshotName = params.name;
const subPath = query.path || "";
const prefix = subPath
  ? `snapshots/${snapshotName}/${subPath}/`
  : `snapshots/${snapshotName}/`;

const command = new ListObjectsV2Command({
  Bucket: BUCKET_NAME,
  Prefix: prefix,
  Delimiter: "/", // Only list immediate children
});

const response = await s3Client.send(command);

// Combine files and directories (same logic as GET /api/files)
const files = [
  ...(response.CommonPrefixes || []).map(p => ({
    name: p.Prefix!.split('/').slice(-2)[0],
    type: "directory",
    size: 0,
    modified: new Date().toISOString(),
  })),
  ...(response.Contents || []).map(obj => ({
    name: obj.Key!.split('/').pop()!,
    type: "file",
    size: obj.Size || 0,
    modified: obj.LastModified?.toISOString() || new Date().toISOString(),
  })),
];
```

**Implementation Notes:**
- Same S3 listing logic as `GET /api/files` but with `snapshots/{name}/` prefix
- Read-only access (no file restoration API in this spec)
- Delimiter listing for directory-like navigation

---

#### 4D. Frontend UI Specifications

**Framework:** Next.js with Tailwind CSS

**Note:** Frontend remains largely unchanged. File operations now use S3 SDK under the hood, but UI/UX is identical.

**Layout:**
```
┌─────────────────────────────────────────────────────────┐
│  JuiceFS Cloud Storage Manager                          │
├─────────────────────────────────────────────────────────┤
│  [Upload Files] [Create Snapshot]                       │
├─────────────────────────────────────────────────────────┤
│  Snapshot Timeline                                       │
│  ┌───────────────────────────────────────────────────┐  │
│  │ [ Snapshot 1 ] [ Snapshot 2 ] [ Snapshot 3 ]      │  │
│  │ 2026-01-14     2026-01-13     2026-01-12         │  │
│  └───────────────────────────────────────────────────┘  │
├─────────────────────────────────────────────────────────┤
│  File Browser (Selected: Live Data / Snapshot 1)        │
│  ┌─────────────────────────────────────────────────┐   │
│  │ Name          Size       Modified        Actions │   │
│  │ 📁 projects   -          2026-01-14      [Delete]│   │
│  │ 📄 file.txt   1.2 KB     2026-01-14      [Delete]│   │
│  │ 📄 data.json  4.5 KB     2026-01-13      [Delete]│   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
```

**Key Components:**

1. **Snapshot Timeline Panel**
   - Horizontal scrollable list of snapshot cards
   - "Live Data" card always present (shows current /data directory)
   - Click snapshot to load its file tree
   - Shows snapshot name and creation date
   - Delete button on each snapshot card

2. **File Browser**
   - Table view with columns: Name, Size, Modified, Actions
   - Support for nested directory navigation (breadcrumb trail)
   - Click folder to navigate into it
   - File icons: 📁 for directories, 📄 for files
   - Delete button per file/directory (only visible when viewing "Live Data", not snapshots)
   - Display "(Snapshot: {name})" in header when browsing snapshot

3. **Upload Files Button**
   - Opens file picker (supports multiple file selection)
   - Shows upload progress
   - Calls `POST /api/upload`
   - Refreshes file list after success

4. **Create Snapshot Button**
   - Opens modal to optionally enter snapshot name
   - Calls `POST /api/snapshots`
   - Shows loading spinner (synchronous operation)
   - Refreshes snapshot list after success

**Styling:**
- Clean, modern design with Tailwind CSS
- Responsive layout (mobile-friendly)
- Loading states for async operations
- Error toast notifications
- Confirm dialogs for destructive actions (delete file, delete snapshot)

---

## 5. Implementation Workflow

### Step 1: Environment Setup

1. Create `.env` file:
```env
# GCS Backend Configuration
GCS_BUCKET=juicefs-toy-bucket
GCS_CLIENT_EMAIL=service-account@project.iam.gserviceaccount.com
GCS_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n

# S3 Gateway Configuration (File Operations)
S3_ACCESS_KEY=admin
S3_SECRET_KEY=password123
S3_GATEWAY_ENDPOINT=http://localhost:9000

# Admin API Configuration (Snapshot Operations)
ADMIN_API_URL=http://localhost:9001
```

2. Create directory structure:
```bash
mkdir -p data mnt/jfs webapp
```

---

### Step 2: Docker Compose Setup

Create `docker-compose.yml` with two **independent JuiceFS clients**:

**Service 1: `juicefs-mounter`**
- Image: `juicedata/juicefs:latest` (official image)
- Privileged mode (required for FUSE)
- Bind mount `./mnt/jfs:/mnt/jfs:shared` (expose POSIX interface to host)
- Volume mount `./data:/data` (metadata.db storage)
- Volume mount `./cache:/var/jfsCache` (local cache for POSIX performance)
- Entrypoint script (`entrypoint-mounter.sh`):
  - Check if `metadata.db` exists
  - If not, format: `juicefs format --storage gs ... sqlite3:///data/metadata.db toyfs`
  - Create directories: `mkdir -p /data && mkdir -p /snapshots` (in JuiceFS root)
  - Mount filesystem: `juicefs mount sqlite3:///data/metadata.db /mnt/jfs`

**Service 2: `juicefs-s3-gateway`**
- **Build:** Custom Dockerfile (`Dockerfile.gateway`)
- Extends `juicedata/juicefs:latest`
- Installs Node.js + Express
- Adds `admin-api.js` and `entrypoint-gateway.sh`
- **Does NOT need privileged mode** (doesn't use FUSE)
- **Does NOT need mount point** (no `/mnt/jfs` volume)
- Exposes port `9000:9000` (S3 API)
- Exposes port `9001:9001` (Admin API)
- Volume mount `./data:/data` (shared metadata.db)
- **No cache volume** (direct GCS access)
- Requires same GCS credentials as mounter
- Entrypoint script (`entrypoint-gateway.sh`):
  - Check if `metadata.db` exists
  - If not, format (idempotent): `juicefs format --storage gs ... sqlite3:///data/metadata.db toyfs`
  - Create directories: `mkdir -p /data && mkdir -p /snapshots` (in JuiceFS root, if needed)
  - Start S3 Gateway: `juicefs gateway sqlite3:///data/metadata.db 0.0.0.0:9000 &`
  - Start Admin API: `node /app/admin-api.js`

**Key Points:**
- Either service can format first (formatting is idempotent)
- Both create `data/` and `snapshots/` directories during initialization
- Gateway runs two processes: S3 Gateway + Admin API
- Only mounter uses caching; gateway accesses GCS directly
- Services don't communicate with each other during runtime

---

### Step 3: Next.js Application

1. Initialize Next.js app in `webapp/`:
```bash
npx create-next-app@latest webapp --typescript --tailwind --app
cd webapp
npm install @aws-sdk/client-s3
```

2. Create S3 client configuration file `webapp/lib/s3.ts`:
```typescript
import { S3Client } from "@aws-sdk/client-s3";

export const s3Client = new S3Client({
  endpoint: process.env.S3_GATEWAY_ENDPOINT || "http://localhost:9000",
  region: "us-east-1",
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY!,
    secretAccessKey: process.env.S3_SECRET_KEY!,
  },
  forcePathStyle: true,
});

export const BUCKET_NAME = "juicefs";
```

3. Create API routes in `webapp/app/api/`:
   - `files/route.ts` (GET, DELETE) - Uses S3 ListObjects/DeleteObject
   - `upload/route.ts` (POST) - Uses S3 PutObject
   - `snapshots/route.ts` (GET, POST) - S3 ListObjects + Docker exec for create
   - `snapshots/[name]/route.ts` (DELETE) - S3 DeleteObjects
   - `snapshots/[name]/files/route.ts` (GET) - S3 ListObjects

4. Create React UI in `webapp/app/page.tsx`:
   - Snapshot timeline component
   - File browser component
   - Upload modal/form
   - Snapshot creation modal

---

### Step 4: Testing & Verification

See Section 6 below.

---

## 6. Verification Steps (Definition of Done)

### Test 1: Persistence
**Objective:** Verify data survives container restarts.

1. Upload file via Web UI: `test.txt` with content "Hello World"
2. Stop all containers: `docker-compose down`
3. Restart containers: `docker-compose up -d`
4. Verify file still exists via Web UI and shows same content
5. Check GCS bucket has `chunks/` folder (not direct files)

**Expected Result:** File persists across restarts, GCS shows chunked data.

---

### Test 2: Independent Client Architecture (CRITICAL)
**Objective:** Verify S3 Gateway works independently without needing the mount.

1. Stop the mounter container: `docker-compose stop juicefs-mounter`
2. Verify S3 Gateway is still running: `docker-compose ps juicefs-s3-gateway`
3. Upload file via Web UI: `gateway-only-file.txt`
4. Verify upload succeeds (returns 200 OK)
5. List files via Web UI
6. Verify `gateway-only-file.txt` appears
7. Restart mounter: `docker-compose start juicefs-mounter`
8. Via Docker exec: `docker exec juicefs-mounter ls /mnt/jfs/data`
9. Verify `gateway-only-file.txt` appears in mount

**Expected Result:**
- S3 Gateway continues working when mounter is stopped
- Files created via gateway appear in mount after mounter restarts
- Proves gateway accesses GCS/metadata directly, not via mount

---

### Test 3: Cross-Access
**Objective:** Verify POSIX and Web interfaces see the same filesystem.

1. Via Docker exec: `docker exec juicefs-mounter sh -c "echo 'From CLI' > /mnt/jfs/data/cli-file.txt"`
2. Immediately refresh Web UI file list
3. Verify `cli-file.txt` appears in Web UI
4. Upload file via Web UI: `web-file.txt`
5. Via Docker exec: `docker exec juicefs-mounter ls /mnt/jfs/data`
6. Verify `web-file.txt` appears in CLI output

**Expected Result:** Changes from either interface are immediately visible to the other.

---

### Test 4: Snapshot Integrity
**Objective:** Verify Copy-on-Write snapshots preserve deleted files.

1. Create file: `file_a.txt` with content "Original"
2. Create snapshot via Web UI: "before-deletion"
3. Delete `file_a.txt` from live data directory
4. Browse snapshot "before-deletion-{timestamp}" in Web UI
5. Verify `file_a.txt` still exists in snapshot with content "Original"
6. Verify file does NOT exist in live data directory

**Expected Result:** Deleted file is preserved in snapshot but gone from live data.

---

### Test 5: Snapshot Timeline
**Objective:** Verify snapshot management workflow.

1. Create 3 snapshots with different names
2. Verify all 3 appear in snapshot timeline panel
3. Click each snapshot and verify it loads different file trees
4. Delete middle snapshot
5. Verify only 2 snapshots remain in timeline
6. Verify deleted snapshot directory removed from filesystem

**Expected Result:** Snapshot timeline accurately reflects create/delete operations.

---

### Test 6: Directory Navigation
**Objective:** Verify nested directory support.

1. Create directory structure via CLI: `mkdir -p /mnt/jfs/data/a/b/c`
2. Create file: `/mnt/jfs/data/a/b/c/deep-file.txt`
3. In Web UI, navigate through folders: a → b → c
4. Verify `deep-file.txt` is visible
5. Upload file directly to `/a/b/` via Web UI
6. Verify file appears in correct directory

**Expected Result:** Full directory tree navigation works in Web UI.

---

### Test 7: Concurrent Writes
**Objective:** Verify JuiceFS handles simultaneous writes from both interfaces.

1. In one terminal: `watch -n 1 "docker exec juicefs-mounter sh -c 'echo $(date) >> /mnt/jfs/data/cli-log.txt'"`
2. Simultaneously upload files repeatedly via Web UI
3. After 30 seconds, stop both operations
4. Verify both `cli-log.txt` and web-uploaded files exist
5. Verify no corruption or missing writes

**Expected Result:** Both interfaces can write simultaneously without conflicts.

---

### Test 8: GCS Backend Verification
**Objective:** Verify GCS is the source of truth.

1. Upload several files (various sizes: 1KB, 1MB, 10MB)
2. Open GCS bucket in Google Cloud Console
3. Verify `chunks/` directory exists
4. Verify no direct filename matches (files are chunked/deduplicated)
5. Stop mounter container
6. Delete local `./mnt/jfs/` directory contents
7. Restart mounter
8. Verify all files reappear (restored from GCS)

**Expected Result:** GCS stores chunked data; local filesystem is reconstructed from GCS.

---

### Test 9: Admin API Snapshot Operation
**Objective:** Verify Admin API snapshot endpoint works independently of Web UI.

1. Call Admin API directly: `curl -X POST http://localhost:9001/snapshot -H "Content-Type: application/json" -d '{"name": "api-test"}'`
2. Verify API returns success response with snapshot name
3. List snapshots via Web UI (GET /api/snapshots)
4. Verify `api-test-{timestamp}` appears in list
5. Browse snapshot files via S3 Gateway (S3 ListObjects with prefix `snapshots/api-test-*/`)
6. Verify snapshot files match current `data/` directory
7. Via POSIX: `docker exec juicefs-mounter ls /mnt/jfs/snapshots/`
8. Verify `api-test-{timestamp}` directory exists in POSIX mount

**Expected Result:**
- Admin API creates snapshot successfully
- Snapshot visible via all three interfaces: Admin API, S3 Gateway (Web UI), and POSIX
- Proves Admin API calls `juicefs snapshot` command correctly
- Demonstrates webapp's complete isolation from mounter (uses gateway only)

---

## 7. Error Handling & Edge Cases

### Mount Failures
- **Symptom:** JuiceFS mount command fails (GCS credentials invalid, network issue, etc.)
- **Behavior:** Container logs error and exits
- **Next.js Behavior:** API routes return 500 errors when filesystem operations fail
- **No retry logic:** User must fix credentials or network and restart container

### Metadata Corruption
- **Symptom:** `metadata.db` becomes corrupted
- **Recovery:** Delete `metadata.db`, restart container (auto-format creates new metadata)
- **Data Loss:** Metadata is rebuilt from GCS objects (no data loss if GCS intact)

### Snapshot Name Conflicts
- **Symptom:** User attempts to create snapshot with name that already exists (shouldn't happen with timestamp appending)
- **Behavior:** API returns 409 Conflict error
- **Resolution:** User must delete existing snapshot or retry (new timestamp)

### Full Filesystem
- **Symptom:** GCS quota exceeded
- **Behavior:** Write operations fail with "No space left on device" error
- **Web UI:** Display error toast with message
- **Resolution:** User must delete files or increase GCS quota

### Concurrent Snapshot Creation
- **Symptom:** Two users trigger snapshot creation simultaneously
- **Behavior:** Both succeed with different timestamps (no conflict)
- **Result:** Two separate snapshots created

---

## 8. Production Considerations (Out of Scope for Toy)

These are NOT required for the prototype but documented for future reference:

### Scalability & High Availability

- **Metadata:** Replace SQLite with PostgreSQL/MySQL for multi-node JuiceFS deployments
  - SQLite supports single writer; production needs concurrent writes
  - Both S3 Gateway and mounter can share PostgreSQL metadata

- **Multiple S3 Gateway Instances:** Scale horizontally behind load balancer
  - Each gateway instance is stateless (metadata in PostgreSQL, data in GCS)
  - Load balancer distributes S3 API requests across instances
  - Admin API can run in each gateway OR single dedicated instance

- **Architecture Example:**
  ```
  Load Balancer (S3 API :9000)
       ↓
  ┌────────┬────────┬────────┐
  │Gateway1│Gateway2│Gateway3│ (Scale horizontally)
  │9000+9001│9000+9001│9000+9001│
  └────┬───┴────┬───┴────┬───┘
       └────────┴────────┘
              │
       PostgreSQL (metadata)
              │
         GCS (data)
  ```

### Security & Operations

- **Authentication:** Add user authentication/authorization to Web API and Admin API
- **Admin API Security:** Move from localhost-only to proper auth (bearer tokens, mTLS)
- **Health Checks:** Implement proper health check endpoints for monitoring
- **Retry Logic:** Add exponential backoff for transient GCS failures
- **Monitoring:** Integrate Prometheus metrics from JuiceFS
- **Backup:** Automated metadata backups (PostgreSQL dumps) to GCS
- **Snapshot Lifecycle:** Auto-delete old snapshots (keep last N or time-based retention)
- **Rate Limiting:** Protect API endpoints from abuse
- **File Size Limits:** Enforce reasonable upload limits in Web API
- **Logging:** Structured logging with log aggregation (ELK, CloudWatch)
- **HTTPS:** TLS termination for Web API and Admin API
- **CORS:** Configure CORS policies for Web API

---

## 9. Development Commands

### Start System
```bash
# Start JuiceFS mounter and S3 Gateway
docker-compose up -d

# Verify both services are running
docker-compose ps

# Start Next.js development server
cd webapp
npm install
npm run dev
```

### Access Interfaces
- **Web UI:** http://localhost:3000
- **S3 Gateway API:** http://localhost:9000 (S3-compatible endpoint)
- **Admin API:** http://localhost:9001 (Snapshot operations)
- **POSIX CLI:** `docker exec -it juicefs-mounter sh`
- **Direct filesystem (macOS):** `cd ./mnt/jfs/data`

### Monitoring
```bash
# View all logs
docker-compose logs -f

# View S3 Gateway logs only
docker-compose logs -f juicefs-s3-gateway

# View mounter logs only
docker-compose logs -f juicefs-mounter

# Check mount status
docker exec juicefs-mounter df -h /mnt/jfs

# JuiceFS status
docker exec juicefs-mounter juicefs status sqlite3:///data/metadata.db

# Test S3 Gateway (using AWS CLI)
aws --endpoint-url http://localhost:9000 s3 ls s3://juicefs/data/
```

### Cleanup
```bash
# Stop and remove containers
docker-compose down

# Remove all data (CAUTION: Deletes metadata and unmounts)
rm -rf data/ mnt/

# GCS bucket cleanup (manual via Cloud Console or gsutil)
```

---

## 10. File Checklist for Coding Agent

The following files must be created:

**Infrastructure:**
- [ ] `docker-compose.yml` - JuiceFS mounter + S3 Gateway services definition
- [ ] `Dockerfile.gateway` - Custom Dockerfile for S3 Gateway (extends juicedata/juicefs)
- [ ] `entrypoint-mounter.sh` - Auto-initialization script for mounter
- [ ] `entrypoint-gateway.sh` - S3 Gateway + Admin API startup script
- [ ] `admin-api.js` - Node.js/Express server for snapshot operations (port 9001)
- [ ] `.env.example` - Template for environment variables (GCS + S3 Gateway + Admin API)

**Web Application:**
- [ ] `webapp/lib/s3.ts` - S3 client configuration and initialization
- [ ] `webapp/app/api/files/route.ts` - File listing and deletion API (S3 SDK)
- [ ] `webapp/app/api/upload/route.ts` - File upload API (S3 SDK)
- [ ] `webapp/app/api/snapshots/route.ts` - Snapshot creation and listing API (S3 + Admin API)
- [ ] `webapp/app/api/snapshots/[name]/route.ts` - Snapshot deletion API (S3 SDK)
- [ ] `webapp/app/api/snapshots/[name]/files/route.ts` - Snapshot file browser API (S3 SDK)
- [ ] `webapp/app/page.tsx` - Main React UI component
- [ ] `webapp/app/components/SnapshotTimeline.tsx` - Snapshot panel component
- [ ] `webapp/app/components/FileBrowser.tsx` - File listing component
- [ ] `webapp/app/components/UploadModal.tsx` - Upload UI component
- [ ] `webapp/tailwind.config.js` - Tailwind configuration
- [ ] `webapp/package.json` - Include @aws-sdk/client-s3 dependency

**Documentation:**
- [ ] `README.md` - Setup and usage instructions

---

## 11. Summary

This specification provides complete implementation details for a dual-interface JuiceFS system with:

1. **POSIX Access:** Docker container with SSH for standard filesystem operations
2. **Web Access:** Next.js application with REST API using AWS S3 SDK via JuiceFS S3 Gateway
3. **S3 Gateway:** MinIO-based S3-compatible API exposing JuiceFS filesystem (separate Docker service)
4. **Hybrid Architecture:** File operations via S3 API, snapshot operations via JuiceFS CLI commands
5. **Snapshot Management:** CoW clones with timeline browsing and management
6. **Production Pathway:** Clear separation of prototype simplifications vs. production requirements

## CRITICAL ARCHITECTURE (Most Important for Testing)

**Complete System Flow:**
```
        ┌──────────────────────────────────────┐
        │    Google Cloud Storage (GCS)        │
        │      (juicefs-toy-bucket)            │
        │      Data chunks (deduplicated)       │
        └────────┬──────────────────┬───────────┘
                 │                  │
          Direct │                  │ Direct
          Access │                  │ Access
                 │                  │
     ┌───────────▼────────┐   ┌────▼───────────────────┐
     │  JuiceFS Mounter   │   │  JuiceFS S3 Gateway    │
     │    (Client 1)      │   │    + Admin API         │
     │                    │   │    (Client 2)          │
     │  - FUSE mount      │   │                        │
     │  - /mnt/jfs        │   │  - Port 9000: S3 API   │
     │  - Caching         │   │  - Port 9001: Admin    │
     └───────────┬────────┘   │  - No mount/cache      │
                 │            └────┬───────────────────┘
                 │                 │
                 │  (Both R/W)     │
         ┌───────▼─────────────────▼────────┐
         │     metadata.db (SQLite)         │
         │  File structure, permissions     │
         └──────────────────────────────────┘

         INTERFACE 1            INTERFACE 2
         POSIX Mount            API Calls
              │                      │
    ┌─────────▼─────────┐   ┌───────▼────────────┐
    │  SSH/Docker Exec  │   │   Next.js Web App  │
    │                   │   │   (localhost:3000) │
    │  Accesses:        │   │                    │
    │  /mnt/jfs/data    │   │   Calls:           │
    │  /mnt/jfs/        │   │   :9000 (S3 API)   │
    │    snapshots/     │   │   :9001 (Admin)    │
    │                   │   │                    │
    │  POSIX commands   │   │   AWS S3 SDK       │
    │  (touch, ls, cat) │   │   fetch() to :9001 │
    └───────────────────┘   └────────────────────┘
```

**How The System Works:**

1. **Two Independent JuiceFS Clients:**
   - **Mounter:** Creates POSIX mount, has cache, requires privileged mode
   - **S3 Gateway:** Provides HTTP APIs, no cache/mount, no privileged mode
   - They DON'T communicate with each other
   - Both access GCS and metadata.db directly

2. **Two Completely Separate Interfaces:**
   - **Interface 1 (POSIX):** SSH/exec → POSIX mount → JuiceFS mounter → GCS
   - **Interface 2 (APIs):** Next.js → HTTP ports 9000+9001 → S3 Gateway → GCS
   - Next.js NEVER touches `/mnt/jfs` filesystem
   - POSIX NEVER uses ports 9000/9001

3. **Data Flow Examples:**
   - Upload via Web: Browser → Next.js → :9000 S3 API → Gateway → GCS + metadata.db
   - Create via POSIX: SSH → /mnt/jfs/data/file.txt → Mounter → GCS + metadata.db
   - Snapshot via Web: Next.js → :9001 Admin API → Gateway runs `juicefs snapshot`
   - Both see same data because they share GCS and metadata.db

**Key Points for Testing:**
- Stop mounter → S3 Gateway still works (proves independence)
- Create file via Web → appears in POSIX mount (proves shared metadata)
- Create snapshot via Admin API → visible in both interfaces
- No Docker socket needed by Next.js (uses HTTP to :9001)

The coding agent should implement all components according to this spec, prioritizing functionality over polish, while maintaining clean code structure for future production hardening.
