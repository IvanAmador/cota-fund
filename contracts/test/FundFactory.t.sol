// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test, Vm} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {JurisdictionModule} from "../src/modules/JurisdictionModule.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {MaxBalanceModule} from "../src/modules/MaxBalanceModule.sol";
import {FundNav} from "../src/FundNav.sol";
import {NavOracle} from "../src/NavOracle.sol";
import {NavRouter} from "../src/NavRouter.sol";
import {INavSource} from "../src/INavSource.sol";
import {Attestation} from "../src/Attestation.sol";
import {Subscription} from "../src/Subscription.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {FundFactory} from "../src/FundFactory.sol";
import {FundCoreFactory} from "../src/FundCoreFactory.sol";
import {FundPricingFactory} from "../src/FundPricingFactory.sol";
import {MockAggregator} from "./mocks/MockAggregator.sol";

contract FundFactoryTest is Test {
    address private constant TREASURY = address(0x7EA5);
    address private constant MARKET_OWNER = address(0x3A2);
    address private constant OUTSIDER = address(0xBAD);
    address private constant SIGNER = address(0x516);
    address private constant ALICE = address(0xA11CE);
    address private constant BOB = address(0xB0B);
    address private constant CAROL = address(0xCA201);
    uint64 private constant MAX_AGE = 1800;

    IdentityRegistry private registry;
    MockUSD private usd;
    SecondaryMarket private market;
    FundFactory private factory;
    FundPricingFactory private pricing;

    MockAggregator private ethFeed;
    MockAggregator private btcFeed;
    MockAggregator private linkFeed;
    MockAggregator private wstEthFeed;
    MockAggregator private cbEthFeed;
    MockAggregator private spareFeed; // allowlisted, used to build oversized baskets

    function setUp() public {
        vm.warp(1_700_000_000);
        registry = new IdentityRegistry(address(this));
        usd = new MockUSD();
        market = new SecondaryMarket(MARKET_OWNER, usd, TREASURY);
        factory = new FundFactory(address(this), registry, market, IERC20(address(usd)), TREASURY);
        pricing = new FundPricingFactory(address(factory));
        factory.setPricingFactory(pricing);
        vm.prank(MARKET_OWNER);
        market.setFactory(address(factory));

        ethFeed = _feed(2000e8, MAX_AGE);
        btcFeed = _feed(60_000e8, MAX_AGE);
        linkFeed = _feed(10e8, MAX_AGE);
        wstEthFeed = _feed(2400e8, 93_600);
        cbEthFeed = _feed(2200e8, 93_600);
        spareFeed = _feed(1e8, MAX_AGE);
    }

    function _feed(int256 price, uint64 maxAge) private returns (MockAggregator feed) {
        feed = new MockAggregator(8);
        feed.setRound(price, block.timestamp);
        factory.setFeed(address(feed), maxAge);
    }

    function _item(MockAggregator feed, uint16 weightBps, uint8 assetDecimals)
        private
        pure
        returns (FundFactory.BasketItem memory)
    {
        return FundFactory.BasketItem({feed: address(feed), weightBps: weightBps, assetDecimals: assetDecimals});
    }

    /// @dev 1000 shares at US$ 20: ETH 50%, BTC 30%, LINK 20%.
    function _params() private view returns (FundFactory.CreateParams memory p) {
        FundFactory.BasketItem[] memory basket = new FundFactory.BasketItem[](3);
        basket[0] = _item(ethFeed, 5000, 18);
        basket[1] = _item(btcFeed, 3000, 8);
        basket[2] = _item(linkFeed, 2000, 18);
        uint8[] memory jurisdictions = new uint8[](2);
        jurisdictions[0] = 1;
        jurisdictions[1] = 2;
        p = FundFactory.CreateParams({
            name: "Cripto Blue-chip",
            symbol: "CBC",
            basket: basket,
            lockupSeconds: 180,
            maxBps: 1000,
            jurisdictions: jurisdictions,
            fallbackSigner: SIGNER,
            fallbackMaxAge: 1 days,
            authorizedShares: 1000,
            initialNavUsd6: 20e6
        });
    }

    /// @dev ETH 20%, wstETH 36%, cbETH 44%.
    function _ethParams() private view returns (FundFactory.CreateParams memory p) {
        p = _params();
        FundFactory.BasketItem[] memory basket = new FundFactory.BasketItem[](3);
        basket[0] = _item(ethFeed, 2000, 18);
        basket[1] = _item(wstEthFeed, 3600, 18);
        basket[2] = _item(cbEthFeed, 4400, 18);
        p.basket = basket;
        p.name = "ETH Staking";
        p.symbol = "ETHS";
    }

    function _moduleAt(address compliance, uint256 i) private view returns (address) {
        // ModularCompliance keeps its private module array at storage slot 1.
        bytes32 slot = bytes32(uint256(1));
        return address(uint160(uint256(vm.load(compliance, bytes32(uint256(keccak256(abi.encode(slot))) + i)))));
    }

    function test_CreateFundWiresEverything() public {
        vm.recordLogs();
        FundFactory.FundContracts memory f = factory.createFund(_params());
        _assertFundCreatedLog(0, f.token, "Cripto Blue-chip");

        ModularCompliance compliance = ModularCompliance(f.compliance);
        FundToken token = FundToken(f.token);
        assertEq(uint256(vm.load(f.compliance, bytes32(uint256(1)))), 3);
        assertEq(_moduleAt(f.compliance, 0), f.jurisdiction);
        assertEq(_moduleAt(f.compliance, 1), f.lockup);
        assertEq(_moduleAt(f.compliance, 2), f.maxBalance);
        assertEq(compliance.token(), f.token);
        assertEq(address(compliance.registry()), address(registry));
        assertEq(address(token.compliance()), f.compliance);
        assertEq(token.issuer(), f.subscription);
        assertTrue(token.issuerLocked());
        assertEq(token.name(), "Cripto Blue-chip");
        assertEq(token.symbol(), "CBC");
        assertEq(token.decimals(), 0);
        assertEq(token.totalSupply(), 0);

        assertTrue(JurisdictionModule(f.jurisdiction).allowed(1));
        assertTrue(JurisdictionModule(f.jurisdiction).allowed(2));
        assertTrue(!JurisdictionModule(f.jurisdiction).allowed(9));
        assertEq(LockupModule(f.lockup).lockupSeconds(), 180);
        assertEq(MaxBalanceModule(f.maxBalance).maxBps(), 1000);

        assertEq(address(NavRouter(f.router).primary()), f.fundNav);
        assertEq(address(NavRouter(f.router).fallbackSource()), f.fallbackOracle);
        assertEq(NavOracle(f.fallbackOracle).signer(), SIGNER);
        assertEq(NavOracle(f.fallbackOracle).maxAge(), 1 days);
        Subscription sub = Subscription(f.subscription);
        assertEq(address(sub.fund()), f.token);
        assertEq(address(sub.nav()), f.router);
        assertEq(address(sub.attestation()), f.attestation);
        assertEq(address(sub.usd()), address(usd));
        assertEq(address(sub.fundNav()), f.fundNav);
        FundNav fundNav = FundNav(f.fundNav);
        assertEq(fundNav.subscription(), f.subscription);
        assertEq(fundNav.authorizedShares(), 1000);
        assertEq(fundNav.initialNavUsd6(), 20e6);
        assertEq(address(fundNav.token()), f.token);
        assertEq(FundToken(f.token).authorizedShares(), 1000);
        assertEq(MaxBalanceModule(f.maxBalance).authorizedShares(), 1000);
        assertEq(fundNav.assets().length, 3);
        assertEq(fundNav.assets()[0].weightBps, 5000);

        SecondaryMarket.FundInfo memory info = market.fundInfo(f.token);
        assertTrue(info.registered);
        assertTrue(!info.paused);
        assertEq(address(info.nav), f.router);
        assertEq(address(info.lockup), f.lockup);

        (uint256 navUsd6,, bool fresh, INavSource.Source source) = NavRouter(f.router).navWithSource();
        assertEq(navUsd6, 20e6);
        assertTrue(fresh);
        assertEq(uint256(source), uint256(INavSource.Source.PRIMARY_CHAINLINK));

        assertEq(factory.fundCount(), 1);
        FundFactory.FundContracts memory stored = factory.fundAt(0);
        assertEq(stored.token, f.token);
        assertEq(stored.subscription, f.subscription);
        assertEq(stored.router, f.router);
    }

    function _assertFundCreatedLog(uint256 index, address token, string memory name) private view {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 sig = keccak256("FundCreated(uint256,address,string)");
        uint256 found;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(factory) || logs[i].topics[0] != sig) continue;
            ++found;
            assertEq(uint256(logs[i].topics[1]), index);
            assertEq(address(uint160(uint256(logs[i].topics[2]))), token);
            assertEq(abi.decode(logs[i].data, (string)), name);
        }
        assertEq(found, 1);
    }

    function test_FinalOwnersAreCaller() public {
        FundFactory.FundContracts memory f = factory.createFund(_params());
        address[7] memory owned =
            [f.token, f.compliance, f.jurisdiction, f.lockup, f.maxBalance, f.fallbackOracle, f.attestation];
        for (uint256 i; i < owned.length; ++i) {
            assertEq(Ownable(owned[i]).owner(), address(this));
            assertTrue(Ownable(owned[i]).owner() != address(factory));
            assertTrue(Ownable(owned[i]).owner() != address(factory.core()));
        }
        assertEq(market.owner(), MARKET_OWNER);
        assertEq(market.factory(), address(factory));
        assertEq(registry.owner(), address(this));

        // The factory keeps no power over the fund it created.
        vm.startPrank(address(factory));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(factory)));
        FundToken(f.token).setIssuer(address(factory));
        vm.expectRevert(FundToken.NotIssuer.selector);
        FundToken(f.token).issue(address(factory), 1);
        vm.stopPrank();

        // The new owner cannot give itself the mint power back: the issuer is locked to the Subscription.
        vm.expectRevert(FundToken.IssuerLocked.selector);
        FundToken(f.token).setIssuer(address(this));
        vm.startPrank(address(factory));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, address(factory)));
        MaxBalanceModule(f.maxBalance).setMaxBps(10_000);
        vm.stopPrank();
    }

    function test_OnlyOwnerCreates() public {
        FundFactory.CreateParams memory p = _params();
        vm.startPrank(OUTSIDER);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, OUTSIDER));
        factory.createFund(p);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, OUTSIDER));
        factory.setFeed(address(ethFeed), MAX_AGE);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, OUTSIDER));
        factory.removeFeed(address(ethFeed));
        vm.stopPrank();
        assertEq(factory.fundCount(), 0);
    }

    function test_RejectsEmptyOrOversizedBasket() public {
        FundFactory.CreateParams memory p = _params();
        p.basket = new FundFactory.BasketItem[](0);
        vm.expectRevert(FundFactory.InvalidBasket.selector);
        factory.createFund(p);

        FundFactory.BasketItem[] memory big = new FundFactory.BasketItem[](6);
        big[0] = _item(ethFeed, 1000, 18);
        big[1] = _item(btcFeed, 1000, 8);
        big[2] = _item(linkFeed, 1000, 18);
        big[3] = _item(wstEthFeed, 1000, 18);
        big[4] = _item(cbEthFeed, 1000, 18);
        big[5] = _item(spareFeed, 1000, 18);
        p.basket = big;
        vm.expectRevert(FundFactory.InvalidBasket.selector);
        factory.createFund(p);
        assertEq(factory.fundCount(), 0);

        // Exactly five items is accepted.
        FundFactory.BasketItem[] memory five = new FundFactory.BasketItem[](5);
        for (uint256 i; i < 5; ++i) five[i] = big[i];
        p.basket = five;
        factory.createFund(p);
        assertEq(factory.fundCount(), 1);
    }

    function test_RejectsDuplicateFeed() public {
        FundFactory.CreateParams memory p = _params();
        p.basket[2] = _item(ethFeed, 2000, 18);
        vm.expectRevert(FundFactory.InvalidBasket.selector);
        factory.createFund(p);
        assertEq(factory.fundCount(), 0);
    }

    function test_RejectsFeedNotAllowlisted() public {
        MockAggregator stranger = new MockAggregator(8);
        stranger.setRound(1e8, block.timestamp);
        FundFactory.CreateParams memory p = _params();
        p.basket[1] = _item(stranger, 3000, 18);
        vm.expectRevert(abi.encodeWithSelector(FundFactory.FeedNotAllowed.selector, address(stranger)));
        factory.createFund(p);
        assertEq(factory.fundCount(), 0);
    }

    function test_rejects_weight_below_100() public {
        FundFactory.CreateParams memory p = _params();
        p.basket[0].weightBps = 99;
        vm.expectRevert(FundFactory.InvalidBasket.selector);
        factory.createFund(p);
        assertEq(factory.fundCount(), 0);

        p.basket[0].weightBps = 100;
        factory.createFund(p);
        assertEq(factory.fundCount(), 1);
    }

    function test_rejects_weights_over_10000() public {
        FundFactory.CreateParams memory p = _params();
        p.basket[2].weightBps = 2001; // 5000 + 3000 + 2001
        vm.expectRevert(FundFactory.InvalidBasket.selector);
        factory.createFund(p);
        assertEq(factory.fundCount(), 0);
    }

    function test_accepts_weights_exactly_10000() public {
        FundFactory.CreateParams memory p = _params(); // 5000 + 3000 + 2000
        FundFactory.FundContracts memory f = factory.createFund(p);
        assertEq(factory.fundCount(), 1);
        assertEq(FundNav(f.fundNav).cashUsd6(), 0);
    }

    function test_rejects_zero_shares_and_low_initial_nav() public {
        FundFactory.CreateParams memory p = _params();
        p.authorizedShares = 0;
        vm.expectRevert(FundFactory.InvalidParams.selector);
        factory.createFund(p);

        p = _params();
        p.initialNavUsd6 = 9_999;
        vm.expectRevert(FundFactory.InvalidParams.selector);
        factory.createFund(p);

        p.initialNavUsd6 = 10_000;
        p.authorizedShares = 1;
        factory.createFund(p);
        assertEq(factory.fundCount(), 1);
    }

    function test_rejects_stale_feed_at_creation() public {
        vm.warp(block.timestamp + MAX_AGE + 1);
        FundFactory.CreateParams memory p = _params();
        vm.expectRevert(abi.encodeWithSelector(FundNav.FeedNotFresh.selector, address(ethFeed)));
        factory.createFund(p);
        assertEq(factory.fundCount(), 0);
    }

    function test_pricing_factory_is_bound_once_and_to_this_factory() public {
        FundFactory fresh = new FundFactory(address(this), registry, market, IERC20(address(usd)), TREASURY);
        FundFactory.CreateParams memory p = _params();
        vm.expectRevert(FundFactory.PricingNotSet.selector);
        fresh.createFund(p);

        vm.expectRevert(FundFactory.InvalidParams.selector);
        fresh.setPricingFactory(pricing); // bound to a different factory
        FundPricingFactory own = new FundPricingFactory(address(fresh));
        vm.prank(OUTSIDER);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, OUTSIDER));
        fresh.setPricingFactory(own);
        fresh.setPricingFactory(own);
        vm.expectRevert(FundFactory.PricingAlreadySet.selector);
        fresh.setPricingFactory(own);
    }

    function test_pricing_factory_only_serves_its_factory() public {
        FundNav.AssetInit[] memory none = new FundNav.AssetInit[](0);
        vm.expectRevert(FundPricingFactory.NotFactory.selector);
        pricing.deployPricing(none, 20e6, 1000, IERC20(address(usd)), FundToken(address(1)), address(this), SIGNER, 1 days);
    }

    function test_RejectsOutOfBoundsParams() public {
        FundFactory.CreateParams memory p = _params();
        p.lockupSeconds = 365 days + 1;
        vm.expectRevert(FundFactory.InvalidParams.selector);
        factory.createFund(p);

        p = _params();
        p.maxBps = 0;
        vm.expectRevert(FundFactory.InvalidParams.selector);
        factory.createFund(p);

        p.maxBps = 99;
        vm.expectRevert(FundFactory.InvalidParams.selector);
        factory.createFund(p);

        p.maxBps = 10_001;
        vm.expectRevert(FundFactory.InvalidParams.selector);
        factory.createFund(p);

        p = _params();
        p.jurisdictions = new uint8[](0);
        vm.expectRevert(FundFactory.InvalidParams.selector);
        factory.createFund(p);
        assertEq(factory.fundCount(), 0);

        // Boundaries are accepted.
        p = _params();
        p.lockupSeconds = 365 days;
        p.maxBps = 100;
        factory.createFund(p);
        p.maxBps = 10_000;
        factory.createFund(p);
        assertEq(factory.fundCount(), 2);

        // setFeed requires a positive maxAge.
        vm.expectRevert(FundFactory.InvalidParams.selector);
        factory.setFeed(address(ethFeed), 0);
    }

    function test_FeedRemovalDoesNotAffectExistingFund() public {
        FundFactory.FundContracts memory f = factory.createFund(_params());

        vm.expectEmit(true, false, false, true, address(factory));
        emit FundFactory.FeedRemoved(address(ethFeed));
        factory.removeFeed(address(ethFeed));
        (bool allowed,,) = factory.feedInfo(address(ethFeed));
        assertTrue(!allowed);

        // Age the clock but stay inside the original maxAge of every feed.
        vm.warp(block.timestamp + MAX_AGE - 1);
        (uint256 navUsd6,, bool fresh) = FundNav(f.fundNav).navPerShare();
        assertEq(navUsd6, 20e6);
        assertTrue(fresh);
        (, , bool routerFresh, INavSource.Source source) = NavRouter(f.router).navWithSource();
        assertTrue(routerFresh);
        assertEq(uint256(source), uint256(INavSource.Source.PRIMARY_CHAINLINK));

        vm.expectRevert(abi.encodeWithSelector(FundFactory.FeedNotAllowed.selector, address(ethFeed)));
        factory.createFund(_params());
        assertEq(factory.fundCount(), 1);
    }

    function test_AllowlistCopiesDecimalsAndMaxAge() public {
        MockAggregator feed6 = new MockAggregator(6);
        feed6.setRound(50e6, block.timestamp); // 50 USD with 6 decimals
        vm.expectEmit(true, false, false, true, address(factory));
        emit FundFactory.FeedSet(address(feed6), 6, 777);
        factory.setFeed(address(feed6), 777);
        (bool allowed, uint8 decimals, uint64 maxAge) = factory.feedInfo(address(feed6));
        assertTrue(allowed);
        assertEq(decimals, 6);
        assertEq(maxAge, 777);

        FundFactory.CreateParams memory p = _params();
        FundFactory.BasketItem[] memory basket = new FundFactory.BasketItem[](1);
        basket[0] = _item(feed6, 10_000, 18); // 100% in a 6-decimal feed
        p.basket = basket;
        FundFactory.FundContracts memory f = factory.createFund(p);

        // The feed's decimals change after the allowlist read; the allowlist keeps the copy.
        feed6.setDecimals(8);
        (, decimals,) = factory.feedInfo(address(feed6));
        assertEq(decimals, 6);

        // NAV is scaled with the copied 6 decimals and freshness uses the copied maxAge.
        (uint256 navUsd6,, bool fresh) = FundNav(f.fundNav).navPerShare();
        assertEq(navUsd6, 20e6);
        assertTrue(fresh);
        vm.warp(block.timestamp + 777);
        (,, fresh) = FundNav(f.fundNav).navPerShare();
        assertTrue(fresh);
        vm.warp(block.timestamp + 1);
        (,, fresh) = FundNav(f.fundNav).navPerShare();
        assertTrue(!fresh);

        // Re-setting a feed updates the allowlist but not the fund already created.
        factory.setFeed(address(feed6), 5000);
        (, decimals, maxAge) = factory.feedInfo(address(feed6));
        assertEq(decimals, 8);
        assertEq(maxAge, 5000);
        (navUsd6,, fresh) = FundNav(f.fundNav).navPerShare();
        assertEq(navUsd6, 0); // stale under the copied maxAge: the NAV reads 0, never a partial value
        assertTrue(!fresh);
    }

    function _subscribe(FundFactory.FundContracts memory f, address who, uint256 qty) private {
        usd.mint(who, qty * 20e6);
        vm.startPrank(who);
        usd.approve(f.subscription, type(uint256).max);
        Subscription(f.subscription).subscribe(qty);
        vm.stopPrank();
    }

    /// @dev Supply 1000 like the demo seed: Alice 60, Bob 30, Carol 910 (all by subscription at NAV 20).
    /// The cap is lifted only while Carol takes the rest, then restored to 10% (100 shares).
    function _seedFund(FundFactory.FundContracts memory f) private {
        Attestation(f.attestation).attest(100_000e6, uint64(block.timestamp + 365 days), "Emissor ficticio");
        MaxBalanceModule(f.maxBalance).setMaxBps(10_000);
        _subscribe(f, ALICE, 60);
        _subscribe(f, BOB, 30);
        _subscribe(f, CAROL, 910);
        MaxBalanceModule(f.maxBalance).setMaxBps(1000);
        vm.prank(ALICE);
        FundToken(f.token).approve(address(market), type(uint256).max);
        vm.prank(BOB);
        FundToken(f.token).approve(address(market), type(uint256).max);
    }

    function test_TwoFundsTradeInSameMarket() public {
        FundFactory.FundContracts memory f0 = factory.createFund(_params());
        FundFactory.FundContracts memory f1 = factory.createFund(_ethParams());
        assertEq(factory.fundCount(), 2);
        assertTrue(f0.token != f1.token);
        assertEq(FundToken(f1.token).symbol(), "ETHS");

        registry.approve(ALICE, 1);
        registry.approve(BOB, 2);
        registry.approve(CAROL, 1);
        _seedFund(f0);
        _seedFund(f1);
        usd.mint(BOB, 10_000e6);
        vm.prank(BOB);
        usd.approve(address(market), type(uint256).max);

        vm.warp(block.timestamp + 181);
        vm.prank(ALICE);
        uint256 id = market.createSell(f0.token, 10, 20e6, uint64(block.timestamp + 1 days));
        uint256[4] memory before = [
            FundToken(f1.token).balanceOf(ALICE),
            FundToken(f1.token).balanceOf(BOB),
            FundToken(f1.token).totalSupply(),
            FundToken(f0.token).totalSupply()
        ];
        vm.prank(BOB);
        assertTrue(market.accept(id));
        assertEq(uint256(market.status(id)), uint256(SecondaryMarket.Status.Settled));
        assertEq(market.getOrder(id).fund, f0.token);
        assertEq(FundToken(f0.token).balanceOf(ALICE), 50);
        assertEq(FundToken(f0.token).balanceOf(BOB), 40);
        assertEq(FundToken(f0.token).totalSupply(), before[3]);
        assertEq(FundToken(f1.token).balanceOf(ALICE), before[0]);
        assertEq(FundToken(f1.token).balanceOf(BOB), before[1]);
        assertEq(FundToken(f1.token).totalSupply(), before[2]);
        assertEq(FundToken(f1.token).balanceOf(ALICE), 60);
        assertEq(FundToken(f1.token).balanceOf(BOB), 30);
    }

    function test_SubscriptionIssuesThroughFactoryFund() public {
        FundFactory.CreateParams memory p = _params();
        p.maxBps = 10_000; // a lone first buyer holds 100% of the supply
        FundFactory.FundContracts memory f = factory.createFund(p);
        Attestation(f.attestation).attest(100_000e6, uint64(block.timestamp + 365 days), "Emissor ficticio");

        registry.approve(ALICE, 1);
        usd.mint(ALICE, 1_000e6);
        vm.prank(ALICE);
        usd.approve(f.subscription, type(uint256).max);

        vm.prank(ALICE);
        Subscription(f.subscription).subscribe(5);
        assertEq(FundToken(f.token).balanceOf(ALICE), 5);
        assertEq(FundToken(f.token).totalSupply(), 5);
        assertEq(usd.balanceOf(ALICE), 1_000e6 - 100e6);
        assertEq(usd.balanceOf(f.fundNav), 100e6);
        assertEq(FundNav(f.fundNav).plUsd6(), 100e6);
        (uint256 navUsd6,, bool fresh) = FundNav(f.fundNav).navPerShare();
        assertTrue(fresh);
        assertEq(navUsd6, 20e6);
    }

    function test_CoreFactoryOnlyServesItsFactory() public {
        FundCoreFactory core = factory.core();
        assertEq(core.factory(), address(factory));
        assertEq(address(core.registry()), address(registry));
        uint8[] memory jurisdictions = new uint8[](1);
        jurisdictions[0] = 1;
        vm.expectRevert(FundCoreFactory.NotFactory.selector);
        core.deployCore("X", "X", 180, 1000, jurisdictions, 1000);
    }

    function test_ConstructorRejectsZeroAddresses() public {
        IERC20 u = IERC20(address(usd));
        address me = address(this);
        vm.expectRevert(FundFactory.ZeroAddress.selector);
        new FundFactory(me, IdentityRegistry(address(0)), market, u, TREASURY);
        vm.expectRevert(FundFactory.ZeroAddress.selector);
        new FundFactory(me, registry, SecondaryMarket(address(0)), u, TREASURY);
        vm.expectRevert(FundFactory.ZeroAddress.selector);
        new FundFactory(me, registry, market, IERC20(address(0)), TREASURY);
        vm.expectRevert(FundFactory.ZeroAddress.selector);
        new FundFactory(me, registry, market, u, address(0));
    }
}
