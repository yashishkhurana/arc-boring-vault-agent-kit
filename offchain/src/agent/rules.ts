import { classifyRegime } from "../signals/regime";
import type { ActionIntent, AgentDecision, MarketContext, Regime } from "../types";

let prev: Regime | undefined;

/**
 * Deterministic example strategy — also the LLM's fallback when no endpoint is configured. Risk-off
 * parks in USYC; risk-on bridges cross-chain via CCTP; neutral holds. Replace the body to fit your
 * own action set; the keeper turns the returned intents into merkle-bounded calls.
 */
export function ruleDecision(ctx: MarketContext): AgentDecision {
  const r = classifyRegime(ctx, prev);
  prev = r.regime;
  const equity = ctx.equityUsd ?? 0;
  const intents: ActionIntent[] = [];

  if (r.regime === "risk_off") {
    intents.push({ actionName: "approve_usyc_teller", notionalUsd: 0 });
    intents.push({ actionName: "park_usyc", notionalUsd: equity * r.targetWeights.usyc });
  } else if (r.regime === "risk_on") {
    const deploy = equity * r.targetWeights.risk;
    intents.push({ actionName: "unpark_usyc", notionalUsd: deploy });
    intents.push({ actionName: "approve_cctp", notionalUsd: 0 });
    intents.push({ actionName: "bridge", notionalUsd: deploy });
  }
  // neutral -> hold

  const score = Math.abs(parseInt((r.notes.find((n) => n.startsWith("score ")) || "score 1").slice(6), 10)) || 1;
  return {
    view: r.regime,
    confidence: Math.min(1, 0.4 + score * 0.2),
    intents,
    reasoning: `rule: regime=${r.regime} [${r.notes.join(", ")}] -> ${r.regime === "risk_off" ? "park USYC" : r.regime === "risk_on" ? "bridge cross-chain via CCTP" : "hold"}.`,
    source: "fallback",
  };
}
