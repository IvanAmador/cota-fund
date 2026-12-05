// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {LockupModule} from "../src/modules/LockupModule.sol";
import {Codes} from "../src/Codes.sol";
import {StdAssertions} from "forge-std/StdAssertions.sol";

interface Vm {
    function warp(uint256) external;
    function prank(address) external;
}

contract LockupModuleTest is StdAssertions {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant OWNER = address(0xA11CE);
    address private constant COMPLIANCE = address(0xC011);
    address private constant ALICE = address(0xA);
    address private constant BOB = address(0xB);
    LockupModule private module;

    function setUp() public {
        module = new LockupModule(OWNER, COMPLIANCE);
        vm.prank(OWNER);
        module.setLockup(100);
    }

    function _mint(address to, uint256 qty) private {
        vm.prank(COMPLIANCE);
        module.onMint(to, qty);
    }

    function _move(address from, address to, uint256 qty) private {
        vm.prank(COMPLIANCE);
        module.onTransfer(from, to, qty);
    }

    function test_MintCreatesLotAndBlocksTransferBeforeRelease() public {
        vm.warp(1_000);
        _mint(ALICE, 25);
        (uint8 code, uint256 data) = module.check(ALICE, BOB, 1);
        require(code == Codes.GRACE_PERIOD && data == 100, "blocked during lockup");
        LockupModule.Lot[] memory userLots = module.lots(ALICE);
        require(userLots.length == 1 && userLots[0].qty == 25 && userLots[0].acquiredAt == 1_000, "mint lot");
        require(module.releasedBalance(ALICE) == 0, "not released");
    }

    function test_ReleasedAtExactTimestamp() public {
        vm.warp(1_000);
        _mint(ALICE, 10);
        vm.warp(1_099);
        require(module.releasedBalance(ALICE) == 0, "still locked");
        vm.warp(1_100);
        require(module.releasedBalance(ALICE) == 10, "released at boundary");
        (uint8 code,) = module.check(ALICE, BOB, 10);
        require(code == Codes.OK, "transfer allowed");
    }

    function test_PartialReleaseMultipleLots() public {
        vm.warp(1_000); _mint(ALICE, 10);
        vm.warp(1_050); _mint(ALICE, 20);
        vm.warp(1_100);
        require(module.releasedBalance(ALICE) == 10, "only first lot released");
        require(module.nextReleaseIn(ALICE) == 50, "next release delay");
    }

    function test_TransferConsumesOldestReleasedFirst() public {
        vm.warp(1_000); _mint(ALICE, 10);
        vm.warp(1_050); _mint(ALICE, 20);
        vm.warp(1_100); _move(ALICE, BOB, 10);
        LockupModule.Lot[] memory senderLots = module.lots(ALICE);
        LockupModule.Lot[] memory recipientLots = module.lots(BOB);
        require(senderLots.length == 1 && senderLots[0].qty == 20 && senderLots[0].acquiredAt == 1_050, "oldest released consumed");
        require(recipientLots.length == 1 && recipientLots[0].acquiredAt == 1_000, "oldest moved");
    }

    function test_RecipientKeepsOriginalAcquiredAt() public {
        vm.warp(1_000); _mint(ALICE, 5);
        vm.warp(1_100); _move(ALICE, BOB, 5);
        LockupModule.Lot[] memory received = module.lots(BOB);
        require(received.length == 1 && received[0].acquiredAt == 1_000, "original acquisition time");
    }

    function test_ReceivingNewSharesDoesNotLockOldOnes() public {
        vm.warp(1_000); _mint(ALICE, 5);
        vm.warp(1_100); _mint(BOB, 4);
        _move(ALICE, BOB, 5);
        require(module.releasedBalance(BOB) == 5, "old received shares stay released");
        require(module.lots(BOB).length == 2, "new shares stay separate");
    }

    function test_MergeWhenOverMaxLots() public {
        for (uint64 i; i < 9; ++i) {
            vm.warp(2_000 + uint256(i) * 10);
            _mint(ALICE, 1);
        }
        LockupModule.Lot[] memory userLots = module.lots(ALICE);
        require(userLots.length == 8, "bounded lot count");
        require(userLots[0].qty == 2 && userLots[0].acquiredAt == 2_010, "merge uses nearest eligible pair");
    }

    function test_MergeNeverRelocksReleasedShares() public {
        vm.prank(OWNER); module.setLockup(100);
        for (uint64 i; i < 8; ++i) { vm.warp(10_000 + uint256(i) * 100); _mint(ALICE, 1); }
        vm.warp(20_000);
        uint256 beforeBalance = module.releasedBalance(ALICE);
        _mint(ALICE, 1);
        require(module.releasedBalance(ALICE) == beforeBalance, "released balance preserved");
    }

    function test_DustCannotRelockVictim() public {
        vm.prank(OWNER); module.setLockup(100);
        for (uint64 i; i < 8; ++i) { vm.warp(30_000 + uint256(i) * 100); _mint(ALICE, 1); }
        vm.warp(40_000);
        uint256 releasedBefore = module.releasedBalance(ALICE);
        for (uint64 i; i < 5; ++i) { vm.warp(40_001 + uint256(i)); _mint(ALICE, 1); }
        require(module.releasedBalance(ALICE) >= releasedBefore, "dust cannot relock victim");
    }

    function test_GraceDataIsSecondsUntilNextLot() public {
        vm.warp(3_000); _mint(ALICE, 5);
        vm.warp(3_050); _mint(ALICE, 7);
        vm.warp(3_075);
        (uint8 code, uint256 data) = module.check(ALICE, BOB, 6);
        require(code == Codes.GRACE_PERIOD && data == 25, "next lot release delay");
        require(module.nextReleaseIn(ALICE) == 25, "next release view");
    }

    function test_ZeroQtyTransferIgnored() public {
        vm.warp(4_000); _mint(ALICE, 3);
        _move(ALICE, BOB, 0);
        require(module.lots(ALICE).length == 1 && module.lots(BOB).length == 0, "zero transfer ignored");
    }

    function test_YoungQtyCountsOnlyConsumedYoungLots() public {
        vm.prank(OWNER);
        module.setLockup(0);
        vm.warp(5_000); _mint(ALICE, 4);
        vm.warp(5_050); _mint(ALICE, 6);
        vm.warp(5_100);
        require(module.youngQty(ALICE, 7, 75) == 3, "counts young portion of fifo consumption");
        require(module.youngQty(ALICE, 4, 75) == 0, "old shares first");
    }

    function test_SelfTransferKeepsLots() public {
        vm.warp(6_000); _mint(ALICE, 4);
        vm.warp(6_050); _mint(ALICE, 6);
        vm.warp(6_100); _move(ALICE, ALICE, 7);
        LockupModule.Lot[] memory userLots = module.lots(ALICE);
        require(userLots.length == 2, "lot count preserved");
        require(userLots[0].qty == 4 && userLots[0].acquiredAt == 6_000, "first lot preserved");
        require(userLots[1].qty == 6 && userLots[1].acquiredAt == 6_050, "second lot preserved");
    }

    function test_TransferFallsBackToLockedLotsWhenForced() public {
        vm.warp(7_000); _mint(ALICE, 4);
        vm.warp(7_050); _mint(ALICE, 6);
        vm.warp(7_100); _move(ALICE, BOB, 7);
        LockupModule.Lot[] memory senderLots = module.lots(ALICE);
        LockupModule.Lot[] memory recipientLots = module.lots(BOB);
        assertEq(senderLots.length, 1);
        assertEq(senderLots[0].qty, 3);
        assertEq(senderLots[0].acquiredAt, 7_050);
        assertEq(recipientLots.length, 2);
        assertEq(recipientLots[0].qty, 4);
        assertEq(recipientLots[0].acquiredAt, 7_000);
        assertEq(recipientLots[1].qty, 3);
        assertEq(recipientLots[1].acquiredAt, 7_050);
    }
}
