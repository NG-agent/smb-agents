import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * GET /api/analyzer/results?sessionId=xxx
 * Get full analysis results (single or comparison)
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

  if (!session.result && !session.comparison) {
    return NextResponse.json(
      { error: "Analysis not complete", progress: session.progress },
      { status: 202 }
    );
  }

  return NextResponse.json({
    sessionId: session.id,
    mode: session.comparison ? "compare" : "single",
    result: session.result,
    stats: session.stats,
    comparison: session.comparison?.map((c) => ({
      model: c.model,
      stats: c.stats,
      qaPairsCount: c.result.qaPairs.length,
      processesCount: c.result.processes.length,
      result: c.result,
    })),
  });
}
