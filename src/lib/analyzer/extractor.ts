import { callLLM, callLLMComparison, type LLMResponse } from "./llm-client";
import type { WAMessage } from "./whatsapp";

export interface ExtractedQAItem {
  question: string;
  answer: string;
  category: string;
  confidence: number;
  sourceExamples: string[];
}

export interface ExtractedProcessItem {
  name: string;
  description: string;
  steps: string[];
  triggerPhrases: string[];
  category: string;
  confidence: number;
  sourceExamples: string[];
}

export interface AnalysisResult {
  qaPairs: ExtractedQAItem[];
  processes: ExtractedProcessItem[];
  businessProfile: {
    name?: string;
    industry?: string;
    services?: string[];
    hours?: string;
    location?: string;
    language?: string;
  };
}

export interface AnalysisRunStats {
  model: string;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCost: number;
  totalLatencyMs: number;
  batchCount: number;
}

export interface ComparisonResult {
  model: string;
  result: AnalysisResult;
  stats: AnalysisRunStats;
}

const SYSTEM_PROMPT = `You are a business analyst AI. Analyze WhatsApp conversations between a BUSINESS and their CUSTOMERS.

Extract:
1. **Q&A Pairs**: Common questions customers ask and how the business typically answers. Generalize — don't include customer-specific details. Group similar questions.
2. **Business Processes**: Actions/workflows customers can initiate (e.g., book appointment, cancel order, make reservation, request quote). Include the typical steps.
3. **Business Profile**: Infer the business name, industry, services offered, hours, location, primary language.

Return JSON:
{
  "qaPairs": [
    {
      "question": "generalized customer question",
      "answer": "typical business response",
      "category": "pricing|hours|services|policies|location|other",
      "confidence": 0.0-1.0,
      "sourceExamples": ["brief excerpt showing this pattern"]
    }
  ],
  "processes": [
    {
      "name": "Process Name",
      "description": "what this process does",
      "steps": ["step 1", "step 2"],
      "triggerPhrases": ["phrases customers use to start this"],
      "category": "booking|cancellation|inquiry|order|support|other",
      "confidence": 0.0-1.0,
      "sourceExamples": ["brief excerpt showing this process"]
    }
  ],
  "businessProfile": {
    "name": "inferred business name or null",
    "industry": "inferred industry",
    "services": ["list of services"],
    "hours": "business hours if mentioned",
    "location": "location if mentioned",
    "language": "primary language of conversations"
  }
}

CRITICAL: Respond in the SAME LANGUAGE as the conversations. If conversations are in Hebrew, ALL output (questions, answers, process names, descriptions, steps, trigger phrases) MUST be in Hebrew. If mixed languages, use the dominant language. Only the JSON keys and category values should remain in English.

Be thorough but avoid duplicates. Merge similar Q&As. Only include processes you see evidence for.`;

/**
 * Group messages by chat into conversation threads
 */
function groupByChat(messages: WAMessage[]): Map<string, WAMessage[]> {
  const grouped = new Map<string, WAMessage[]>();
  for (const msg of messages) {
    const key = msg.chatId;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(msg);
  }
  for (const [, msgs] of grouped) {
    msgs.sort((a, b) => a.timestamp - b.timestamp);
  }
  return grouped;
}

function formatThread(messages: WAMessage[]): string {
  return messages
    .map((m) => `[${m.fromMe ? "BUSINESS" : "CUSTOMER"}] ${m.body}`)
    .join("\n");
}

function buildBatches(messages: WAMessage[], batchSize = 20): string[] {
  const grouped = groupByChat(messages);
  const threads = Array.from(grouped.values());
  const batches: string[] = [];

  for (let i = 0; i < threads.length; i += batchSize) {
    const batch = threads.slice(i, i + batchSize);
    batches.push(
      batch
        .map(
          (thread, idx) =>
            `--- CONVERSATION ${i + idx + 1} (${thread[0]?.chatName || "Unknown"}) ---\n${formatThread(thread)}`
        )
        .join("\n\n")
    );
  }

  return batches;
}

/**
 * Analyze conversations with a single model
 */
export async function analyzeConversations(
  messages: WAMessage[],
  model = "google/gemini-2.0-flash-001",
  onProgress?: (batch: number, total: number) => void
): Promise<{ result: AnalysisResult; stats: AnalysisRunStats }> {
  const batches = buildBatches(messages);
  const allResults: AnalysisResult[] = [];
  const stats: AnalysisRunStats = {
    model,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCost: 0,
    totalLatencyMs: 0,
    batchCount: batches.length,
  };

  for (let i = 0; i < batches.length; i++) {
    onProgress?.(i + 1, batches.length);

    const response = await callLLM(
      model,
      SYSTEM_PROMPT,
      `Analyze these customer conversations:\n\n${batches[i]}`
    );

    stats.totalInputTokens += response.usage.inputTokens;
    stats.totalOutputTokens += response.usage.outputTokens;
    stats.totalCost += response.estimatedCost;
    stats.totalLatencyMs += response.latencyMs;

    try {
      const parsed = JSON.parse(response.content) as AnalysisResult;
      allResults.push(parsed);
    } catch {
      console.error(`Failed to parse LLM response for batch ${i + 1}`);
    }
  }

  return { result: mergeResults(allResults), stats };
}

/**
 * Run analysis with multiple models in parallel for comparison
 */
export async function analyzeConversationsComparison(
  messages: WAMessage[],
  models: string[],
  onProgress?: (model: string, batch: number, total: number) => void
): Promise<ComparisonResult[]> {
  const batches = buildBatches(messages);
  const comparisons: ComparisonResult[] = [];

  // Run each model independently
  const promises = models.map(async (model) => {
    const allResults: AnalysisResult[] = [];
    const stats: AnalysisRunStats = {
      model,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCost: 0,
      totalLatencyMs: 0,
      batchCount: batches.length,
    };

    for (let i = 0; i < batches.length; i++) {
      onProgress?.(model, i + 1, batches.length);

      try {
        const response = await callLLM(
          model,
          SYSTEM_PROMPT,
          `Analyze these customer conversations:\n\n${batches[i]}`
        );

        stats.totalInputTokens += response.usage.inputTokens;
        stats.totalOutputTokens += response.usage.outputTokens;
        stats.totalCost += response.estimatedCost;
        stats.totalLatencyMs += response.latencyMs;

        const parsed = JSON.parse(response.content) as AnalysisResult;
        allResults.push(parsed);
      } catch (err) {
        console.error(`Model ${model} failed on batch ${i + 1}:`, err);
      }
    }

    return {
      model,
      result: mergeResults(allResults),
      stats,
    };
  });

  const results = await Promise.allSettled(promises);
  for (const r of results) {
    if (r.status === "fulfilled") {
      comparisons.push(r.value);
    }
  }

  return comparisons;
}

/**
 * Merge multiple batch results
 */
function mergeResults(results: AnalysisResult[]): AnalysisResult {
  const merged: AnalysisResult = {
    qaPairs: [],
    processes: [],
    businessProfile: {},
  };

  for (const result of results) {
    merged.qaPairs.push(...(result.qaPairs || []));
    merged.processes.push(...(result.processes || []));
    if (result.businessProfile) {
      merged.businessProfile = {
        ...merged.businessProfile,
        ...Object.fromEntries(
          Object.entries(result.businessProfile).filter(([, v]) => v != null)
        ),
      };
    }
  }

  return merged;
}
