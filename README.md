# Arc Boring-Vault Agent Kit

**A forkable starter kit for safe, AI-agent-managed vaults on Arc.** Deploy a BoringVault, define the
*exact* set of actions your agent is allowed to take (committed to a merkle root), run an LLM agent
that decides within those bounds, and log its reasoning on-chain. The agent can be wrong, hallucinate,
or be compromised — and still cannot move a cent outside its pre-approved policy.

<!-- replace OWNER/REPO after pushing --> ![CI](https://github.com/OWNER/REPO/actions/workflows/ci.yml/badge.svg)

> Built for the Agora Agents Hackathon (Arc OSS). Settles on Arc — gas in USDC, sub-second finality.

## Why

Letting an autonomous agent touch a treasury is the hard part of on-chain asset management. The usual
answers — "trust the model", "add an allowlist in the keeper" — don't survive a compromised key or a
prompt injection. This kit's answer: **the agent's powers are a cryptographic commitment.** Every
action it can take is a leaf in a merkle tree; the on-chain `Manager` verifies each call against the
root and reverts anything off-menu. The agent proposes; the chain enforces.

## What's in the box

```
contracts/                       Foundry (EVM — deploys on Arc unchanged)
  src/
    BoringVault.sol              holds assets, mints/burns shares, executes manage()
    ManagerWithMerkleVerification.sol   THE guardrail — merkle-bounded execution
    Accountant.sol               NAV / exchange rate with bounds + high-water mark
    Teller.sol                   deposit / withdraw
    SimpleRolesAuthority.sol     capability wiring (trimmed RolesAuthority)
    AgentJournal.sol             on-chain reasoning log (hash + IPFS CID per decision)
    decoders/
      BaseDecoderAndSanitizer.sol        approve / transfer
      ExampleDecoderAndSanitizer.sol     ← define your allowed actions here
  script/Deploy.s.sol            deploy + wire one vault stack, logs addresses
  script/SetRoots.s.sol          set the agent's merkle root (post-deploy)
  test/GuardrailTest.t.sol       proves off-menu calls revert (the thesis)
  test/VaultTest.t.sol           deposit / withdraw / NAV pause
offchain/                        TypeScript agent + merkle policy builder
  src/merkle/                    leaf hashing (matches the contract), tree, action bundles
  src/agent/                     LLM agent (OpenAI-compatible) + rule-engine fallback + reasoning hash
  src/keeper/                    runAgent (decide → execute → journal) + pricer (NAV) + actionArgs
  src/signals/regime.ts          example signal (trend / vol / carry)
```

## Quickstart

```bash
# 1. contracts
cd contracts
forge install foundry-rs/forge-std transmissions11/solmate OpenZeppelin/openzeppelin-contracts@v5.1.0
forge test            # 8/8: guardrail-revert + deposit/withdraw

# 2. deploy on Arc Testnet (gas in USDC — fund the deployer from faucet.circle.com)
#    env: PRIVATE_KEY, USDC=0x3600000000000000000000000000000000000000, AGENT, ORACLE
forge script script/Deploy.s.sol --rpc-url https://rpc.testnet.arc.network --broadcast
#    -> logs VAULT / ACCOUNTANT / MANAGER / DECODER / JOURNAL

# 3. wire + pin the policy
cd ../offchain && npm install
#    paste the deployed addresses (+ USYC, USYC_TELLER, REMOTE_RECIPIENT) into src/config.ts
npm run build-tree    # prints ROOT (it pins the decoder + recipients)
#    env: PRIVATE_KEY, MANAGER, AGENT, ROOT
forge script script/SetRoots.s.sol --rpc-url https://rpc.testnet.arc.network --broadcast

# 4. run the agent  (cp .env.example .env first)
npm run agent         # dry-run: the agent decides + prints the merkle-bounded calls
EXECUTE=1 AGENT_PK=0x... npm run agent     # broadcast: manage tx + on-chain Deliberation
EXECUTE=1 ORACLE_PK=0x... npm run price    # push NAV
```

## How the guardrail works

The merkle leaf is `keccak256(abi.encodePacked(decoder, target, value>0, selector, sanitizedArgs))`.
For each call the agent submits, the `Manager`:

1. staticcalls the `DecoderAndSanitizer` (a function with the *same selector* as the target) → it
   returns the **sensitive address arguments** (recipients, tokens, markets) packed.
2. rebuilds the leaf and verifies it's in the agent's root.

So the root doesn't just allow "call this protocol" — it allows "call *this function* on *this target*
with *these recipients/tokens*." The off-chain `merkle/leaf.ts` hashes leaves **byte-for-byte
identically** to the contract; `GuardrailTest` proves a wrong recipient, wrong target, wrong chain, or
unauthorized caller all revert.

## Extend it

- **New action:** add a function to `ExampleDecoderAndSanitizer.sol` (same selector as the target,
  returning the args to pin), add it to `exampleActions()` in `merkle/bundles.ts` and a calldata
  builder in `keeper/actionArgs.ts`, then `build-tree` → `SetRoots`.
- **New strategy:** edit `agent/rules.ts` (the deterministic engine + LLM fallback) and/or the
  `AGENT_MANDATE` system prompt in `agent/prompt.ts`.
- **Different model:** point `LLM_BASE_URL`/`LLM_MODEL` at any OpenAI-compatible endpoint (Ollama,
  OpenRouter, Groq, DeepSeek, vLLM). No code change. Unset it → deterministic rule engine.

## Security

- **Leaf parity:** `Manager._verifyCall` (Solidity) and `merkle/leaf.ts` must hash identically — change
  one, change both, rebuild roots.
- **Decoders are the crown jewels:** any argument a decoder doesn't return is unconstrained.
  Under-sanitizing is the highest-severity bug class — review every decoder edit.
- **Verify venue ABIs** on the explorer before wiring real funds. **Not audited** — testnet scaffold.

MIT licensed. PRs welcome.
