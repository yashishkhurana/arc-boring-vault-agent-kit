# Contributing

This kit is meant to be **forked**. The most useful contributions are new allowed-action templates
(decoders + bundles), new example strategies/signals, and venue integrations on Arc — anything that
makes it faster for the next builder to ship a safe, agent-managed vault. Keep the test suite green
and the merkle leaf hashing identical on both sides (Solidity ↔ TypeScript), and you're good.

**Dev setup**
```bash
cd contracts && forge install foundry-rs/forge-std transmissions11/solmate OpenZeppelin/openzeppelin-contracts@v5.1.0 && forge test
cd offchain  && npm install && npm run typecheck
```

## Add a custom action end-to-end (the "fork me" example)

Say you want to let the agent **swap on a DEX router**. Wire it through all five layers, then
regenerate the root:

1. **Decoder** (`contracts/src/decoders/ExampleDecoderAndSanitizer.sol`) — add a function with the
   *same selector* as the router's, returning every sensitive address to pin:
   ```solidity
   function exactInputSingle(ExactInputSingleParams calldata p) external pure returns (bytes memory) {
       return abi.encodePacked(p.tokenIn, p.tokenOut, p.recipient); // pin what must not be free
   }
   ```
2. **Policy** (`offchain/src/merkle/bundles.ts`) — add it to `exampleActions()` with the same
   `argAddresses` order the decoder returns:
   ```ts
   { name: "swap", decoder: ADDR.DECODER, target: ADDR.ROUTER, valueNonZero: false,
     signature: "exactInputSingle((address,address,uint24,address,uint256,uint256,uint256,uint160))",
     argAddresses: [ADDR.USDC, ADDR.WETH, ADDR.VAULT] }
   ```
3. **Calldata** (`offchain/src/keeper/actionArgs.ts`) — add a `case "swap"` that builds the args from
   a USD notional (the agent only ever picks the *name*).
4. **Strategy** — let the agent choose it: add `"swap"` to the rule engine (`agent/rules.ts`) and/or
   the system prompt (`agent/prompt.ts`).
5. **Regenerate + pin**: `npm run build-tree` → new `ROOT` → `forge script script/SetRoots.s.sol --broadcast`.

## Conventions / PR checklist

- **Leaf parity:** if you touch `Manager._verifyCall` or the leaf shape, change `merkle/leaf.ts` too —
  the on-chain and off-chain hashes must match byte-for-byte. `GuardrailTest` is your safety net.
- **Decoders are the crown jewels:** any argument a decoder doesn't return is unconstrained.
  Pin every recipient/token/market; treat each decoder edit as a security change.
- Run `forge test` (keep it green, add a test for new actions) and `npm run typecheck` before opening a PR.
- No secrets in source — keys live in `.env` only. MIT licensed; by contributing you agree to it.
