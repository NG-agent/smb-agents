import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";
import { getCurrentUserId } from "@/lib/get-user";

/**
 * POST /api/analyzer/connect
 * Get or create a WA session for the authenticated user (persists across reloads)
 */
export async function POST() {
  try {
    const userId = await getCurrentUserId();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sessionId = await sessionManager.getOrCreate(userId);

    const session = sessionManager.get(sessionId);
    if (!session) {
      return NextResponse.json({ error: "Failed to create session" }, { status: 500 });
    }

    // If already ready, return immediately
    if (session.connection.status === "ready") {
      const data = session.connector.getCollectedData();
      return NextResponse.json({
        sessionId,
        connection: session.connection,
        restored: true,
        sync: {
          totalMessages: data.messages.length,
          totalChats: data.chats.length,
          syncProgress: data.syncProgress,
          syncDone: data.syncDone,
        },
      });
    }

    // Wait up to 15s for QR code or ready state
    await new Promise<void>((resolve) => {
      const check = setInterval(() => {
        const s = sessionManager.get(sessionId);
        if (s && (s.connection.status === "qr" || s.connection.status === "ready")) {
          clearInterval(check);
          resolve();
        }
      }, 500);
      setTimeout(() => { clearInterval(check); resolve(); }, 15000);
    });

    const current = sessionManager.get(sessionId);
    return NextResponse.json({
      sessionId,
      connection: current?.connection,
      restored: false,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Connection failed", details: String(err) },
      { status: 500 }
    );
  }
}
