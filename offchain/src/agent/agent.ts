import type { Action, AgentDecision, MarketContext } from "../types";
import { buildPrompt } from "./prompt";

/**
 * The LLM decides which allowed actions to take and how to size them. Works with any
 * OpenAI-compatible endpoint (Ollama / OpenRouter / Groq / DeepSeek / vLLM). It is bounded twice —
 * it can only pick from the menu (validated here), and whatever it picks is re-checked against the
 * on-chain merkle root. If LLM_BASE_URL is unset or the call fails, it falls back to the rule engine.
 *   env: LLM_BASE_URL, LLM_MODEL, LLM_API_KEY (optional), LLM_JSON_MODE (set "off" to drop response_format)
 */
const BASE_URL = process.env.LLM_BASE_URL ?? "";
const MODEL = process.env.LLM_MODEL ?? "deepseek-chat";
const API_KEY = process.env.LLM_API_KEY ?? "not-needed";

export async function decideWithLLM(opts: {
  ctx: MarketContext;
  signal: unknown;
  allowed: Action[];
  fallback: () => AgentDecision;
}): Promise<AgentDecision> {
  if (!BASE_URL) return opts.fallback();
  try {
    const { system, user } = buildPrompt(opts.ctx, opts.signal, opts.allowed);
    const body: Record<string, unknown> = {
      model: MODEL,
      temperature: 0.2,
      max_tokens: 1024,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    };
    if (process.env.LLM_JSON_MODE !== "off") body.response_format = { type: "json_object" };

    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`llm ${res.status} ${await res.text()}`);

    const data: any = await res.json();
    const msg = data?.choices?.[0]?.message ?? {};
    const json = JSON.parse(String(msg.content ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, ""));

    const allowedNames = new Set(opts.allowed.map((a) => a.name));
    const intents = (Array.isArray(json.intents) ? json.intents : [])
      .filter((i: any) => i && allowedNames.has(i.actionName))
      .map((i: any) => ({ actionName: String(i.actionName), notionalUsd: Math.max(0, Number(i.notionalUsd) || 0) }));

    // reasoner models (e.g. deepseek-reasoner / R1) expose the chain-of-thought separately
    const cot = typeof msg.reasoning_content === "string" ? msg.reasoning_content : "";
    return {
      view: String(json.view ?? "neutral"),
      confidence: Math.min(1, Math.max(0, Number(json.confidence) || 0)),
      intents,
      reasoning: (String(json.reasoning ?? "") + (cot ? `\n\n[trace] ${cot}` : "")).slice(0, 4000),
      source: "llm",
    };
  } catch (e) {
    console.warn(`[LLM] falling back to rule engine: ${(e as Error).message}`);
    return opts.fallback();
  }
}
