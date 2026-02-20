import { NextResponse } from "next/server";
import { sessionManager } from "@/lib/analyzer/session-manager";

/**
 * GET /api/analyzer/chats?sessionId=xxx&excludeGroups=true&daysBack=90&chatId=yyy
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId");
  const excludeGroups = searchParams.get("excludeGroups") !== "false";
  const daysBack = parseInt(searchParams.get("daysBack") || "90", 10);
  const chatId = searchParams.get("chatId");
  const limit = parseInt(searchParams.get("limit") || "100", 10);

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  const session = sessionManager.get(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  if (chatId) {
    const messages = sessionManager.getChatMessages(sessionId, chatId);
    const excluded = sessionManager.getExcludedMessages(sessionId);
    return NextResponse.json({
      chatId,
      messageCount: messages.length,
      messages: messages.map((m) => ({
        id: m.id,
        from: m.fromMe ? "BUSINESS" : "CUSTOMER",
        body: m.body,
        timestamp: m.timestamp,
        date: new Date(m.timestamp * 1000).toISOString(),
        excluded: excluded.has(m.id),
      })),
    });
  }

  const chats = sessionManager.getChats(sessionId, { excludeGroups, daysBack });
  const syncStats = sessionManager.getSyncStats(sessionId);
  const excludedChats = sessionManager.getExcludedChats(sessionId);

  // Limit to top N chats by message count
  const limited = chats.slice(0, limit);

  return NextResponse.json({
    totalChats: limited.length,
    totalMessages: syncStats?.messages.length || 0,
    syncDone: syncStats?.syncDone || false,
    syncProgress: syncStats?.syncProgress || 0,
    chats: limited.map((c) => ({
      id: c.id,
      name: c.name,
      isGroup: c.isGroup,
      messageCount: c.messageCount,
      excluded: excludedChats.has(c.id),
    })),
  });
}

/**
 * POST /api/analyzer/chats — mark chats or messages as excluded
 * Body: { sessionId, action: "exclude_chat"|"include_chat"|"exclude_message"|"include_message", chatId?, messageId? }
 */
export async function POST(request: Request) {
  const { sessionId, action, chatId, messageId, messageIds } = await request.json();

  if (!sessionId) {
    return NextResponse.json({ error: "sessionId required" }, { status: 400 });
  }

  const session = sessionManager.get(sessionId);
  if (!session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  switch (action) {
    case "exclude_chat":
      sessionManager.excludeChat(sessionId, chatId);
      break;
    case "include_chat":
      sessionManager.includeChat(sessionId, chatId);
      break;
    case "exclude_messages":
      // Bulk exclude
      for (const id of (messageIds || [messageId])) {
        sessionManager.excludeMessage(sessionId, id);
      }
      break;
    case "include_messages":
      for (const id of (messageIds || [messageId])) {
        sessionManager.includeMessage(sessionId, id);
      }
      break;
    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
