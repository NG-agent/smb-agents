import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * POST /api/analyzer/rescan
 * Re-sync messages without reconnecting WhatsApp
 * Body: { sessionId: string }
 */
export async function POST(request: Request) {
  const { sessionId } = await request.json();

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  const ok = sessionManager.rescan(sessionId);
  if (!ok) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  return NextResponse.json({ status: "rescanning", sessionId });
}
