// SPDX-License-Identifier: MIT
pragma solidity 0.8.21;

import {BaseDecoderAndSanitizer} from "./BaseDecoderAndSanitizer.sol";

/**
 * @title ExampleDecoderAndSanitizer
 * @notice THIS IS WHERE YOU DECLARE WHAT YOUR AGENT MAY DO. For every protocol call the agent is
 *         allowed to make, add a function here with the SAME selector as the target's function. The
 *         Manager staticcalls it with the agent's calldata; the matching function decodes it and
 *         returns the *sensitive* address arguments (recipients, tokens, pools, markets) packed with
 *         abi.encodePacked. Those bytes are hashed into the merkle leaf — so the agent can only call
 *         the pinned target with the pinned arguments. Anything off-menu reverts (Manager__BadProof).
 *
 *         The examples below (Arc Testnet) allow: USYC subscribe/redeem (T-bill yield) and a CCTP
 *         cross-chain bridge with recipient + destination domain pinned. `approve`/`transfer` are
 *         inherited from the base decoder. Add/replace functions to define your own policy, then
 *         regenerate the merkle root (offchain `build-tree`) and `SetRoots`.
 *
 *  SECURITY: any argument you do NOT return here is unconstrained. Forgetting to pin a recipient is
 *  the highest-severity bug class in this design — treat every decoder edit as a security change.
 */
contract ExampleDecoderAndSanitizer is BaseDecoderAndSanitizer {
    // --- USYC Teller (Circle "subscribe/redeem" ABI) ---
    function deposit(uint256, address receiver) external pure returns (bytes memory) {
        return abi.encodePacked(receiver);
    }

    function redeem(uint256, address receiver, address account) external pure returns (bytes memory) {
        return abi.encodePacked(receiver, account);
    }

    // --- CCTP v2 TokenMessenger.depositForBurn: pin burnToken, mintRecipient, AND destinationDomain
    //     so the agent can only bridge to the pre-approved address on the pre-approved chain ---
    function depositForBurn(
        uint256, /*amount*/
        uint32 destinationDomain,
        bytes32 mintRecipient,
        address burnToken,
        bytes32, /*destinationCaller*/
        uint256, /*maxFee*/
        uint32 /*minFinalityThreshold*/
    ) external pure returns (bytes memory) {
        return abi.encodePacked(burnToken, address(uint160(uint256(mintRecipient))), destinationDomain);
    }
}
