// SPDX-License-Identifier: MIT
pragma solidity 0.8.21;

import {Script, console2} from "forge-std/Script.sol";
import {ManagerWithMerkleVerification} from "../src/ManagerWithMerkleVerification.sol";

/**
 * @notice Set the agent's merkle root AFTER deploy + `npm run build-tree`. The root pins the
 *         decoder address + recipients, so it can only be finalized once those are known.
 *
 *   env: PRIVATE_KEY (owner) · MANAGER · AGENT · ROOT
 *   forge script script/SetRoots.s.sol --rpc-url https://rpc.testnet.arc.network --broadcast
 */
contract SetRoots is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        vm.startBroadcast(pk);
        ManagerWithMerkleVerification(vm.envAddress("MANAGER")).setManageRoot(
            vm.envAddress("AGENT"), vm.envBytes32("ROOT")
        );
        vm.stopBroadcast();
        console2.log("manage root set for agent");
    }
}
