import { defineChain, type Hex } from "viem";

/** Arc Testnet — Circle's stablecoin-native L1. USDC is the native gas token. EVM-compatible. */
export const arcTestnet = defineChain({
  id: 5042002,
  name: "Arc Testnet",
  nativeCurrency: { name: "USD Coin", symbol: "USDC", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.testnet.arc.network"], webSocket: ["wss://rpc.testnet.arc.network"] },
  },
  blockExplorers: { default: { name: "Arcscan", url: "https://testnet.arcscan.app" } },
});

/**
 * Addresses. Arc venue addresses are filled in; set USYC + the deployed-contract slots for your run.
 * The USDC ERC-20 interface uses 6 decimals on Arc.
 */
export const ADDR = {
  // base + venues (Arc Testnet)
  USDC: "0x3600000000000000000000000000000000000000" as Hex,
  EURC: "0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a" as Hex,
  USYC: "0xC8f0a1d3E0d8520DFAd5051592C12d05cc8F88C8" as Hex, // USYC token on Arc Testnet (verified on arcscan); swap if you target a different MMF
  USYC_TELLER: "0xD8173fEC538ba368d93424D4424a2771C39d45AF" as Hex, // mock USYC teller (no Entitlements allowlist — fine for demos); replace with the real Teller once your vault is allowlisted by Circle
  CCTP_TOKEN_MESSENGER: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA" as Hex,
  CCTP_DOMAIN: 26,

  // filled by script/Deploy.s.sol
  VAULT: "0x0000000000000000000000000000000000000000" as Hex,
  ACCOUNTANT: "0x0000000000000000000000000000000000000000" as Hex,
  MANAGER: "0x0000000000000000000000000000000000000000" as Hex,
  DECODER: "0x0000000000000000000000000000000000000000" as Hex,
  JOURNAL: "0x0000000000000000000000000000000000000000" as Hex,
  AGENT: "0x0000000000000000000000000000000000000000" as Hex, // the keeper EOA (== AGENT at deploy)

  // CCTP example: the recipient is pinned in the leaf so the agent can only bridge to it.
  // Deployment-specific — set this to your sister vault on the destination chain before
  // rebuilding the merkle root, or the bridge action will revert (recipient mismatch).
  REMOTE_RECIPIENT: "0x0000000000000000000000000000000000000000" as Hex,
  REMOTE_CCTP_DOMAIN: 6, // e.g. Base = 6
} as const;

export const CHAIN = { rpcUrl: process.env.ARC_RPC_URL ?? "https://rpc.testnet.arc.network" };

/**
 * Agent LLM: any OpenAI-compatible endpoint (Ollama / OpenRouter / Groq / DeepSeek / vLLM). When
 * LLM_BASE_URL is unset, the agent falls back to the deterministic rule engine.
 *   env: LLM_BASE_URL, LLM_MODEL, LLM_API_KEY (optional), LLM_JSON_MODE, AGENT_MANDATE (optional)
 */
export const LLM = { enabled: !!process.env.LLM_BASE_URL, model: process.env.LLM_MODEL ?? "deepseek-chat" };

export const MAX_UINT = (1n << 256n) - 1n;
export function usdc(amount: number): bigint {
  return BigInt(Math.floor(amount * 1e6));
}
