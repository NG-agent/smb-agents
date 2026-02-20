import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * POST /api/analyzer/analyze
 * Start analysis: single model or comparison mode
 *
 * Body:
 *   sessionId: string
 *   mode: "single" | "compare"
 *   model?: string (for single mode)
 *   models?: string[] (for compare mode)
 *   daysBack?: number
 */
export async function POST(request: Request) {
  const {
    sessionId,
    mode = "single",
    model = "google/gemini-2.0-flash-001",
    models,
    daysBack = 90,
  } = await request.json();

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

  if (mode === "compare") {
    sessionManager
      .analyzeCompare(sessionId, { daysBack, models })
      .catch((err) => console.error(`Comparison failed for ${sessionId}:`, err));
  } else {
    sessionManager
      .analyze(sessionId, { daysBack, model })
      .catch((err) => console.error(`Analysis failed for ${sessionId}:`, err));
  }

  return NextResponse.json({
    status: "started",
    mode,
    message: "Analysis started. Poll /api/analyzer/status for progress.",
  });
}
