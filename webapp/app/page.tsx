"use client";

import { useState, useEffect, useCallback } from "react";
import { FileItem, Snapshot } from "@/lib/mockData";
import SnapshotTimeline from "./components/SnapshotTimeline";
import FileBrowser from "./components/FileBrowser";
import UploadModal from "./components/UploadModal";
import CreateSnapshotModal from "./components/CreateSnapshotModal";
import ConfirmDialog from "./components/ConfirmDialog";

export default function Home() {
  const [selectedSnapshot, setSelectedSnapshot] = useState<string | null>(null);
  const [currentPath, setCurrentPath] = useState("");
  const [files, setFiles] = useState<FileItem[]>([]);
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isCreateSnapshotModalOpen, setIsCreateSnapshotModalOpen] = useState(false);
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);

  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    confirmLabel: "",
    onConfirm: () => {},
  });

  const fetchFiles = useCallback(async (path: string, snapshotName: string | null) => {
    try {
      const url = snapshotName
        ? `/api/snapshots/${encodeURIComponent(snapshotName)}/files?path=${encodeURIComponent(path)}`
        : `/api/files?path=${encodeURIComponent(path)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error("Failed to fetch files");
      const data = await res.json();
      setFiles(data.files);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch files");
    }
  }, []);

  const fetchSnapshots = useCallback(async () => {
    try {
      const res = await fetch("/api/snapshots");
      if (!res.ok) throw new Error("Failed to fetch snapshots");
      const data = await res.json();
      setSnapshots(data.snapshots);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to fetch snapshots");
    }
  }, []);

  useEffect(() => {
    const loadInitialData = async () => {
      setIsLoading(true);
      await Promise.all([fetchFiles(currentPath, selectedSnapshot), fetchSnapshots()]);
      setIsLoading(false);
    };
    loadInitialData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isLoading) {
      fetchFiles(currentPath, selectedSnapshot);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPath, selectedSnapshot]);

  const handleSelectSnapshot = (snapshotName: string | null) => {
    setSelectedSnapshot(snapshotName);
    setCurrentPath("");
  };

  const handleNavigate = (path: string) => {
    setCurrentPath(path);
  };

  const handleDeleteFile = (fileName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: "Delete File",
      message: `Are you sure you want to delete "${fileName}"? This action cannot be undone.`,
      confirmLabel: "Delete",
      onConfirm: async () => {
        try {
          setError(null);
          const res = await fetch(`/api/files?name=${encodeURIComponent(fileName)}`, { method: "DELETE" });
          if (!res.ok) throw new Error("Failed to delete file");
          setFiles((prev) => prev.filter((f) => f.name !== fileName));
        } catch (err) {
          setError(err instanceof Error ? err.message : "Failed to delete file");
        }
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  const handleDeleteSnapshot = (snapshotName: string) => {
    setConfirmDialog({
      isOpen: true,
      title: "Delete Snapshot",
      message: `Are you sure you want to delete snapshot "${snapshotName}"? This action cannot be undone.`,
      confirmLabel: "Delete",
      onConfirm: async () => {
        try {
          setError(null);
          const res = await fetch(`/api/snapshots/${encodeURIComponent(snapshotName)}`, { method: "DELETE" });
          if (!res.ok) throw new Error("Failed to delete snapshot");
          setSnapshots((prev) => prev.filter((s) => s.name !== snapshotName));
          if (selectedSnapshot === snapshotName) {
            setSelectedSnapshot(null);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : "Failed to delete snapshot");
        }
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  const handleUpload = async (uploadedFiles: File[]) => {
    try {
      setError(null);
      const formData = new FormData();
      uploadedFiles.forEach((file) => formData.append("files", file));
      formData.append("path", currentPath);

      const res = await fetch("/api/upload", { method: "POST", body: formData });
      if (!res.ok) throw new Error("Failed to upload files");

      const newFiles: FileItem[] = uploadedFiles.map((file) => ({
        name: file.name,
        type: "file" as const,
        size: file.size,
        modified: new Date().toISOString(),
      }));
      setFiles((prev) => [...prev, ...newFiles]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload files");
    }
  };

  const handleCreateSnapshot = async (name: string) => {
    try {
      setError(null);
      setIsCreatingSnapshot(true);
      const res = await fetch("/api/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name || undefined }),
      });
      if (!res.ok) throw new Error("Failed to create snapshot");
      const data = await res.json();
      setSnapshots((prev) => [...prev, data.snapshot]);
      setIsCreateSnapshotModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create snapshot");
    } finally {
      setIsCreatingSnapshot(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center gap-4">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-500 border-t-transparent"></div>
          <p className="text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {error && (
        <div className="border-b border-red-200 bg-red-50 px-6 py-3">
          <div className="mx-auto flex max-w-7xl items-center justify-between">
            <p className="text-sm text-red-700">{error}</p>
            <button
              onClick={() => setError(null)}
              className="text-sm text-red-700 underline hover:text-red-900"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <header className="border-b border-gray-200 bg-white px-6 py-4">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-gray-900">JuiceFS Cloud Storage Manager</h1>
          <div className="flex gap-2">
            <button
              onClick={() => setIsUploadModalOpen(true)}
              className="rounded bg-blue-500 px-4 py-2 text-white hover:bg-blue-600"
            >
              Upload Files
            </button>
            <button
              onClick={() => setIsCreateSnapshotModalOpen(true)}
              className="rounded border border-gray-300 bg-white px-4 py-2 text-gray-700 hover:bg-gray-50"
            >
              Create Snapshot
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-6">
        <section className="mb-6">
          <h2 className="mb-3 text-lg font-semibold text-gray-700">Timeline</h2>
          <SnapshotTimeline
            snapshots={snapshots}
            selectedSnapshot={selectedSnapshot}
            onSelect={handleSelectSnapshot}
            onDelete={handleDeleteSnapshot}
            onCreateNew={() => setIsCreateSnapshotModalOpen(true)}
          />
        </section>

        <section>
          <h2 className="mb-3 text-lg font-semibold text-gray-700">Files</h2>
          <FileBrowser
            files={files}
            currentPath={currentPath}
            isSnapshot={selectedSnapshot !== null}
            snapshotName={selectedSnapshot || undefined}
            onNavigate={handleNavigate}
            onDelete={handleDeleteFile}
          />
        </section>
      </main>

      <UploadModal
        isOpen={isUploadModalOpen}
        currentPath={currentPath}
        onClose={() => setIsUploadModalOpen(false)}
        onUpload={handleUpload}
      />

      <CreateSnapshotModal
        isOpen={isCreateSnapshotModalOpen}
        onClose={() => setIsCreateSnapshotModalOpen(false)}
        onCreate={handleCreateSnapshot}
        isLoading={isCreatingSnapshot}
      />

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmLabel={confirmDialog.confirmLabel}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}
