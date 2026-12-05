// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FundNav, IShareSupply} from "../src/FundNav.sol";
import {INavSource} from "../src/INavSource.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {MockAggregator} from "./mocks/MockAggregator.sol";

contract MockSupply is IShareSupply {
    uint256 public totalSupply;

    function set(uint256 supply) external {
        totalSupply = supply;
    }
}

contract FundNavTest is Test {
    uint64 internal constant MAX_AGE = 1800;
    uint256 internal constant INITIAL_NAV = 10e6;
    uint256 internal constant SHARES = 1000;

    MockUSD internal usd;
    MockSupply internal supply;
    MockAggregator internal btc;
    MockAggregator internal eth;
    FundNav internal nav;
    address internal sub = address(0x5b5);

    function setUp() public {
        vm.warp(1_000_000);
        usd = new MockUSD();
        supply = new MockSupply();
        btc = _feed(60_000e8);
        eth = _feed(3_000e8);
        nav = _fund(btc, eth, 2500, 2500);
        nav.setSubscription(sub);
    }

    // ---------- helpers ----------

    function _feed(int256 answer) internal returns (MockAggregator f) {
        f = new MockAggregator(8);
        f.setRound(answer, block.timestamp);
    }

    function _init(address feed, uint16 weight, uint8 assetDec) internal pure returns (FundNav.AssetInit memory) {
        return FundNav.AssetInit({
            feed: feed, weightBps: weight, assetDecimals: assetDec, feedDecimals: 8, maxAge: MAX_AGE
        });
    }

    function _fund(MockAggregator a, MockAggregator b, uint16 wa, uint16 wb) internal returns (FundNav f) {
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](2);
        as_[0] = _init(address(a), wa, 8);
        as_[1] = _init(address(b), wb, 18);
        f = new FundNav(as_, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);
    }

    function _subscribe(uint256 qty) internal returns (uint256 paid) {
        (uint256 navUsd6,,) = nav.navPerShare();
        paid = qty * navUsd6;
        vm.prank(sub);
        nav.onSubscribe(paid);
        supply.set(supply.totalSupply() + qty);
    }

    function _assertNotFresh() internal view {
        (,, bool fresh) = nav.navPerShare();
        assertFalse(fresh);
        (,, bool fresh2, INavSource.Source source) = nav.navWithSource();
        assertFalse(fresh2);
        assertEq(uint8(source), uint8(INavSource.Source.NONE));
        (uint256 value,, bool freshPos) = nav.positionsValueUsd6();
        assertFalse(freshPos);
        assertEq(value, 0);
        assertEq(nav.plUsd6(), 0);
    }

    // ---------- supply zero ----------

    function test_nav_with_zero_supply_is_initial_nav_when_feeds_fresh() public view {
        (uint256 usd6, uint64 ts, bool fresh, INavSource.Source source) = nav.navWithSource();
        assertEq(usd6, INITIAL_NAV);
        assertEq(ts, uint64(block.timestamp));
        assertTrue(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.PRIMARY_CHAINLINK));
    }

    function test_zero_supply_with_stale_feed_is_not_fresh() public {
        vm.warp(block.timestamp + MAX_AGE + 1);
        _assertNotFresh();
    }

    // ---------- accounting ----------

    function test_onSubscribe_example_from_spec() public {
        supply.set(SHARES);
        vm.prank(sub);
        nav.onSubscribe(10_000e6);
        FundNav.AssetView[] memory v = nav.assets();
        assertEq(v[0].qty, 4_166_666);
        assertEq(v[1].qty, 833_333_333_333_333_333);
        assertEq(nav.plUsd6(), 10_000e6);
        // 5_000e6 cash plus truncation dust: at most 1 satoshi (US$ 0.0006) + 1 wei of ETH
        assertGe(nav.cashUsd6(), 5_000e6);
        assertLt(nav.cashUsd6(), 5_000e6 + 1_000);
    }

    function testFuzz_nav_unchanged_by_subscription(uint256 qty, uint256 btcMove, uint256 ethMove, uint256 first)
        public
    {
        first = bound(first, 1, 500);
        qty = bound(qty, 1, 500);
        _subscribe(first);

        btc.setRound(int256(bound(btcMove, 30_000e8, 90_000e8)), block.timestamp);
        eth.setRound(int256(bound(ethMove, 1_500e8, 4_500e8)), block.timestamp);

        (uint256 navBefore,, bool fresh) = nav.navPerShare();
        assertTrue(fresh);
        uint256 plBefore = nav.plUsd6();
        uint256 paid = _subscribe(qty);

        (uint256 navAfter,,) = nav.navPerShare();
        assertEq(navAfter, navBefore);
        assertEq(nav.plUsd6(), plBefore + paid);
    }

    function test_subscribe_one_share_dust_goes_to_cash() public {
        // BTC at 8 decimals and 25% of US$ 10 is US$ 2.50: 4166 raw units (< 1 BTC base unit rounding).
        uint256 paid = _subscribe(1);
        assertEq(paid, INITIAL_NAV);
        assertEq(nav.plUsd6(), paid);
        assertGt(nav.cashUsd6(), paid / 2);
        (uint256 usd6,, bool fresh) = nav.navPerShare();
        assertTrue(fresh);
        assertEq(usd6, INITIAL_NAV);
    }

    function test_subscribe_tiny_payment_keeps_pl_exact_when_allocation_rounds_to_zero() public {
        MockAggregator hi = _feed(90_000e8);
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](1);
        as_[0] = _init(address(hi), 100, 8); // 1%
        FundNav f = new FundNav(as_, 10_000, 10, IERC20(address(usd)), supply);
        f.setSubscription(sub);
        // paid = 10_000 usd6 (US$ 0.01); 1% of it is 100 usd6; at US$ 90,000/BTC that is < 1 satoshi.
        vm.prank(sub);
        f.onSubscribe(10_000);
        assertEq(f.assets()[0].qty, 0);
        assertEq(f.cashUsd6(), 10_000);
        assertEq(f.plUsd6(), 10_000);
    }

    function test_btc_up_20pct_moves_only_exposed_slice() public {
        _subscribe(SHARES);
        btc.setRound(72_000e8, block.timestamp);
        (uint256 usd6,, bool fresh) = nav.navPerShare();
        assertTrue(fresh);
        // positions: BTC slice 2_500 -> 3_000 (+500). PL ~ 10_500 -> NAV ~ 10.50
        assertApproxEqAbs(usd6, 10_500_000, 5);
    }

    function test_second_subscription_after_price_move_keeps_nav() public {
        _subscribe(SHARES / 2);
        btc.setRound(72_000e8, block.timestamp);
        (uint256 before_,,) = nav.navPerShare();
        _subscribe(100);
        (uint256 after_,,) = nav.navPerShare();
        assertEq(after_, before_);
    }

    // ---------- invalid feed: NAV unavailable, never partial ----------

    function test_invalid_feed_makes_nav_unavailable() public {
        _subscribe(100);

        // stale
        vm.warp(block.timestamp + MAX_AGE + 1);
        eth.setRound(3_000e8, block.timestamp);
        _assertNotFresh();

        // zero answer
        btc.setRound(60_000e8, block.timestamp);
        btc.setRound(0, block.timestamp);
        _assertNotFresh();

        // negative answer
        btc.setRound(-1, block.timestamp);
        _assertNotFresh();

        // future updatedAt
        btc.setRound(60_000e8, block.timestamp + 1);
        _assertNotFresh();

        // incomplete round
        btc.setRound(60_000e8, block.timestamp);
        btc.setIncomplete(true);
        _assertNotFresh();
        btc.setIncomplete(false);

        // reverting feed
        btc.setRevert(true);
        _assertNotFresh();
        btc.setRevert(false);

        // recovered
        (,, bool fresh) = nav.navPerShare();
        assertTrue(fresh);
    }

    function test_onSubscribe_reverts_when_feed_not_fresh() public {
        btc.setRevert(true);
        vm.prank(sub);
        vm.expectRevert(abi.encodeWithSelector(FundNav.FeedNotFresh.selector, address(btc)));
        nav.onSubscribe(10e6);
    }

    function test_eoa_feed_not_fresh_and_never_reverts() public {
        btc.setRevert(true);
        (,, bool fresh) = nav.navPerShare();
        assertFalse(fresh);
        nav.assets();
        nav.plUsd6();
    }

    // ---------- access ----------

    function test_only_subscription_can_call_onSubscribe() public {
        vm.expectRevert(FundNav.NotSubscription.selector);
        nav.onSubscribe(1e6);
        vm.prank(sub);
        nav.onSubscribe(1e6);
    }

    function test_setSubscription_once_by_factory() public {
        FundNav f = _fund(btc, eth, 2500, 2500);
        vm.prank(address(0xBAD));
        vm.expectRevert(FundNav.NotFactory.selector);
        f.setSubscription(sub);

        f.setSubscription(sub);
        vm.expectRevert(FundNav.AlreadyBound.selector);
        f.setSubscription(address(0x2));
    }

    // ---------- constructor ----------

    function test_constructor_validations() public {
        // weight below 100
        FundNav.AssetInit[] memory a1 = new FundNav.AssetInit[](1);
        a1[0] = _init(address(btc), 99, 8);
        vm.expectRevert(FundNav.InvalidAssets.selector);
        new FundNav(a1, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);

        // sum > 10000
        FundNav.AssetInit[] memory a2 = new FundNav.AssetInit[](2);
        a2[0] = _init(address(btc), 6000, 8);
        a2[1] = _init(address(eth), 4001, 18);
        vm.expectRevert(FundNav.InvalidAssets.selector);
        new FundNav(a2, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);

        // sum == 10000 is valid
        a2[1] = _init(address(eth), 4000, 18);
        FundNav ok = new FundNav(a2, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);
        assertEq(ok.assets().length, 2);

        // duplicate feed
        a2[1] = _init(address(btc), 4000, 8);
        vm.expectRevert(abi.encodeWithSelector(FundNav.DuplicateFeed.selector, address(btc)));
        new FundNav(a2, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);

        // six assets
        FundNav.AssetInit[] memory a6 = new FundNav.AssetInit[](6);
        for (uint256 i; i < 6; i++) {
            a6[i] = _init(address(_feed(1e8)), 100, 8);
        }
        vm.expectRevert(FundNav.InvalidAssets.selector);
        new FundNav(a6, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);

        // empty
        FundNav.AssetInit[] memory a0 = new FundNav.AssetInit[](0);
        vm.expectRevert(FundNav.InvalidAssets.selector);
        new FundNav(a0, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);

        // initial NAV too low, zero shares
        vm.expectRevert(FundNav.InvalidParams.selector);
        new FundNav(a1, 9_999, SHARES, IERC20(address(usd)), supply);
        a1[0] = _init(address(btc), 100, 8);
        vm.expectRevert(FundNav.InvalidParams.selector);
        new FundNav(a1, INITIAL_NAV, 0, IERC20(address(usd)), supply);

        // scale above 30
        FundNav.AssetInit[] memory big = new FundNav.AssetInit[](1);
        big[0] = FundNav.AssetInit({feed: address(btc), weightBps: 100, assetDecimals: 23, feedDecimals: 8, maxAge: MAX_AGE});
        vm.expectRevert(FundNav.InvalidAssets.selector);
        new FundNav(big, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);
    }

    function test_constructor_rejects_stale_or_bad_feed() public {
        MockAggregator stale = new MockAggregator(8);
        stale.setRound(60_000e8, block.timestamp - MAX_AGE - 1);
        FundNav.AssetInit[] memory a = new FundNav.AssetInit[](1);
        a[0] = _init(address(stale), 100, 8);
        vm.expectRevert(abi.encodeWithSelector(FundNav.FeedNotFresh.selector, address(stale)));
        new FundNav(a, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);

        MockAggregator neg = _feed(-5);
        a[0] = _init(address(neg), 100, 8);
        vm.expectRevert(abi.encodeWithSelector(FundNav.FeedNotFresh.selector, address(neg)));
        new FundNav(a, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);

        a[0] = _init(address(0xdead), 100, 8); // EOA / no code
        vm.expectRevert(abi.encodeWithSelector(FundNav.FeedNotFresh.selector, address(0xdead)));
        new FundNav(a, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);
    }

    // ---------- evidence views ----------

    function test_physical_cash_is_separate_from_pl() public {
        deal(address(usd), address(nav), 1_234e6);
        assertEq(nav.physicalCashUsd6(), 1_234e6);
        assertEq(nav.plUsd6(), 0);
        assertEq(nav.cashUsd6(), 0);
    }

    function test_assets_view_reports_values() public {
        _subscribe(SHARES);
        FundNav.AssetView[] memory v = nav.assets();
        assertEq(v.length, 2);
        assertEq(v[0].weightBps, 2500);
        assertTrue(v[0].fresh);
        assertApproxEqAbs(v[0].valueUsd6, 2_500e6, 1e3);
        assertApproxEqAbs(v[1].valueUsd6, 2_500e6, 1e3);
    }

    function test_scale_and_max_answer_bounds() public {
        MockAggregator huge = _feed(int256(1e20) + 1);
        FundNav.AssetInit[] memory a = new FundNav.AssetInit[](1);
        a[0] = _init(address(huge), 100, 8);
        vm.expectRevert(abi.encodeWithSelector(FundNav.FeedNotFresh.selector, address(huge)));
        new FundNav(a, INITIAL_NAV, SHARES, IERC20(address(usd)), supply);
    }
}
