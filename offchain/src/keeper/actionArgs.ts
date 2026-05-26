import { pad, type Hex } from "viem";
import { ADDR, MAX_UINT, usdc } from "../config";

const ZERO32 = ("0x" + "00".repeat(32)) as Hex;

/**
 * Builds the abi args for a given allowed-action name + USD sizing. The ONLY place calldata shape
 * is constructed — so the agent picks actions purely by NAME and can never specify a raw target or
 * recipient. Keep this in sync with the action set in merkle/bundles.ts.
 */
export function buildArgs(actionName: string, notionalUsd: number, vault: Hex): unknown[] {
  const amt = usdc(Math.max(0, notionalUsd));
  switch (actionName) {
    case "approve_usyc_teller":
      return [ADDR.USYC_TELLER, MAX_UINT];
    case "approve_cctp":
      return [ADDR.CCTP_TOKEN_MESSENGER, MAX_UINT];
    case "park_usyc":
      return [amt, vault]; // deposit(assets, receiver)
    case "unpark_usyc":
      return [amt, vault, vault]; // redeem(shares, receiver, account)
    case "bridge":
      // depositForBurn(amount, destDomain, mintRecipient, burnToken, destCaller, maxFee, minFinality)
      return [amt, ADDR.REMOTE_CCTP_DOMAIN, pad(ADDR.REMOTE_RECIPIENT, { size: 32 }), ADDR.USDC, ZERO32, 0n, 1000];
    default:
      throw new Error(`buildArgs: unknown action "${actionName}"`);
  }
}
