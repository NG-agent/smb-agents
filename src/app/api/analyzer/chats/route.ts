import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * GET /api/analyzer/chats?sessionId=xxx&excludeGroups=true&daysBack=90
 * List all chats with message counts
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");
  const excludeGroups = searchParams.get("excludeGroups") !== "false";
  const daysBack = parseInt(searchParams.get("daysBack") || "90", 10);
  const chatId = searchParams.get("chatId"); // if provided, return messages for this chat

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  const session = sessionManager.get(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  // If chatId is provided, return messages for that chat
  if (chatId) {
    const messages = sessionManager.getChatMessages(sessionId, chatId);
    return NextResponse.json({
      chatId,
      messageCount: messages.length,
      messages: messages.map((m) => ({
        id: m.id,
        from: m.fromMe ? "BUSINESS" : "CUSTOMER",
        body: m.body,
        timestamp: m.timestamp,
        date: new Date(m.timestamp * 1000).toISOString(),
      })),
    });
  }

  // Otherwise return chat list
  const chats = sessionManager.getChats(sessionId, { excludeGroups, daysBack });
  const syncStats = sessionManager.getSyncStats(sessionId);

  return NextResponse.json({
    totalChats: chats.length,
    totalMessages: syncStats?.messages.length || 0,
    syncDone: syncStats?.syncDone || false,
    syncProgress: syncStats?.syncProgress || 0,
    chats: chats.map((c) => ({
      id: c.id,
      name: c.name,
      isGroup: c.isGroup,
      messageCount: c.messageCount,
    })),
  });
}
