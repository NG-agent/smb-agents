import OpenAI from "openai";
import type { WAMessage } from "./whatsapp";

const openai = new OpenAI();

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
  // Sort each chat by timestamp
  for (const [, msgs] of grouped) {
    msgs.sort((a, b) => a.timestamp - b.timestamp);
  }
  return grouped;
}

/**
 * Format a chat thread for the LLM
 */
function formatThread(messages: WAMessage[]): string {
  return messages
    .map((m) => `[${m.fromMe ? "BUSINESS" : "CUSTOMER"}] ${m.body}`)
    .join("\n");
}

/**
 * Analyze a batch of conversation threads
 */
export async function analyzeConversations(
  messages: WAMessage[],
  model = "gpt-4o"
): Promise<AnalysisResult> {
  const grouped = groupByChat(messages);
  const threads = Array.from(grouped.values());

  // Process in batches to stay within context limits
  const BATCH_SIZE = 20;
  const allResults: AnalysisResult[] = [];

  for (let i = 0; i < threads.length; i += BATCH_SIZE) {
    const batch = threads.slice(i, i + BATCH_SIZE);
    const formattedThreads = batch
      .map(
        (thread, idx) =>
          `--- CONVERSATION ${i + idx + 1} (${thread[0]?.chatName || "Unknown"}) ---\n${formatThread(thread)}`
      )
      .join("\n\n");

    const result = await analyzeBatch(formattedThreads, model);
    allResults.push(result);
  }

  return mergeResults(allResults);
}

async function analyzeBatch(
  conversations: string,
  model: string
): Promise<AnalysisResult> {
  const response = await openai.chat.completions.create({
    model,
    temperature: 0.2,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: `You are a business analyst AI. Analyze WhatsApp conversations between a BUSINESS and their CUSTOMERS.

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

Be thorough but avoid duplicates. Merge similar Q&As. Only include processes you see evidence for.`,
      },
      {
        role: "user",
        content: `Analyze these customer conversations:\n\n${conversations}`,
      },
    ],
  });

  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("Empty LLM response");

  return JSON.parse(content) as AnalysisResult;
}

/**
 * Merge multiple batch results, deduplicating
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
    // Take the most complete business profile
    if (result.businessProfile) {
      merged.businessProfile = {
        ...merged.businessProfile,
        ...Object.fromEntries(
          Object.entries(result.businessProfile).filter(([, v]) => v != null)
        ),
      };
    }
  }

  // TODO: deduplicate similar Q&As and processes with a second LLM pass
  return merged;
}
