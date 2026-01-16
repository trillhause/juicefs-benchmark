#!/bin/bash
set -e

# Validate required environment variables
if [ -z "$GCS_BUCKET" ]; then
    echo "ERROR: GCS_BUCKET environment variable is required"
    exit 1
fi

# Use mounted GCS key file
export GOOGLE_APPLICATION_CREDENTIALS=/gcs-key.json

if [ ! -f "$GOOGLE_APPLICATION_CREDENTIALS" ]; then
    echo "ERROR: GCS key file not found at $GOOGLE_APPLICATION_CREDENTIALS"
    exit 1
fi

# Format JuiceFS filesystem (skip if already formatted)
echo "Formatting JuiceFS filesystem..."
juicefs format \
    --storage gs \
    --bucket "gs://$GCS_BUCKET" \
    sqlite3:///var/jfs/myjfs.db \
    myjfs || echo "Filesystem already formatted or format failed, continuing..."

# Mount JuiceFS
echo "Mounting JuiceFS at /mnt/jfs..."
juicefs mount \
    sqlite3:///var/jfs/myjfs.db \
    /mnt/jfs \
    --background

# Wait for mount to be ready
sleep 2

# Create data and snapshots directories
echo "Creating data and snapshots directories..."
mkdir -p /mnt/jfs/data
mkdir -p /mnt/jfs/snapshots

echo "JuiceFS mounted successfully!"

# Keep container running
tail -f /dev/null
