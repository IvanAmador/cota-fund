// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {Codes} from "../src/Codes.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {INavSource} from "../src/INavSource.sol";
import {MockNav} from "./mocks/MockNav.sol";
import {MaliciousUSD} from "./mocks/MaliciousUSD.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";

contract SettlementUSD is ERC20 {
    constructor() ERC20("Settlement USD", "sUSD") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function burn(address from, uint256 amount) external { _burn(from, amount); }
}

contract MarketSettlementTest is Test {
    address private constant ALICE = address(0xA11CE);
    address private constant BOB = address(0xB0B);
    address private constant TREASURY = address(0xBEEF);
    IdentityRegistry private registry;
    ModularCompliance private compliance;
    FundToken private fund;
    LockupModule private lockup;
    MockNav private mockNav;
    SettlementUSD private usd;
    SecondaryMarket private market;

    function setUp() public {
        registry = new IdentityRegistry(address(this));
        compliance = new ModularCompliance(address(this), registry);
        fund = new FundToken(address(this), compliance, "Fund Token", "FUND", 1_000_000);
        fund.setIssuer(address(this));
        lockup = new LockupModule(address(this), address(compliance));
        compliance.addModule(lockup);
        compliance.setToken(address(fund));
        registry.approve(ALICE, 1);
        registry.approve(BOB, 1);
        registry.approve(address(this), 1);
        fund.issue(ALICE, 100);
        fund.issue(BOB, 100);
        mockNav = new MockNav(20e6, uint64(block.timestamp), true);
        usd = new SettlementUSD();
        market = new SecondaryMarket(address(this), usd, TREASURY);
        market.setFactory(address(this));
        market.registerFund(fund, INavSource(address(mockNav)), lockup);
        usd.mint(BOB, 1_000e6);
        usd.mint(ALICE, 1_000e6);
        vm.prank(ALICE);
        fund.approve(address(market), type(uint256).max);
        vm.prank(BOB);
        fund.approve(address(market), type(uint256).max);
        vm.prank(ALICE);
        usd.approve(address(market), type(uint256).max);
        vm.prank(BOB);
        usd.approve(address(market), type(uint256).max);
    }

    function _sell(uint256 qty, uint256 price) private returns (uint256 id) {
        vm.prank(ALICE);
        id = market.createSell(address(fund), qty, price, uint64(block.timestamp + 1 days));
    }

    function _buy(uint256 qty, uint256 price) private returns (uint256 id) {
        vm.prank(ALICE);
        id = market.createBuy(address(fund), qty, price, uint64(block.timestamp + 1 days));
    }

    function test_QuoteMatchesSpecExample() public {
        uint256 id = _sell(20, 20_400_000);
        SecondaryMarket.Quote memory q = market.quote(id, BOB);
        assertEq(q.gross, 408_000_000);
        assertEq(q.spread, 4_080_000);
        assertEq(q.penalty, 8_160_000);
        assertEq(q.buyerPays, 412_080_000);
        assertEq(q.sellerReceives, 399_840_000);
        assertEq(q.treasuryAmount, 12_240_000);
    }

    function test_SettleHappyPathMovesSharesAndUsd() public {
        uint256 id = _sell(20, 20_400_000);
        uint256 aliceSharesBefore = fund.balanceOf(ALICE);
        uint256 bobSharesBefore = fund.balanceOf(BOB);
        uint256 aliceUsdBefore = usd.balanceOf(ALICE);
        uint256 bobUsdBefore = usd.balanceOf(BOB);
        uint256 treasuryBefore = usd.balanceOf(TREASURY);
        vm.prank(BOB);
        assertTrue(market.accept(id));
        assertEq(fund.balanceOf(ALICE), aliceSharesBefore - 20);
        assertEq(fund.balanceOf(BOB), bobSharesBefore + 20);
        assertEq(usd.balanceOf(ALICE), aliceUsdBefore + 399_840_000);
        assertEq(usd.balanceOf(BOB), bobUsdBefore - 412_080_000);
        assertEq(usd.balanceOf(TREASURY), treasuryBefore + 12_240_000);
        assertEq(uint256(412_080_000), uint256(399_840_000 + 12_240_000));
    }

    function test_RoundingUpFavorsFund() public {
        uint256 id = _sell(1, 20_000_001);
        SecondaryMarket.Quote memory q = market.quote(id, BOB);
        assertEq(q.spread, 200_001);
        assertEq(q.penalty, 400_001);
    }

    function test_NoPenaltyForOldLots() public {
        uint256 id = _sell(20, 20_400_000);
        vm.warp(block.timestamp + 601);
        assertEq(market.quote(id, BOB).penalty, 0);
    }

    function test_RevokedBuyerBetweenOfferAndAcceptRefusesAndKeepsBalances() public {
        uint256 id = _sell(20, 20_000_000);
        uint256 a = fund.balanceOf(ALICE); uint256 b = fund.balanceOf(BOB);
        uint256 au = usd.balanceOf(ALICE); uint256 bu = usd.balanceOf(BOB);
        registry.revoke(BOB);
        vm.prank(BOB);
        assertTrue(!market.accept(id));
        assertEq(fund.balanceOf(ALICE), a); assertEq(fund.balanceOf(BOB), b);
        assertEq(usd.balanceOf(ALICE), au); assertEq(usd.balanceOf(BOB), bu);
        assertEq(uint256(market.getOrder(id).status), uint256(SecondaryMarket.Status.Open));
    }

    function test_RemovedBuyerSettlementIsRefused() public {
        uint256 id = _sell(20, 20_000_000);
        uint256 a = fund.balanceOf(ALICE); uint256 b = fund.balanceOf(BOB);
        uint256 au = usd.balanceOf(ALICE); uint256 bu = usd.balanceOf(BOB);
        registry.remove(BOB);
        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.RECIPIENT_NOT_APPROVED, 0);
        vm.prank(BOB);
        assertTrue(!market.accept(id));
        assertEq(fund.balanceOf(ALICE), a); assertEq(fund.balanceOf(BOB), b);
        assertEq(usd.balanceOf(ALICE), au); assertEq(usd.balanceOf(BOB), bu);
        assertEq(uint256(market.getOrder(id).status), uint256(SecondaryMarket.Status.Open));
    }

    function test_RemovedMakerSettlementIsRefused() public {
        uint256 id = _sell(20, 20_000_000);
        uint256 a = fund.balanceOf(ALICE); uint256 b = fund.balanceOf(BOB);
        uint256 au = usd.balanceOf(ALICE); uint256 bu = usd.balanceOf(BOB);
        uint256 treasury = usd.balanceOf(TREASURY);
        registry.remove(ALICE);
        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.SENDER_NOT_APPROVED, 0);
        vm.prank(BOB);
        assertTrue(!market.accept(id));
        assertEq(fund.balanceOf(ALICE), a); assertEq(fund.balanceOf(BOB), b);
        assertEq(usd.balanceOf(ALICE), au); assertEq(usd.balanceOf(BOB), bu);
        assertEq(usd.balanceOf(TREASURY), treasury);
        assertEq(uint256(market.getOrder(id).status), uint256(SecondaryMarket.Status.Open));
    }

    function test_DoubleAcceptSecondFails() public {
        uint256 id = _sell(1, 20e6);
        vm.prank(BOB); assertTrue(market.accept(id));
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.OFFER_NOT_OPEN, 0);
        vm.prank(BOB); assertTrue(!market.accept(id));
        assertEq(uint256(market.getOrder(id).status), uint256(SecondaryMarket.Status.Settled));
    }

    function test_ExpiredRefused() public {
        uint64 expiry = uint64(block.timestamp + 10);
        vm.prank(ALICE); uint256 id = market.createSell(address(fund), 1, 20e6, expiry);
        vm.warp(expiry);
        vm.prank(BOB); assertTrue(market.accept(id));
        vm.prank(ALICE); uint256 id2 = market.createSell(address(fund), 1, 20e6, uint64(block.timestamp + 10));
        uint64 expiry2 = market.getOrder(id2).expiresAt;
        vm.warp(uint256(expiry2) + 1);
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id2, address(fund), 13, expiry2);
        vm.prank(BOB); assertTrue(!market.accept(id2));
    }

    function test_SellerMovedSharesOutRefused() public {
        uint256 id = _sell(20, 20e6);
        vm.prank(ALICE); fund.transfer(address(this), 90);
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.INSUFFICIENT_SHARES, 10);
        vm.prank(BOB); assertTrue(!market.accept(id));
    }

    function test_AllowanceRevokedRefused() public {
        uint256 id = _sell(1, 20e6);
        vm.prank(ALICE); fund.approve(address(market), 0);
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.SHARES_ALLOWANCE, 0);
        vm.prank(BOB); assertTrue(!market.accept(id));
        vm.prank(ALICE); fund.approve(address(market), type(uint256).max);
        id = _sell(1, 20e6);
        vm.prank(BOB); usd.approve(address(market), 0);
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.FUNDS_ALLOWANCE, 0);
        vm.prank(BOB); assertTrue(!market.accept(id));
    }

    function test_InsufficientFundsRefused() public {
        uint256 id = _sell(1, 20e6);
        usd.burn(BOB, usd.balanceOf(BOB));
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.INSUFFICIENT_FUNDS, 0);
        vm.prank(BOB); assertTrue(!market.accept(id));
    }

    function test_CancelledCannotSettle() public {
        uint256 id = _sell(1, 20e6);
        vm.prank(ALICE); market.cancel(id);
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.OFFER_NOT_OPEN, 0);
        vm.prank(BOB); assertTrue(!market.accept(id));
    }

    function test_BuyProposalAcceptedBySeller() public {
        uint256 id = _buy(5, 20e6);
        vm.prank(BOB); assertTrue(market.accept(id));
        assertEq(fund.balanceOf(ALICE), 105);
        assertEq(fund.balanceOf(BOB), 95);
    }

    function test_MakerCannotAcceptOwn() public {
        uint256 id = _sell(1, 20e6);
        vm.expectRevert(SecondaryMarket.MakerCannotAccept.selector);
        vm.prank(ALICE); market.accept(id);
    }

    function test_OracleStaleRefused() public {
        uint256 id = _sell(1, 20e6); mockNav.setFresh(false);
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.ORACLE_STALE, 0);
        vm.prank(BOB); assertTrue(!market.accept(id));
    }

    function test_PriceMovedOutOfBandRefused() public {
        uint256 id = _sell(1, 20e6); mockNav.setNav(30e6);
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.PRICE_OUT_OF_BAND, 30e6);
        vm.prank(BOB); assertTrue(!market.accept(id));
    }

    function test_PausedFundRefusesSettlement() public {
        uint256 id = _sell(1, 20e6); fund.pause();
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.PAUSED, 0);
        vm.prank(BOB); assertTrue(!market.accept(id));
    }

    function test_RefusalEmitsEventAndDoesNotRevert() public {
        uint256 id = _sell(1, 20e6); registry.revoke(BOB);
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.RECIPIENT_NOT_APPROVED, 0);
        vm.prank(BOB); assertTrue(!market.accept(id));
    }

    function test_ReentrancyGuard() public {
        MaliciousUSD badUsd = new MaliciousUSD();
        SecondaryMarket badMarket = new SecondaryMarket(address(this), badUsd, TREASURY);
        badMarket.setFactory(address(this));
        badMarket.registerFund(fund, INavSource(address(mockNav)), lockup);
        vm.prank(ALICE); uint256 id = badMarket.createSell(address(fund), 1, 20e6, uint64(block.timestamp + 1 days));
        badUsd.mint(BOB, 30e6);
        vm.prank(ALICE); fund.approve(address(badMarket), 1);
        vm.prank(BOB); badUsd.approve(address(badMarket), 30e6);
        badUsd.configure(address(badMarket), id);
        vm.prank(BOB); assertTrue(badMarket.accept(id));
        assertTrue(!badUsd.reentrySucceeded());
        assertEq(uint256(badMarket.getOrder(id).status), uint256(SecondaryMarket.Status.Settled));
        assertEq(fund.balanceOf(BOB), 101);
    }

    function test_AcceptWithLimitsRefusesWhenFeesRaised() public {
        uint256 id = _sell(1, 20e6);
        market.setFees(1_000, 200, 600);
        uint256 changedBuyerPays = market.quote(id, BOB).buyerPays;
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.QUOTE_CHANGED, changedBuyerPays);
        vm.prank(BOB);
        assertFalse(market.acceptWithLimits(id, 20_200_000, 0));
        assertEq(uint256(market.getOrder(id).status), uint256(SecondaryMarket.Status.Open));
    }

    function test_AcceptWithLimitsSettlesWithinLimits() public {
        uint256 id = _sell(1, 20e6);
        SecondaryMarket.Quote memory q = market.quote(id, BOB);
        vm.prank(BOB);
        assertTrue(market.acceptWithLimits(id, q.buyerPays, q.sellerReceives));
        assertEq(uint256(market.getOrder(id).status), uint256(SecondaryMarket.Status.Settled));
    }

    function test_AcceptWithLimitsRefusesWhenSellerReceivesLess() public {
        uint256 id = _sell(1, 20e6);
        uint256 sellerReceives = market.quote(id, BOB).sellerReceives;
        vm.expectEmit(true, false, false, true);
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.QUOTE_CHANGED, sellerReceives);
        vm.prank(BOB);
        assertFalse(market.acceptWithLimits(id, type(uint256).max, sellerReceives + 1));
    }
}
