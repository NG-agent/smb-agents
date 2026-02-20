import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * GET /api/analyzer/status?sessionId=xxx
 * Poll session status (connection + progress + results)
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

  return NextResponse.json({
    sessionId: session.id,
    connection: session.connection,
    progress: session.progress,
    hasResult: !!session.result,
    error: session.error,
  });
}

/**
 * GET /api/analyzer/status (SSE)
 * Real-time status stream
 */
export async function POST(request: Request) {
  const { sessionId } = await request.json();

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  const session = sessionManager.get(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  // SSE stream
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const send = (data: Record<string, unknown>) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(data)}\n\n`)
        );
      };

      // Send current state immediately
      send({
        connection: session.connection,
        progress: session.progress,
        hasResult: !!session.result,
        error: session.error,
      });

      // Poll for changes
      const interval = setInterval(() => {
        const s = sessionManager.get(sessionId);
        if (!s) {
          send({ closed: true });
          clearInterval(interval);
          controller.close();
          return;
        }
        send({
          connection: s.connection,
          progress: s.progress,
          hasResult: !!s.result,
          error: s.error,
        });

        // Stop streaming when done or errored
        if (s.progress.phase === "done" || s.progress.phase === "error") {
          clearInterval(interval);
          controller.close();
        }
      }, 1000);

      // Cleanup after 5 minutes max
      setTimeout(() => {
        clearInterval(interval);
        controller.close();
      }, 300000);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
