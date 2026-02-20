"use client";

import { useState, useEffect, useCallback } from "react";

type Phase = "connect" | "syncing" | "browse" | "analyzing" | "review";

interface QAPair {
  question: string;
  answer: string;
  category: string;
  confidence: number;
  sourceExamples: string[];
  approved: boolean;
  editing: boolean;
}

interface BusinessProcess {
  name: string;
  description: string;
  steps: string[];
  triggerPhrases: string[];
  category: string;
  confidence: number;
  sourceExamples: string[];
  approved: boolean;
  editing: boolean;
}

interface Progress {
  phase: string;
  total?: number;
  current?: number;
  totalMessages?: number;
  totalChats?: number;
  syncProgress?: number;
  currentModel?: string;
  mode?: string;
}

interface ConnectionState {
  status: string;
  qrCode?: string;
  error?: string;
}

interface SyncInfo {
  totalMessages: number;
  totalChats: number;
  syncProgress: number;
  syncDone: boolean;
}

interface ChatItem {
  id: string;
  name: string;
  isGroup: boolean;
  messageCount: number;
  excluded: boolean;
}

interface ChatMessage {
  id: string;
  from: string;
  body: string;
  timestamp: number;
  date: string;
  excluded: boolean;
}

export default function AnalyzerPage() {
  const [phase, setPhase] = useState<Phase>("connect");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>({ status: "idle" });
  const [progress, setProgress] = useState<Progress>({ phase: "idle" });
  const [sync, setSync] = useState<SyncInfo>({ totalMessages: 0, totalChats: 0, syncProgress: 0, syncDone: false });
  const [qaPairs, setQaPairs] = useState<QAPair[]>([]);
  const [processes, setProcesses] = useState<BusinessProcess[]>([]);
  const [businessProfile, setBusinessProfile] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const [chats, setChats] = useState<ChatItem[]>([]);
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [showGroups, setShowGroups] = useState(false);
  const [chatSearch, setChatSearch] = useState("");

  const generateQrImage = useCallback(async (qrString: string) => {
    const QRCode = (await import("qrcode")).default;
    const url = await QRCode.toDataURL(qrString, { width: 256, margin: 2, color: { dark: "#000000", light: "#FFFFFF" } });
    setQrDataUrl(url);
  }, []);

  // Poll status
  useEffect(() => {
    if (!sessionId || phase === "review") return;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/analyzer/status?sessionId=${sessionId}`);
        const data = await res.json();
        setConnection(data.connection);
        setProgress(data.progress);
        setSync(data.sync);
        if (data.connection?.qrCode && data.connection.status === "qr") generateQrImage(data.connection.qrCode);
        if (data.connection?.status === "syncing" && phase === "connect") { setPhase("syncing"); setQrDataUrl(null); }
        if (data.connection?.status === "ready" && (phase === "connect" || phase === "syncing")) { setPhase("browse"); loadChats(); }
        if (data.hasResult && phase === "analyzing") {
          const r = await fetch(`/api/analyzer/results?sessionId=${sessionId}`);
          const results = await r.json();
          if (results.result) {
            setQaPairs(results.result.qaPairs.map((qa: any) => ({ ...qa, approved: qa.confidence >= 0.7, editing: false })));
            setProcesses(results.result.processes.map((p: any) => ({ ...p, approved: p.confidence >= 0.7, editing: false })));
            setBusinessProfile(results.result.businessProfile || {});
            setPhase("review");
          }
        }
        if (data.error) setError(data.error);
      } catch { /* ignore */ }
    }, 2000);
    return () => clearInterval(interval);
  }, [sessionId, phase, generateQrImage]);

  const loadChats = async () => {
    if (!sessionId) return;
    const res = await fetch(`/api/analyzer/chats?sessionId=${sessionId}&excludeGroups=${!showGroups}&limit=100`);
    const data = await res.json();
    setChats(data.chats || []);
  };

  useEffect(() => { if (phase === "browse" && sessionId) loadChats(); }, [showGroups, phase]);

  const loadChatMessages = async (chatId: string) => {
    if (!sessionId) return;
    setSelectedChat(chatId);
    const res = await fetch(`/api/analyzer/chats?sessionId=${sessionId}&chatId=${chatId}`);
    const data = await res.json();
    setChatMessages(data.messages || []);
  };

  const toggleChatExclusion = async (chatId: string, currentlyExcluded: boolean) => {
    if (!sessionId) return;
    await fetch("/api/analyzer/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        action: currentlyExcluded ? "include_chat" : "exclude_chat",
        chatId,
      }),
    });
    setChats((prev) => prev.map((c) => c.id === chatId ? { ...c, excluded: !c.excluded } : c));
    // If viewing this chat, update message view
    if (selectedChat === chatId) {
      setChatMessages((prev) => prev.map((m) => ({ ...m, excluded: !currentlyExcluded })));
    }
  };

  const toggleMessageExclusion = async (messageId: string, currentlyExcluded: boolean) => {
    if (!sessionId) return;
    await fetch("/api/analyzer/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        action: currentlyExcluded ? "include_messages" : "exclude_messages",
        messageIds: [messageId],
      }),
    });
    setChatMessages((prev) => prev.map((m) => m.id === messageId ? { ...m, excluded: !m.excluded } : m));
  };

  const excludeAllInChat = async () => {
    if (!sessionId || !selectedChat) return;
    const ids = chatMessages.filter((m) => !m.excluded).map((m) => m.id);
    if (ids.length === 0) return;
    await fetch("/api/analyzer/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, action: "exclude_messages", messageIds: ids }),
    });
    setChatMessages((prev) => prev.map((m) => ({ ...m, excluded: true })));
  };

  const includeAllInChat = async () => {
    if (!sessionId || !selectedChat) return;
    const ids = chatMessages.filter((m) => m.excluded).map((m) => m.id);
    if (ids.length === 0) return;
    await fetch("/api/analyzer/chats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, action: "include_messages", messageIds: ids }),
    });
    setChatMessages((prev) => prev.map((m) => ({ ...m, excluded: false })));
  };

  const connectWhatsApp = async () => {
    setError(null);
    try {
      const res = await fetch("/api/analyzer/connect", { method: "POST" });
      const data = await res.json();
      if (data.error) { setError(data.error); return; }
      setSessionId(data.sessionId);
      setConnection(data.connection);
      if (data.connection?.qrCode) generateQrImage(data.connection.qrCode);
      if (data.connection?.status === "ready") setPhase("browse");
      else if (data.connection?.status === "syncing") setPhase("syncing");
    } catch (err) { setError(String(err)); }
  };

  const startAnalysis = async () => {
    if (!sessionId) return;
    setPhase("analyzing");
    await fetch("/api/analyzer/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, daysBack: 90 }),
    });
  };

  const toggleQA = (idx: number) => setQaPairs((p) => p.map((qa, i) => i === idx ? { ...qa, approved: !qa.approved } : qa));
  const toggleProcess = (idx: number) => setProcesses((p) => p.map((pr, i) => i === idx ? { ...pr, approved: !pr.approved } : pr));
  const updateQA = (idx: number, field: "question" | "answer", value: string) => setQaPairs((p) => p.map((qa, i) => i === idx ? { ...qa, [field]: value } : qa));
  const updateProcess = (idx: number, field: "name" | "description", value: string) => setProcesses((p) => p.map((pr, i) => i === idx ? { ...pr, [field]: value } : pr));
  const toggleEdit = (type: "qa" | "process", idx: number) => {
    if (type === "qa") setQaPairs((p) => p.map((qa, i) => i === idx ? { ...qa, editing: !qa.editing } : qa));
    else setProcesses((p) => p.map((pr, i) => i === idx ? { ...pr, editing: !pr.editing } : pr));
  };

  const saveAndCreateAgent = async () => {
    const approved = { qaPairs: qaPairs.filter((q) => q.approved), processes: processes.filter((p) => p.approved), businessProfile };
    alert(`Agent will be created with ${approved.qaPairs.length} Q&As and ${approved.processes.length} processes.`);
  };

  const phases: Phase[] = ["connect", "syncing", "browse", "analyzing", "review"];
  const phaseLabels = ["Connect", "Sync", "Review Data", "Analyze", "Results"];
  const stepIndex = phases.indexOf(phase);
  const filteredChats = chats.filter((c) => c.name.toLowerCase().includes(chatSearch.toLowerCase()));
  const excludedChatCount = chats.filter((c) => c.excluded).length;
  const includedMessageCount = sync.totalMessages; // approximate

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-6xl mx-auto">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">🔍 Auto Agent Analyzer</h1>
        <p className="text-gray-600 mb-8">Connect your WhatsApp to automatically discover your business Q&A and processes.</p>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6 flex justify-between items-center">
            <span className="text-red-700">{error}</span>
            <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700">✕</button>
          </div>
        )}

        {/* Steps */}
        <div className="flex items-center gap-3 mb-10">
          {phaseLabels.map((label, i) => (
            <div key={label} className="flex items-center gap-2">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${
                i === stepIndex ? "bg-blue-600 text-white" : i < stepIndex ? "bg-green-500 text-white" : "bg-gray-200 text-gray-500"
              }`}>{i < stepIndex ? "✓" : i + 1}</div>
              <span className="text-sm text-gray-700">{label}</span>
              {i < 4 && <div className="w-8 h-px bg-gray-300" />}
            </div>
          ))}
        </div>

        {/* ── CONNECT ── */}
        {phase === "connect" && (
          <div className="bg-white rounded-xl shadow-sm border p-8 text-center">
            <div className="text-6xl mb-4">📱</div>
            <h2 className="text-xl font-semibold mb-2">Connect Your WhatsApp</h2>
            <p className="text-gray-600 mb-6">Scan the QR code with your WhatsApp to analyze your customer conversations.</p>
            {qrDataUrl ? (
              <div className="space-y-4">
                <img src={qrDataUrl} alt="QR" className="mx-auto rounded-lg shadow-md" width={256} height={256} />
                <p className="text-sm text-gray-500">WhatsApp → Settings → Linked Devices → Link a Device</p>
                <div className="flex items-center justify-center gap-2 text-blue-600">
                  <div className="w-2 h-2 bg-blue-600 rounded-full animate-pulse" /> Waiting for scan...
                </div>
              </div>
            ) : (
              <button onClick={connectWhatsApp} disabled={connection.status === "connecting"}
                className="bg-green-500 hover:bg-green-600 disabled:bg-green-300 text-white px-6 py-3 rounded-lg font-medium transition">
                {connection.status === "connecting" ? "Connecting..." : "Connect WhatsApp"}
              </button>
            )}
          </div>
        )}

        {/* ── SYNCING ── */}
        {phase === "syncing" && (
          <div className="bg-white rounded-xl shadow-sm border p-8">
            <div className="text-center mb-6">
              <div className="text-6xl mb-4 animate-pulse">📥</div>
              <h2 className="text-xl font-semibold mb-2">Syncing WhatsApp History</h2>
              <p className="text-gray-600">Receiving your message history...</p>
            </div>
            <div className="max-w-md mx-auto space-y-4">
              <div className="flex justify-between text-sm text-gray-600">
                <span>Sync progress</span><span>{sync.syncProgress}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div className="bg-blue-600 h-2 rounded-full transition-all" style={{ width: `${sync.syncProgress}%` }} />
              </div>
              <div className="flex justify-around text-center text-sm">
                <div><div className="text-lg font-bold text-blue-700">{sync.totalChats}</div><div className="text-gray-500">Chats</div></div>
                <div><div className="text-lg font-bold text-blue-700">{sync.totalMessages}</div><div className="text-gray-500">Messages</div></div>
              </div>
            </div>
          </div>
        )}

        {/* ── BROWSE & EXCLUDE ── */}
        {phase === "browse" && (
          <div className="space-y-6">
            {/* Info Banner */}
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <p className="text-amber-800 text-sm">
                <strong>⚠️ Review your data before analysis.</strong> Mark entire chats or individual messages as private/not relevant to exclude them from AI processing. Only included messages will be sent to the AI model.
              </p>
            </div>

            {/* Stats */}
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex justify-around text-center">
              <div>
                <div className="text-2xl font-bold text-blue-700">{chats.length}</div>
                <div className="text-xs text-blue-500">Chats (max 100)</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-blue-700">{sync.totalMessages}</div>
                <div className="text-xs text-blue-500">Total Messages</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-red-600">{excludedChatCount}</div>
                <div className="text-xs text-red-400">Excluded Chats</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-green-700">{chats.length - excludedChatCount}</div>
                <div className="text-xs text-green-500">Included Chats</div>
              </div>
            </div>

            <div className="flex gap-6">
              {/* Chat List */}
              <div className="w-2/5 bg-white rounded-xl shadow-sm border overflow-hidden">
                <div className="p-4 border-b">
                  <h3 className="font-semibold mb-3">💬 Chats</h3>
                  <input type="text" placeholder="Search chats..." value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    className="w-full border rounded-lg px-3 py-2 text-sm mb-2" />
                  <label className="flex items-center gap-2 text-xs text-gray-500">
                    <input type="checkbox" checked={showGroups} onChange={(e) => setShowGroups(e.target.checked)} />
                    Show groups
                  </label>
                </div>
                <div className="overflow-y-auto max-h-[600px]">
                  {filteredChats.length === 0 ? (
                    <div className="p-4 text-center text-gray-400 text-sm">{sync.syncDone ? "No chats found" : "Still syncing..."}</div>
                  ) : filteredChats.map((chat) => (
                    <div key={chat.id} className={`flex items-center border-b transition ${
                      chat.excluded ? "bg-red-50 opacity-60" : selectedChat === chat.id ? "bg-blue-50" : "hover:bg-gray-50"
                    }`}>
                      {/* Exclude toggle */}
                      <button
                        onClick={(e) => { e.stopPropagation(); toggleChatExclusion(chat.id, chat.excluded); }}
                        className={`ml-3 w-5 h-5 rounded border-2 flex items-center justify-center text-xs shrink-0 transition ${
                          chat.excluded ? "bg-red-500 border-red-500 text-white" : "border-gray-300 hover:border-red-400"
                        }`}
                        title={chat.excluded ? "Include this chat" : "Exclude this chat (private/not relevant)"}
                      >
                        {chat.excluded && "✕"}
                      </button>
                      {/* Chat name */}
                      <button
                        onClick={() => loadChatMessages(chat.id)}
                        className={`flex-1 text-left px-3 py-3 ${selectedChat === chat.id ? "border-l-4 border-l-blue-500" : ""}`}
                      >
                        <div className="flex justify-between items-center">
                          <span className={`font-medium text-sm truncate ${chat.excluded ? "line-through text-gray-400" : ""}`}>
                            {chat.isGroup ? "👥 " : ""}{chat.name}
                          </span>
                          <span className="text-xs text-gray-400 ml-2 shrink-0">{chat.messageCount}</span>
                        </div>
                      </button>
                    </div>
                  ))}
                </div>
                <div className="p-2 text-xs text-gray-400 text-center border-t">
                  {filteredChats.length} chats · Click ✕ to exclude
                </div>
              </div>

              {/* Message Viewer */}
              <div className="flex-1 bg-white rounded-xl shadow-sm border overflow-hidden">
                <div className="p-4 border-b flex justify-between items-center">
                  <h3 className="font-semibold">
                    {selectedChat ? chats.find((c) => c.id === selectedChat)?.name || "Messages" : "Select a chat"}
                  </h3>
                  {selectedChat && chatMessages.length > 0 && (
                    <div className="flex gap-2">
                      <button onClick={excludeAllInChat} className="text-xs bg-red-100 text-red-700 px-3 py-1 rounded hover:bg-red-200 transition">
                        Exclude All
                      </button>
                      <button onClick={includeAllInChat} className="text-xs bg-green-100 text-green-700 px-3 py-1 rounded hover:bg-green-200 transition">
                        Include All
                      </button>
                    </div>
                  )}
                </div>
                <div className="overflow-y-auto max-h-[600px] p-4 space-y-2">
                  {!selectedChat ? (
                    <div className="text-center text-gray-400 py-12">👈 Select a chat to review messages</div>
                  ) : chatMessages.length === 0 ? (
                    <div className="text-center text-gray-400 py-12">No messages</div>
                  ) : chatMessages.map((msg) => (
                    <div key={msg.id} className={`flex ${msg.from === "BUSINESS" ? "justify-end" : "justify-start"}`}>
                      <div className={`group relative max-w-[80%] rounded-lg px-3 py-2 text-sm transition ${
                        msg.excluded
                          ? "bg-red-50 border border-red-200 opacity-50"
                          : msg.from === "BUSINESS"
                          ? "bg-green-100 text-green-900"
                          : "bg-gray-100 text-gray-900"
                      }`}>
                        {/* Exclude/Include button */}
                        <button
                          onClick={() => toggleMessageExclusion(msg.id, msg.excluded)}
                          className={`absolute -top-2 -right-2 w-5 h-5 rounded-full text-[10px] font-bold shadow transition
                            ${msg.excluded
                              ? "bg-green-500 text-white hover:bg-green-600"
                              : "bg-red-400 text-white hover:bg-red-500 opacity-0 group-hover:opacity-100"
                            }`}
                          title={msg.excluded ? "Include this message" : "Exclude (private/not relevant)"}
                        >
                          {msg.excluded ? "+" : "✕"}
                        </button>
                        <p className={msg.excluded ? "line-through" : ""}>{msg.body}</p>
                        <p className="text-[10px] text-gray-400 mt-1">
                          {new Date(msg.timestamp * 1000).toLocaleString()}
                          {msg.excluded && <span className="ml-2 text-red-400">excluded</span>}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
                {selectedChat && chatMessages.length > 0 && (
                  <div className="p-2 text-xs text-center border-t text-gray-400">
                    {chatMessages.filter((m) => !m.excluded).length}/{chatMessages.length} messages included
                  </div>
                )}
              </div>
            </div>

            {/* Start Analysis */}
            <div className="text-center pt-4">
              <button onClick={startAnalysis} disabled={chats.length - excludedChatCount === 0}
                className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white px-8 py-3 rounded-lg font-medium transition text-lg">
                🚀 Analyze Included Messages
              </button>
              <p className="text-xs text-gray-400 mt-2">
                Only non-excluded messages from {chats.length - excludedChatCount} chats will be sent to the AI
              </p>
            </div>
          </div>
        )}

        {/* ── ANALYZING ── */}
        {phase === "analyzing" && (
          <div className="bg-white rounded-xl shadow-sm border p-8">
            <div className="text-center mb-8">
              <div className="text-6xl mb-4 animate-pulse">🤖</div>
              <h2 className="text-xl font-semibold mb-2">Analyzing Conversations...</h2>
            </div>
            <div className="max-w-md mx-auto space-y-4">
              {progress.currentModel && <p className="text-sm text-gray-500 text-center">Model: {progress.currentModel}</p>}
              <div className="flex justify-between text-sm text-gray-600">
                <span>Processing...</span>
                <span>{progress.current || 0}/{progress.total || "?"}</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div className="bg-purple-600 h-2 rounded-full transition-all"
                  style={{ width: `${progress.total ? ((progress.current || 0) / progress.total) * 100 : 0}%` }} />
              </div>
            </div>
          </div>
        )}

        {/* ── REVIEW ── */}
        {phase === "review" && (
          <div className="space-y-8">
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex justify-around text-center">
              <div><div className="text-2xl font-bold text-blue-700">{progress.totalChats || 0}</div><div className="text-xs text-blue-500">Chats</div></div>
              <div><div className="text-2xl font-bold text-blue-700">{progress.totalMessages || 0}</div><div className="text-xs text-blue-500">Messages</div></div>
              <div><div className="text-2xl font-bold text-green-700">{qaPairs.length}</div><div className="text-xs text-green-500">Q&A Pairs</div></div>
              <div><div className="text-2xl font-bold text-purple-700">{processes.length}</div><div className="text-xs text-purple-500">Processes</div></div>
            </div>

            {Object.keys(businessProfile).length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border p-6">
                <h2 className="text-lg font-semibold mb-4">📋 Business Profile</h2>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  {Object.entries(businessProfile).map(([k, v]) => v ? (
                    <div key={k} className="flex gap-2">
                      <span className="font-medium text-gray-500 capitalize min-w-[80px]">{k}:</span>
                      <span className="text-gray-900">{Array.isArray(v) ? v.join(", ") : String(v)}</span>
                    </div>
                  ) : null)}
                </div>
              </div>
            )}

            {/* Q&A */}
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">💬 Q&A ({qaPairs.filter((q) => q.approved).length}/{qaPairs.length})</h2>
                <button onClick={() => setQaPairs((p) => p.map((qa) => ({ ...qa, approved: true })))} className="text-sm text-blue-600 hover:underline">Approve All</button>
              </div>
              <div className="space-y-3">
                {qaPairs.map((qa, idx) => (
                  <div key={idx} className={`border rounded-lg p-4 transition ${qa.approved ? "border-green-300 bg-green-50" : "border-gray-200"}`}>
                    <div className="flex justify-between items-start gap-4">
                      <div className="flex-1">
                        {qa.editing ? (
                          <div className="space-y-2">
                            <input className="w-full border rounded px-3 py-1.5 text-sm" value={qa.question} onChange={(e) => updateQA(idx, "question", e.target.value)} />
                            <textarea className="w-full border rounded px-3 py-1.5 text-sm" value={qa.answer} onChange={(e) => updateQA(idx, "answer", e.target.value)} rows={3} />
                          </div>
                        ) : (
                          <><p className="font-medium text-gray-900 text-sm">Q: {qa.question}</p><p className="text-gray-600 text-sm mt-1">A: {qa.answer}</p></>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs px-2 py-0.5 bg-gray-100 rounded">{qa.category}</span>
                        <span className="text-xs text-gray-400">{Math.round(qa.confidence * 100)}%</span>
                        <button onClick={() => toggleEdit("qa", idx)} className="text-gray-400 hover:text-blue-600">✏️</button>
                        <button onClick={() => toggleQA(idx)} className={`w-6 h-6 rounded border-2 flex items-center justify-center transition ${qa.approved ? "bg-green-500 border-green-500 text-white" : "border-gray-300"}`}>
                          {qa.approved && "✓"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Processes */}
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">⚡ Processes ({processes.filter((p) => p.approved).length}/{processes.length})</h2>
                <button onClick={() => setProcesses((p) => p.map((pr) => ({ ...pr, approved: true })))} className="text-sm text-blue-600 hover:underline">Approve All</button>
              </div>
              <div className="space-y-3">
                {processes.map((proc, idx) => (
                  <div key={idx} className={`border rounded-lg p-4 transition ${proc.approved ? "border-green-300 bg-green-50" : "border-gray-200"}`}>
                    <div className="flex justify-between items-start gap-4">
                      <div className="flex-1">
                        {proc.editing ? (
                          <div className="space-y-2">
                            <input className="w-full border rounded px-3 py-1.5 text-sm font-medium" value={proc.name} onChange={(e) => updateProcess(idx, "name", e.target.value)} />
                            <textarea className="w-full border rounded px-3 py-1.5 text-sm" value={proc.description} onChange={(e) => updateProcess(idx, "description", e.target.value)} rows={2} />
                          </div>
                        ) : (
                          <><p className="font-medium text-gray-900">{proc.name}</p><p className="text-gray-600 text-sm mt-1">{proc.description}</p></>
                        )}
                        <div className="mt-3"><p className="text-xs font-medium text-gray-500 mb-1">Steps:</p>
                          <ol className="text-xs text-gray-600 ml-4 list-decimal space-y-0.5">{proc.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {proc.triggerPhrases.map((p, i) => <span key={i} className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded">&quot;{p}&quot;</span>)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs px-2 py-0.5 bg-gray-100 rounded">{proc.category}</span>
                        <button onClick={() => toggleEdit("process", idx)} className="text-gray-400 hover:text-blue-600">✏️</button>
                        <button onClick={() => toggleProcess(idx)} className={`w-6 h-6 rounded border-2 flex items-center justify-center transition ${proc.approved ? "bg-green-500 border-green-500 text-white" : "border-gray-300"}`}>
                          {proc.approved && "✓"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="text-center pb-12">
              <button onClick={saveAndCreateAgent} className="bg-blue-600 hover:bg-blue-700 text-white px-10 py-4 rounded-xl font-medium transition text-lg shadow-lg hover:shadow-xl">
                ✨ Save & Create Agent
                <span className="block text-sm opacity-80 mt-1">{qaPairs.filter((q) => q.approved).length} Q&As + {processes.filter((p) => p.approved).length} processes</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
