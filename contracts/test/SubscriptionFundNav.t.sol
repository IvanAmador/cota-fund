// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {Attestation} from "../src/Attestation.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {INavSource} from "../src/INavSource.sol";
import {FundNav, IShareSupply} from "../src/FundNav.sol";
import {Subscription} from "../src/Subscription.sol";
import {NavRouter} from "../src/NavRouter.sol";
import {NavOracle} from "../src/NavOracle.sol";
import {Codes, TransferRestricted} from "../src/Codes.sol";
import {JurisdictionModule} from "../src/modules/JurisdictionModule.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {MaxBalanceModule, IBalanceSource} from "../src/modules/MaxBalanceModule.sol";
import {MockAggregator} from "./mocks/MockAggregator.sol";

/// @notice Subscription against the real `FundNav` (not a mocked NAV): initial price, stale feeds,
/// fallback rejection and the accounting invariants of a subscription.
contract SubscriptionFundNavTest is Test {
    uint64 private constant MAX_AGE = 1800;
    uint256 private constant INITIAL_NAV = 20e6;
    uint256 private constant CAPACITY = 1000;

    address private alice = address(0xA11CE);
    address private bob = address(0xB0B);

    IdentityRegistry private registry;
    FundToken private fund;
    FundNav private fundNav;
    Subscription private subscription;
    Attestation private attestation;
    MockUSD private usd;
    MockAggregator private btc;
    MockAggregator private eth;
    NavRouter private router;
    NavOracle private oracle;

    function setUp() public {
        vm.warp(1_700_000_000);
        registry = new IdentityRegistry(address(this));
        ModularCompliance compliance = new ModularCompliance(address(this), registry);
        fund = new FundToken(address(this), compliance, "Fund", "FND", CAPACITY);
        JurisdictionModule jurisdiction = new JurisdictionModule(address(this), registry, address(compliance));
        LockupModule lockup = new LockupModule(address(this), address(compliance));
        MaxBalanceModule maxBalance =
            new MaxBalanceModule(address(this), IBalanceSource(address(fund)), address(compliance), CAPACITY);
        compliance.addModule(jurisdiction);
        compliance.addModule(lockup);
        compliance.addModule(maxBalance);
        compliance.setToken(address(fund));
        jurisdiction.setAllowed(1, true);
        maxBalance.setMaxBps(10_000);
        registry.approve(alice, 1);
        registry.approve(bob, 1);

        btc = _feed(60_000e8);
        eth = _feed(3_000e8);
        usd = new MockUSD();
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](2);
        as_[0] = FundNav.AssetInit({feed: address(btc), weightBps: 2500, assetDecimals: 8, feedDecimals: 8, maxAge: MAX_AGE});
        as_[1] = FundNav.AssetInit({feed: address(eth), weightBps: 2500, assetDecimals: 18, feedDecimals: 8, maxAge: MAX_AGE});
        fundNav = new FundNav(as_, INITIAL_NAV, CAPACITY, IERC20(address(usd)), IShareSupply(address(fund)));

        oracle = new NavOracle(address(this), address(0x516), 1 days);
        router = new NavRouter(INavSource(address(fundNav)), INavSource(address(oracle)));
        attestation = new Attestation(address(this));
        attestation.attest(1_000_000e6, uint64(block.timestamp + 365 days), "Issuer");
        subscription = new Subscription(fund, INavSource(address(router)), fundNav, attestation, IERC20(address(usd)));
        fundNav.setSubscription(address(subscription));
        fund.setIssuer(address(subscription));

        _buyer(alice);
        _buyer(bob);
    }

    function _feed(int256 answer) private returns (MockAggregator f) {
        f = new MockAggregator(8);
        f.setRound(answer, block.timestamp);
    }

    function _buyer(address who) private {
        usd.mint(who, 10_000_000e6);
        vm.prank(who);
        usd.approve(address(subscription), type(uint256).max);
    }

    function test_first_subscription_uses_initial_nav() public {
        vm.prank(alice);
        subscription.subscribe(10);
        assertEq(usd.balanceOf(address(fundNav)), 10 * INITIAL_NAV);
        assertEq(fund.balanceOf(alice), 10);
        (uint256 nav,, bool fresh) = fundNav.navPerShare();
        assertTrue(fresh);
        assertEq(nav, INITIAL_NAV);
    }

    function test_first_subscription_with_stale_feed_reverts_ORACLE_STALE() public {
        vm.warp(block.timestamp + MAX_AGE + 1);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.ORACLE_STALE, 0));
        vm.prank(alice);
        subscription.subscribe(1);
        assertEq(fund.totalSupply(), 0);
        assertEq(usd.balanceOf(address(fundNav)), 0);
    }

    function test_fallback_source_still_rejected() public {
        vm.warp(block.timestamp + MAX_AGE + 1);
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        // A signed report would make the router fresh from the fallback; subscription must still refuse it.
        uint256 key = 0xB0B0;
        NavOracle signed = new NavOracle(address(this), vm.addr(key), 1 days);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, signed.digest(20e6, ts, until, 1));
        signed.submit(20e6, ts, until, 1, abi.encodePacked(r, s, v));
        NavRouter withFallback = new NavRouter(INavSource(address(fundNav)), INavSource(address(signed)));
        Subscription other = new Subscription(fund, INavSource(address(withFallback)), fundNav, attestation, IERC20(address(usd)));
        vm.prank(alice);
        usd.approve(address(other), type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.ORACLE_FALLBACK, 0));
        vm.prank(alice);
        other.subscribe(1);
    }

    function test_subscribe_keeps_nav_and_updates_pl_exactly() public {
        vm.prank(alice);
        subscription.subscribe(100);
        btc.setRound(72_000e8, block.timestamp);
        eth.setRound(2_700e8, block.timestamp);

        (uint256 navBefore,,) = fundNav.navPerShare();
        uint256 plBefore = fundNav.plUsd6();
        uint256 physicalBefore = fundNav.physicalCashUsd6();

        vm.prank(bob);
        subscription.subscribe(37);

        (uint256 navAfter,,) = fundNav.navPerShare();
        assertEq(navAfter, navBefore);
        assertEq(fundNav.plUsd6(), plBefore + 37 * navBefore);
        assertEq(fundNav.physicalCashUsd6(), physicalBefore + 37 * navBefore);
        assertEq(fund.totalSupply(), 137);
    }

    function test_subscribe_one_share_with_8_decimal_asset_keeps_pl_exact() public {
        // 1 share at US$ 20: 25% is US$ 5 = 83_333 satoshi at US$ 60,000 (a whole unit of an 8-decimal asset).
        vm.prank(alice);
        subscription.subscribe(1);
        assertEq(fundNav.plUsd6(), INITIAL_NAV);
        assertEq(fundNav.assets()[0].qty, 8_333);
        (uint256 nav,, bool fresh) = fundNav.navPerShare();
        assertTrue(fresh);
        assertEq(nav, INITIAL_NAV);
    }

    function test_capacity_exhausted_through_subscription() public {
        vm.prank(alice);
        subscription.subscribe(CAPACITY);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.CAPACITY_EXCEEDED, 0));
        vm.prank(bob);
        subscription.subscribe(1);
        assertEq(fund.totalSupply(), CAPACITY);
    }

    function test_first_mint_over_concentration_limit_reverts_with_max_receivable() public {
        // 10% of the authorized shares is the limit even for the first holder of a brand-new fund.
        MaxBalanceModule module = MaxBalanceModule(_moduleAt(fund.compliance(), 2));
        module.setMaxBps(1000);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.CONCENTRATION_LIMIT, 100));
        vm.prank(alice);
        subscription.subscribe(101);
        vm.prank(alice);
        subscription.subscribe(100);
        assertEq(fund.balanceOf(alice), 100);
    }

    function _moduleAt(ModularCompliance compliance, uint256 i) private view returns (address) {
        // ModularCompliance keeps its private module array at storage slot 1.
        bytes32 slot = bytes32(uint256(1));
        return address(uint160(uint256(vm.load(address(compliance), bytes32(uint256(keccak256(abi.encode(slot))) + i)))));
    }
}
