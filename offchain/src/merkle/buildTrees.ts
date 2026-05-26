import { writeFileSync } from "node:fs";
import { exampleActions, buildActionTree } from "./bundles";

/**
 * Build the agent's merkle root from the allowed action set and write roots.json. Feed the root
 * into SetRoots.s.sol. The root depends on the addresses in config.ts (decoder, vault, recipients),
 * so fill those after deploy, then run this.
 */
const t = buildActionTree(exampleActions());
writeFileSync(
  new URL("../../roots.json", import.meta.url),
  JSON.stringify({ root: t.tree.root, leaves: t.tree.leaves.length, generatedAt: new Date().toISOString() }, null, 2),
);
console.log("ROOT=" + t.tree.root);
console.log("wrote offchain/roots.json");
