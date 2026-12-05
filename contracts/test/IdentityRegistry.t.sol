// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";

contract IdentityRegistryTest is Test {
    IdentityRegistry private registry;
    address private owner = address(this);
    address private alice = address(0xA11CE);
    address private bob = address(0xB0B);

    event Approved(address indexed who, uint8 jurisdiction);
    event Revoked(address indexed who);
    event Frozen(address indexed who, bool frozen);

    function setUp() public {
        registry = new IdentityRegistry(owner);
    }

    function test_ApproveSetsStatusAndJurisdiction() public {
        vm.expectEmit(true, false, false, true, address(registry));
        emit Approved(alice, 7);

        registry.approve(alice, 7);

        assertTrue(registry.isApproved(alice));
        assertEq(registry.jurisdictionOf(alice), 7);
        assertFalse(registry.isFrozen(alice));
    }

    function test_RevokeRemovesApproval() public {
        registry.approve(alice, 7);

        vm.expectEmit(true, false, false, true, address(registry));
        emit Revoked(alice);

        registry.revoke(alice);

        assertFalse(registry.isApproved(alice));
        assertEq(registry.jurisdictionOf(alice), 7);
    }

    function test_OnlyOwnerCanApprove() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, bob));
        vm.prank(bob);
        registry.approve(alice, 7);
    }

    function test_ReapproveAfterRevoke() public {
        registry.approve(alice, 7);
        registry.revoke(alice);

        vm.expectEmit(true, false, false, true, address(registry));
        emit Approved(alice, 12);

        registry.approve(alice, 12);

        assertTrue(registry.isApproved(alice));
        assertEq(registry.jurisdictionOf(alice), 12);
    }

    function test_FrozenFlagIndependent() public {
        registry.approve(alice, 7);

        vm.expectEmit(true, false, false, true, address(registry));
        emit Frozen(alice, true);
        registry.setFrozen(alice, true);

        assertTrue(registry.isApproved(alice));
        assertEq(registry.jurisdictionOf(alice), 7);
        assertTrue(registry.isFrozen(alice));

        registry.approve(alice, 9);
        assertTrue(registry.isFrozen(alice));
        assertEq(registry.jurisdictionOf(alice), 9);

        registry.revoke(alice);
        assertTrue(registry.isFrozen(alice));

        vm.expectEmit(true, false, false, true, address(registry));
        emit Frozen(alice, false);
        registry.setFrozen(alice, false);
        assertFalse(registry.isFrozen(alice));
    }

    function test_OnlyOwnerCanRevokeAndSetFrozen() public {
        vm.startPrank(bob);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, bob));
        registry.revoke(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, bob));
        registry.setFrozen(alice, true);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, bob));
        registry.remove(alice);
        vm.stopPrank();
    }

    function test_RemoveClearsRegistration() public {
        registry.approve(alice, 7);

        vm.expectEmit(true, false, false, true, address(registry));
        emit IdentityRegistry.Removed(alice);
        registry.remove(alice);

        assertFalse(registry.isApproved(alice));
        assertEq(registry.jurisdictionOf(alice), 0);
    }

    function test_RemoveRevokedAccount() public {
        registry.approve(alice, 7);
        registry.revoke(alice);
        registry.remove(alice);
        assertEq(registry.jurisdictionOf(alice), 0);
    }

    function test_RemoveFrozenReverts() public {
        registry.approve(alice, 7);
        registry.setFrozen(alice, true);
        vm.expectRevert(IdentityRegistry.AccountFrozen.selector);
        registry.remove(alice);
        assertTrue(registry.isFrozen(alice));
    }

    function test_RemoveTwiceReverts() public {
        registry.approve(alice, 7);
        registry.remove(alice);
        vm.expectRevert(IdentityRegistry.NotRegistered.selector);
        registry.remove(alice);
    }

    function test_ApproveZeroJurisdictionReverts() public {
        vm.expectRevert(IdentityRegistry.InvalidJurisdiction.selector);
        registry.approve(alice, 0);
    }

    function test_SetFrozenUnregisteredReverts() public {
        vm.expectRevert(IdentityRegistry.NotRegistered.selector);
        registry.setFrozen(alice, true);
    }

    function test_ApproveAfterRemove() public {
        registry.approve(alice, 7);
        registry.remove(alice);
        registry.approve(alice, 2);
        assertTrue(registry.isApproved(alice));
        assertEq(registry.jurisdictionOf(alice), 2);
    }
}
