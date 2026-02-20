import { NextResponse } from "next/server";
import { WhatsAppConnector } from "@/lib/analyzer";

// In-memory store for active WA sessions (production: use Redis)
const sessions = new Map<string, WhatsAppConnector>();

export async function POST() {
  const sessionId = `session_${Date.now()}`;

  const connector = new WhatsAppConnector(sessionId);
  sessions.set(sessionId, connector);

  let qrCode: string | null = null;
  let ready = false;

  const qrPromise = new Promise<string>((resolve) => {
    connector.on("qr", (qr: string) => {
      qrCode = qr;
      resolve(qr);
    });
    connector.on("ready", () => {
      ready = true;
      resolve("");
    });
  });

  // Start initialization (non-blocking)
  connector.initialize().catch(console.error);

  // Wait up to 30s for QR or ready
  await Promise.race([
    qrPromise,
    new Promise((r) => setTimeout(r, 30000)),
  ]);

  return NextResponse.json({
    sessionId,
    qrCode,
    ready,
  });
}

// Get session status
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");

  if (!sessionId || !sessions.has(sessionId)) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  return NextResponse.json({
    sessionId,
    exists: true,
  });
}

// Export for other routes to access
export { sessions };
