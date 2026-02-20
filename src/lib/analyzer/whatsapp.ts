import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchMessageHistory,
  type WASocket,
  type WAMessage as BaileysMessage,
  type proto,
} from "@whiskeysockets/baileys";
import { EventEmitter } from "events";
import pino from "pino";
import path from "path";
import fs from "fs/promises";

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

export interface ConnectionState {
  status: "connecting" | "qr" | "ready" | "closed" | "error";
  qrCode?: string;
  error?: string;
}

const AUTH_DIR = path.join(process.cwd(), ".wa-sessions");

export class WhatsAppConnector extends EventEmitter {
  private socket: WASocket | null = null;
  private sessionId: string;
  private state: ConnectionState = { status: "connecting" };

  constructor(sessionId: string) {
    super();
    this.sessionId = sessionId;
  }

  getState(): ConnectionState {
    return this.state;
  }

  async initialize(): Promise<void> {
    const authDir = path.join(AUTH_DIR, this.sessionId);
    await fs.mkdir(authDir, { recursive: true });

    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    const logger = pino({ level: "silent" });

    this.socket = makeWASocket({
      auth: state,
      logger,
      printQRInTerminal: false,
      browser: ["SMB Agents", "Chrome", "1.0.0"],
    });

    this.socket.ev.on("creds.update", saveCreds);

    this.socket.ev.on("connection.update", (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        this.state = { status: "qr", qrCode: qr };
        this.emit("qr", qr);
      }

      if (connection === "open") {
        this.state = { status: "ready" };
        this.emit("ready");
      }

      if (connection === "close") {
        const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
        if (statusCode === DisconnectReason.loggedOut) {
          this.state = { status: "closed", error: "Logged out" };
          this.emit("logged_out");
        } else {
          // Reconnect on other disconnects
          this.state = { status: "connecting" };
          this.initialize();
        }
      }
    });
  }

  /**
   * Get all chats (contacts/groups)
   */
  async getChats(): Promise<WAChat[]> {
    if (!this.socket || this.state.status !== "ready") {
      throw new Error("Not connected");
    }

    const store = this.socket.store;
    // Baileys doesn't have a built-in store by default,
    // we use the contacts + messages approach
    const chats: WAChat[] = [];

    // Get all conversations from the socket
    const conversations = await this.socket.groupFetchAllParticipating();
    const groupIds = new Set(Object.keys(conversations));

    // Get contacts
    const contacts = this.socket.store?.contacts || {};

    for (const [jid, contact] of Object.entries(contacts)) {
      if (jid === "status@broadcast") continue;
      chats.push({
        id: jid,
        name: contact.name || contact.notify || jid.split("@")[0],
        isGroup: groupIds.has(jid),
        messageCount: 0,
      });
    }

    return chats;
  }

  /**
   * Fetch message history for a specific chat
   */
  async fetchMessages(chatId: string, limit = 500): Promise<WAMessage[]> {
    if (!this.socket || this.state.status !== "ready") {
      throw new Error("Not connected");
    }

    const messages: WAMessage[] = [];
    let cursor: { before: proto.IMessageKey } | undefined;
    let fetched = 0;

    while (fetched < limit) {
      const batch = await this.socket.fetchMessageHistory(
        50, // fetch 50 at a time
        cursor
          ? { before: cursor.before }
          : { oldestMsgKey: { remoteJid: chatId } },
        chatId
      );

      if (!batch || batch.length === 0) break;

      for (const msg of batch) {
        const parsed = this.parseMessage(msg, chatId);
        if (parsed) {
          messages.push(parsed);
          fetched++;
        }
      }

      // Set cursor for next batch
      const lastMsg = batch[batch.length - 1];
      if (lastMsg?.key) {
        cursor = { before: lastMsg.key };
      } else {
        break;
      }

      if (batch.length < 50) break; // no more messages
    }

    return messages.sort((a, b) => a.timestamp - b.timestamp);
  }

  /**
   * Fetch messages from all 1-on-1 chats (skip groups)
   */
  async fetchAllMessages(
    daysBack = 90,
    messagesPerChat = 500
  ): Promise<{ chats: WAChat[]; messages: WAMessage[] }> {
    const chats = await this.getChats();
    const allMessages: WAMessage[] = [];
    const cutoff = Math.floor(Date.now() / 1000) - daysBack * 86400;

    const directChats = chats.filter((c) => !c.isGroup);

    this.emit("progress", {
      phase: "fetching",
      total: directChats.length,
      current: 0,
    });

    for (let i = 0; i < directChats.length; i++) {
      const chat = directChats[i];
      try {
        const msgs = await this.fetchMessages(chat.id, messagesPerChat);
        const recent = msgs.filter((m) => m.timestamp >= cutoff);
        allMessages.push(...recent);
        chat.messageCount = recent.length;

        this.emit("progress", {
          phase: "fetching",
          total: directChats.length,
          current: i + 1,
          chatName: chat.name,
          messagesFound: recent.length,
        });
      } catch {
        // skip chats that fail
      }
    }

    return {
      chats: directChats.filter((c) => c.messageCount > 0),
      messages: allMessages,
    };
  }

  private parseMessage(
    msg: BaileysMessage,
    chatId: string
  ): WAMessage | null {
    const content = msg.message;
    if (!content) return null;

    // Extract text from various message types
    let body = "";
    if (content.conversation) {
      body = content.conversation;
    } else if (content.extendedTextMessage?.text) {
      body = content.extendedTextMessage.text;
    } else if (content.imageMessage?.caption) {
      body = `[Image] ${content.imageMessage.caption}`;
    } else if (content.videoMessage?.caption) {
      body = `[Video] ${content.videoMessage.caption}`;
    } else if (content.documentMessage?.title) {
      body = `[Document] ${content.documentMessage.title}`;
    } else {
      return null; // skip non-text messages
    }

    if (!body.trim()) return null;

    const chatName =
      msg.pushName || chatId.split("@")[0];

    return {
      id: msg.key.id || "",
      chatId,
      chatName,
      from: msg.key.remoteJid || chatId,
      fromMe: msg.key.fromMe || false,
      body,
      timestamp: msg.messageTimestamp as number || 0,
      type: "chat",
    };
  }

  async destroy(): Promise<void> {
    if (this.socket) {
      this.socket.end(undefined);
      this.socket = null;
    }
  }

  /**
   * Delete stored session
   */
  async clearSession(): Promise<void> {
    const authDir = path.join(AUTH_DIR, this.sessionId);
    await fs.rm(authDir, { recursive: true, force: true });
  }
}
