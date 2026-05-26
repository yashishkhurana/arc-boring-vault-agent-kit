// SPDX-License-Identifier: MIT
pragma solidity 0.8.21;

import {Script, console2} from "forge-std/Script.sol";
import {Authority} from "solmate/auth/Auth.sol";
import {BoringVault} from "../src/BoringVault.sol";
import {Accountant} from "../src/Accountant.sol";
import {Teller} from "../src/Teller.sol";
import {ManagerWithMerkleVerification} from "../src/ManagerWithMerkleVerification.sol";
import {SimpleRolesAuthority} from "../src/SimpleRolesAuthority.sol";
import {AgentJournal} from "../src/AgentJournal.sol";
import {ExampleDecoderAndSanitizer} from "../src/decoders/ExampleDecoderAndSanitizer.sol";

/**
 * @notice Deploys one agent-managed BoringVault stack on Arc and wires every capability.
 *
 *   env: PRIVATE_KEY (deployer/owner) · USDC (base asset) · AGENT (the keeper EOA) · ORACLE (NAV pusher)
 *
 *   Roots are NOT set here — the merkle leaves pin the deployed decoder + recipients, so set the
 *   root AFTER this deploy: paste the logged addresses into offchain/src/config.ts, run
 *   `npm run build-tree`, then `forge script script/SetRoots.s.sol --broadcast`.
 *
 *   forge script script/Deploy.s.sol --rpc-url https://rpc.testnet.arc.network --broadcast
 *   (gas is paid in USDC on Arc — fund the deployer from faucet.circle.com)
 */
contract Deploy is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address owner = vm.addr(pk);
        address usdc = vm.envAddress("USDC");
        address agent = vm.envAddress("AGENT");
        address oracle = vm.envAddress("ORACLE");

        vm.startBroadcast(pk);

        SimpleRolesAuthority auth = new SimpleRolesAuthority(owner);
        BoringVault vault = new BoringVault(owner, "Agent Vault", "aVLT", 18);
        Accountant accountant = new Accountant(owner, address(vault), 6, 1e6);
        Teller teller = new Teller(owner, address(vault), address(accountant), usdc);
        ManagerWithMerkleVerification manager = new ManagerWithMerkleVerification(owner, address(vault));
        AgentJournal journal = new AgentJournal(owner);
        ExampleDecoderAndSanitizer decoder = new ExampleDecoderAndSanitizer();

        // every contract authorizes through the same RolesAuthority
        vault.setAuthority(Authority(address(auth)));
        accountant.setAuthority(Authority(address(auth)));
        manager.setAuthority(Authority(address(auth)));
        journal.setAuthority(Authority(address(auth)));

        // teller moves assets in/out of the vault
        auth.setCapability(address(teller), address(vault), BoringVault.enter.selector, true);
        auth.setCapability(address(teller), address(vault), BoringVault.exit.selector, true);
        // manager executes the agent's (merkle-verified) calls against the vault
        auth.setCapability(address(manager), address(vault), bytes4(keccak256("manage(address,bytes,uint256)")), true);
        // the agent EOA may drive the manager and journal its reasoning; the oracle may push NAV
        auth.setCapability(
            agent, address(manager), ManagerWithMerkleVerification.manageVaultWithMerkleVerification.selector, true
        );
        auth.setCapability(agent, address(journal), AgentJournal.record.selector, true);
        auth.setCapability(oracle, address(accountant), Accountant.updateExchangeRate.selector, true);

        vm.stopBroadcast();

        console2.log("=== paste into offchain/src/config.ts, then build-tree + SetRoots ===");
        console2.log("AUTHORITY ", address(auth));
        console2.log("VAULT     ", address(vault));
        console2.log("ACCOUNTANT", address(accountant));
        console2.log("TELLER    ", address(teller));
        console2.log("MANAGER   ", address(manager));
        console2.log("DECODER   ", address(decoder));
        console2.log("JOURNAL   ", address(journal));
    }
}
