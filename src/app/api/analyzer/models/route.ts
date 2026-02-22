import { NextResponse } from "next/server";
import { AVAILABLE_MODELS } from "@/lib/analyzer/llm-client";

/**
 * GET /api/analyzer/models?source=openrouter
 * List available models. If source=openrouter, fetch full list from OpenRouter API.
 * Otherwise return the curated local list.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const source = searchParams.get("source");

  if (source === "openrouter") {
    try {
      const apiKey = process.env.OPENROUTER_API_KEY;
      const res = await fetch("https://openrouter.ai/api/v1/models", {
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
        next: { revalidate: 3600 }, // cache 1 hour
      });
      const data = await res.json();

      const models = (data.data || [])
        .filter((m: any) => m.id && m.pricing)
        .map((m: any) => ({
          id: m.id,
          name: m.name || m.id.split("/").pop(),
          provider: m.id.split("/")[0] || "unknown",
          costPer1kInput: parseFloat(m.pricing.prompt || "0") * 1000,
          costPer1kOutput: parseFloat(m.pricing.completion || "0") * 1000,
          contextLength: m.context_length || 0,
        }))
        .filter((m: any) => m.costPer1kInput >= 0 && m.costPer1kOutput >= 0)
        .sort((a: any, b: any) => a.costPer1kInput - b.costPer1kInput);

      return NextResponse.json({ models, source: "openrouter" });
    } catch (err) {
      // Fallback to local list
      return NextResponse.json({ models: AVAILABLE_MODELS, source: "local", error: String(err) });
    }
  }

  return NextResponse.json({ models: AVAILABLE_MODELS, source: "local" });
}
