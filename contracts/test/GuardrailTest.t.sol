// SPDX-License-Identifier: MIT
pragma solidity 0.8.21;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "solmate/tokens/ERC20.sol";
import {Authority} from "solmate/auth/Auth.sol";
import {BoringVault} from "../src/BoringVault.sol";
import {ManagerWithMerkleVerification} from "../src/ManagerWithMerkleVerification.sol";
import {ExampleDecoderAndSanitizer} from "../src/decoders/ExampleDecoderAndSanitizer.sol";
import {SimpleRolesAuthority} from "../src/SimpleRolesAuthority.sol";

contract TestToken is ERC20 {
    constructor() ERC20("USD Coin", "USDC", 6) {}
    function mint(address to, uint256 a) external { _mint(to, a); }
}

/// minimal CCTP TokenMessenger + USYC Teller stand-ins for the guardrail tests
contract MockTokenMessenger {
    function depositForBurn(uint256, uint32, bytes32, address, bytes32, uint256, uint32) external pure returns (uint64) {
        return 0;
    }
}
contract MockUsycTeller {
    function deposit(uint256 a, address) external pure returns (uint256) { return a; }
    function redeem(uint256 s, address, address) external pure returns (uint256) { return s; }
}

/**
 * @notice THE thesis test: an agent can only execute pre-approved, pre-sanitized calls. The same
 *         function to a recipient/target/chain that isn't pinned in the merkle root reverts on-chain.
 *         This is what makes it safe to hand a vault to an autonomous agent.
 *
 *   forge test --match-contract Guardrail -vv
 */
contract GuardrailTest is Test {
    TestToken usdc;
    BoringVault vault;
    ManagerWithMerkleVerification manager;
    ExampleDecoderAndSanitizer decoder;
    SimpleRolesAuthority auth;

    address owner = address(this);
    address agent = address(0xA11CE);
    address constant APPROVED = address(0x1111);
    address constant EVIL = address(0xBAD);

    function setUp() public {
        usdc = new TestToken();
        auth = new SimpleRolesAuthority(owner);
        vault = new BoringVault(owner, "Agent Vault", "aVLT", 18);
        manager = new ManagerWithMerkleVerification(owner, address(vault));
        decoder = new ExampleDecoderAndSanitizer();

        vault.setAuthority(Authority(address(auth)));
        manager.setAuthority(Authority(address(auth)));
        auth.setCapability(address(manager), address(vault), bytes4(keccak256("manage(address,bytes,uint256)")), true);
        auth.setCapability(
            agent, address(manager), ManagerWithMerkleVerification.manageVaultWithMerkleVerification.selector, true
        );
        usdc.mint(address(vault), 1_000e6);
    }

    function _leaf(address target, bytes4 selector, bytes memory packedArgs) internal view returns (bytes32) {
        return keccak256(abi.encodePacked(address(decoder), target, false, selector, packedArgs));
    }

    function _exec(address target, bytes memory data) internal {
        bytes32[][] memory proofs = new bytes32[][](1);
        proofs[0] = new bytes32[](0);
        address[] memory decoders = new address[](1);
        decoders[0] = address(decoder);
        address[] memory targets = new address[](1);
        targets[0] = target;
        bytes[] memory datas = new bytes[](1);
        datas[0] = data;
        uint256[] memory values = new uint256[](1);
        values[0] = 0;
        vm.prank(agent);
        manager.manageVaultWithMerkleVerification(proofs, decoders, targets, datas, values);
    }

    function test_allowed_approve_succeeds() public {
        manager.setManageRoot(agent, _leaf(address(usdc), ERC20.approve.selector, abi.encodePacked(APPROVED)));
        _exec(address(usdc), abi.encodeWithSelector(ERC20.approve.selector, APPROVED, uint256(100e6)));
        assertEq(usdc.allowance(address(vault), APPROVED), 100e6);
    }

    function test_unapproved_recipient_reverts() public {
        manager.setManageRoot(agent, _leaf(address(usdc), ERC20.approve.selector, abi.encodePacked(APPROVED)));
        vm.expectPartialRevert(ManagerWithMerkleVerification.Manager__BadProof.selector);
        _exec(address(usdc), abi.encodeWithSelector(ERC20.approve.selector, EVIL, uint256(100e6)));
    }

    function test_wrong_target_reverts() public {
        manager.setManageRoot(agent, _leaf(address(usdc), ERC20.approve.selector, abi.encodePacked(APPROVED)));
        vm.expectPartialRevert(ManagerWithMerkleVerification.Manager__BadProof.selector);
        _exec(address(0xDEAD), abi.encodeWithSelector(ERC20.approve.selector, APPROVED, uint256(1e6)));
    }

    function test_unauthorized_caller_reverts() public {
        manager.setManageRoot(agent, _leaf(address(usdc), ERC20.approve.selector, abi.encodePacked(APPROVED)));
        bytes32[][] memory proofs = new bytes32[][](1);
        proofs[0] = new bytes32[](0);
        address[] memory decoders = new address[](1);
        decoders[0] = address(decoder);
        address[] memory targets = new address[](1);
        targets[0] = address(usdc);
        bytes[] memory datas = new bytes[](1);
        datas[0] = abi.encodeWithSelector(ERC20.approve.selector, APPROVED, uint256(1e6));
        uint256[] memory values = new uint256[](1);
        values[0] = 0;
        vm.prank(EVIL);
        vm.expectRevert(bytes("UNAUTHORIZED"));
        manager.manageVaultWithMerkleVerification(proofs, decoders, targets, datas, values);
    }

    function test_usyc_deposit_wrong_receiver_reverts() public {
        MockUsycTeller teller = new MockUsycTeller();
        manager.setManageRoot(
            agent, _leaf(address(teller), ExampleDecoderAndSanitizer.deposit.selector, abi.encodePacked(address(vault)))
        );
        // depositing to the vault is fine; to EVIL is rejected
        _exec(address(teller), abi.encodeWithSelector(ExampleDecoderAndSanitizer.deposit.selector, uint256(1e6), address(vault)));
        vm.expectPartialRevert(ManagerWithMerkleVerification.Manager__BadProof.selector);
        _exec(address(teller), abi.encodeWithSelector(ExampleDecoderAndSanitizer.deposit.selector, uint256(1e6), EVIL));
    }

    function test_cctp_wrong_domain_reverts() public {
        MockTokenMessenger cctp = new MockTokenMessenger();
        address remote = address(0x5151);
        uint32 good = 6;
        uint32 bad = 7;
        bytes memory pinned = abi.encodePacked(address(usdc), remote, good);
        manager.setManageRoot(agent, _leaf(address(cctp), ExampleDecoderAndSanitizer.depositForBurn.selector, pinned));

        _execCctp(cctp, good, remote); // pinned domain -> ok
        vm.expectPartialRevert(ManagerWithMerkleVerification.Manager__BadProof.selector);
        _execCctp(cctp, bad, remote); // same recipient, different chain -> rejected
    }

    function _execCctp(MockTokenMessenger cctp, uint32 domain, address remote) internal {
        bytes memory data = abi.encodeWithSelector(
            ExampleDecoderAndSanitizer.depositForBurn.selector,
            uint256(1e6), domain, bytes32(uint256(uint160(remote))), address(usdc), bytes32(0), uint256(0), uint32(1000)
        );
        _exec(address(cctp), data);
    }
}
