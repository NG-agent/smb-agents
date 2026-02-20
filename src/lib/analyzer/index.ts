export { WhatsAppConnector } from "./whatsapp";
export type { WAMessage, WAChat, ConnectionState } from "./whatsapp";
export { analyzeConversations } from "./extractor";
export type {
  AnalysisResult,
  ExtractedQAItem,
  ExtractedProcessItem,
} from "./extractor";
export { sessionManager } from "./session-manager";
export type { AnalysisSessionState, ProgressState } from "./session-manager";
