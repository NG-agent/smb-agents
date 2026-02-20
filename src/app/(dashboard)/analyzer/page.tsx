"use client";

import { useState, useEffect, useCallback } from "react";

type Phase = "connect" | "scanning" | "analyzing" | "review";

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
  chatName?: string;
  messagesFound?: number;
  totalMessages?: number;
  totalChats?: number;
}

interface ConnectionState {
  status: string;
  qrCode?: string;
  error?: string;
}

export default function AnalyzerPage() {
  const [phase, setPhase] = useState<Phase>("connect");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionState>({ status: "idle" });
  const [progress, setProgress] = useState<Progress>({ phase: "idle" });
  const [qaPairs, setQaPairs] = useState<QAPair[]>([]);
  const [processes, setProcesses] = useState<BusinessProcess[]>([]);
  const [businessProfile, setBusinessProfile] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Generate QR code as data URL
  const generateQrImage = useCallback(async (qrString: string) => {
    // Using canvas-based QR rendering on client side
    const QRCode = (await import("qrcode")).default;
    const url = await QRCode.toDataURL(qrString, {
      width: 256,
      margin: 2,
      color: { dark: "#000000", light: "#FFFFFF" },
    });
    setQrDataUrl(url);
  }, []);

  // Poll status when we have a session
  useEffect(() => {
    if (!sessionId) return;
    if (phase === "review") return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/analyzer/status?sessionId=${sessionId}`);
        const data = await res.json();

        setConnection(data.connection);
        setProgress(data.progress);

        if (data.connection?.qrCode && data.connection.status === "qr") {
          generateQrImage(data.connection.qrCode);
        }

        if (data.connection?.status === "ready" && phase === "connect") {
          setPhase("scanning");
        }

        if (data.hasResult) {
          // Fetch full results
          const resResults = await fetch(
            `/api/analyzer/results?sessionId=${sessionId}`
          );
          const results = await resResults.json();
          if (results.result) {
            setQaPairs(
              results.result.qaPairs.map((qa: Omit<QAPair, "approved" | "editing">) => ({
                ...qa,
                approved: qa.confidence >= 0.7,
                editing: false,
              }))
            );
            setProcesses(
              results.result.processes.map((p: Omit<BusinessProcess, "approved" | "editing">) => ({
                ...p,
                approved: p.confidence >= 0.7,
                editing: false,
              }))
            );
            setBusinessProfile(results.result.businessProfile || {});
            setPhase("review");
          }
        }

        if (data.error) {
          setError(data.error);
        }
      } catch {
        // ignore poll errors
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [sessionId, phase, generateQrImage]);

  const connectWhatsApp = async () => {
    setError(null);
    try {
      const res = await fetch("/api/analyzer/connect", { method: "POST" });
      const data = await res.json();
      if (data.error) {
        setError(data.error);
        return;
      }
      setSessionId(data.sessionId);
      setConnection(data.connection);
      if (data.connection?.qrCode) {
        generateQrImage(data.connection.qrCode);
      }
      if (data.connection?.status === "ready") {
        setPhase("scanning");
      }
    } catch (err) {
      setError(String(err));
    }
  };

  const startAnalysis = async () => {
    if (!sessionId) return;
    setPhase("analyzing");
    try {
      await fetch("/api/analyzer/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, daysBack: 90 }),
      });
    } catch (err) {
      setError(String(err));
    }
  };

  const toggleQA = (idx: number) => {
    setQaPairs((prev) =>
      prev.map((qa, i) =>
        i === idx ? { ...qa, approved: !qa.approved } : qa
      )
    );
  };

  const toggleProcess = (idx: number) => {
    setProcesses((prev) =>
      prev.map((p, i) =>
        i === idx ? { ...p, approved: !p.approved } : p
      )
    );
  };

  const updateQA = (idx: number, field: "question" | "answer", value: string) => {
    setQaPairs((prev) =>
      prev.map((qa, i) => (i === idx ? { ...qa, [field]: value } : qa))
    );
  };

  const updateProcess = (idx: number, field: "name" | "description", value: string) => {
    setProcesses((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p))
    );
  };

  const toggleEdit = (type: "qa" | "process", idx: number) => {
    if (type === "qa") {
      setQaPairs((prev) =>
        prev.map((qa, i) =>
          i === idx ? { ...qa, editing: !qa.editing } : qa
        )
      );
    } else {
      setProcesses((prev) =>
        prev.map((p, i) =>
          i === idx ? { ...p, editing: !p.editing } : p
        )
      );
    }
  };

  const saveAndCreateAgent = async () => {
    const approved = {
      qaPairs: qaPairs.filter((qa) => qa.approved),
      processes: processes.filter((p) => p.approved),
      businessProfile,
    };
    // TODO: POST to /api/agents/create with approved data
    console.log("Creating agent with:", approved);
    alert(`Agent will be created with ${approved.qaPairs.length} Q&As and ${approved.processes.length} processes.`);
  };

  const stepIndex = ["connect", "scanning", "analyzing", "review"].indexOf(phase);

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">
          🔍 Auto Agent Analyzer
        </h1>
        <p className="text-gray-600 mb-8">
          Connect your WhatsApp to automatically discover your business Q&A and
          processes.
        </p>

        {/* Error Banner */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6 flex justify-between items-center">
            <span className="text-red-700">{error}</span>
            <button onClick={() => setError(null)} className="text-red-500 hover:text-red-700">✕</button>
          </div>
        )}

        {/* Progress Steps */}
        <div className="flex items-center gap-4 mb-12">
          {(["Connect", "Scan", "Analyze", "Review"] as const).map((label, i) => (
            <div key={label} className="flex items-center gap-2">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium transition-colors ${
                  i === stepIndex
                    ? "bg-blue-600 text-white"
                    : i < stepIndex
                    ? "bg-green-500 text-white"
                    : "bg-gray-200 text-gray-500"
                }`}
              >
                {i < stepIndex ? "✓" : i + 1}
              </div>
              <span className="text-sm text-gray-700">{label}</span>
              {i < 3 && <div className="w-12 h-px bg-gray-300" />}
            </div>
          ))}
        </div>

        {/* ── Step: Connect ── */}
        {phase === "connect" && (
          <div className="bg-white rounded-xl shadow-sm border p-8 text-center">
            <div className="text-6xl mb-4">📱</div>
            <h2 className="text-xl font-semibold mb-2">Connect Your WhatsApp</h2>
            <p className="text-gray-600 mb-6">
              Scan the QR code with your WhatsApp to analyze your customer conversations.
            </p>

            {qrDataUrl ? (
              <div className="space-y-4">
                <img
                  src={qrDataUrl}
                  alt="WhatsApp QR Code"
                  className="mx-auto rounded-lg shadow-md"
                  width={256}
                  height={256}
                />
                <p className="text-sm text-gray-500">
                  Open WhatsApp → Settings → Linked Devices → Link a Device
                </p>
                <div className="flex items-center justify-center gap-2 text-blue-600">
                  <div className="w-2 h-2 bg-blue-600 rounded-full animate-pulse" />
                  Waiting for scan...
                </div>
              </div>
            ) : (
              <button
                onClick={connectWhatsApp}
                disabled={connection.status === "connecting"}
                className="bg-green-500 hover:bg-green-600 disabled:bg-green-300 text-white px-6 py-3 rounded-lg font-medium transition"
              >
                {connection.status === "connecting" ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Connecting...
                  </span>
                ) : (
                  "Connect WhatsApp"
                )}
              </button>
            )}
          </div>
        )}

        {/* ── Step: Scanning (Ready - Start Analysis) ── */}
        {phase === "scanning" && (
          <div className="bg-white rounded-xl shadow-sm border p-8 text-center">
            <div className="text-6xl mb-4">✅</div>
            <h2 className="text-xl font-semibold mb-2">WhatsApp Connected!</h2>
            <p className="text-gray-600 mb-6">
              Ready to scan your conversations and extract business knowledge.
            </p>
            <div className="mb-6 text-sm text-gray-500">
              We&apos;ll read your last 90 days of customer chats (1-on-1 only, no groups).
            </div>
            <button
              onClick={startAnalysis}
              className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-lg font-medium transition text-lg"
            >
              🚀 Start Analysis
            </button>
          </div>
        )}

        {/* ── Step: Analyzing ── */}
        {phase === "analyzing" && (
          <div className="bg-white rounded-xl shadow-sm border p-8">
            <div className="text-center mb-8">
              <div className="text-6xl mb-4 animate-pulse">🤖</div>
              <h2 className="text-xl font-semibold mb-2">Analyzing Conversations...</h2>
            </div>

            {/* Progress Details */}
            <div className="max-w-md mx-auto space-y-4">
              {progress.phase === "fetching" && (
                <>
                  <div className="flex justify-between text-sm text-gray-600">
                    <span>Fetching messages...</span>
                    <span>
                      {progress.current}/{progress.total} chats
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-blue-600 h-2 rounded-full transition-all"
                      style={{
                        width: `${progress.total ? (progress.current! / progress.total) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  {progress.chatName && (
                    <p className="text-xs text-gray-400 text-center">
                      Reading: {progress.chatName} ({progress.messagesFound} messages)
                    </p>
                  )}
                </>
              )}

              {progress.phase === "analyzing" && (
                <>
                  <div className="flex justify-between text-sm text-gray-600">
                    <span>AI is analyzing...</span>
                    <span>
                      {progress.totalMessages} messages from {progress.totalChats} chats
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div className="bg-purple-600 h-2 rounded-full animate-pulse w-full" />
                  </div>
                  <p className="text-xs text-gray-400 text-center">
                    Extracting Q&A pairs and business processes...
                  </p>
                </>
              )}
            </div>
          </div>
        )}

        {/* ── Step: Review ── */}
        {phase === "review" && (
          <div className="space-y-8">
            {/* Stats Banner */}
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex justify-around text-center">
              <div>
                <div className="text-2xl font-bold text-blue-700">{progress.totalChats || 0}</div>
                <div className="text-xs text-blue-500">Chats Analyzed</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-blue-700">{progress.totalMessages || 0}</div>
                <div className="text-xs text-blue-500">Messages Read</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-green-700">{qaPairs.length}</div>
                <div className="text-xs text-green-500">Q&A Pairs</div>
              </div>
              <div>
                <div className="text-2xl font-bold text-purple-700">{processes.length}</div>
                <div className="text-xs text-purple-500">Processes</div>
              </div>
            </div>

            {/* Business Profile */}
            {Object.keys(businessProfile).length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border p-6">
                <h2 className="text-lg font-semibold mb-4">📋 Business Profile (Auto-Detected)</h2>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  {Object.entries(businessProfile).map(([key, value]) =>
                    value ? (
                      <div key={key} className="flex gap-2">
                        <span className="font-medium text-gray-500 capitalize min-w-[80px]">
                          {key}:
                        </span>
                        <span className="text-gray-900">
                          {Array.isArray(value) ? value.join(", ") : String(value)}
                        </span>
                      </div>
                    ) : null
                  )}
                </div>
              </div>
            )}

            {/* Q&A Pairs */}
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">
                  💬 Q&A Pairs ({qaPairs.filter((q) => q.approved).length}/{qaPairs.length} approved)
                </h2>
                <button
                  onClick={() =>
                    setQaPairs((prev) => prev.map((qa) => ({ ...qa, approved: true })))
                  }
                  className="text-sm text-blue-600 hover:underline"
                >
                  Approve All
                </button>
              </div>

              <div className="space-y-3">
                {qaPairs.map((qa, idx) => (
                  <div
                    key={idx}
                    className={`border rounded-lg p-4 transition ${
                      qa.approved
                        ? "border-green-300 bg-green-50"
                        : "border-gray-200"
                    }`}
                  >
                    <div className="flex justify-between items-start gap-4">
                      <div className="flex-1">
                        {qa.editing ? (
                          <div className="space-y-2">
                            <input
                              className="w-full border rounded px-3 py-1.5 text-sm"
                              value={qa.question}
                              onChange={(e) => updateQA(idx, "question", e.target.value)}
                              placeholder="Question"
                            />
                            <textarea
                              className="w-full border rounded px-3 py-1.5 text-sm"
                              value={qa.answer}
                              onChange={(e) => updateQA(idx, "answer", e.target.value)}
                              rows={3}
                              placeholder="Answer"
                            />
                          </div>
                        ) : (
                          <>
                            <p className="font-medium text-gray-900 text-sm">
                              Q: {qa.question}
                            </p>
                            <p className="text-gray-600 text-sm mt-1">
                              A: {qa.answer}
                            </p>
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs px-2 py-0.5 bg-gray-100 rounded">
                          {qa.category}
                        </span>
                        <span className="text-xs text-gray-400">
                          {Math.round(qa.confidence * 100)}%
                        </span>
                        <button
                          onClick={() => toggleEdit("qa", idx)}
                          className="text-gray-400 hover:text-blue-600 text-sm"
                          title="Edit"
                        >
                          ✏️
                        </button>
                        <button
                          onClick={() => toggleQA(idx)}
                          className={`w-6 h-6 rounded border-2 flex items-center justify-center transition ${
                            qa.approved
                              ? "bg-green-500 border-green-500 text-white"
                              : "border-gray-300"
                          }`}
                        >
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
                <h2 className="text-lg font-semibold">
                  ⚡ Business Processes ({processes.filter((p) => p.approved).length}/{processes.length} approved)
                </h2>
                <button
                  onClick={() =>
                    setProcesses((prev) => prev.map((p) => ({ ...p, approved: true })))
                  }
                  className="text-sm text-blue-600 hover:underline"
                >
                  Approve All
                </button>
              </div>

              <div className="space-y-3">
                {processes.map((proc, idx) => (
                  <div
                    key={idx}
                    className={`border rounded-lg p-4 transition ${
                      proc.approved
                        ? "border-green-300 bg-green-50"
                        : "border-gray-200"
                    }`}
                  >
                    <div className="flex justify-between items-start gap-4">
                      <div className="flex-1">
                        {proc.editing ? (
                          <div className="space-y-2">
                            <input
                              className="w-full border rounded px-3 py-1.5 text-sm font-medium"
                              value={proc.name}
                              onChange={(e) => updateProcess(idx, "name", e.target.value)}
                            />
                            <textarea
                              className="w-full border rounded px-3 py-1.5 text-sm"
                              value={proc.description}
                              onChange={(e) =>
                                updateProcess(idx, "description", e.target.value)
                              }
                              rows={2}
                            />
                          </div>
                        ) : (
                          <>
                            <p className="font-medium text-gray-900">{proc.name}</p>
                            <p className="text-gray-600 text-sm mt-1">{proc.description}</p>
                          </>
                        )}

                        {/* Steps */}
                        <div className="mt-3">
                          <p className="text-xs font-medium text-gray-500 mb-1">Steps:</p>
                          <ol className="text-xs text-gray-600 ml-4 list-decimal space-y-0.5">
                            {proc.steps.map((s, i) => (
                              <li key={i}>{s}</li>
                            ))}
                          </ol>
                        </div>

                        {/* Trigger Phrases */}
                        <div className="mt-2 flex flex-wrap gap-1">
                          {proc.triggerPhrases.map((phrase, i) => (
                            <span
                              key={i}
                              className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded"
                            >
                              &quot;{phrase}&quot;
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs px-2 py-0.5 bg-gray-100 rounded">
                          {proc.category}
                        </span>
                        <button
                          onClick={() => toggleEdit("process", idx)}
                          className="text-gray-400 hover:text-blue-600 text-sm"
                        >
                          ✏️
                        </button>
                        <button
                          onClick={() => toggleProcess(idx)}
                          className={`w-6 h-6 rounded border-2 flex items-center justify-center transition ${
                            proc.approved
                              ? "bg-green-500 border-green-500 text-white"
                              : "border-gray-300"
                          }`}
                        >
                          {proc.approved && "✓"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Save Button */}
            <div className="text-center pb-12">
              <button
                onClick={saveAndCreateAgent}
                className="bg-blue-600 hover:bg-blue-700 text-white px-10 py-4 rounded-xl font-medium transition text-lg shadow-lg hover:shadow-xl"
              >
                ✨ Save & Create Agent
                <span className="block text-sm opacity-80 mt-1">
                  {qaPairs.filter((q) => q.approved).length} Q&As + {processes.filter((p) => p.approved).length} processes
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
