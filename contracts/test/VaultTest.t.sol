// SPDX-License-Identifier: MIT
pragma solidity 0.8.21;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "solmate/tokens/ERC20.sol";
import {Authority} from "solmate/auth/Auth.sol";
import {BoringVault} from "../src/BoringVault.sol";
import {Accountant} from "../src/Accountant.sol";
import {Teller} from "../src/Teller.sol";
import {SimpleRolesAuthority} from "../src/SimpleRolesAuthority.sol";

contract MockUSDC is ERC20 {
    constructor() ERC20("USD Coin", "USDC", 6) {}
    function mint(address to, uint256 a) external { _mint(to, a); }
}

/// Deposit/withdraw + NAV-bound (auto-pause) coverage for the vault stack.  forge test --match-contract Vault -vv
contract VaultTest is Test {
    MockUSDC usdc;
    SimpleRolesAuthority auth;
    BoringVault vault;
    Accountant accountant;
    Teller teller;
    address owner = address(this);
    address user = address(0xBEEF);

    function setUp() public {
        usdc = new MockUSDC();
        auth = new SimpleRolesAuthority(owner);
        vault = new BoringVault(owner, "Agent Vault", "aVLT", 18);
        accountant = new Accountant(owner, address(vault), 6, 1e6);
        teller = new Teller(owner, address(vault), address(accountant), address(usdc));

        vault.setAuthority(Authority(address(auth)));
        accountant.setAuthority(Authority(address(auth)));
        auth.setCapability(address(teller), address(vault), BoringVault.enter.selector, true);
        auth.setCapability(address(teller), address(vault), BoringVault.exit.selector, true);

        usdc.mint(user, 1_000e6);
    }

    function test_deposit_then_withdraw_roundtrips() public {
        vm.startPrank(user);
        usdc.approve(address(vault), 100e6); // BoringVault.enter pulls the asset
        uint256 shares = teller.deposit(100e6, 0);
        assertEq(vault.balanceOf(user), shares);
        assertEq(usdc.balanceOf(address(vault)), 100e6);

        uint256 out = teller.withdraw(shares, 0);
        vm.stopPrank();
        assertEq(out, 100e6);
        assertEq(usdc.balanceOf(user), 1_000e6); // whole
        assertEq(vault.balanceOf(user), 0);
    }

    function test_accountant_pauses_on_insane_rate() public {
        vm.warp(block.timestamp + 2 hours);
        accountant.updateExchangeRate(5e6); // +400% in one update -> tripwire
        assertTrue(accountant.paused());
    }
}
