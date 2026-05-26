import {
  createWalletClient,
  createPublicClient,
  http,
  encodeFunctionData,
  parseAbiItem,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ADDR, CHAIN, arcTestnet } from "../config";
import { exampleActions, buildActionTree } from "../merkle/bundles";
import { buildArgs } from "./actionArgs";
import { classifyRegime } from "../signals/regime";
import { decideWithLLM } from "../agent/agent";
import { ruleDecision } from "../agent/rules";
import { rationaleHash, pinReasoning } from "../agent/rationale";
import type { MarketContext } from "../types";

const MANAGER_ABI = [
  parseAbiItem(
    "function manageVaultWithMerkleVerification(bytes32[][] manageProofs, address[] decodersAndSanitizers, address[] targets, bytes[] targetData, uint256[] values)",
  ),
] as const;
const JOURNAL_ABI = [
  parseAbiItem("function record(bytes32 decisionHash, string viewTag, uint16 confidenceBps, string ipfsCid) returns (uint256)"),
] as const;
const BAL_ABI = [parseAbiItem("function balanceOf(address) view returns (uint256)")] as const;
const ZERO = "0x0000000000000000000000000000000000000000";

function encodeCall(signature: string, args: unknown[]): Hex {
  const item = parseAbiItem(`function ${signature}`);
  return encodeFunctionData({ abi: [item], functionName: signature.slice(0, signature.indexOf("(")), args } as never);
}

/** STUB market data — wire real price/FX feeds here. Defaults resolve risk-off (USYC) for a safe demo. */
async function fetchMarketContext(): Promise<MarketContext> {
  return {
    riskAssetPrices: [3500, 3400, 3350, 3300, 3200, 3150, 3100, 3050, 3010, 2950],
    tbillApy: 5.0,
    cryptoYieldApy: 2.0,
    eurUsdCarryPct: 1.0,
    equityUsd: 100_000,
  };
}

async function main() {
  const actions = exampleActions();
  const tree = buildActionTree(actions);
  const ctx = await fetchMarketContext();

  // size against the vault's actual on-chain USDC balance (read-only); fall back to stub if RPC down
  try {
    const pc = createPublicClient({ chain: arcTestnet, transport: http(CHAIN.rpcUrl) });
    const bal = (await pc.readContract({ address: ADDR.USDC, abi: BAL_ABI, functionName: "balanceOf", args: [ADDR.VAULT] })) as bigint;
    ctx.equityUsd = Number(bal) / 1e6;
  } catch { /* keep stub */ }

  const signal = classifyRegime(ctx);
  const decision = await decideWithLLM({ ctx, signal, allowed: actions, fallback: () => ruleDecision(ctx) });

  console.log(`\n[VaultAgent] view=${decision.view} confidence=${(decision.confidence * 100).toFixed(0)}% source=${decision.source}`);
  console.log(`reasoning: ${decision.reasoning}`);
  const hash = rationaleHash(decision.reasoning);
  console.log(`reasoningHash: ${hash}`);

  const proofs: Hex[][] = [];
  const decoders: Hex[] = [];
  const targets: Hex[] = [];
  const data: Hex[] = [];
  const values: bigint[] = [];
  for (const intent of decision.intents) {
    const a = tree.actionByName.get(intent.actionName);
    if (!a) { console.warn(`  skip unknown action "${intent.actionName}"`); continue; }
    proofs.push(tree.proofByName(intent.actionName));
    decoders.push(a.decoder);
    targets.push(a.target);
    data.push(encodeCall(a.signature, buildArgs(intent.actionName, intent.notionalUsd, ADDR.VAULT)));
    values.push(0n);
  }
  console.log(`built ${data.length} merkle-bounded calls`);
  decision.intents.forEach((i, k) => console.log(`  ${k}. ${i.actionName}  $${i.notionalUsd.toLocaleString()}`));

  if (process.env.EXECUTE !== "1") {
    console.log("DRY RUN (set EXECUTE=1 + AGENT_PK to broadcast)");
    return;
  }

  const pk = process.env.AGENT_PK as Hex;
  if (!pk) throw new Error("set AGENT_PK to broadcast");
  const account = privateKeyToAccount(pk);
  const pc = createPublicClient({ chain: arcTestnet, transport: http(CHAIN.rpcUrl) });
  const wallet = createWalletClient({ account, chain: arcTestnet, transport: http(CHAIN.rpcUrl) });

  if (data.length > 0) {
    const tx = await wallet.writeContract({ address: ADDR.MANAGER, abi: MANAGER_ABI, functionName: "manageVaultWithMerkleVerification", args: [proofs, decoders, targets, data, values] });
    console.log("manage tx:", tx);
    await pc.waitForTransactionReceipt({ hash: tx });
  }
  if (ADDR.JOURNAL !== ZERO) {
    const cid = await pinReasoning(decision.reasoning);
    const jtx = await wallet.writeContract({ address: ADDR.JOURNAL, abi: JOURNAL_ABI, functionName: "record", args: [hash, decision.view, Math.round(decision.confidence * 10000), cid] });
    console.log("journal tx:", jtx);
    await pc.waitForTransactionReceipt({ hash: jtx });
  }
  console.log("done");
}

main().catch((e) => { console.error(e); process.exit(1); });
