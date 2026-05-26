import type { Hex } from "viem";

export type Regime = "risk_on" | "neutral" | "risk_off";

/** One pre-approved action. Its leaf is committed into the agent's merkle root. */
export interface Action {
  name: string;
  decoder: Hex;
  target: Hex;
  valueNonZero: boolean;
  signature: string; // human-readable, e.g. "approve(address,uint256)"
  argAddresses: Hex[]; // sanitized addresses, in the order the decoder returns them
  argExtraPacked?: Hex; // extra non-address packed bytes the decoder appends (e.g. a uint32 domain)
}

/** What the agent chooses: an allowed action name + the USD notional to size it. */
export interface ActionIntent {
  actionName: string;
  notionalUsd: number;
}

/** The agent's decision for a cycle — executed as merkle-bounded calls AND journaled on-chain. */
export interface AgentDecision {
  view: string;
  confidence: number; // 0..1
  intents: ActionIntent[];
  reasoning: string;
  source: "llm" | "fallback";
}

export interface MarketContext {
  riskAssetPrices: number[];
  tbillApy: number;
  cryptoYieldApy: number;
  eurUsdCarryPct?: number;
  equityUsd?: number;
}
