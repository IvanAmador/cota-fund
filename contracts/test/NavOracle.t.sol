// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {NavOracle} from "../src/NavOracle.sol";
import {INavSource} from "../src/INavSource.sol";

contract NavOracleTest is Test {
    uint256 internal constant SIGNER_KEY = 0xA11CE;
    uint256 internal constant OTHER_KEY = 0xB0B;
    address internal signer;
    address internal owner = address(0xA0);
    NavOracle internal oracle;

    function setUp() public {
        vm.warp(1_000_000);
        signer = vm.addr(SIGNER_KEY);
        oracle = new NavOracle(owner, signer, 1 days);
    }

    function _sig(NavOracle target, uint256 key, uint256 nav, uint64 ts, uint64 until, uint64 nonce)
        internal
        view
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, target.digest(nav, ts, until, nonce));
        return abi.encodePacked(r, s, v);
    }

    function test_ValidReportUpdatesNav() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        vm.expectEmit(true, true, true, true);
        emit NavOracle.NavUpdated(1_234_567, ts, until, 1);
        oracle.submit(1_234_567, ts, until, 1, _sig(oracle, SIGNER_KEY, 1_234_567, ts, until, 1));
        (uint256 nav, uint64 reportTs, bool fresh) = oracle.navPerShare();
        assertEq(nav, 1_234_567);
        assertEq(reportTs, ts);
        assertTrue(fresh);
    }

    function test_NavWithSourceReportsFallbackWhenFresh() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        oracle.submit(1_234_567, ts, until, 1, _sig(oracle, SIGNER_KEY, 1_234_567, ts, until, 1));
        (uint256 nav,, bool fresh, INavSource.Source source) = oracle.navWithSource();
        assertEq(nav, 1_234_567);
        assertTrue(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.FALLBACK_SIGNED));
    }

    function test_NavWithSourceNoneWhenExpired() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        oracle.submit(1_234_567, ts, until, 1, _sig(oracle, SIGNER_KEY, 1_234_567, ts, until, 1));
        vm.warp(until + 1);
        (,, bool fresh, INavSource.Source source) = oracle.navWithSource();
        assertFalse(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.NONE));
    }

    function test_WrongSignerRejected() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        bytes memory wrongSig = _sig(oracle, OTHER_KEY, 10, ts, until, 1);
        vm.expectRevert(NavOracle.WrongSigner.selector);
        oracle.submit(10, ts, until, 1, wrongSig);
    }

    function test_OldOrRepeatedNonceRejected() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        oracle.submit(10, ts, until, 2, _sig(oracle, SIGNER_KEY, 10, ts, until, 2));
        bytes memory repeatedSig = _sig(oracle, SIGNER_KEY, 11, ts, until, 2);
        vm.expectRevert(NavOracle.StaleNonce.selector);
        oracle.submit(11, ts, until, 2, repeatedSig);
        bytes memory oldSig = _sig(oracle, SIGNER_KEY, 12, ts, until, 1);
        vm.expectRevert(NavOracle.StaleNonce.selector);
        oracle.submit(12, ts, until, 1, oldSig);
    }

    function test_NonceJumpTooLargeRejected() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        bytes memory brick = _sig(oracle, SIGNER_KEY, 10, ts, until, type(uint64).max);
        vm.expectRevert(NavOracle.NonceJumpTooLarge.selector);
        oracle.submit(10, ts, until, type(uint64).max, brick);
        bytes memory tooFar = _sig(oracle, SIGNER_KEY, 10, ts, until, 1_000_001);
        vm.expectRevert(NavOracle.NonceJumpTooLarge.selector);
        oracle.submit(10, ts, until, 1_000_001, tooFar);

        // The largest allowed jump is accepted, and the next window is relative to it.
        oracle.submit(10, ts, until, 1_000_000, _sig(oracle, SIGNER_KEY, 10, ts, until, 1_000_000));
        assertEq(oracle.lastNonce(), 1_000_000);
        oracle.submit(11, ts, until, 2_000_000, _sig(oracle, SIGNER_KEY, 11, ts, until, 2_000_000));
        assertEq(oracle.lastNonce(), 2_000_000);
    }

    function test_ExpiredReportNotFresh() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 10;
        oracle.submit(10, ts, until, 1, _sig(oracle, SIGNER_KEY, 10, ts, until, 1));
        vm.warp(until);
        (, , bool freshAtExpiry) = oracle.navPerShare();
        assertTrue(freshAtExpiry);
        vm.warp(uint256(until) + 1);
        (, , bool freshAfterExpiry) = oracle.navPerShare();
        assertFalse(freshAfterExpiry);
    }

    function test_ExpiredReportRejectedOnSubmit() public {
        uint64 ts = uint64(block.timestamp - 10);
        uint64 until = uint64(block.timestamp - 1);
        bytes memory sig = _sig(oracle, SIGNER_KEY, 10, ts, until, 1);
        vm.expectRevert(NavOracle.ReportExpired.selector);
        oracle.submit(10, ts, until, 1, sig);
    }

    function test_FutureTimestampRejected() public {
        uint64 ts = uint64(block.timestamp + 1);
        uint64 until = ts + 10;
        bytes memory sig = _sig(oracle, SIGNER_KEY, 10, ts, until, 1);
        vm.expectRevert(NavOracle.FutureTimestamp.selector);
        oracle.submit(10, ts, until, 1, sig);
    }

    function test_ValidityTooLongRejected() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days + 1;
        bytes memory sig = _sig(oracle, SIGNER_KEY, 10, ts, until, 1);
        vm.expectRevert(NavOracle.ValidityTooLong.selector);
        oracle.submit(10, ts, until, 1, sig);
    }

    function test_SignatureForOtherChainOrContractRejected() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        NavOracle otherOracle = new NavOracle(owner, signer, 1 days);
        bytes memory otherContractSig = _sig(otherOracle, SIGNER_KEY, 10, ts, until, 1);
        vm.expectRevert();
        oracle.submit(10, ts, until, 1, otherContractSig);

        bytes memory originalChainSig = _sig(oracle, SIGNER_KEY, 11, ts, until, 2);
        vm.chainId(block.chainid + 1);
        vm.expectRevert();
        oracle.submit(11, ts, until, 2, originalChainSig);
    }

    function test_ZeroNavRejected() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        bytes memory sig = _sig(oracle, SIGNER_KEY, 0, ts, until, 1);
        vm.expectRevert(NavOracle.ZeroNav.selector);
        oracle.submit(0, ts, until, 1, sig);
    }

    function test_AnyoneCanSubmitSignedReport() public {
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        vm.prank(address(0xCAFE));
        oracle.submit(10, ts, until, 1, _sig(oracle, SIGNER_KEY, 10, ts, until, 1));
        (uint256 nav, , bool fresh) = oracle.navPerShare();
        assertEq(nav, 10);
        assertTrue(fresh);
    }

    function test_OnlyOwnerSetsSigner() public {
        address nextSigner = vm.addr(OTHER_KEY);
        vm.prank(address(0xBEEF));
        vm.expectRevert();
        oracle.setSigner(nextSigner);
        vm.prank(owner);
        oracle.setSigner(nextSigner);
        assertEq(oracle.signer(), nextSigner);
    }

    function test_NoReportIsNotFresh() public view {
        (, uint64 ts, bool fresh) = oracle.navPerShare();
        assertEq(ts, 0);
        assertFalse(fresh);
    }
}
