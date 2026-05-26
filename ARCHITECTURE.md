# Architecture

The kit is one agent-managed BoringVault on Arc. An off-chain agent decides; an on-chain merkle
guardrail enforces.

```
            deposit USDC                         agent keeper (off-chain)
  user ───────────────────► Teller ──► BoringVault        │ signal -> LLM/rule decision
                                          ▲ manage()       │ -> intents (action name + size)
                                  Manager (merkle root) ◄──┘ -> proofs + calldata
                                          │                       │
                              Accountant (NAV)            AgentJournal (reasoning hash + CID)
                                  ▲ pricer pushes rate
```

## The merkle guardrail (the core primitive)

`leaf = keccak256(abi.encodePacked(decoderAndSanitizer, target, value>0, selector, sanitizedArgs))`

`manageVaultWithMerkleVerification(proofs, decoders, targets, calldata, values)`:

1. For each call, staticcall the `DecoderAndSanitizer` — a contract whose functions share selectors
   with the target's functions. The matching function decodes the calldata and returns the
   **sensitive address arguments** (recipients, tokens, markets) via `abi.encodePacked` (plus any
   extra pinned scalar, e.g. a CCTP destination domain).
2. Rebuild the leaf and `MerkleProof.verify` it against the agent's root.
3. Only then call `vault.manage(target, calldata, value)`.

The root is the agent's complete, immutable-until-rotated permission set. The agent's keeper (or its
key, or a prompt injection) cannot synthesize a call that isn't already a leaf.

**Leaf parity is load-bearing:** `Manager._verifyCall` (Solidity) and `offchain/src/merkle/leaf.ts`
must produce identical bytes. The on-chain decoder return is `abi.decode(..., (bytes))`'d before
hashing, matching `packAddresses()` off-chain; extra scalars are appended via `argExtraPacked`.

## The agent loop (off-chain, `keeper/runAgent.ts`)

1. Gather market context + a quant `signal` (example: trend / vol / carry regime).
2. `decideWithLLM(...)` — an OpenAI-compatible model picks actions **from the allowed menu** and sizes
   them, returning a structured decision + reasoning. Validated against the menu; falls back to the
   deterministic `rules.ts` engine if no `LLM_BASE_URL` (or on error).
3. Each intent → merkle-bounded call (`actionArgs.buildArgs` owns calldata so the agent only chooses
   *names*) → one `manageVaultWithMerkleVerification` tx.
4. The reasoning is hashed + pinned and written to `AgentJournal` — a permanent, verifiable record of
   *why* the agent acted. Cheap on Arc (~$0.01), so every decision can be journaled.

The agent is **bounded twice**: off-chain (it can only pick menu names) and on-chain (the merkle
root). A different model never widens its powers.

## Deploy ordering (important)

The leaf pins the deployed **decoder** and **recipient** addresses, so the root can't be finalized
until those exist. Order: `Deploy.s.sol` → paste logged addresses into `config.ts` → `build-tree`
(root now uses real addresses) → `SetRoots.s.sol`. `Deploy` deliberately does **not** set a root.

## Components

| Contract | Role |
|---|---|
| `BoringVault` | holds assets, mints/burns shares, executes `manage()` (trusts the Manager, not the agent) |
| `ManagerWithMerkleVerification` | verifies every call against the agent's merkle root |
| `DecoderAndSanitizer` | extracts + pins the sensitive args of each allowed call |
| `Accountant` | exchange rate (NAV) within bounds + high-water mark; a bad rate auto-pauses |
| `Teller` | deposit / withdraw |
| `AgentJournal` | on-chain reasoning log |
| `SimpleRolesAuthority` | capability wiring (teller↔vault, manager↔vault, agent↔manager/journal, oracle↔accountant) |
