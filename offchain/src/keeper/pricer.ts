import { createPublicClient, createWalletClient, http, parseAbiItem, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ADDR, CHAIN, arcTestnet } from "../config";

/**
 * NAV pricer: read the vault's holdings, value them in USDC, compute rate = AUM·1e18/totalShares,
 * and push Accountant.updateExchangeRate (within bounds). Run on a cadence so the share price tracks
 * the vault's real value.  Usage: tsx src/keeper/pricer.ts  ·  EXECUTE=1 ORACLE_PK=0x... tsx ...
 */
const ERC20 = [
  parseAbiItem("function balanceOf(address) view returns (uint256)"),
  parseAbiItem("function totalSupply() view returns (uint256)"),
] as const;
const ACCT = [
  parseAbiItem("function getRate() view returns (uint256)"),
  parseAbiItem("function updateExchangeRate(uint256)"),
] as const;
const WAD = 10n ** 18n;

// prices in USDC (6dp). USDC=1; USYC ≈ 1 + accrued yield; EURC at EUR/USD. Wire real oracles here.
const PRICES = { USDC: 1.0, USYC: Number(process.env.USYC_PRICE ?? 1.0), EURC: Number(process.env.EURUSD ?? 1.08) };
const UPPER_BPS = 1000; // +10% — must match the Accountant's allowed per-update bounds
const LOWER_BPS = 2000; // -20%
const toNum = (b: bigint) => Number(b);

async function main() {
  const pc = createPublicClient({ chain: arcTestnet, transport: http(CHAIN.rpcUrl) });
  const [usdcBal, usycBal, eurcBal, shares, curRate] = await Promise.all([
    pc.readContract({ address: ADDR.USDC, abi: ERC20, functionName: "balanceOf", args: [ADDR.VAULT] }),
    pc.readContract({ address: ADDR.USYC, abi: ERC20, functionName: "balanceOf", args: [ADDR.VAULT] }),
    pc.readContract({ address: ADDR.EURC, abi: ERC20, functionName: "balanceOf", args: [ADDR.VAULT] }),
    pc.readContract({ address: ADDR.VAULT, abi: ERC20, functionName: "totalSupply" }),
    pc.readContract({ address: ADDR.ACCOUNTANT, abi: ACCT, functionName: "getRate" }),
  ]);

  const aum6 = BigInt(Math.round(toNum(usdcBal) * PRICES.USDC + toNum(usycBal) * PRICES.USYC + toNum(eurcBal) * PRICES.EURC));
  const newRate = shares > 0n ? (aum6 * WAD) / shares : curRate;
  const usd = (x: bigint) => "$" + (Number(x) / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 });
  console.log(`holdings  USDC ${usd(usdcBal)} · USYC ${usd(usycBal)} · EURC ${usd(eurcBal)}`);
  console.log(`AUM ${usd(aum6)}  shares ${(Number(shares) / 1e18).toFixed(4)}  rate ${Number(curRate) / 1e6} -> ${Number(newRate) / 1e6}`);

  const upper = curRate + (curRate * BigInt(UPPER_BPS)) / 10_000n;
  const lower = curRate - (curRate * BigInt(LOWER_BPS)) / 10_000n;
  if (curRate !== 0n && (newRate > upper || newRate < lower)) {
    console.warn(`⚠ new rate breaches per-update bounds (+${UPPER_BPS / 100}% / -${LOWER_BPS / 100}%); refusing to push (would PAUSE the vault).`);
    return;
  }
  if (process.env.EXECUTE !== "1") { console.log("DRY RUN (set EXECUTE=1 + ORACLE_PK to push)"); return; }

  const pk = process.env.ORACLE_PK as Hex;
  if (!pk) throw new Error("set ORACLE_PK to push");
  const wallet = createWalletClient({ account: privateKeyToAccount(pk), chain: arcTestnet, transport: http(CHAIN.rpcUrl) });
  try {
    const tx = await wallet.writeContract({ address: ADDR.ACCOUNTANT, abi: ACCT, functionName: "updateExchangeRate", args: [newRate] });
    console.log("pushed rate, tx", tx);
    await pc.waitForTransactionReceipt({ hash: tx });
  } catch (e) {
    console.warn(`push failed (likely minUpdateDelay not elapsed): ${(e as Error).message}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
