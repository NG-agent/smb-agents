import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * POST /api/analyzer/connect
 * Create a new WA session and start QR flow
 */
export async function POST() {
  try {
    const sessionId = await sessionManager.create();

    // Wait up to 15s for QR code or ready state
    const session = sessionManager.get(sessionId);
    if (!session) {
      return NextResponse.json({ error: "Failed to create session" }, { status: 500 });
    }

    await new Promise<void>((resolve) => {
      const check = setInterval(() => {
        const s = sessionManager.get(sessionId);
        if (s && (s.connection.status === "qr" || s.connection.status === "ready")) {
          clearInterval(check);
          resolve();
        }
      }, 500);
      setTimeout(() => {
        clearInterval(check);
        resolve();
      }, 15000);
    });

    const current = sessionManager.get(sessionId);
    return NextResponse.json({
      sessionId,
      connection: current?.connection,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Connection failed", details: String(err) },
      { status: 500 }
    );
  }
}
