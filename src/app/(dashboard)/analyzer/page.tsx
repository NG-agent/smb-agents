"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";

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

interface ToneProfile {
  overall: string;
  formality: string;
  warmth: string;
  humor: string;
  emoji: string;
  responseSpeed: string;
  greetingStyle?: string;
  closingStyle?: string;
  samplePhrases: string[];
  languageNotes?: string;
}

interface LLMModel {
  id: string;
  name: string;
  provider: string;
  costPer1kInput: number;
  costPer1kOutput: number;
  contextLength?: number;
}

interface ModelStats {
  model: string;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCost: number;
  totalLatencyMs: number;
  batchCount: number;
}

interface ComparisonEntry {
  model: string;
  stats: ModelStats;
  qaPairsCount: number;
  processesCount: number;
  result: {
    qaPairs: any[];
    processes: any[];
    businessProfile: Record<string, unknown>;
    toneProfile?: ToneProfile;
  };
}

interface Progress {
  phase: string;
  total?: number;
  current?: number;
  totalMessages?: number;
  totalChats?: number;
  syncProgress?: number;
  currentModel?: string;
  modelsTotal?: number;
  modelsDone?: number;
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

// ── Persisted run result for tabs ──
interface ModelRun {
  model: string;
  modelName: string;
  stats: ModelStats;
  qaPairs: QAPair[];
  processes: BusinessProcess[];
  businessProfile: Record<string, unknown>;
  toneProfile: ToneProfile | null;
}

export default function AnalyzerPage() {
  const { data: session, status: authStatus } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (authStatus === "unauthenticated") router.push("/login");
  }, [authStatus, router]);

  const [phase, setPhase] = useState<Phase>("connect");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>({ status: "idle" });
  const [progress, setProgress] = useState<Progress>({ phase: "idle" });
  const [sync, setSync] = useState<SyncInfo>({ totalMessages: 0, totalChats: 0, syncProgress: 0, syncDone: false });
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Active review state (the currently shown tab)
  const [qaPairs, setQaPairs] = useState<QAPair[]>([]);
  const [processes, setProcesses] = useState<BusinessProcess[]>([]);
  const [businessProfile, setBusinessProfile] = useState<Record<string, unknown>>({});
  const [toneProfile, setToneProfile] = useState<ToneProfile | null>(null);
  const [singleStats, setSingleStats] = useState<ModelStats | null>(null);

  // Model selection — run one at a time from a searchable dropdown
  const [allModels, setAllModels] = useState<LLMModel[]>([]);
  const [modelSearch, setModelSearch] = useState("");
  const [selectedModel, setSelectedModel] = useState<string>("google/gemini-2.0-flash-001");
  const [showModelDropdown, setShowModelDropdown] = useState(false);

  // Model run history (tabs)
  const [modelRuns, setModelRuns] = useState<ModelRun[]>([]);
  const [activeRunTab, setActiveRunTab] = useState<string>("");

  const [chats, setChats] = useState<ChatItem[]>([]);
  const [selectedChat, setSelectedChat] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [showGroups, setShowGroups] = useState(false);
  const [chatSearch, setChatSearch] = useState("");
  const [isRescanning, setIsRescanning] = useState(false);

  const userKey = (session?.user as any)?.id || "anon";
  const storageKey = `analyzer_sessionId_${userKey}`;

  // Restore sessionId from localStorage on auth ready
  useEffect(() => {
    if (authStatus === "authenticated" && !sessionId) {
      const saved = localStorage.getItem(storageKey);
      if (saved) setSessionId(saved);
    }
  }, [authStatus, storageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist sessionId to localStorage
  useEffect(() => {
    if (sessionId) localStorage.setItem(storageKey, sessionId);
  }, [sessionId, storageKey]);

  // Auto-reconnect on mount if we have a saved sessionId
  useEffect(() => {
    if (sessionId && phase === "connect") {
      fetch(`/api/analyzer/status?sessionId=${sessionId}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.error === "Session not found") {
            connectWhatsApp();
          } else {
            setConnection(data.connection);
            setSync(data.sync);
            if (data.connection?.status === "ready") {
              setPhase("browse");
              loadChats();
            } else if (data.connection?.status === "syncing") {
              setPhase("syncing");
            } else if (data.connection?.status === "qr") {
              if (data.connection.qrCode) generateQrImage(data.connection.qrCode);
            }
          }
        })
        .catch(() => {});
    }
  }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load models on mount (full OpenRouter list)
  useEffect(() => {
    fetch("/api/analyzer/models?source=openrouter")
      .then((r) => r.json())
      .then((d) => setAllModels(d.models || []))
      .catch(() => {
        // Fallback to local
        fetch("/api/analyzer/models").then((r) => r.json()).then((d) => setAllModels(d.models || []));
      });
  }, []);

  const filteredModels = useMemo(() => {
    if (!modelSearch) return allModels.slice(0, 50);
    const q = modelSearch.toLowerCase();
    return allModels.filter((m) =>
      m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q)
    ).slice(0, 50);
  }, [allModels, modelSearch]);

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
          handleResults(results);
        }
        if (data.error) setError(data.error);
      } catch { /* ignore */ }
    }, 2000);
    return () => clearInterval(interval);
  }, [sessionId, phase, generateQrImage]);

  const handleResults = (results: any) => {
    if (results.mode === "compare" && results.comparison) {
      // Multi-model comparison — add all as runs
      for (const entry of results.comparison) {
        addModelRun(entry.model, entry.result, entry.stats);
      }
    } else if (results.result) {
      addModelRun(results.stats?.model || selectedModel, results.result, results.stats);
    }
    setPhase("review");
  };

  const addModelRun = (modelId: string, result: any, stats: any) => {
    const modelName = getModelName(modelId);
    const run: ModelRun = {
      model: modelId,
      modelName,
      stats: stats || { model: modelId, totalInputTokens: 0, totalOutputTokens: 0, totalCost: 0, totalLatencyMs: 0, batchCount: 0 },
      qaPairs: (result.qaPairs || []).map((qa: any) => ({ ...qa, approved: qa.confidence >= 0.7, editing: false })),
      processes: (result.processes || []).map((p: any) => ({ ...p, approved: p.confidence >= 0.7, editing: false })),
      businessProfile: result.businessProfile || {},
      toneProfile: result.toneProfile || null,
    };

    setModelRuns((prev) => {
      // Replace if same model exists
      const existing = prev.findIndex((r) => r.model === modelId);
      if (existing >= 0) {
        const updated = [...prev];
        updated[existing] = run;
        return updated;
      }
      return [...prev, run];
    });
    setActiveRunTab(modelId);
    loadRunIntoView(run);
  };

  const loadRunIntoView = (run: ModelRun) => {
    setQaPairs(run.qaPairs);
    setProcesses(run.processes);
    setBusinessProfile(run.businessProfile);
    setToneProfile(run.toneProfile);
    setSingleStats(run.stats);
  };

  const switchTab = (modelId: string) => {
    setActiveRunTab(modelId);
    const run = modelRuns.find((r) => r.model === modelId);
    if (run) loadRunIntoView(run);
  };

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
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, action: currentlyExcluded ? "include_chat" : "exclude_chat", chatId }),
    });
    setChats((prev) => prev.map((c) => c.id === chatId ? { ...c, excluded: !c.excluded } : c));
    if (selectedChat === chatId) setChatMessages((prev) => prev.map((m) => ({ ...m, excluded: !currentlyExcluded })));
  };

  const toggleMessageExclusion = async (messageId: string, currentlyExcluded: boolean) => {
    if (!sessionId) return;
    await fetch("/api/analyzer/chats", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, action: currentlyExcluded ? "include_messages" : "exclude_messages", messageIds: [messageId] }),
    });
    setChatMessages((prev) => prev.map((m) => m.id === messageId ? { ...m, excluded: !m.excluded } : m));
  };

  const excludeAllInChat = async () => {
    if (!sessionId || !selectedChat) return;
    const ids = chatMessages.filter((m) => !m.excluded).map((m) => m.id);
    if (ids.length === 0) return;
    await fetch("/api/analyzer/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, action: "exclude_messages", messageIds: ids }) });
    setChatMessages((prev) => prev.map((m) => ({ ...m, excluded: true })));
  };

  const includeAllInChat = async () => {
    if (!sessionId || !selectedChat) return;
    const ids = chatMessages.filter((m) => m.excluded).map((m) => m.id);
    if (ids.length === 0) return;
    await fetch("/api/analyzer/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId, action: "include_messages", messageIds: ids }) });
    setChatMessages((prev) => prev.map((m) => ({ ...m, excluded: false })));
  };

  const connectWhatsApp = async () => {
    setError(null);
    try {
      const res = await fetch("/api/analyzer/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data.error) { setError(data.error); return; }
      setSessionId(data.sessionId);
      setConnection(data.connection);
      if (data.restored && data.connection?.status === "ready") {
        setSync(data.sync);
        setPhase("browse");
        return;
      }
      if (data.connection?.qrCode) generateQrImage(data.connection.qrCode);
      if (data.connection?.status === "ready") setPhase("browse");
      else if (data.connection?.status === "syncing") setPhase("syncing");
    } catch (err) { setError(String(err)); }
  };

  const rescanMessages = async () => {
    if (!sessionId) return;
    setIsRescanning(true);
    try {
      await fetch("/api/analyzer/rescan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      setPhase("syncing");
      setChats([]);
      setChatMessages([]);
      setSelectedChat(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setIsRescanning(false);
    }
  };

  const startAnalysis = async () => {
    if (!sessionId) return;
    setPhase("analyzing");
    await fetch("/api/analyzer/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        daysBack: 90,
        mode: "single",
        model: selectedModel,
      }),
    });
  };

  // Run another model (from review phase)
  const runAnotherModel = async () => {
    if (!sessionId) return;
    setPhase("analyzing");
    await fetch("/api/analyzer/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId,
        daysBack: 90,
        mode: "single",
        model: selectedModel,
      }),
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
    const approved = {
      qaPairs: qaPairs.filter((q) => q.approved),
      processes: processes.filter((p) => p.approved),
      businessProfile,
      toneProfile,
    };
    alert(`Agent will be created with ${approved.qaPairs.length} Q&As, ${approved.processes.length} processes, and tone profile.`);
  };

  const formatCost = (cost: number) => cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`;
  const formatLatency = (ms: number) => ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;

  const getModelInfo = (modelId: string) => allModels.find((m) => m.id === modelId);
  const getModelName = (modelId: string) => getModelInfo(modelId)?.name || modelId.split("/").pop() || modelId;

  const estimateCost = (modelId: string, msgCount: number) => {
    const model = getModelInfo(modelId);
    if (!model || msgCount === 0) return null;
    const estimatedTokens = msgCount * 50;
    return (estimatedTokens / 1000) * model.costPer1kInput + (estimatedTokens / 1000) * 0.3 * model.costPer1kOutput;
  };

  const phases: Phase[] = ["connect", "syncing", "browse", "analyzing", "review"];
  const phaseLabels = ["Connect", "Sync", "Review Data", "Analyze", "Results"];
  const stepIndex = phases.indexOf(phase);
  const filteredChats = chats.filter((c) => c.name.toLowerCase().includes(chatSearch.toLowerCase()));
  const excludedChatCount = chats.filter((c) => c.excluded).length;

  const toneLabels: Record<string, Record<string, string>> = {
    formality: { formal: "🎩 Formal", "semi-formal": "👔 Semi-formal", casual: "👋 Casual", "very-casual": "🤙 Very Casual" },
    warmth: { cold: "❄️ Cold", neutral: "😐 Neutral", warm: "🌤️ Warm", "very-warm": "☀️ Very Warm" },
    humor: { none: "😐 None", occasional: "😄 Occasional", frequent: "🤣 Frequent" },
    emoji: { none: "None", minimal: "Minimal", moderate: "Moderate 🙂", heavy: "Heavy 😄🎉✨" },
    responseSpeed: { immediate: "⚡ Immediate", "within-hours": "🕐 Within Hours", slow: "🐢 Slow" },
  };

  // ── Model Selector Component ──
  const ModelSelector = ({ onAnalyze, analyzeLabel }: { onAnalyze?: () => void; analyzeLabel?: string }) => (
    <div className="relative">
      <label className="block text-sm font-medium text-gray-700 mb-1">AI Model</label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <button onClick={() => setShowModelDropdown(!showModelDropdown)}
            className="w-full text-left border rounded-lg px-3 py-2 text-sm bg-white hover:bg-gray-50 flex justify-between items-center">
            <span>
              <span className="font-medium">{getModelName(selectedModel)}</span>
              <span className="text-gray-600 ml-2 text-xs">{selectedModel.split("/")[0]}</span>
            </span>
            <span className="text-gray-600">▾</span>
          </button>
          {showModelDropdown && (
            <div className="absolute z-50 w-full mt-1 bg-white border rounded-lg shadow-lg max-h-80 overflow-hidden">
              <div className="p-2 border-b">
                <input type="text" placeholder="Search models..." value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)} autoFocus
                  className="w-full border rounded px-3 py-1.5 text-sm" />
              </div>
              <div className="overflow-y-auto max-h-60">
                {filteredModels.map((model) => {
                  const est = estimateCost(model.id, sync.totalMessages);
                  return (
                    <button key={model.id} onClick={() => { setSelectedModel(model.id); setShowModelDropdown(false); setModelSearch(""); }}
                      className={`w-full text-left px-3 py-2 text-sm hover:bg-blue-50 flex justify-between items-center transition ${
                        selectedModel === model.id ? "bg-blue-50 border-l-2 border-blue-500" : ""
                      }`}>
                      <div>
                        <div className="font-medium">{model.name}</div>
                        <div className="text-xs text-gray-600">{model.provider} · In: ${model.costPer1kInput.toFixed(4)}/1k · Out: ${model.costPer1kOutput.toFixed(4)}/1k</div>
                      </div>
                      {est !== null && <span className="text-xs font-medium text-green-700 shrink-0 ml-2">~{formatCost(est)}</span>}
                    </button>
                  );
                })}
                {filteredModels.length === 0 && <div className="p-3 text-center text-gray-600 text-sm">No models found</div>}
              </div>
            </div>
          )}
        </div>
        {onAnalyze && (
          <button onClick={onAnalyze} className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium transition text-sm shrink-0">
            {analyzeLabel || "🚀 Run"}
          </button>
        )}
      </div>
    </div>
  );

  if (authStatus === "loading" || authStatus === "unauthenticated") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-pulse text-gray-600">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-8" onClick={() => showModelDropdown && setShowModelDropdown(false)}>
      <div className="max-w-6xl mx-auto">
        <div className="flex justify-between items-start mb-2">
          <h1 className="text-3xl font-bold text-gray-900">🔍 Auto Agent Analyzer</h1>
          <div className="flex items-center gap-3 text-sm text-gray-500">
            <span>{session?.user?.name || session?.user?.email}</span>
            <button onClick={() => { import("next-auth/react").then((m) => m.signOut({ callbackUrl: "/login" })); }}
              className="text-red-500 hover:text-red-700 text-xs">Sign out</button>
          </div>
        </div>
        <p className="text-gray-600 mb-8">Connect your WhatsApp to automatically discover your business Q&A, processes, and tone.</p>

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
              <div className="flex justify-between text-sm text-gray-600"><span>Sync progress</span><span>{sync.syncProgress}%</span></div>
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
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex justify-between items-center">
              <p className="text-amber-800 text-sm">
                <strong>⚠️ Review your data before analysis.</strong> Mark chats or messages as private to exclude them.
              </p>
              <button onClick={rescanMessages} disabled={isRescanning}
                className="bg-amber-200 hover:bg-amber-300 disabled:bg-amber-100 text-amber-800 px-4 py-1.5 rounded-lg text-sm font-medium transition shrink-0 ml-4">
                {isRescanning ? "Rescanning..." : "🔄 Rescan Messages"}
              </button>
            </div>

            {/* Stats */}
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex justify-around text-center">
              <div><div className="text-2xl font-bold text-blue-700">{chats.length}</div><div className="text-xs text-blue-500">Chats (max 100)</div></div>
              <div><div className="text-2xl font-bold text-blue-700">{sync.totalMessages}</div><div className="text-xs text-blue-500">Total Messages</div></div>
              <div><div className="text-2xl font-bold text-red-600">{excludedChatCount}</div><div className="text-xs text-red-600">Excluded Chats</div></div>
              <div><div className="text-2xl font-bold text-green-700">{chats.length - excludedChatCount}</div><div className="text-xs text-green-500">Included Chats</div></div>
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
                    <div className="p-4 text-center text-gray-600 text-sm">{sync.syncDone ? "No chats found" : "Still syncing..."}</div>
                  ) : filteredChats.map((chat) => (
                    <div key={chat.id} className={`flex items-center border-b transition ${
                      chat.excluded ? "bg-red-50 opacity-60" : selectedChat === chat.id ? "bg-blue-50" : "hover:bg-gray-50"
                    }`}>
                      <button onClick={(e) => { e.stopPropagation(); toggleChatExclusion(chat.id, chat.excluded); }}
                        className={`ml-3 w-5 h-5 rounded border-2 flex items-center justify-center text-xs shrink-0 transition ${
                          chat.excluded ? "bg-red-500 border-red-500 text-white" : "border-gray-300 hover:border-red-400"
                        }`} title={chat.excluded ? "Include this chat" : "Exclude this chat"}>
                        {chat.excluded && "✕"}
                      </button>
                      <button onClick={() => loadChatMessages(chat.id)}
                        className={`flex-1 text-left px-3 py-3 ${selectedChat === chat.id ? "border-l-4 border-l-blue-500" : ""}`}>
                        <div className="flex justify-between items-center">
                          <span className={`font-medium text-sm truncate ${chat.excluded ? "line-through text-gray-600" : ""}`}>
                            {chat.isGroup ? "👥 " : ""}{chat.name}
                          </span>
                          <span className="text-xs text-gray-600 ml-2 shrink-0">{chat.messageCount}</span>
                        </div>
                      </button>
                    </div>
                  ))}
                </div>
                <div className="p-2 text-xs text-gray-600 text-center border-t">{filteredChats.length} chats · Click ✕ to exclude</div>
              </div>

              {/* Message Viewer */}
              <div className="flex-1 bg-white rounded-xl shadow-sm border overflow-hidden">
                <div className="p-4 border-b flex justify-between items-center">
                  <h3 className="font-semibold">{selectedChat ? chats.find((c) => c.id === selectedChat)?.name || "Messages" : "Select a chat"}</h3>
                  {selectedChat && chatMessages.length > 0 && (
                    <div className="flex gap-2">
                      <button onClick={excludeAllInChat} className="text-xs bg-red-100 text-red-700 px-3 py-1 rounded hover:bg-red-200 transition">Exclude All</button>
                      <button onClick={includeAllInChat} className="text-xs bg-green-100 text-green-700 px-3 py-1 rounded hover:bg-green-200 transition">Include All</button>
                    </div>
                  )}
                </div>
                <div className="overflow-y-auto max-h-[600px] p-4 space-y-2">
                  {!selectedChat ? (
                    <div className="text-center text-gray-600 py-12">👈 Select a chat to review messages</div>
                  ) : chatMessages.length === 0 ? (
                    <div className="text-center text-gray-600 py-12">No messages</div>
                  ) : chatMessages.map((msg) => (
                    <div key={msg.id} className={`flex ${msg.from === "BUSINESS" ? "justify-end" : "justify-start"}`}>
                      <div className={`group relative max-w-[80%] rounded-lg px-3 py-2 text-sm transition ${
                        msg.excluded ? "bg-red-50 border border-red-200 opacity-50"
                          : msg.from === "BUSINESS" ? "bg-green-100 text-green-900" : "bg-gray-100 text-gray-900"
                      }`}>
                        <button onClick={() => toggleMessageExclusion(msg.id, msg.excluded)}
                          className={`absolute -top-2 -right-2 w-5 h-5 rounded-full text-[10px] font-bold shadow transition ${
                            msg.excluded ? "bg-green-500 text-white hover:bg-green-600" : "bg-red-400 text-white hover:bg-red-500 opacity-0 group-hover:opacity-100"
                          }`} title={msg.excluded ? "Include this message" : "Exclude"}>
                          {msg.excluded ? "+" : "✕"}
                        </button>
                        <p className={msg.excluded ? "line-through" : ""}>{msg.body}</p>
                        <p className="text-[10px] text-gray-600 mt-1">
                          {new Date(msg.timestamp * 1000).toLocaleString()}
                          {msg.excluded && <span className="ml-2 text-red-600">excluded</span>}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
                {selectedChat && chatMessages.length > 0 && (
                  <div className="p-2 text-xs text-center border-t text-gray-600">
                    {chatMessages.filter((m) => !m.excluded).length}/{chatMessages.length} messages included
                  </div>
                )}
              </div>
            </div>

            {/* ── MODEL SELECTION & ANALYZE ── */}
            <div className="bg-white rounded-xl shadow-sm border p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
              <ModelSelector onAnalyze={startAnalysis} analyzeLabel={`🚀 Analyze (${chats.length - excludedChatCount} chats)`} />
              {estimateCost(selectedModel, sync.totalMessages) !== null && (
                <p className="text-xs text-gray-600">
                  Estimated cost: ~{formatCost(estimateCost(selectedModel, sync.totalMessages)!)} for {sync.totalMessages} messages
                </p>
              )}
            </div>
          </div>
        )}

        {/* ── ANALYZING ── */}
        {phase === "analyzing" && (
          <div className="bg-white rounded-xl shadow-sm border p-8">
            <div className="text-center mb-8">
              <div className="text-6xl mb-4 animate-pulse">🤖</div>
              <h2 className="text-xl font-semibold mb-2">Analyzing with {getModelName(selectedModel)}...</h2>
            </div>
            <div className="max-w-md mx-auto space-y-4">
              {progress.currentModel && <p className="text-sm text-gray-500 text-center">Model: {getModelName(progress.currentModel)}</p>}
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
            {/* Model Run Tabs */}
            {modelRuns.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
                <div className="flex border-b overflow-x-auto">
                  {modelRuns.map((run) => (
                    <button key={run.model} onClick={() => switchTab(run.model)}
                      className={`px-4 py-3 text-sm font-medium transition border-b-2 shrink-0 ${
                        activeRunTab === run.model
                          ? "border-blue-600 text-blue-700 bg-blue-50"
                          : "border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50"
                      }`}>
                      <div>{run.modelName}</div>
                      <div className="text-[10px] mt-0.5 text-gray-600">
                        {run.qaPairs.length} Q&As · {run.processes.length} proc · {formatCost(run.stats.totalCost)}
                      </div>
                    </button>
                  ))}
                </div>

                {/* Stats for active tab */}
                {singleStats && (
                  <div className="p-4 bg-gray-50 flex justify-around text-center text-sm">
                    <div><div className="text-lg font-bold text-green-700">{formatCost(singleStats.totalCost)}</div><div className="text-xs text-gray-500">Cost</div></div>
                    <div><div className="text-lg font-bold text-blue-700">{formatLatency(singleStats.totalLatencyMs)}</div><div className="text-xs text-gray-500">Latency</div></div>
                    <div><div className="text-lg font-bold text-purple-700">{(singleStats.totalInputTokens + singleStats.totalOutputTokens).toLocaleString()}</div><div className="text-xs text-gray-500">Tokens</div></div>
                    <div><div className="text-lg font-bold text-gray-700">{qaPairs.length}</div><div className="text-xs text-gray-500">Q&As</div></div>
                    <div><div className="text-lg font-bold text-gray-700">{processes.length}</div><div className="text-xs text-gray-500">Processes</div></div>
                  </div>
                )}
              </div>
            )}

            {/* Run another model */}
            <div className="bg-white rounded-xl shadow-sm border p-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-4">
                <span className="text-sm text-gray-500 shrink-0">Run another model:</span>
                <div className="flex-1">
                  <ModelSelector onAnalyze={runAnotherModel} analyzeLabel="🚀 Run" />
                </div>
              </div>
            </div>

            {/* Summary */}
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex justify-around text-center">
              <div><div className="text-2xl font-bold text-blue-700">{progress.totalChats || 0}</div><div className="text-xs text-blue-500">Chats</div></div>
              <div><div className="text-2xl font-bold text-blue-700">{progress.totalMessages || 0}</div><div className="text-xs text-blue-500">Messages</div></div>
              <div><div className="text-2xl font-bold text-green-700">{qaPairs.length}</div><div className="text-xs text-green-500">Q&A Pairs</div></div>
              <div><div className="text-2xl font-bold text-purple-700">{processes.length}</div><div className="text-xs text-purple-500">Processes</div></div>
            </div>

            {/* Business Profile */}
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

            {/* ── TONE PROFILE ── */}
            {toneProfile && (
              <div className="bg-white rounded-xl shadow-sm border p-6">
                <h2 className="text-lg font-semibold mb-4">🎭 Agent Tone Profile</h2>
                <div className="mb-4">
                  <span className="inline-block bg-purple-100 text-purple-800 px-4 py-2 rounded-full font-medium text-lg">
                    {toneProfile.overall}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
                  {(["formality", "warmth", "humor", "emoji", "responseSpeed"] as const).map((key) => (
                    <div key={key} className="text-center p-3 bg-gray-50 rounded-lg">
                      <div className="text-xs text-gray-500 capitalize mb-1">{key === "responseSpeed" ? "Response Speed" : key}</div>
                      <div className="font-medium text-sm">
                        {toneLabels[key]?.[toneProfile[key]] || toneProfile[key]}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-4 mb-4">
                  {toneProfile.greetingStyle && (
                    <div className="p-3 bg-green-50 rounded-lg">
                      <div className="text-xs text-gray-500 mb-1">👋 Typical Greeting</div>
                      <div className="text-sm font-medium">&ldquo;{toneProfile.greetingStyle}&rdquo;</div>
                    </div>
                  )}
                  {toneProfile.closingStyle && (
                    <div className="p-3 bg-blue-50 rounded-lg">
                      <div className="text-xs text-gray-500 mb-1">🤝 Typical Closing</div>
                      <div className="text-sm font-medium">&ldquo;{toneProfile.closingStyle}&rdquo;</div>
                    </div>
                  )}
                </div>
                {toneProfile.samplePhrases?.length > 0 && (
                  <div className="mb-3">
                    <div className="text-xs text-gray-500 mb-2">💬 Characteristic Phrases</div>
                    <div className="flex flex-wrap gap-2">
                      {toneProfile.samplePhrases.map((phrase, i) => (
                        <span key={i} className="bg-purple-50 text-purple-700 px-3 py-1 rounded-full text-sm">
                          &ldquo;{phrase}&rdquo;
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {toneProfile.languageNotes && (
                  <div className="text-xs text-gray-600 mt-2">📝 {toneProfile.languageNotes}</div>
                )}
              </div>
            )}

            {/* Q&A */}
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">💬 Q&A ({qaPairs.filter((q) => q.approved).length}/{qaPairs.length})</h2>
                <button onClick={() => setQaPairs((p) => p.map((qa) => ({ ...qa, approved: true })))} className="text-sm text-blue-600 hover:underline">Approve All</button>
              </div>
              {qaPairs.length === 0 ? (
                <div className="text-center py-8 text-gray-600">
                  <p className="text-lg mb-2">No Q&A pairs extracted</p>
                  <p className="text-sm">Try running a different model — some models extract more Q&A patterns than others.</p>
                </div>
              ) : (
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
                          <span className="text-xs text-gray-600">{Math.round(qa.confidence * 100)}%</span>
                          <button onClick={() => toggleEdit("qa", idx)} className="text-gray-600 hover:text-blue-600">✏️</button>
                          <button onClick={() => toggleQA(idx)} className={`w-6 h-6 rounded border-2 flex items-center justify-center transition ${qa.approved ? "bg-green-500 border-green-500 text-white" : "border-gray-300"}`}>
                            {qa.approved && "✓"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Processes */}
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">⚡ Processes ({processes.filter((p) => p.approved).length}/{processes.length})</h2>
                <button onClick={() => setProcesses((p) => p.map((pr) => ({ ...pr, approved: true })))} className="text-sm text-blue-600 hover:underline">Approve All</button>
              </div>
              {processes.length === 0 ? (
                <div className="text-center py-8 text-gray-600">
                  <p className="text-lg mb-2">No processes extracted</p>
                  <p className="text-sm">Try a different model for potentially better extraction.</p>
                </div>
              ) : (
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
                          <button onClick={() => toggleEdit("process", idx)} className="text-gray-600 hover:text-blue-600">✏️</button>
                          <button onClick={() => toggleProcess(idx)} className={`w-6 h-6 rounded border-2 flex items-center justify-center transition ${proc.approved ? "bg-green-500 border-green-500 text-white" : "border-gray-300"}`}>
                            {proc.approved && "✓"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="text-center pb-12">
              <button onClick={saveAndCreateAgent} className="bg-blue-600 hover:bg-blue-700 text-white px-10 py-4 rounded-xl font-medium transition text-lg shadow-lg hover:shadow-xl">
                ✨ Save & Create Agent
                <span className="block text-sm opacity-80 mt-1">
                  {qaPairs.filter((q) => q.approved).length} Q&As + {processes.filter((p) => p.approved).length} processes{toneProfile ? " + tone" : ""}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
