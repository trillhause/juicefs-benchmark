"use client";

import { FileItem } from "@/lib/mockData";

interface FileBrowserProps {
  files: FileItem[];
  currentPath: string;
  isSnapshot: boolean;
  snapshotName?: string;
  onNavigate: (path: string) => void;
  onDelete: (fileName: string) => void;
}

export default function FileBrowser({
  files,
  currentPath,
  isSnapshot,
  snapshotName,
  onNavigate,
  onDelete,
}: FileBrowserProps) {
  const formatSize = (bytes: number) => {
    if (bytes === 0) return "-";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const pathSegments = currentPath ? currentPath.split("/").filter(Boolean) : [];

  const handleBreadcrumbClick = (index: number) => {
    if (index === -1) {
      onNavigate("");
    } else {
      const newPath = pathSegments.slice(0, index + 1).join("/");
      onNavigate(newPath);
    }
  };

  return (
    <div className="rounded-lg border border-gray-200 bg-white">
      <div className="border-b border-gray-200 p-4">
        <div className="flex items-center gap-2 text-sm">
          <button
            onClick={() => handleBreadcrumbClick(-1)}
            className="text-blue-600 hover:underline"
          >
            Root
          </button>
          {pathSegments.map((segment, index) => (
            <span key={index} className="flex items-center gap-2">
              <span className="text-gray-400">/</span>
              <button
                onClick={() => handleBreadcrumbClick(index)}
                className="text-blue-600 hover:underline"
              >
                {segment}
              </button>
            </span>
          ))}
          {isSnapshot && snapshotName && (
            <span className="ml-2 rounded bg-amber-100 px-2 py-1 text-xs text-amber-700">
              (Snapshot: {snapshotName})
            </span>
          )}
        </div>
      </div>

      {files.length === 0 ? (
        <div className="p-8 text-center text-gray-500">This directory is empty</div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-sm text-gray-600">
              <th className="p-3 font-medium">Name</th>
              <th className="p-3 font-medium">Size</th>
              <th className="p-3 font-medium">Modified</th>
              <th className="p-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {files.map((file) => (
              <tr
                key={file.name}
                className={`border-b border-gray-100 ${
                  file.type === "folder" ? "cursor-pointer hover:bg-gray-50" : ""
                }`}
                onClick={() => file.type === "folder" && onNavigate(currentPath ? `${currentPath}/${file.name}` : file.name)}
              >
                <td className="p-3">
                  <span className="mr-2">{file.type === "folder" ? "📁" : "📄"}</span>
                  {file.name}
                </td>
                <td className="p-3 text-gray-600">{formatSize(file.size)}</td>
                <td className="p-3 text-gray-600">{formatDate(file.modified)}</td>
                <td className="p-3">
                  {!isSnapshot && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete(file.name);
                      }}
                      className="rounded px-2 py-1 text-sm text-red-600 hover:bg-red-50"
                    >
                      Delete
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
