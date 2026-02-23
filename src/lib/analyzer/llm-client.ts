import OpenAI from "openai";

export interface LLMModel {
  id: string;
  name: string;
  provider: string;
  costPer1kInput: number;  // USD per 1k input tokens
  costPer1kOutput: number; // USD per 1k output tokens
}

// Popular models via OpenRouter
export const AVAILABLE_MODELS: LLMModel[] = [
  {
    id: "google/gemini-2.0-flash-001",
    name: "Gemini 2.0 Flash",
    provider: "Google",
    costPer1kInput: 0.0001,
    costPer1kOutput: 0.0004,
  },
  {
    id: "google/gemini-2.0-flash-lite-001",
    name: "Gemini 2.0 Flash Lite",
    provider: "Google",
    costPer1kInput: 0.00005,
    costPer1kOutput: 0.0002,
  },
  {
    id: "anthropic/claude-3.5-haiku",
    name: "Claude 3.5 Haiku",
    provider: "Anthropic",
    costPer1kInput: 0.0008,
    costPer1kOutput: 0.004,
  },
  {
    id: "anthropic/claude-3.5-sonnet",
    name: "Claude 3.5 Sonnet",
    provider: "Anthropic",
    costPer1kInput: 0.003,
    costPer1kOutput: 0.015,
  },
  {
    id: "openai/gpt-4o-mini",
    name: "GPT-4o Mini",
    provider: "OpenAI",
    costPer1kInput: 0.00015,
    costPer1kOutput: 0.0006,
  },
  {
    id: "openai/gpt-4o",
    name: "GPT-4o",
    provider: "OpenAI",
    costPer1kInput: 0.0025,
    costPer1kOutput: 0.01,
  },
  {
    id: "meta-llama/llama-3.3-70b-instruct",
    name: "Llama 3.3 70B",
    provider: "Meta",
    costPer1kInput: 0.0003,
    costPer1kOutput: 0.0004,
  },
  {
    id: "deepseek/deepseek-chat",
    name: "DeepSeek V3",
    provider: "DeepSeek",
    costPer1kInput: 0.00014,
    costPer1kOutput: 0.00028,
  },
];

export interface LLMResponse {
  content: string;
  model: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
  estimatedCost: number;
}

/**
 * Create an OpenRouter-compatible client
 */
function getClient(): OpenAI {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY not set");

  return new OpenAI({
    baseURL: "https://openrouter.ai/api/v1",
    apiKey,
    defaultHeaders: {
      "HTTP-Referer": process.env.APP_URL || "http://localhost:3000",
      "X-Title": "SMB Agents Analyzer",
    },
  });
}

/**
 * Call an LLM via OpenRouter
 */
export async function callLLM(
  model: string,
  systemPrompt: string,
  userPrompt: string
): Promise<LLMResponse> {
  const client = getClient();
  const modelInfo = AVAILABLE_MODELS.find((m) => m.id === model);

  const start = Date.now();

  const response = await client.chat.completions.create({
    model,
    temperature: 0.2,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  });

  const latencyMs = Date.now() - start;
  const usage = response.usage;
  const inputTokens = usage?.prompt_tokens || 0;
  const outputTokens = usage?.completion_tokens || 0;

  const estimatedCost = modelInfo
    ? (inputTokens / 1000) * modelInfo.costPer1kInput +
      (outputTokens / 1000) * modelInfo.costPer1kOutput
    : 0;

  return {
    content: response.choices[0]?.message?.content || "",
    model,
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
    },
    latencyMs,
    estimatedCost,
  };
}

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

/**
 * Call an LLM with multimodal content (images)
 */
export async function callLLMWithMedia(
  model: string,
  systemPrompt: string,
  content: ContentPart[]
): Promise<LLMResponse> {
  const client = getClient();
  const modelInfo = AVAILABLE_MODELS.find((m) => m.id === model);

  const start = Date.now();

  const response = await client.chat.completions.create({
    model,
    temperature: 0.2,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: content as any },
    ],
  });

  const latencyMs = Date.now() - start;
  const usage = response.usage;
  const inputTokens = usage?.prompt_tokens || 0;
  const outputTokens = usage?.completion_tokens || 0;

  const estimatedCost = modelInfo
    ? (inputTokens / 1000) * modelInfo.costPer1kInput +
      (outputTokens / 1000) * modelInfo.costPer1kOutput
    : 0;

  return {
    content: response.choices[0]?.message?.content || "",
    model,
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
    },
    latencyMs,
    estimatedCost,
  };
}

/**
 * Call multiple models in parallel for comparison
 */
export async function callLLMComparison(
  models: string[],
  systemPrompt: string,
  userPrompt: string
): Promise<LLMResponse[]> {
  const results = await Promise.allSettled(
    models.map((model) => callLLM(model, systemPrompt, userPrompt))
  );

  return results
    .filter((r): r is PromiseFulfilledResult<LLMResponse> => r.status === "fulfilled")
    .map((r) => r.value);
}
