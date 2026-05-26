import { toFunctionSelector, encodePacked, concat, type Hex } from "viem";
import { ADDR } from "../config";
import { makeLeaf, packAddresses } from "./leaf";
import { buildMerkleTree, type MerkleTree } from "./tree";
import type { Action } from "../types";

const sel = (sig: string): Hex => toFunctionSelector(`function ${sig}`);

const SIG = {
  approve: "approve(address,uint256)",
  deposit: "deposit(uint256,address)", // USYC subscribe
  redeem: "redeem(uint256,address,address)", // USYC redeem
  depositForBurn: "depositForBurn(uint256,uint32,bytes32,address,bytes32,uint256,uint32)", // CCTP v2
};

/**
 * THE AGENT'S ALLOWED ACTION SET (its on-chain "constitution"). Edit this to define your policy,
 * then `npm run build-tree` to regenerate the merkle root and `SetRoots` to pin it. Each leaf
 * commits to {decoder, target, value>0, selector, sanitized-args} — so the agent can only call the
 * pinned target with the pinned recipients/tokens. The example: USYC park/unpark + a CCTP bridge.
 */
export function exampleActions(): Action[] {
  const d = ADDR.DECODER;
  const v = ADDR.VAULT;
  return [
    { name: "approve_usyc_teller", decoder: d, target: ADDR.USDC, valueNonZero: false, signature: SIG.approve, argAddresses: [ADDR.USYC_TELLER] },
    { name: "park_usyc", decoder: d, target: ADDR.USYC_TELLER, valueNonZero: false, signature: SIG.deposit, argAddresses: [v] },
    { name: "unpark_usyc", decoder: d, target: ADDR.USYC_TELLER, valueNonZero: false, signature: SIG.redeem, argAddresses: [v, v] },
    { name: "approve_cctp", decoder: d, target: ADDR.USDC, valueNonZero: false, signature: SIG.approve, argAddresses: [ADDR.CCTP_TOKEN_MESSENGER] },
    {
      name: "bridge",
      decoder: d,
      target: ADDR.CCTP_TOKEN_MESSENGER,
      valueNonZero: false,
      signature: SIG.depositForBurn,
      argAddresses: [ADDR.USDC, ADDR.REMOTE_RECIPIENT],
      argExtraPacked: encodePacked(["uint32"], [ADDR.REMOTE_CCTP_DOMAIN]),
    },
  ];
}

export interface ActionTree {
  tree: MerkleTree;
  actionByName: Map<string, Action>;
  proofByName(name: string): Hex[];
}

export function buildActionTree(actions: Action[]): ActionTree {
  const leaves: Hex[] = [];
  const leafByName = new Map<string, Hex>();
  const actionByName = new Map<string, Action>();
  for (const a of actions) {
    const addrPart = packAddresses(a.argAddresses);
    const packedArgs = a.argExtraPacked ? concat([addrPart, a.argExtraPacked]) : addrPart;
    const leaf = makeLeaf({ decoder: a.decoder, target: a.target, valueNonZero: a.valueNonZero, selector: sel(a.signature), packedArgs });
    leaves.push(leaf);
    leafByName.set(a.name, leaf);
    actionByName.set(a.name, a);
  }
  const tree = buildMerkleTree(leaves);
  return {
    tree,
    actionByName,
    proofByName(name) {
      const leaf = leafByName.get(name);
      if (!leaf) throw new Error(`buildActionTree: no action "${name}"`);
      return tree.proof(leaf);
    },
  };
}
