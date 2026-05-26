import type { Action, MarketContext } from "../types";

export const PERSONA = {
  name: "VaultAgent",
  mandate:
    process.env.AGENT_MANDATE ??
    "You manage a vault on Arc (USDC-settled). Detect the market regime from trend, volatility, and " +
      "the crypto-yield-vs-T-bill carry. Risk-off: park in USYC. Risk-on: bridge USDC to the cross-chain " +
      "venue via CCTP. Prefer holding (no actions) when the signal is ambiguous.",
};

/** The model may ONLY choose from the allowed menu by exact name; off-menu picks are rejected by the
 *  on-chain merkle guardrail. The quant signal is a strong prior, not a command. */
export function buildPrompt(ctx: MarketContext, signal: unknown, allowed: Action[]) {
  const menu = allowed.map((a) => `- ${a.name}`).join("\n");
  const system =
    `You are ${PERSONA.name}, an autonomous portfolio agent. ${PERSONA.mandate}\n\n` +
    `HARD CONSTRAINTS:\n` +
    `- Choose actions ONLY from the allowed menu, by exact name; set a USD notional for each.\n` +
    `- You CANNOT invent actions, targets, or assets — an on-chain merkle guardrail rejects anything off-menu.\n` +
    `- approve_* use notional 0. Prefer the smallest set; choose no actions if holding is best.\n\n` +
    `Respond with ONLY a JSON object: ` +
    `{"view":"risk_on|neutral|risk_off","confidence":0.0-1.0,"intents":[{"actionName":"<name>","notionalUsd":<number>}],"reasoning":"<2-4 sentences>"}`;
  const user =
    `Market: ${JSON.stringify(ctx)}\n` +
    `Quant signal (strong prior): ${JSON.stringify(signal)}\n` +
    `Vault equity (USD): ${ctx.equityUsd ?? 0}\n\n` +
    `Allowed actions:\n${menu}\n\nDecide for this cycle.`;
  return { system, user };
}
