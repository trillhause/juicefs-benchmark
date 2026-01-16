export interface FileItem {
  name: string;
  type: "file" | "folder";
  size: number;
  modified: string;
}

export interface Snapshot {
  name: string;
  createdAt: string;
}

export const mockFiles: FileItem[] = [
  { name: "documents", type: "folder", size: 0, modified: "2025-01-10T10:30:00Z" },
  { name: "images", type: "folder", size: 0, modified: "2025-01-12T14:20:00Z" },
  { name: "report.pdf", type: "file", size: 2458000, modified: "2025-01-14T09:15:00Z" },
  { name: "data.csv", type: "file", size: 156000, modified: "2025-01-13T16:45:00Z" },
  { name: "notes.txt", type: "file", size: 4200, modified: "2025-01-15T08:00:00Z" },
];

export const mockSnapshots: Snapshot[] = [
  { name: "backup-jan-10", createdAt: "2025-01-10T00:00:00Z" },
  { name: "pre-migration", createdAt: "2025-01-12T12:00:00Z" },
  { name: "weekly-backup", createdAt: "2025-01-14T00:00:00Z" },
];
