import { NextRequest, NextResponse } from "next/server";

const ADMIN_API_URL = process.env.ADMIN_API_URL || "http://localhost:9001";

export async function GET() {
  try {
    const response = await fetch(`${ADMIN_API_URL}/snapshots`);

    if (!response.ok) {
      throw new Error(`Admin API returned ${response.status}`);
    }

    const data = await response.json();
    return NextResponse.json({ snapshots: data.snapshots || [] });
  } catch (error) {
    console.error("Error listing snapshots:", error);
    return NextResponse.json(
      { error: "Failed to list snapshots", details: String(error) },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    let name: string | undefined;

    try {
      const body = await request.json();
      name = body.name;
    } catch {
      // Empty body is valid - name will be auto-generated
    }

    const response = await fetch(`${ADMIN_API_URL}/snapshot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });

    if (!response.ok) {
      throw new Error(`Admin API returned ${response.status}`);
    }

    const data = await response.json();
    return NextResponse.json({
      success: true,
      snapshot: data.snapshot,
    });
  } catch (error) {
    console.error("Error creating snapshot:", error);
    return NextResponse.json(
      { error: "Failed to create snapshot", details: String(error) },
      { status: 500 }
    );
  }
}
