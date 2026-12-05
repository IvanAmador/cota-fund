// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {Codes, TransferRestricted} from "../src/Codes.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {INavSource} from "../src/INavSource.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {MockNav} from "./mocks/MockNav.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";

contract MarketMultiFundTest is Test {
    address private constant ALICE = address(0xA11CE);
    address private constant BOB = address(0xB0B);
    address private constant TREASURY = address(0xBEEF);

    IdentityRegistry private registry;
    MockUSD private usd;
    SecondaryMarket private market;

    FundToken private fundA;
    LockupModule private lockupA;
    MockNav private navA;

    FundToken private fundB;
    LockupModule private lockupB;
    MockNav private navB;

    function setUp() public {
        vm.warp(1_000_000);
        registry = new IdentityRegistry(address(this));
        registry.approve(ALICE, 1);
        registry.approve(BOB, 1);
        usd = new MockUSD();
        market = new SecondaryMarket(address(this), usd, TREASURY);
        market.setFactory(address(this));

        (fundA, lockupA) = _newFund("Fund A", "FA");
        (fundB, lockupB) = _newFund("Fund B", "FB");
        navA = new MockNav(20e6, uint64(block.timestamp), true);
        navB = new MockNav(20e6, uint64(block.timestamp), true);
        market.registerFund(fundA, INavSource(address(navA)), lockupA);
        market.registerFund(fundB, INavSource(address(navB)), lockupB);

        address[2] memory people = [ALICE, BOB];
        for (uint256 i; i < people.length; ++i) {
            fundA.issue(people[i], 100);
            fundB.issue(people[i], 100);
            usd.mint(people[i], 1_000e6);
            vm.startPrank(people[i]);
            fundA.approve(address(market), type(uint256).max);
            fundB.approve(address(market), type(uint256).max);
            usd.approve(address(market), type(uint256).max);
            vm.stopPrank();
        }
    }

    function _newFund(string memory name, string memory symbol)
        private
        returns (FundToken fund, LockupModule lockup)
    {
        ModularCompliance compliance = new ModularCompliance(address(this), registry);
        fund = new FundToken(address(this), compliance, name, symbol, 1_000_000);
        fund.setIssuer(address(this));
        lockup = new LockupModule(address(this), address(compliance));
        compliance.addModule(lockup);
        compliance.setToken(address(fund));
    }

    function _sell(FundToken fund, uint256 qty, uint256 price) private returns (uint256 id) {
        vm.prank(ALICE);
        id = market.createSell(address(fund), qty, price, uint64(block.timestamp + 1 days));
    }

    function test_OrderSettlesOnlyInItsFund() public {
        uint256 id = _sell(fundA, 10, 20e6);
        uint256 supplyB = fundB.totalSupply();
        uint256 aliceB = fundB.balanceOf(ALICE);
        uint256 bobB = fundB.balanceOf(BOB);
        uint256 supplyA = fundA.totalSupply();

        vm.prank(BOB);
        assertTrue(market.accept(id));

        assertEq(fundA.balanceOf(ALICE), 90);
        assertEq(fundA.balanceOf(BOB), 110);
        assertEq(fundA.totalSupply(), supplyA);
        assertEq(fundB.totalSupply(), supplyB);
        assertEq(fundB.balanceOf(ALICE), aliceB);
        assertEq(fundB.balanceOf(BOB), bobB);
        assertEq(market.getOrder(id).fund, address(fundA));
    }

    function test_UsesNavOfOrdersFund() public {
        navB.setNav(40e6);
        uint256 id = _sell(fundB, 1, 40e6);
        assertEq(market.getOrder(id).fund, address(fundB));

        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.PRICE_OUT_OF_BAND, 20e6));
        vm.prank(ALICE);
        market.createSell(address(fundA), 1, 40e6, uint64(block.timestamp + 1 days));

        vm.prank(BOB);
        assertTrue(market.accept(id));
    }

    function test_UsesLockupOfOrdersFund() public {
        // Carol's only lot in B is older than penaltyAgeSecs; her only lot in A is brand new.
        address carol = address(0xCA201);
        registry.approve(carol, 1);
        fundB.issue(carol, 50);
        vm.warp(block.timestamp + 601);
        fundA.issue(carol, 50);
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.startPrank(carol);
        uint256 idA = market.createSell(address(fundA), 20, 20e6, expiry);
        uint256 idB = market.createSell(address(fundB), 20, 20e6, expiry);
        vm.stopPrank();
        assertEq(market.quote(idA, BOB).penalty, 8e6);
        assertEq(market.quote(idB, BOB).penalty, 0);
    }

    function test_UnregisteredFundReverts() public {
        (FundToken fundC,) = _newFund("Fund C", "FC");
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.expectRevert(abi.encodeWithSelector(SecondaryMarket.FundNotRegistered.selector, address(fundC)));
        vm.prank(ALICE);
        market.createSell(address(fundC), 1, 20e6, expiry);
        vm.expectRevert(abi.encodeWithSelector(SecondaryMarket.FundNotRegistered.selector, address(fundC)));
        vm.prank(ALICE);
        market.createBuy(address(fundC), 1, 20e6, expiry);
        vm.expectRevert(abi.encodeWithSelector(SecondaryMarket.FundNotRegistered.selector, address(fundC)));
        market.navInfo(address(fundC));
    }

    function test_OnlyFactoryRegisters() public {
        (FundToken fundC, LockupModule lockupC) = _newFund("Fund C", "FC");
        MockNav navC = new MockNav(20e6, uint64(block.timestamp), true);
        vm.expectRevert(SecondaryMarket.NotFactory.selector);
        vm.prank(ALICE);
        market.registerFund(fundC, INavSource(address(navC)), lockupC);

        vm.prank(ALICE);
        vm.expectRevert();
        market.setFactory(ALICE);

        vm.expectEmit(true, false, false, true, address(market));
        emit SecondaryMarket.FundRegistered(address(fundC), address(navC), address(lockupC));
        market.registerFund(fundC, INavSource(address(navC)), lockupC);
        SecondaryMarket.FundInfo memory info = market.fundInfo(address(fundC));
        assertEq(address(info.nav), address(navC));
        assertEq(address(info.lockup), address(lockupC));
        assertTrue(info.registered);
        assertFalse(info.paused);
    }

    function test_RegisterRejectsLockupFromOtherCompliance() public {
        (FundToken fundC,) = _newFund("Fund C", "FC");
        MockNav navC = new MockNav(20e6, uint64(block.timestamp), true);
        vm.expectRevert(SecondaryMarket.LockupMismatch.selector);
        market.registerFund(fundC, INavSource(address(navC)), lockupA);
        assertFalse(market.fundInfo(address(fundC)).registered);
    }

    function test_RegisterRejectsZeroAddress() public {
        (FundToken fundC, LockupModule lockupC) = _newFund("Fund C", "FC");
        MockNav navC = new MockNav(20e6, uint64(block.timestamp), true);
        vm.expectRevert(SecondaryMarket.ZeroAddress.selector);
        market.registerFund(FundToken(address(0)), INavSource(address(navC)), lockupC);
        vm.expectRevert(SecondaryMarket.ZeroAddress.selector);
        market.registerFund(fundC, INavSource(address(0)), lockupC);
        vm.expectRevert(SecondaryMarket.ZeroAddress.selector);
        market.registerFund(fundC, INavSource(address(navC)), LockupModule(address(0)));
    }

    function test_RegisterTwiceReverts() public {
        vm.expectRevert(SecondaryMarket.AlreadyRegistered.selector);
        market.registerFund(fundA, INavSource(address(navA)), lockupA);
        assertEq(address(market.fundInfo(address(fundA)).nav), address(navA));
    }

    function test_PausedFundRefusesAcceptWithoutRevert() public {
        uint256 id = _sell(fundA, 10, 20e6);
        vm.expectEmit(true, false, false, true, address(market));
        emit SecondaryMarket.FundPaused(address(fundA), true);
        market.pauseFund(address(fundA), true);
        assertTrue(market.fundInfo(address(fundA)).paused);

        uint256[4] memory before =
            [fundA.balanceOf(ALICE), fundA.balanceOf(BOB), usd.balanceOf(ALICE), usd.balanceOf(BOB)];
        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.SettlementRefused(id, address(fundA), Codes.PAUSED, 0);
        vm.prank(BOB);
        assertFalse(market.accept(id));
        assertEq(fundA.balanceOf(ALICE), before[0]);
        assertEq(fundA.balanceOf(BOB), before[1]);
        assertEq(usd.balanceOf(ALICE), before[2]);
        assertEq(usd.balanceOf(BOB), before[3]);
        assertEq(uint256(market.status(id)), uint256(SecondaryMarket.Status.Open));

        // Pausing A does not affect B; unpausing A re-enables settlement.
        uint256 idB = _sell(fundB, 1, 20e6);
        vm.prank(BOB);
        assertTrue(market.accept(idB));
        market.pauseFund(address(fundA), false);
        vm.prank(BOB);
        assertTrue(market.accept(id));
    }

    function test_PausedFundAllowsCancel() public {
        uint256 id = _sell(fundA, 10, 20e6);
        market.pauseFund(address(fundA), true);
        vm.prank(ALICE);
        market.cancel(id);
        assertEq(uint256(market.status(id)), uint256(SecondaryMarket.Status.Cancelled));
    }

    function test_PausedFundBlocksCreate() public {
        vm.prank(ALICE);
        vm.expectRevert();
        market.pauseFund(address(fundA), true);

        market.pauseFund(address(fundA), true);
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.PAUSED, 0));
        vm.prank(ALICE);
        market.createSell(address(fundA), 1, 20e6, expiry);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.PAUSED, 0));
        vm.prank(ALICE);
        market.createBuy(address(fundA), 1, 20e6, expiry);
        _sell(fundB, 1, 20e6);
    }

    function test_EventsCarryFund() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.expectEmit(true, true, true, true, address(market));
        emit SecondaryMarket.OrderCreated(1, address(fundB), ALICE, SecondaryMarket.Side.Sell, 5, 20e6, expiry);
        uint256 id = _sell(fundB, 5, 20e6);

        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.OrderCancelled(id, address(fundB));
        vm.prank(ALICE);
        market.cancel(id);

        uint256 id2 = _sell(fundB, 5, 20e6);
        registry.revoke(BOB);
        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.SettlementRefused(id2, address(fundB), Codes.RECIPIENT_NOT_APPROVED, 0);
        vm.prank(BOB);
        assertFalse(market.accept(id2));
        registry.approve(BOB, 1);

        uint256 id3 = _sell(fundA, 2, 20e6);
        SecondaryMarket.Quote memory q = market.quote(id3, BOB);
        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.Settled(
            id3, address(fundA), BOB, ALICE, 2, 20e6, q.buyerPays, q.sellerReceives, q.treasuryAmount,
            uint8(INavSource.Source.PRIMARY_CHAINLINK), uint64(block.timestamp)
        );
        vm.prank(BOB);
        assertTrue(market.accept(id3));
    }

    function test_NavInfoReportsSource() public {
        navA.setSource(INavSource.Source.FALLBACK_SIGNED);
        navA.setTs(uint64(block.timestamp - 5));
        (uint256 usd6, uint64 ts, bool fresh, uint8 source) = market.navInfo(address(fundA));
        assertEq(usd6, 20e6);
        assertEq(ts, block.timestamp - 5);
        assertTrue(fresh);
        assertEq(source, 2);
        (,,, uint8 sourceB) = market.navInfo(address(fundB));
        assertEq(sourceB, 1);

        uint256 id = _sell(fundA, 1, 20e6);
        SecondaryMarket.Quote memory q = market.quote(id, BOB);
        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.Settled(
            id, address(fundA), BOB, ALICE, 1, 20e6, q.buyerPays, q.sellerReceives, q.treasuryAmount,
            2, uint64(block.timestamp - 5)
        );
        vm.prank(BOB);
        assertTrue(market.accept(id));
    }
}
