import { NextResponse } from "next/server";
import { AVAILABLE_MODELS } from "@/lib/analyzer/llm-client";

/**
 * GET /api/analyzer/models
 * List available models with pricing info
 */
export async function GET() {
  return NextResponse.json({ models: AVAILABLE_MODELS });
}
