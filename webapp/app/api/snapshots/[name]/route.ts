import { NextRequest, NextResponse } from "next/server";

const ADMIN_API_URL = process.env.ADMIN_API_URL || "http://localhost:9001";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;

  if (!name) {
    return NextResponse.json({ error: "Missing snapshot name" }, { status: 400 });
  }

  try {
    const response = await fetch(`${ADMIN_API_URL}/snapshot/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });

    if (!response.ok) {
      throw new Error(`Admin API returned ${response.status}`);
    }

    return NextResponse.json({ success: true, deleted: name });
  } catch (error) {
    console.error("Error deleting snapshot:", error);
    return NextResponse.json(
      { error: "Failed to delete snapshot", details: String(error) },
      { status: 500 }
    );
  }
}
