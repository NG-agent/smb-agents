import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * GET /api/analyzer/results?sessionId=xxx
 * Get the full analysis results
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  const session = sessionManager.get(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  if (!session.result) {
    return NextResponse.json(
      { error: "Analysis not complete", progress: session.progress },
      { status: 202 }
    );
  }

  return NextResponse.json({
    sessionId: session.id,
    result: session.result,
    stats: {
      totalChats: session.progress.totalChats,
      totalMessages: session.progress.totalMessages,
      qaPairsFound: session.result.qaPairs.length,
      processesFound: session.result.processes.length,
    },
  });
}
