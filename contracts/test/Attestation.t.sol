// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Attestation} from "../src/Attestation.sol";

contract AttestationTest is Test {
    Attestation internal attestation;
    address internal owner = address(0xA0);

    function setUp() public {
        attestation = new Attestation(owner);
    }

    function test_AttestationExpiredBlocksHeadroom() public {
        uint64 expiry = uint64(block.timestamp + 10);
        vm.prank(owner);
        attestation.attest(100, expiry, "issuer");
        vm.warp(uint256(expiry) + 1);
        assertFalse(attestation.valid());
        assertEq(attestation.headroom(10), 0);
    }

    function test_HeadroomComputed() public {
        vm.prank(owner);
        attestation.attest(100, uint64(block.timestamp + 10), "issuer");
        assertEq(attestation.headroom(35), 65);
        assertEq(attestation.headroom(100), 0);
        assertEq(attestation.headroom(101), 0);
    }

    function test_OnlyOwnerAttests() public {
        vm.prank(address(0xBEEF));
        vm.expectRevert();
        attestation.attest(100, uint64(block.timestamp + 10), "issuer");
    }

    function test_ValidAtExactExpiry() public {
        uint64 expiry = uint64(block.timestamp + 10);
        vm.prank(owner);
        attestation.attest(100, expiry, "issuer");
        vm.warp(expiry);
        assertTrue(attestation.valid());
    }

    function test_AttestRequiresFutureExpiry() public {
        vm.prank(owner);
        vm.expectRevert(Attestation.ExpiryNotFuture.selector);
        attestation.attest(100, uint64(block.timestamp), "issuer");
    }
}
