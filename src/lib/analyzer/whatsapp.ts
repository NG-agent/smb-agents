import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  type WASocket,
  type WAMessage as BaileysMessage,
  type Chat,
  type Contact,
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
  mediaType?: "image" | "audio" | "video" | "document";
  mediaBase64?: string;
  mediaMimeType?: string;
}

export interface WAChat {
  id: string;
  name: string;
  isGroup: boolean;
  messageCount: number;
}

export interface ConnectionState {
  status: "connecting" | "qr" | "ready" | "syncing" | "closed" | "error";
  qrCode?: string;
  error?: string;
}

const AUTH_DIR = path.join(process.cwd(), ".wa-sessions");
const USER_SESSION_MAP_FILE = path.join(AUTH_DIR, "user-sessions.json");

/** Map userId → sessionId for persistence */
async function loadUserSessionMap(): Promise<Record<string, string>> {
  try {
    const data = await fs.readFile(USER_SESSION_MAP_FILE, "utf-8");
    return JSON.parse(data);
  } catch { return {}; }
}

async function saveUserSessionMap(map: Record<string, string>): Promise<void> {
  await fs.mkdir(AUTH_DIR, { recursive: true });
  await fs.writeFile(USER_SESSION_MAP_FILE, JSON.stringify(map, null, 2));
}

export class WhatsAppConnector extends EventEmitter {
  private socket: WASocket | null = null;
  private sessionId: string;
  private state: ConnectionState = { status: "connecting" };

  // Collected data from history sync events
  private chats = new Map<string, WAChat>();
  private contacts = new Map<string, Contact>();
  private messages: WAMessage[] = [];
  private rawMessages = new Map<string, BaileysMessage>(); // id → raw for media download
  private syncProgress = 0;
  private syncDone = false;

  constructor(sessionId: string) {
    super();
    this.sessionId = sessionId;
  }

  getState(): ConnectionState {
    return this.state;
  }

  getCollectedData() {
    return {
      chats: Array.from(this.chats.values()),
      messages: [...this.messages],
      syncProgress: this.syncProgress,
      syncDone: this.syncDone,
    };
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
      syncFullHistory: true,
    });

    this.socket.ev.on("creds.update", saveCreds);

    // ── Connection events ──
    this.socket.ev.on("connection.update", (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        this.state = { status: "qr", qrCode: qr };
        this.emit("qr", qr);
      }

      if (connection === "open") {
        this.state = { status: "syncing" };
        this.emit("connected");
        // Start a timer — if no history arrives in 60s, consider sync done
        setTimeout(() => {
          if (!this.syncDone) {
            this.syncDone = true;
            this.state = { status: "ready" };
            this.emit("ready");
          }
        }, 60000);
      }

      if (connection === "close") {
        const statusCode = (lastDisconnect?.error as any)?.output?.statusCode;
        if (statusCode === DisconnectReason.loggedOut) {
          this.state = { status: "closed", error: "Logged out" };
          this.emit("logged_out");
        } else {
          this.state = { status: "connecting" };
          this.initialize();
        }
      }
    });

    // ── History sync — this is how Baileys delivers messages ──
    this.socket.ev.on("messaging-history.set", (data) => {
      const { chats, contacts, messages, progress } = data;

      // Store chats
      if (chats) {
        for (const chat of chats) {
          const jid = chat.id ?? "";
          if (!jid) continue;
          const isGroup = jid.endsWith("@g.us");
          this.chats.set(jid, {
            id: jid,
            name: chat.name || chat.id?.split("@")[0] || "Unknown",
            isGroup,
            messageCount: 0,
          });
        }
      }

      // Store contacts
      if (contacts) {
        for (const contact of contacts) {
          if (contact.id) {
            this.contacts.set(contact.id, contact);
          }
        }
      }

      // Parse and store messages
      if (messages) {
        for (const msg of messages) {
          const parsed = this.parseMessage(msg);
          if (parsed) {
            this.messages.push(parsed);
            // Update chat message count
            const chat = this.chats.get(parsed.chatId);
            if (chat) {
              chat.messageCount++;
            }
          }
        }
      }

      // Track sync progress
      if (progress !== undefined && progress !== null) {
        this.syncProgress = progress;
      }

      this.emit("progress", {
        phase: "syncing",
        totalMessages: this.messages.length,
        totalChats: this.chats.size,
        syncProgress: this.syncProgress,
      });

      // Check if sync is complete
      if (progress === 100 || data.isLatest) {
        this.syncDone = true;
        this.state = { status: "ready" };
        // Resolve chat names from contacts
        this.resolveNames();
        this.emit("ready");
      }
    });

    // ── Real-time messages (after initial sync) ──
    this.socket.ev.on("messages.upsert", (data) => {
      if (!this.syncDone) return; // skip during initial sync
      for (const msg of data.messages) {
        const parsed = this.parseMessage(msg);
        if (parsed) {
          this.messages.push(parsed);
          const chat = this.chats.get(parsed.chatId);
          if (chat) chat.messageCount++;
        }
      }
    });

    // ── Contact updates ──
    this.socket.ev.on("contacts.upsert", (contacts) => {
      for (const contact of contacts) {
        if (contact.id) {
          this.contacts.set(contact.id, contact);
        }
      }
    });

    // ── Chat updates ──
    this.socket.ev.on("chats.upsert", (chats) => {
      for (const chat of chats) {
        const jid = chat.id ?? "";
        if (!jid) continue;
        const existing = this.chats.get(jid);
        if (existing) {
          existing.name = chat.name || existing.name;
        } else {
          this.chats.set(jid, {
            id: jid,
            name: chat.name || jid.split("@")[0],
            isGroup: jid.endsWith("@g.us"),
            messageCount: 0,
          });
        }
      }
    });
  }

  /**
   * Resolve chat names from contacts
   */
  private resolveNames() {
    for (const [jid, chat] of this.chats) {
      const contact = this.contacts.get(jid);
      if (contact) {
        chat.name =
          contact.name || (contact as any).notify || chat.name;
      }
    }
    // Also update message chatNames
    for (const msg of this.messages) {
      const chat = this.chats.get(msg.chatId);
      if (chat) {
        msg.chatName = chat.name;
      }
    }
  }

  /**
   * Get messages filtered by criteria
   */
  getMessages(options: {
    daysBack?: number;
    excludeGroups?: boolean;
  } = {}): { chats: WAChat[]; messages: WAMessage[] } {
    const { daysBack = 90, excludeGroups = true } = options;
    const cutoff = Math.floor(Date.now() / 1000) - daysBack * 86400;

    let filtered = this.messages.filter((m) => m.timestamp >= cutoff);

    if (excludeGroups) {
      const groupIds = new Set(
        Array.from(this.chats.values())
          .filter((c) => c.isGroup)
          .map((c) => c.id)
      );
      filtered = filtered.filter((m) => !groupIds.has(m.chatId));
    }

    // Recalculate chat message counts
    const chatCounts = new Map<string, number>();
    for (const msg of filtered) {
      chatCounts.set(msg.chatId, (chatCounts.get(msg.chatId) || 0) + 1);
    }

    const chats = Array.from(this.chats.values())
      .filter((c) => chatCounts.has(c.id))
      .map((c) => ({ ...c, messageCount: chatCounts.get(c.id) || 0 }))
      .sort((a, b) => b.messageCount - a.messageCount);

    return { chats, messages: filtered };
  }

  /**
   * Get messages for a specific chat
   */
  getChatMessages(chatId: string): WAMessage[] {
    return this.messages
      .filter((m) => m.chatId === chatId)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  private parseMessage(msg: BaileysMessage): WAMessage | null {
    const content = msg.message;
    if (!content) return null;

    let body = "";
    let mediaType: WAMessage["mediaType"] = undefined;
    let mediaMimeType: string | undefined;

    if (content.conversation) {
      body = content.conversation;
    } else if (content.extendedTextMessage?.text) {
      body = content.extendedTextMessage.text;
    } else if (content.imageMessage) {
      mediaType = "image";
      mediaMimeType = content.imageMessage.mimetype || "image/jpeg";
      body = content.imageMessage.caption || "[Image]";
    } else if (content.videoMessage) {
      mediaType = "video";
      mediaMimeType = content.videoMessage.mimetype || "video/mp4";
      body = content.videoMessage.caption || "[Video]";
    } else if (content.audioMessage) {
      mediaType = "audio";
      mediaMimeType = content.audioMessage.mimetype || "audio/ogg";
      body = "[Audio message]";
    } else if (content.documentMessage) {
      body = `[Document] ${content.documentMessage.title || content.documentMessage.fileName || ""}`;
    } else if (content.stickerMessage) {
      body = "[Sticker]";
      mediaType = "image";
      mediaMimeType = "image/webp";
    } else {
      return null;
    }

    if (!body.trim() && !mediaType) return null;

    const chatId = msg.key.remoteJid || "";
    if (!chatId || chatId === "status@broadcast") return null;

    const id = msg.key.id || "";

    // Store raw message for later media download
    if (mediaType) {
      this.rawMessages.set(id, msg);
    }

    return {
      id,
      chatId,
      chatName: msg.pushName || chatId.split("@")[0],
      from: msg.key.remoteJid || chatId,
      fromMe: msg.key.fromMe || false,
      body,
      timestamp: (msg.messageTimestamp as number) || 0,
      type: "chat",
      mediaType,
      mediaMimeType,
    };
  }

  /**
   * Download media for a message, returns base64 string
   */
  async downloadMedia(messageId: string): Promise<string | null> {
    const raw = this.rawMessages.get(messageId);
    if (!raw || !raw.message) return null;

    try {
      const buffer = await downloadMediaMessage(raw, "buffer", {});
      return Buffer.from(buffer as Buffer).toString("base64");
    } catch (err) {
      console.error(`Failed to download media for ${messageId}:`, err);
      return null;
    }
  }

  /**
   * Download media for multiple messages in batch
   */
  async downloadMediaBatch(
    messageIds: string[],
    onProgress?: (done: number, total: number) => void
  ): Promise<Map<string, string>> {
    const results = new Map<string, string>();
    for (let i = 0; i < messageIds.length; i++) {
      onProgress?.(i + 1, messageIds.length);
      const base64 = await this.downloadMedia(messageIds[i]);
      if (base64) {
        results.set(messageIds[i], base64);
      }
    }
    return results;
  }

  /**
   * Rescan: clear collected messages and re-sync history
   */
  rescan(): void {
    this.messages = [];
    this.chats.clear();
    this.contacts.clear();
    this.rawMessages.clear();
    this.syncProgress = 0;
    this.syncDone = false;
    this.state = { status: "syncing" };
    this.emit("progress", { phase: "syncing", totalMessages: 0, totalChats: 0, syncProgress: 0 });
    // Request history re-sync if socket is connected
    if (this.socket) {
      // Re-initialize to trigger fresh history sync
      this.socket.end(undefined);
      this.socket = null;
      this.initialize();
    }
  }

  isConnected(): boolean {
    return this.state.status === "ready";
  }

  async destroy(): Promise<void> {
    if (this.socket) {
      this.socket.end(undefined);
      this.socket = null;
    }
  }

  async clearSession(): Promise<void> {
    const authDir = path.join(AUTH_DIR, this.sessionId);
    await fs.rm(authDir, { recursive: true, force: true });
  }
}

export { loadUserSessionMap, saveUserSessionMap };
