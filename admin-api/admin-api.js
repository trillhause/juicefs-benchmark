const express = require('express');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

const MOUNT_PATH = '/mnt/jfs';
const DATA_DIR = path.join(MOUNT_PATH, 'data');
const SNAPSHOTS_DIR = path.join(MOUNT_PATH, 'snapshots');

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// List all snapshots
app.get('/snapshots', (req, res) => {
  try {
    if (!fs.existsSync(SNAPSHOTS_DIR)) {
      return res.json({ snapshots: [] });
    }

    const entries = fs.readdirSync(SNAPSHOTS_DIR, { withFileTypes: true });
    const snapshots = entries
      .filter(entry => entry.isDirectory())
      .map(entry => {
        const snapshotPath = path.join(SNAPSHOTS_DIR, entry.name);
        const stats = fs.statSync(snapshotPath);
        return {
          name: entry.name,
          createdAt: stats.birthtime.toISOString()
        };
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json({ snapshots });
  } catch (error) {
    console.error('Error listing snapshots:', error);
    res.status(500).json({ error: 'Failed to list snapshots', details: error.message });
  }
});

// Create a new snapshot
app.post('/snapshot', (req, res) => {
  try {
    const { name } = req.body;
    const snapshotName = name || `snapshot-${Date.now()}`;
    const snapshotPath = path.join(SNAPSHOTS_DIR, snapshotName);

    if (fs.existsSync(snapshotPath)) {
      return res.status(400).json({ error: 'Snapshot already exists' });
    }

    // Ensure snapshots directory exists
    if (!fs.existsSync(SNAPSHOTS_DIR)) {
      fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
    }

    // Copy data directory to snapshot using cp -r
    console.log(`Creating snapshot: ${snapshotName}`);
    execSync(`cp -r "${DATA_DIR}" "${snapshotPath}"`, { stdio: 'inherit' });

    const stats = fs.statSync(snapshotPath);
    res.json({
      success: true,
      snapshot: {
        name: snapshotName,
        createdAt: stats.birthtime.toISOString()
      }
    });
  } catch (error) {
    console.error('Error creating snapshot:', error);
    res.status(500).json({ error: 'Failed to create snapshot', details: error.message });
  }
});

// Delete a snapshot
app.delete('/snapshot/:name', (req, res) => {
  try {
    const { name } = req.params;
    const snapshotPath = path.join(SNAPSHOTS_DIR, name);

    if (!fs.existsSync(snapshotPath)) {
      return res.status(404).json({ error: 'Snapshot not found' });
    }

    // Remove snapshot directory recursively
    console.log(`Deleting snapshot: ${name}`);
    fs.rmSync(snapshotPath, { recursive: true, force: true });

    res.json({ success: true, deleted: name });
  } catch (error) {
    console.error('Error deleting snapshot:', error);
    res.status(500).json({ error: 'Failed to delete snapshot', details: error.message });
  }
});

const PORT = process.env.ADMIN_PORT || 9001;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Admin API listening on port ${PORT}`);
});
