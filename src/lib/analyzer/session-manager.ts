import { WhatsAppConnector, type ConnectionState, type WAMessage, type WAChat, loadUserSessionMap, saveUserSessionMap } from "./whatsapp";
import {
  analyzeConversations,
  analyzeConversationsComparison,
  type AnalysisResult,
  type AnalysisRunStats,
  type ComparisonResult,
} from "./extractor";

export interface AnalysisSessionState {
  id: string;
  connector: WhatsAppConnector;
  connection: ConnectionState;
  progress: ProgressState;
  result: AnalysisResult | null;
  stats: AnalysisRunStats | null;
  comparison: ComparisonResult[] | null;
  error: string | null;
  excludedChats: Set<string>;
  excludedMessages: Set<string>;
  createdAt: number;
}

export interface ProgressState {
  phase: "idle" | "connecting" | "syncing" | "fetching" | "analyzing" | "done" | "error";
  total?: number;
  current?: number;
  chatName?: string;
  messagesFound?: number;
  totalMessages?: number;
  totalChats?: number;
  syncProgress?: number;
  currentModel?: string;
  modelsTotal?: number;
  modelsDone?: number;
  mode?: "single" | "compare";
}

class SessionManager {
  private sessions = new Map<string, AnalysisSessionState>();

  /**
   * Get or create a session for a user. Reuses existing connected session.
   */
  async getOrCreate(userId: string = "default"): Promise<string> {
    const map = await loadUserSessionMap();
    const existingId = map[userId];

    // Check if we have a live session in memory
    if (existingId) {
      const existing = this.sessions.get(existingId);
      if (existing && (existing.connection.status === "ready" || existing.connection.status === "syncing" || existing.connection.status === "qr" || existing.connection.status === "connecting")) {
        return existingId;
      }
      // Session not in memory — check if auth dir exists on disk and re-init
      const fs = await import("fs/promises");
      const path = await import("path");
      const authDir = path.join(process.cwd(), ".wa-sessions", existingId);
      try {
        await fs.access(authDir);
        // Auth exists on disk, re-initialize
        await this.initSession(existingId);
        return existingId;
      } catch {
        // Auth dir gone, fall through to create new
      }
    }

    // Create new and map to user
    const id = await this.create();
    map[userId] = id;
    await saveUserSessionMap(map);
    return id;
  }

  /**
   * Restore a specific session by ID (e.g. from client localStorage).
   * Returns true if restored, false if not found.
   */
  async restore(sessionId: string): Promise<boolean> {
    if (this.sessions.has(sessionId)) return true;

    const fs = await import("fs/promises");
    const path = await import("path");
    const authDir = path.join(process.cwd(), ".wa-sessions", sessionId);
    try {
      await fs.access(authDir);
      await this.initSession(sessionId);
      return true;
    } catch {
      return false;
    }
  }

  private async initSession(id: string): Promise<void> {
    const connector = new WhatsAppConnector(id);
    const session: AnalysisSessionState = {
      id,
      connector,
      connection: { status: "connecting" },
      progress: { phase: "connecting" },
      result: null,
      stats: null,
      comparison: null,
      error: null,
      excludedChats: new Set(),
      excludedMessages: new Set(),
      createdAt: Date.now(),
    };

    this.setupListeners(session, connector);
    this.sessions.set(id, session);
    await connector.initialize();
  }

  private setupListeners(session: AnalysisSessionState, connector: WhatsAppConnector) {
    connector.on("qr", (qr: string) => {
      session.connection = { status: "qr", qrCode: qr };
    });

    connector.on("connected", () => {
      session.connection = { status: "syncing" };
      session.progress = { phase: "syncing", syncProgress: 0 };
    });

    connector.on("ready", () => {
      session.connection = { status: "ready" };
      const data = connector.getCollectedData();
      session.progress = {
        phase: "idle",
        totalMessages: data.messages.length,
        totalChats: data.chats.length,
        syncProgress: 100,
      };
    });

    connector.on("logged_out", () => {
      session.connection = { status: "closed", error: "Logged out" };
    });

    connector.on("progress", (p: Partial<ProgressState>) => {
      session.progress = { ...session.progress, ...p };
    });
  }

  /**
   * Rescan messages for a session (re-sync without QR)
   */
  rescan(id: string): boolean {
    const session = this.sessions.get(id);
    if (!session) return false;
    session.result = null;
    session.stats = null;
    session.comparison = null;
    session.error = null;
    session.excludedChats.clear();
    session.excludedMessages.clear();
    session.connector.rescan();
    return true;
  }

  async create(): Promise<string> {
    const id = `as_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    await this.initSession(id);
    return id;
  }

  get(id: string): AnalysisSessionState | undefined {
    return this.sessions.get(id);
  }

  /**
   * Get chat list with message counts
   */
  getChats(id: string, options: { excludeGroups?: boolean; daysBack?: number } = {}): WAChat[] {
    const session = this.sessions.get(id);
    if (!session) return [];
    const { chats } = session.connector.getMessages(options);
    return chats;
  }

  /**
   * Get messages for a specific chat
   */
  getChatMessages(id: string, chatId: string): WAMessage[] {
    const session = this.sessions.get(id);
    if (!session) return [];
    return session.connector.getChatMessages(chatId);
  }

  /**
   * Get all collected data stats
   */
  getSyncStats(id: string) {
    const session = this.sessions.get(id);
    if (!session) return null;
    return session.connector.getCollectedData();
  }

  /**
   * Single-model analysis
   */
  async analyze(
    id: string,
    options: { daysBack?: number; model?: string } = {}
  ): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error("Session not found");
    if (session.connection.status !== "ready") {
      throw new Error("WhatsApp not connected or still syncing");
    }

    const { daysBack = 90, model = "google/gemini-2.0-flash-001" } = options;

    try {
      // Get messages filtered by user exclusions
      const { chats, messages } = this.getFilteredMessages(id, { daysBack });

      session.progress = {
        phase: "analyzing",
        totalMessages: messages.length,
        totalChats: chats.length,
        currentModel: model,
        mode: "single",
      };

      if (messages.length === 0) {
        session.result = { qaPairs: [], processes: [], businessProfile: {} };
        session.stats = { model, totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, totalLatencyMs: 0, batchCount: 0 };
        session.progress = { phase: "done", totalMessages: 0, totalChats: chats.length, mode: "single" };
        return;
      }

      const { result, stats } = await analyzeConversations(
        messages,
        model,
        (batch, total) => {
          session.progress = {
            ...session.progress,
            phase: "analyzing",
            current: batch,
            total,
          };
        }
      );

      session.result = result;
      session.stats = stats;
      session.progress = {
        phase: "done",
        totalMessages: messages.length,
        totalChats: chats.length,
        mode: "single",
      };
    } catch (err) {
      session.error = err instanceof Error ? err.message : String(err);
      session.progress = { phase: "error" };
      throw err;
    }
  }

  /**
   * Multi-model comparison
   */
  async analyzeCompare(
    id: string,
    options: { daysBack?: number; models?: string[] } = {}
  ): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error("Session not found");
    if (session.connection.status !== "ready") {
      throw new Error("WhatsApp not connected or still syncing");
    }

    const {
      daysBack = 90,
      models = ["google/gemini-2.0-flash-001", "anthropic/claude-3.5-haiku", "openai/gpt-4o-mini"],
    } = options;

    try {
      const { chats, messages } = this.getFilteredMessages(id, { daysBack });

      session.progress = {
        phase: "analyzing",
        totalMessages: messages.length,
        totalChats: chats.length,
        modelsTotal: models.length,
        modelsDone: 0,
        mode: "compare",
      };

      if (messages.length === 0) {
        session.comparison = models.map((m) => ({
          model: m,
          result: { qaPairs: [], processes: [], businessProfile: {} },
          stats: { model: m, totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, totalLatencyMs: 0, batchCount: 0 },
        }));
        session.progress = { phase: "done", totalMessages: 0, totalChats: chats.length, mode: "compare" };
        return;
      }

      const comparison = await analyzeConversationsComparison(
        messages,
        models,
        (model, batch, total) => {
          session.progress = { ...session.progress, currentModel: model, current: batch, total };
        }
      );

      session.comparison = comparison;
      const cheapest = [...comparison].sort((a, b) => a.stats.totalCost - b.stats.totalCost)[0];
      if (cheapest) {
        session.result = cheapest.result;
        session.stats = cheapest.stats;
      }

      session.progress = {
        phase: "done",
        totalMessages: messages.length,
        totalChats: chats.length,
        modelsTotal: models.length,
        modelsDone: models.length,
        mode: "compare",
      };
    } catch (err) {
      session.error = err instanceof Error ? err.message : String(err);
      session.progress = { phase: "error" };
      throw err;
    }
  }

  // ── Exclusion management ──

  excludeChat(id: string, chatId: string) {
    const session = this.sessions.get(id);
    if (session) session.excludedChats.add(chatId);
  }

  includeChat(id: string, chatId: string) {
    const session = this.sessions.get(id);
    if (session) session.excludedChats.delete(chatId);
  }

  excludeMessage(id: string, messageId: string) {
    const session = this.sessions.get(id);
    if (session) session.excludedMessages.add(messageId);
  }

  includeMessage(id: string, messageId: string) {
    const session = this.sessions.get(id);
    if (session) session.excludedMessages.delete(messageId);
  }

  getExcludedChats(id: string): Set<string> {
    return this.sessions.get(id)?.excludedChats || new Set();
  }

  getExcludedMessages(id: string): Set<string> {
    return this.sessions.get(id)?.excludedMessages || new Set();
  }

  /**
   * Get messages filtered by exclusions
   */
  getFilteredMessages(id: string, options: { daysBack?: number } = {}) {
    const session = this.sessions.get(id);
    if (!session) return { chats: [], messages: [] };

    const { chats, messages } = session.connector.getMessages({
      ...options,
      excludeGroups: true,
    });

    const filteredMessages = messages.filter(
      (m) => !session.excludedChats.has(m.chatId) && !session.excludedMessages.has(m.id)
    );

    const filteredChats = chats.filter((c) => !session.excludedChats.has(c.id));

    return { chats: filteredChats, messages: filteredMessages };
  }

  async destroy(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (session) {
      await session.connector.destroy();
      this.sessions.delete(id);
    }
  }

  list(): { id: string; status: string; createdAt: number }[] {
    return Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      status: s.connection.status,
      createdAt: s.createdAt,
    }));
  }
}

export const sessionManager = new SessionManager();
