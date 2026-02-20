"use client";

import { useState } from "react";

type Step = "connect" | "scanning" | "analyzing" | "review";

interface QAPair {
  id: string;
  question: string;
  answer: string;
  category: string;
  confidence: number;
  approved: boolean;
}

interface BusinessProcess {
  id: string;
  name: string;
  description: string;
  steps: string[];
  triggerPhrases: string[];
  category: string;
  confidence: number;
  approved: boolean;
}

export default function AnalyzerPage() {
  const [step, setStep] = useState<Step>("connect");
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [qaPairs, setQaPairs] = useState<QAPair[]>([]);
  const [processes, setProcesses] = useState<BusinessProcess[]>([]);
  const [businessProfile, setBusinessProfile] = useState<Record<string, unknown>>({});

  const connectWhatsApp = async () => {
    const res = await fetch("/api/analyzer/connect", { method: "POST" });
    const data = await res.json();
    setSessionId(data.sessionId);
    if (data.qrCode) {
      setQrCode(data.qrCode);
    }
    if (data.ready) {
      setStep("scanning");
    }
  };

  const startAnalysis = async () => {
    if (!sessionId) return;
    setStep("analyzing");
    const res = await fetch("/api/analyzer/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    const data = await res.json();
    if (data.qaPairs) {
      setQaPairs(data.qaPairs);
      setProcesses(data.processes || []);
      setBusinessProfile(data.businessProfile || {});
      setStep("review");
    }
  };

  const toggleQA = (id: string) => {
    setQaPairs((prev) =>
      prev.map((qa) => (qa.id === id ? { ...qa, approved: !qa.approved } : qa))
    );
  };

  const toggleProcess = (id: string) => {
    setProcesses((prev) =>
      prev.map((p) => (p.id === id ? { ...p, approved: !p.approved } : p))
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">
          Auto Agent Analyzer
        </h1>
        <p className="text-gray-600 mb-8">
          Connect your WhatsApp to automatically discover your business Q&A and
          processes.
        </p>

        {/* Progress Steps */}
        <div className="flex items-center gap-4 mb-12">
          {(["connect", "scanning", "analyzing", "review"] as Step[]).map(
            (s, i) => (
              <div key={s} className="flex items-center gap-2">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                    step === s
                      ? "bg-blue-600 text-white"
                      : i < ["connect", "scanning", "analyzing", "review"].indexOf(step)
                      ? "bg-green-500 text-white"
                      : "bg-gray-200 text-gray-500"
                  }`}
                >
                  {i + 1}
                </div>
                <span className="text-sm text-gray-700 capitalize">{s}</span>
                {i < 3 && <div className="w-12 h-px bg-gray-300" />}
              </div>
            )
          )}
        </div>

        {/* Step: Connect */}
        {step === "connect" && (
          <div className="bg-white rounded-xl shadow-sm border p-8 text-center">
            <div className="text-6xl mb-4">📱</div>
            <h2 className="text-xl font-semibold mb-2">
              Connect Your WhatsApp
            </h2>
            <p className="text-gray-600 mb-6">
              Scan the QR code with your WhatsApp to let us analyze your
              customer conversations.
            </p>
            {qrCode ? (
              <div className="inline-block p-4 bg-white border-2 rounded-lg mb-4">
                {/* QR code would be rendered here */}
                <pre className="text-xs">{qrCode.slice(0, 50)}...</pre>
              </div>
            ) : (
              <button
                onClick={connectWhatsApp}
                className="bg-green-500 hover:bg-green-600 text-white px-6 py-3 rounded-lg font-medium transition"
              >
                Connect WhatsApp
              </button>
            )}
          </div>
        )}

        {/* Step: Scanning */}
        {step === "scanning" && (
          <div className="bg-white rounded-xl shadow-sm border p-8 text-center">
            <div className="text-6xl mb-4 animate-pulse">🔍</div>
            <h2 className="text-xl font-semibold mb-2">
              Scanning Conversations
            </h2>
            <p className="text-gray-600 mb-6">
              Reading your WhatsApp messages to understand your business...
            </p>
            <button
              onClick={startAnalysis}
              className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-lg font-medium transition"
            >
              Start Analysis
            </button>
          </div>
        )}

        {/* Step: Analyzing */}
        {step === "analyzing" && (
          <div className="bg-white rounded-xl shadow-sm border p-8 text-center">
            <div className="text-6xl mb-4 animate-spin">⚙️</div>
            <h2 className="text-xl font-semibold mb-2">
              AI is Analyzing...
            </h2>
            <p className="text-gray-600">
              Extracting Q&A pairs and business processes from your
              conversations. This may take a few minutes.
            </p>
          </div>
        )}

        {/* Step: Review */}
        {step === "review" && (
          <div className="space-y-8">
            {/* Business Profile */}
            {Object.keys(businessProfile).length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border p-6">
                <h2 className="text-xl font-semibold mb-4">
                  📋 Business Profile (Auto-Detected)
                </h2>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  {Object.entries(businessProfile).map(([key, value]) => (
                    <div key={key}>
                      <span className="font-medium text-gray-500 capitalize">
                        {key}:
                      </span>{" "}
                      <span className="text-gray-900">
                        {Array.isArray(value) ? value.join(", ") : String(value)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Q&A Pairs */}
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <h2 className="text-xl font-semibold mb-4">
                💬 Extracted Q&A ({qaPairs.length})
              </h2>
              <div className="space-y-3">
                {qaPairs.map((qa) => (
                  <div
                    key={qa.id}
                    className={`border rounded-lg p-4 cursor-pointer transition ${
                      qa.approved
                        ? "border-green-300 bg-green-50"
                        : "border-gray-200 hover:border-blue-300"
                    }`}
                    onClick={() => toggleQA(qa.id)}
                  >
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <p className="font-medium text-gray-900">
                          Q: {qa.question}
                        </p>
                        <p className="text-gray-600 mt-1">A: {qa.answer}</p>
                      </div>
                      <div className="flex items-center gap-2 ml-4">
                        <span className="text-xs px-2 py-1 bg-gray-100 rounded">
                          {qa.category}
                        </span>
                        <span className="text-xs text-gray-400">
                          {Math.round(qa.confidence * 100)}%
                        </span>
                        <input
                          type="checkbox"
                          checked={qa.approved}
                          readOnly
                          className="w-5 h-5"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Processes */}
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <h2 className="text-xl font-semibold mb-4">
                ⚡ Extracted Processes ({processes.length})
              </h2>
              <div className="space-y-3">
                {processes.map((proc) => (
                  <div
                    key={proc.id}
                    className={`border rounded-lg p-4 cursor-pointer transition ${
                      proc.approved
                        ? "border-green-300 bg-green-50"
                        : "border-gray-200 hover:border-blue-300"
                    }`}
                    onClick={() => toggleProcess(proc.id)}
                  >
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <p className="font-medium text-gray-900">
                          {proc.name}
                        </p>
                        <p className="text-gray-600 text-sm mt-1">
                          {proc.description}
                        </p>
                        <div className="mt-2">
                          <p className="text-xs font-medium text-gray-500">
                            Steps:
                          </p>
                          <ol className="text-xs text-gray-600 ml-4 list-decimal">
                            {proc.steps.map((s, i) => (
                              <li key={i}>{s}</li>
                            ))}
                          </ol>
                        </div>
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
                      <div className="flex items-center gap-2 ml-4">
                        <span className="text-xs px-2 py-1 bg-gray-100 rounded">
                          {proc.category}
                        </span>
                        <input
                          type="checkbox"
                          checked={proc.approved}
                          readOnly
                          className="w-5 h-5"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Save Button */}
            <div className="text-center">
              <button className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-3 rounded-lg font-medium transition text-lg">
                Save & Create Agent →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
