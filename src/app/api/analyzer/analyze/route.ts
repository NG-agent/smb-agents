import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * POST /api/analyzer/analyze
 * Start the analysis pipeline (fetch messages + AI extraction)
 */
export async function POST(request: Request) {
  const { sessionId, daysBack = 90, model = "gpt-4o" } = await request.json();

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  const session = sessionManager.get(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  if (session.connection.status !== "ready") {
    return NextResponse.json(
      { error: "WhatsApp not connected yet" },
      { status: 400 }
    );
  }

  // Start analysis in background (non-blocking)
  sessionManager.analyze(sessionId, { daysBack, model }).catch((err) => {
    console.error(`Analysis failed for ${sessionId}:`, err);
  });

  return NextResponse.json({
    status: "started",
    message: "Analysis pipeline started. Poll /api/analyzer/status for progress.",
  });
}
