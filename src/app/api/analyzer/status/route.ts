import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * GET /api/analyzer/status?sessionId=xxx
 * Poll session status (connection + sync progress + analysis progress)
 * Automatically tries to restore session from disk if not in memory.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  let session = sessionManager.get(sessionId);

  // Try to restore from disk if not in memory
  if (!session) {
    const restored = await sessionManager.restore(sessionId);
    if (restored) {
      session = sessionManager.get(sessionId);
    }
  }

  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  const syncStats = sessionManager.getSyncStats(sessionId);

  return NextResponse.json({
    sessionId: session.id,
    connection: session.connection,
    progress: session.progress,
    sync: {
      totalMessages: syncStats?.messages.length || 0,
      totalChats: syncStats?.chats.length || 0,
      syncProgress: syncStats?.syncProgress || 0,
      syncDone: syncStats?.syncDone || false,
    },
    hasResult: !!session.result,
    hasComparison: !!session.comparison,
    error: session.error,
  });
}
