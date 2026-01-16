import { NextRequest, NextResponse } from "next/server";
import { s3Client, BUCKET_NAME } from "@/lib/s3";
import {
  ListObjectsV2Command,
  DeleteObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { FileItem } from "@/lib/mockData";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const path = searchParams.get("path") || "";

  try {
    const prefix = path ? `data/${path}` : "data/";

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

    return NextResponse.json({ files });
  } catch (error) {
    console.error("Error listing files:", error);
    return NextResponse.json(
      { error: "Failed to list files", details: String(error) },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const name = searchParams.get("name");
  const path = searchParams.get("path") || "";

  if (!name) {
    return NextResponse.json({ error: "Missing name parameter" }, { status: 400 });
  }

  try {
    const key = path ? `data/${path}${name}` : `data/${name}`;

    const command = new DeleteObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
    });

    await s3Client.send(command);

    return NextResponse.json({ success: true, deleted: name });
  } catch (error) {
    console.error("Error deleting file:", error);
    return NextResponse.json(
      { error: "Failed to delete file", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const { folderName, path = "" } = body;

  if (!folderName) {
    return NextResponse.json({ error: "Missing folderName" }, { status: 400 });
  }

  try {
    const key = path ? `data/${path}${folderName}/` : `data/${folderName}/`;

    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      Body: Buffer.from(""),
    });

    await s3Client.send(command);

    return NextResponse.json({ success: true, created: folderName });
  } catch (error) {
    console.error("Error creating folder:", error);
    return NextResponse.json(
      { error: "Failed to create folder", details: String(error) },
      { status: 500 }
    );
  }
}
