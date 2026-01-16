#!/bin/bash
set -e

# Validate required environment variables
if [ -z "$S3_ACCESS_KEY" ]; then
    echo "ERROR: S3_ACCESS_KEY environment variable is required"
    exit 1
fi

if [ -z "$S3_SECRET_KEY" ]; then
    echo "ERROR: S3_SECRET_KEY environment variable is required"
    exit 1
fi

if [ -z "$GCS_BUCKET" ]; then
    echo "ERROR: GCS_BUCKET environment variable is required"
    exit 1
fi

if [ -z "$POSTGRES_URL" ]; then
    echo "ERROR: POSTGRES_URL environment variable is required"
    exit 1
fi

# Use mounted GCS key file
export GOOGLE_APPLICATION_CREDENTIALS=/gcs-key.json

if [ ! -f "$GOOGLE_APPLICATION_CREDENTIALS" ]; then
    echo "ERROR: GCS key file not found at $GOOGLE_APPLICATION_CREDENTIALS"
    exit 1
fi

# Set MinIO credentials for S3 gateway
export MINIO_ROOT_USER="$S3_ACCESS_KEY"
export MINIO_ROOT_PASSWORD="$S3_SECRET_KEY"

# Wait for mounter to be ready
echo "Waiting for JuiceFS mounter..."
sleep 5

# Format JuiceFS filesystem (skip if already formatted)
echo "Formatting JuiceFS filesystem with PostgreSQL metadata..."
juicefs format \
    --storage gs \
    --bucket "gs://$GCS_BUCKET" \
    --force \
    "$POSTGRES_URL" \
    myjfs2 || echo "Filesystem already formatted, continuing..."

# Mount JuiceFS internally for clone operations (required for juicefs clone command)
echo "Mounting JuiceFS at /mnt/jfs for clone operations..."
mkdir -p /mnt/jfs
juicefs mount \
    "$POSTGRES_URL" \
    /mnt/jfs \
    --background \
    --no-syslog \
    --no-usage-report \
    --log /var/log/juicefs-mount.log

# Wait for mount to be ready (increased timeout for high-latency DB)
echo "Waiting for mount to be ready..."
for i in $(seq 1 30); do
    if mountpoint -q /mnt/jfs; then
        echo "Mount ready after ${i}s"
        break
    fi
    sleep 1
done

if ! mountpoint -q /mnt/jfs; then
    echo "ERROR: Mount failed after 30s"
    cat /var/log/juicefs-mount.log 2>/dev/null || true
    exit 1
fi

# Ensure directories exist
mkdir -p /mnt/jfs/data
mkdir -p /mnt/jfs/snapshots

# Start S3 Gateway in background
echo "Starting JuiceFS S3 Gateway on port 9000..."
juicefs gateway \
    "$POSTGRES_URL" \
    0.0.0.0:9000 \
    --background

# Wait for gateway to be ready
sleep 2

# Start Admin API
echo "Starting Admin API on port 9001..."
cd /app
exec node admin-api.js
