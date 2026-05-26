import { keccak256, toHex, type Hex } from "viem";

/** keccak of the reasoning trace — recorded on-chain in the AgentJournal. */
export function rationaleHash(text: string): Hex {
  return keccak256(toHex(text));
}

/** Pin the full reasoning trace off-chain; the journal stores this reference alongside the hash.
 *  Stubbed to a deterministic pseudo-CID; wire web3.storage / Pinata / Irys via IPFS_BASE_URL. */
export async function pinReasoning(text: string): Promise<string> {
  const fp = rationaleHash(text).slice(2, 18);
  return process.env.IPFS_BASE_URL ? `${process.env.IPFS_BASE_URL}/${fp}` : `ipfs-stub://${fp}`;
}
