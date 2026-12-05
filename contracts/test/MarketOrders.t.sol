// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {Codes, TransferRestricted} from "../src/Codes.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {INavSource} from "../src/INavSource.sol";
import {MockNav} from "./mocks/MockNav.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";
import {MaxBalanceModule, IBalanceSource} from "../src/modules/MaxBalanceModule.sol";

contract TestUSD is ERC20 {
    constructor() ERC20("Test USD", "tUSD") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }
}

contract MarketOrdersTest is Test {
    address private owner = address(this);
    address private alice = address(0xA11CE);
    address private bob = address(0xB0B);
    uint8 private constant JURISDICTION = 1;

    IdentityRegistry private registry;
    FundToken private fund;
    LockupModule private lockup;
    MockNav private mockNav;
    SecondaryMarket private market;

    function setUp() public {
        registry = new IdentityRegistry(owner);
        ModularCompliance compliance = new ModularCompliance(owner, registry);
        fund = new FundToken(owner, compliance, "Fund Token", "FUND", 1_000_000);
        fund.setIssuer(address(this));
        lockup = new LockupModule(owner, address(compliance));
        compliance.addModule(lockup);
        compliance.setToken(address(fund));
        registry.approve(alice, JURISDICTION);
        registry.approve(bob, JURISDICTION);
        registry.approve(owner, JURISDICTION);

        mockNav = new MockNav(20e6, uint64(block.timestamp), true);
        market = new SecondaryMarket(owner, new TestUSD(), address(0xBEEF));
        market.setFactory(address(this));
        market.registerFund(fund, INavSource(address(mockNav)), lockup);
    }

    function test_CreateSellEmitsEvent() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.expectEmit(true, true, true, true);
        emit SecondaryMarket.OrderCreated(1, address(fund), alice, SecondaryMarket.Side.Sell, 5, 20e6, expiry);
        vm.prank(alice);
        uint256 id = market.createSell(address(fund), 5, 20e6, expiry);
        assertEq(id, 1);
        assertEq(uint256(market.status(id)), uint256(SecondaryMarket.Status.Open));
    }

    function test_CreateBuyEmitsEvent() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.expectEmit(true, true, true, true);
        emit SecondaryMarket.OrderCreated(1, address(fund), bob, SecondaryMarket.Side.Buy, 7, 21e6, expiry);
        vm.prank(bob);
        uint256 id = market.createBuy(address(fund), 7, 21e6, expiry);
        SecondaryMarket.Order memory order = market.getOrder(id);
        assertEq(order.maker, bob);
        assertEq(uint256(order.side), uint256(SecondaryMarket.Side.Buy));
    }

    function test_OnlyMakerCancels() public {
        vm.prank(alice);
        uint256 id = market.createSell(address(fund), 5, 20e6, uint64(block.timestamp + 1 days));
        vm.expectRevert(SecondaryMarket.NotMaker.selector);
        vm.prank(bob);
        market.cancel(id);
        vm.prank(alice);
        market.cancel(id);
        assertEq(uint256(market.status(id)), uint256(SecondaryMarket.Status.Cancelled));
    }

    function test_PriceBandEdges() public {
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.prank(alice);
        market.createSell(address(fund), 1, 18e6, expiry);
        vm.prank(alice);
        market.createBuy(address(fund), 1, 22e6, expiry);

        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.PRICE_OUT_OF_BAND, 20e6));
        vm.prank(alice);
        market.createSell(address(fund), 1, 18e6 - 1, expiry);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.PRICE_OUT_OF_BAND, 20e6));
        vm.prank(alice);
        market.createBuy(address(fund), 1, 22e6 + 1, expiry);
    }

    function test_StaleOracleBlocksCreation() public {
        mockNav.setFresh(false);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.ORACLE_STALE, 0));
        vm.prank(alice);
        market.createSell(address(fund), 1, 20e6, uint64(block.timestamp + 1 days));
    }

    function test_UnapprovedMakerCannotCreate() public {
        registry.revoke(alice);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.SENDER_NOT_APPROVED, 0));
        vm.prank(alice);
        market.createSell(address(fund), 1, 20e6, uint64(block.timestamp + 1 days));
    }

    function test_ExpiryBoundary() public {
        uint64 expiry = uint64(block.timestamp + 10);
        vm.prank(alice);
        uint256 id = market.createSell(address(fund), 1, 20e6, expiry);
        vm.warp(expiry);
        assertEq(uint256(market.status(id)), uint256(SecondaryMarket.Status.Open));
        vm.warp(uint256(expiry) + 1);
        assertEq(uint256(market.status(id)), uint256(SecondaryMarket.Status.Expired));
        assertEq(uint256(market.getOrder(id).status), uint256(SecondaryMarket.Status.Expired));
    }

    function test_CancelTwiceReverts() public {
        vm.prank(alice);
        uint256 id = market.createSell(address(fund), 1, 20e6, uint64(block.timestamp + 1 days));
        vm.prank(alice);
        market.cancel(id);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.OFFER_NOT_OPEN, 0));
        vm.prank(alice);
        market.cancel(id);
    }

    function test_HolderOverCapCanStillCreateSell() public {
        MaxBalanceModule cap = new MaxBalanceModule(owner, IBalanceSource(address(fund)), address(fund.compliance()), 100);
        fund.compliance().addModule(cap);
        cap.setMaxBps(10_000);
        fund.issue(alice, 8);
        cap.setMaxBps(500);
        vm.prank(alice);
        assertEq(market.createSell(address(fund), 1, 20e6, uint64(block.timestamp + 1 days)), 1);
    }

    function test_ZeroPriceReverts() public {
        vm.expectRevert(SecondaryMarket.ZeroPrice.selector);
        vm.prank(alice);
        market.createSell(address(fund), 1, 0, uint64(block.timestamp + 1 days));
    }

    function test_RegisterRejectsMismatchedLockup() public {
        LockupModule wrong = new LockupModule(owner, address(0x1234));
        TestUSD wrongUsd = new TestUSD();
        SecondaryMarket other = new SecondaryMarket(owner, wrongUsd, address(0xBEEF));
        other.setFactory(address(this));
        vm.expectRevert(SecondaryMarket.LockupMismatch.selector);
        other.registerFund(fund, INavSource(address(mockNav)), wrong);
    }

    function test_ConstructorRejectsZeroAddresses() public {
        TestUSD usd = new TestUSD();
        vm.expectRevert(SecondaryMarket.ZeroAddress.selector);
        new SecondaryMarket(owner, usd, address(0));
        vm.expectRevert(SecondaryMarket.ZeroAddress.selector);
        new SecondaryMarket(owner, TestUSD(address(0)), address(0xBEEF));
    }
}
