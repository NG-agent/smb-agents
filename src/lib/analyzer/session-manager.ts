import { WhatsAppConnector, type ConnectionState, type WAChat, type WAMessage } from "./whatsapp";
import { analyzeConversations, type AnalysisResult } from "./extractor";

export interface AnalysisSessionState {
  id: string;
  connector: WhatsAppConnector;
  connection: ConnectionState;
  progress: ProgressState;
  result: AnalysisResult | null;
  error: string | null;
  createdAt: number;
}

export interface ProgressState {
  phase: "idle" | "connecting" | "fetching" | "analyzing" | "done" | "error";
  total?: number;
  current?: number;
  chatName?: string;
  messagesFound?: number;
  totalMessages?: number;
  totalChats?: number;
}

class SessionManager {
  private sessions = new Map<string, AnalysisSessionState>();

  /**
   * Create a new WhatsApp analysis session
   */
  async create(): Promise<string> {
    const id = `as_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const connector = new WhatsAppConnector(id);
    const session: AnalysisSessionState = {
      id,
      connector,
      connection: { status: "connecting" },
      progress: { phase: "connecting" },
      result: null,
      error: null,
      createdAt: Date.now(),
    };

    // Wire up events
    connector.on("qr", (qr: string) => {
      session.connection = { status: "qr", qrCode: qr };
    });

    connector.on("ready", () => {
      session.connection = { status: "ready" };
      session.progress = { phase: "idle" };
    });

    connector.on("logged_out", () => {
      session.connection = { status: "closed", error: "Logged out" };
    });

    connector.on("progress", (p: Partial<ProgressState>) => {
      session.progress = { ...session.progress, ...p };
    });

    this.sessions.set(id, session);

    // Start connection
    await connector.initialize();

    return id;
  }

  /**
   * Get session state
   */
  get(id: string): AnalysisSessionState | undefined {
    return this.sessions.get(id);
  }

  /**
   * Start the full analysis pipeline
   */
  async analyze(
    id: string,
    options: { daysBack?: number; model?: string } = {}
  ): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error("Session not found");
    if (session.connection.status !== "ready") {
      throw new Error("WhatsApp not connected");
    }

    const { daysBack = 90, model = "gpt-4o" } = options;

    try {
      // Phase 1: Fetch messages
      session.progress = { phase: "fetching", current: 0, total: 0 };
      const { chats, messages } = await session.connector.fetchAllMessages(
        daysBack
      );

      session.progress = {
        phase: "analyzing",
        totalMessages: messages.length,
        totalChats: chats.length,
      };

      if (messages.length === 0) {
        session.progress = { phase: "done", totalMessages: 0, totalChats: 0 };
        session.result = {
          qaPairs: [],
          processes: [],
          businessProfile: {},
        };
        return;
      }

      // Phase 2: AI Analysis
      const result = await analyzeConversations(messages, model);

      // Phase 3: Done
      session.result = result;
      session.progress = {
        phase: "done",
        totalMessages: messages.length,
        totalChats: chats.length,
      };
    } catch (err) {
      session.error = err instanceof Error ? err.message : String(err);
      session.progress = { phase: "error" };
      throw err;
    }
  }

  /**
   * Destroy a session and clean up
   */
  async destroy(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (session) {
      await session.connector.destroy();
      this.sessions.delete(id);
    }
  }

  /**
   * List active sessions
   */
  list(): { id: string; status: string; createdAt: number }[] {
    return Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      status: s.connection.status,
      createdAt: s.createdAt,
    }));
  }
}

// Singleton
export const sessionManager = new SessionManager();
