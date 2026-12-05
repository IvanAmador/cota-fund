// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MockUSD} from "../src/MockUSD.sol";

contract MockUSDTest is Test {
    MockUSD private token;
    address private alice = address(0xA11CE);
    address private outsider = address(0xBAD);

    function setUp() public {
        token = new MockUSD();
    }

    function test_FaucetLimitsPerWindow() public {
        vm.prank(alice);
        token.faucet();
        assertEq(token.balanceOf(alice), 10_000e6);

        vm.expectRevert(abi.encodeWithSelector(MockUSD.FaucetLimit.selector, 1 hours));
        vm.prank(alice);
        token.faucet();
    }

    function test_Decimals6() public view {
        assertEq(token.decimals(), 6);
    }

    function test_FaucetResetsAfterWindow() public {
        vm.prank(alice);
        token.faucet();

        vm.warp(block.timestamp + 1 hours);
        vm.prank(alice);
        token.faucet();

        assertEq(token.balanceOf(alice), 20_000e6);
    }

    function test_OnlyOwnerCanMint() public {
        token.mint(alice, 123e6);
        assertEq(token.balanceOf(alice), 123e6);

        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, outsider));
        vm.prank(outsider);
        token.mint(alice, 1);
    }

    function test_BurnReducesCallerBalanceAndSupply() public {
        vm.prank(alice);
        token.faucet();

        vm.prank(alice);
        token.burn(4_000e6);

        assertEq(token.balanceOf(alice), 6_000e6);
        assertEq(token.totalSupply(), 6_000e6);
    }

    function test_BurnMoreThanBalanceReverts() public {
        vm.expectRevert();
        vm.prank(alice);
        token.burn(1e6);
    }

    function test_BurnFromRequiresAllowance() public {
        vm.prank(alice);
        token.faucet();

        vm.expectRevert();
        vm.prank(outsider);
        token.burnFrom(alice, 1e6);

        vm.prank(alice);
        token.approve(outsider, 1e6);

        vm.prank(outsider);
        token.burnFrom(alice, 1e6);

        assertEq(token.balanceOf(alice), 9_999e6);
        assertEq(token.totalSupply(), 9_999e6);
    }
}
