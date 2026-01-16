import { NextRequest, NextResponse } from "next/server";
import { s3Client, BUCKET_NAME } from "@/lib/s3";
import { ListObjectsV2Command } from "@aws-sdk/client-s3";
import { FileItem } from "@/lib/mockData";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const searchParams = request.nextUrl.searchParams;
  const path = searchParams.get("path") || "";

  try {
    const prefix = path
      ? `snapshots/${name}/${path}`
      : `snapshots/${name}/`;

    const command = new ListObjectsV2Command({
      Bucket: BUCKET_NAME,
      Prefix: prefix,
      Delimiter: "/",
    });

    const response = await s3Client.send(command);

    const files: FileItem[] = [];

    // Parse folders from CommonPrefixes
    if (response.CommonPrefixes) {
      for (const commonPrefix of response.CommonPrefixes) {
        if (commonPrefix.Prefix) {
          const folderPath = commonPrefix.Prefix.replace(prefix, "").replace(/\/$/, "");
          if (folderPath) {
            files.push({
              name: folderPath,
              type: "folder",
              size: 0,
              modified: new Date().toISOString(),
            });
          }
        }
      }
    }

    // Parse files from Contents
    if (response.Contents) {
      for (const object of response.Contents) {
        if (object.Key && object.Key !== prefix) {
          const fileName = object.Key.replace(prefix, "");
          // Skip if it's the folder marker or contains subdirectory
          if (fileName && !fileName.includes("/")) {
            files.push({
              name: fileName,
              type: "file",
              size: object.Size || 0,
              modified: object.LastModified?.toISOString() || new Date().toISOString(),
            });
          }
        }
      }
    }

    return NextResponse.json({
      snapshot: name,
      path,
      files,
    });
  } catch (error) {
    console.error("Error listing snapshot files:", error);
    return NextResponse.json(
      { error: "Failed to list snapshot files", details: String(error) },
      { status: 500 }
    );
  }
}
