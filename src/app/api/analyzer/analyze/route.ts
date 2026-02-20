import { NextResponse } from "next/server";
import { analyzeConversations } from "@/lib/analyzer";
import type { WhatsAppConnector } from "@/lib/analyzer";

// TODO: Share session store properly (Redis in production)
// For now, this is a placeholder — real implementation needs shared state
export async function POST(request: Request) {
  const { sessionId, daysBack = 90 } = await request.json();

  if (!sessionId) {
    return NextResponse.json(
      { error: "sessionId required" },
      { status: 400 }
    );
  }

  // In production: look up the WA connector from shared store
  // For now, return mock flow description
  try {
    // Step 1: Fetch messages from WhatsApp
    // const connector = sessions.get(sessionId);
    // const { chats, messages } = await connector.fetchAllMessages(daysBack);

    // Step 2: Run AI analysis
    // const result = await analyzeConversations(messages);

    // Step 3: Store results in DB
    // await prisma.analysisSession.update(...)

    return NextResponse.json({
      status: "analyzing",
      message:
        "Analysis started. Poll /api/analyzer/status for progress.",
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Analysis failed", details: String(error) },
      { status: 500 }
    );
  }
}
