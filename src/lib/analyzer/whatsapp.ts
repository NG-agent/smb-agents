import { Client, LocalAuth, type Chat, type Message } from "whatsapp-web.js";
import { EventEmitter } from "events";

export interface WAMessage {
  id: string;
  chatId: string;
  chatName: string;
  from: string;
  fromMe: boolean;
  body: string;
  timestamp: number;
  type: string;
}

export interface WAChat {
  id: string;
  name: string;
  isGroup: boolean;
  messageCount: number;
}

export class WhatsAppConnector extends EventEmitter {
  private client: Client;
  private ready = false;

  constructor(sessionId: string) {
    super();
    this.client = new Client({
      authStrategy: new LocalAuth({ clientId: sessionId }),
      puppeteer: {
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox"],
      },
    });

    this.client.on("qr", (qr: string) => {
      this.emit("qr", qr);
    });

    this.client.on("ready", () => {
      this.ready = true;
      this.emit("ready");
    });

    this.client.on("auth_failure", (msg: string) => {
      this.emit("auth_failure", msg);
    });

    this.client.on("disconnected", (reason: string) => {
      this.ready = false;
      this.emit("disconnected", reason);
    });
  }

  async initialize(): Promise<void> {
    await this.client.initialize();
  }

  async getChats(): Promise<WAChat[]> {
    if (!this.ready) throw new Error("Client not ready");
    const chats = await this.client.getChats();
    return chats.map((chat: Chat) => ({
      id: chat.id._serialized,
      name: chat.name,
      isGroup: chat.isGroup,
      messageCount: chat.unreadCount ?? 0,
    }));
  }

  async fetchMessages(
    chatId: string,
    limit = 500
  ): Promise<WAMessage[]> {
    if (!this.ready) throw new Error("Client not ready");
    const chat = await this.client.getChatById(chatId);
    const messages = await chat.fetchMessages({ limit });

    return messages
      .filter((m: Message) => m.body && m.type === "chat")
      .map((m: Message) => ({
        id: m.id._serialized,
        chatId,
        chatName: chat.name,
        from: m.from,
        fromMe: m.fromMe,
        body: m.body,
        timestamp: m.timestamp,
        type: m.type,
      }));
  }

  async fetchAllMessages(
    daysBack = 90,
    messagesPerChat = 500
  ): Promise<{ chats: WAChat[]; messages: WAMessage[] }> {
    const chats = await this.getChats();
    const allMessages: WAMessage[] = [];
    const cutoff = Date.now() / 1000 - daysBack * 86400;

    for (const chat of chats) {
      if (chat.isGroup) continue; // skip groups, focus on 1-on-1 customer chats
      try {
        const msgs = await this.fetchMessages(chat.id, messagesPerChat);
        const recent = msgs.filter((m) => m.timestamp >= cutoff);
        allMessages.push(...recent);
        chat.messageCount = recent.length;
      } catch {
        // skip chats that fail to load
      }
    }

    return {
      chats: chats.filter((c) => !c.isGroup && c.messageCount > 0),
      messages: allMessages,
    };
  }

  async destroy(): Promise<void> {
    await this.client.destroy();
  }
}
