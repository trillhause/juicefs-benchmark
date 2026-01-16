*Important: Make sure each progress you make is a few bullet points that summarises the work you did and state of the project after work. Sacrifice grammar for brevity. Append your progress.*

## Sprint 1: Frontend UI with Mock Data

### Tasks 1.1-1.8 Complete
- Init Next.js 16 + TypeScript + Tailwind in `webapp/`
- Created `lib/mockData.ts` - FileItem, Snapshot types + sample data
- Created 5 components:
  - `SnapshotTimeline.tsx` - horiz scroll, live data card, snapshot cards, delete/create btns
  - `FileBrowser.tsx` - table view, breadcrumb nav, folder click, size/date formatting, read-only mode for snapshots
  - `UploadModal.tsx` - drag-drop, file picker, progress bar (simulated)
  - `CreateSnapshotModal.tsx` - optional name input, loading spinner
  - `ConfirmDialog.tsx` - escape key, click-outside, destructive styling
- Main page `app/page.tsx` composes all components with useState hooks
- `npm run build` passes, no TS errors

## Sprint 2: Dummy API Endpoints

### Sprint 2: Dummy API Endpoints Complete
- Implemented all API routes for files, upload, snapshots (CRUD, mock data)
- Integrated frontend to use new endpoints via fetch, removed direct mockData imports
- Added loading/error states to page.tsx, all error/display logic handled
- Build passes, all endpoints verified

## Sprint 3: JuiceFS Backend Integration

### Tasks 3.1-3.8 Complete
- Created `.env.example` with GCS/S3 credentials placeholders
- Created `entrypoint-mounter.sh` - formats & mounts JuiceFS with GCS backend
- Created `Dockerfile.gateway` - extends juicedata/juicefs with Node.js for Admin API
- Created `entrypoint-gateway.sh` - runs S3 gateway (9000) + Admin API (9001)
- Created `admin-api/` with Express server: GET/POST/DELETE snapshot endpoints, health check
- Created `docker-compose.yml` - mounter (privileged, FUSE) + gateway services
- Created `webapp/lib/s3.ts` - S3Client config for JuiceFS S3 gateway
- Updated all API routes to use real S3/Admin API:
  - `api/files/route.ts` - ListObjectsV2, DeleteObject, PutObject
  - `api/upload/route.ts` - PutObjectCommand with buffer
  - `api/snapshots/route.ts` - proxy to Admin API
  - `api/snapshots/[name]/route.ts` - DELETE via Admin API
  - `api/snapshots/[name]/files/route.ts` - S3 listing for snapshot contents
- Build passes, no TS errors

## Sprint 4: Snapshot Operations API Routes

### Tasks 4.1-4.3 Complete
- All snapshot API routes already implemented in Sprint 3
- `api/snapshots/route.ts` - GET lists snapshots, POST creates via Admin API
- `api/snapshots/[name]/route.ts` - DELETE removes snapshot via Admin API
- `api/snapshots/[name]/files/route.ts` - S3 listing with folder/file parsing
- All routes use proper error handling, ADMIN_API_URL env var
- Build passes, all tasks marked complete
