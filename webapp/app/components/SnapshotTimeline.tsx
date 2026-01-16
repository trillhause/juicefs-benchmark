"use client";

import { Snapshot } from "@/lib/mockData";

interface SnapshotTimelineProps {
  snapshots: Snapshot[];
  selectedSnapshot: string | null;
  onSelect: (snapshotName: string | null) => void;
  onDelete: (snapshotName: string) => void;
  onCreateNew: () => void;
}

export default function SnapshotTimeline({
  snapshots,
  selectedSnapshot,
  onSelect,
  onDelete,
  onCreateNew,
}: SnapshotTimelineProps) {
  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="w-full">
      <div className="flex items-center gap-3 overflow-x-auto pb-2">
        <div
          onClick={() => onSelect(null)}
          className={`flex-shrink-0 cursor-pointer rounded-lg border-2 p-3 transition-all ${
            selectedSnapshot === null
              ? "border-blue-500 bg-blue-50"
              : "border-gray-200 bg-white hover:border-gray-300"
          }`}
        >
          <div className="font-medium text-gray-900">Live Data</div>
          <div className="text-sm text-gray-500">Current state</div>
        </div>

        {snapshots.map((snapshot) => (
          <div
            key={snapshot.name}
            onClick={() => onSelect(snapshot.name)}
            className={`relative flex-shrink-0 cursor-pointer rounded-lg border-2 p-3 transition-all ${
              selectedSnapshot === snapshot.name
                ? "border-blue-500 bg-blue-50"
                : "border-gray-200 bg-white hover:border-gray-300"
            }`}
          >
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete(snapshot.name);
              }}
              className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-xs text-white hover:bg-red-600"
            >
              ×
            </button>
            <div className="font-medium text-gray-900">{snapshot.name}</div>
            <div className="text-sm text-gray-500">{formatDate(snapshot.createdAt)}</div>
          </div>
        ))}

        <button
          onClick={onCreateNew}
          className="flex-shrink-0 cursor-pointer rounded-lg border-2 border-dashed border-gray-300 p-3 text-gray-500 transition-all hover:border-blue-400 hover:text-blue-500"
        >
          <div className="font-medium">+ Create Snapshot</div>
        </button>
      </div>
    </div>
  );
}
