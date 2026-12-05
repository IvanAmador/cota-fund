// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {NavRouter} from "../src/NavRouter.sol";
import {NavOracle} from "../src/NavOracle.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FundNav} from "../src/FundNav.sol";
import {MockSupply} from "./FundNav.t.sol";
import {INavSource} from "../src/INavSource.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {Codes, TransferRestricted} from "../src/Codes.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";
import {MockNav} from "./mocks/MockNav.sol";
import {MockAggregator} from "./mocks/MockAggregator.sol";

contract NavRouterTest is Test {
    MockNav internal primary;
    MockNav internal fallbackNav;
    NavRouter internal router;

    function setUp() public {
        vm.warp(1_000_000);
        primary = new MockNav(20e6, uint64(block.timestamp), true);
        fallbackNav = new MockNav(25e6, uint64(block.timestamp - 7), true);
        // Children may report any source; the router assigns its own.
        fallbackNav.setSource(INavSource.Source.FALLBACK_SIGNED);
        router = new NavRouter(INavSource(address(primary)), INavSource(address(fallbackNav)));
    }

    function test_UsesPrimaryWhenFresh() public view {
        assertEq(address(router.primary()), address(primary));
        assertEq(address(router.fallbackSource()), address(fallbackNav));
        (uint256 usd6, uint64 ts, bool fresh, INavSource.Source source) = router.navWithSource();
        assertEq(usd6, 20e6);
        assertEq(ts, uint64(block.timestamp));
        assertTrue(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.PRIMARY_CHAINLINK));
    }

    function test_FallsBackWhenPrimaryStale() public {
        primary.setFresh(false);
        (uint256 usd6, uint64 ts, bool fresh, INavSource.Source source) = router.navWithSource();
        assertEq(usd6, 25e6);
        assertEq(ts, uint64(block.timestamp - 7));
        assertTrue(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.FALLBACK_SIGNED));
    }

    function test_NoneWhenBothStale() public {
        primary.setFresh(false);
        fallbackNav.setFresh(false);
        (uint256 usd6, uint64 ts, bool fresh, INavSource.Source source) = router.navWithSource();
        assertEq(usd6, 20e6);
        assertEq(ts, uint64(block.timestamp));
        assertFalse(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.NONE));
        (uint256 usd6b, uint64 tsb, bool freshb) = router.navPerShare();
        assertEq(usd6b, 20e6);
        assertEq(tsb, ts);
        assertFalse(freshb);
    }

    function test_PrimaryFreshIgnoresFallbackEvenIfDifferent() public {
        fallbackNav.setNav(999e6);
        (uint256 usd6,, bool fresh, INavSource.Source source) = router.navWithSource();
        assertEq(usd6, 20e6);
        assertTrue(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.PRIMARY_CHAINLINK));
    }

    function test_SourceMatchesValueReturned() public {
        for (uint256 i; i < 3; ++i) {
            primary.setFresh(i == 0);
            fallbackNav.setFresh(i == 1);
            (uint256 a, uint64 ats, bool af) = router.navPerShare();
            (uint256 b, uint64 bts, bool bf, INavSource.Source source) = router.navWithSource();
            assertEq(a, b);
            assertEq(ats, bts);
            assertEq(af, bf);
            if (i == 0) {
                assertEq(a, 20e6);
                assertEq(uint8(source), uint8(INavSource.Source.PRIMARY_CHAINLINK));
            } else if (i == 1) {
                assertEq(a, 25e6);
                assertEq(uint8(source), uint8(INavSource.Source.FALLBACK_SIGNED));
            } else {
                assertEq(a, 20e6);
                assertFalse(af);
                assertEq(uint8(source), uint8(INavSource.Source.NONE));
            }
        }
    }

    // ---------- failing children ----------

    function _router(address p, address f) internal returns (NavRouter) {
        return new NavRouter(INavSource(p), INavSource(f));
    }

    function test_PrimaryRevertsFallbackFresh() public {
        NavRouter r = _router(address(new BadNav(0)), address(fallbackNav));
        (uint256 usd6, uint64 ts, bool fresh, INavSource.Source source) = r.navWithSource();
        assertEq(usd6, 25e6);
        assertEq(ts, uint64(block.timestamp - 7));
        assertTrue(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.FALLBACK_SIGNED));
    }

    function test_BothRevertNoneNoRevert() public {
        NavRouter r = _router(address(new BadNav(0)), address(new BadNav(0)));
        (uint256 usd6, uint64 ts, bool fresh, INavSource.Source source) = r.navWithSource();
        assertEq(usd6, 0);
        assertEq(ts, 0);
        assertFalse(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.NONE));
        (,, bool f2) = r.navPerShare();
        assertFalse(f2);
    }

    function test_PrimaryWithoutCodeFallbackFresh() public {
        NavRouter r = _router(address(0xBEEF), address(fallbackNav));
        (uint256 usd6,, bool fresh, INavSource.Source source) = r.navWithSource();
        assertEq(usd6, 25e6);
        assertTrue(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.FALLBACK_SIGNED));
        NavRouter r2 = _router(address(primary), address(0xBEEF));
        (,,, source) = r2.navWithSource();
        assertEq(uint8(source), uint8(INavSource.Source.PRIMARY_CHAINLINK));
        primary.setFresh(false);
        (,, fresh, source) = r2.navWithSource();
        assertFalse(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.NONE));
    }

    function test_MalformedChildTreatedAsUnavailable() public {
        for (uint256 mode = 1; mode <= 3; ++mode) {
            NavRouter r = _router(address(new BadNav(mode)), address(fallbackNav));
            (uint256 usd6,, bool fresh, INavSource.Source source) = r.navWithSource();
            assertEq(usd6, 25e6);
            assertTrue(fresh);
            assertEq(uint8(source), uint8(INavSource.Source.FALLBACK_SIGNED));
            NavRouter r2 = _router(address(new BadNav(mode)), address(new BadNav(mode)));
            (,, fresh, source) = r2.navWithSource();
            assertFalse(fresh);
            assertEq(uint8(source), uint8(INavSource.Source.NONE));
        }
    }

    function test_MarketRefusesWhenBothChildrenRevert() public {
        _setUpIntegration(address(new BadNav(0)), address(new BadNav(0)));
        vm.prank(ALICE);
        // With both children failing, the market reports ORACLE_STALE on create (accept refusal is
        // covered in the integration test).
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.ORACLE_STALE, 0));
        market.createSell(address(fund), 10, 20e6, uint64(block.timestamp + 1 days));
        (, bool fresh, uint8 src) = _navInfo();
        assertFalse(fresh);
        assertEq(src, uint8(INavSource.Source.NONE));
    }

    // ---------- integration with real children and the market ----------

    uint256 internal constant SIGNER_KEY = 0xA11CE;
    address internal constant ALICE = address(0xA11CE);
    address internal constant BOB = address(0xB0B);
    SecondaryMarket internal market;
    FundToken internal fund;
    NavOracle internal oracle;
    MockUSD internal usd;

    function _setUpIntegration() internal {
        MockAggregator feed = new MockAggregator(8);
        feed.setRound(20e8, block.timestamp);
        oracle = new NavOracle(address(this), vm.addr(SIGNER_KEY), 1 days);
        _setUpIntegration(address(_fundNav(feed, 20e6, new MockSupply())), address(oracle));
    }

    function _fundNav(MockAggregator feed, uint256 initialNavUsd6, MockSupply supply) internal returns (FundNav) {
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](1);
        as_[0] = FundNav.AssetInit({
            feed: address(feed), weightBps: 10_000, assetDecimals: 18, feedDecimals: 8, maxAge: 1800
        });
        return new FundNav(as_, initialNavUsd6, 1_000, IERC20(address(new MockUSD())), supply);
    }

    function _setUpIntegration(address p, address f) internal {
        if (address(oracle) == address(0)) oracle = new NavOracle(address(this), vm.addr(SIGNER_KEY), 1 days);
        NavRouter r = new NavRouter(INavSource(p), INavSource(f));

        IdentityRegistry registry = new IdentityRegistry(address(this));
        registry.approve(ALICE, 1);
        registry.approve(BOB, 1);
        usd = new MockUSD();
        market = new SecondaryMarket(address(this), usd, address(0xBEEF));
        market.setFactory(address(this));
        ModularCompliance compliance = new ModularCompliance(address(this), registry);
        fund = new FundToken(address(this), compliance, "Fund", "FND", 1_000_000);
        fund.setIssuer(address(this));
        LockupModule lockup = new LockupModule(address(this), address(compliance));
        compliance.addModule(lockup);
        compliance.setToken(address(fund));
        market.registerFund(fund, INavSource(address(r)), lockup);

        fund.issue(ALICE, 100);
        usd.mint(BOB, 1_000e6);
        vm.prank(ALICE);
        fund.approve(address(market), type(uint256).max);
        vm.prank(BOB);
        usd.approve(address(market), type(uint256).max);
    }

    function _navInfo() internal view returns (uint256 usd6, bool fresh, uint8 src) {
        (usd6,, fresh, src) = market.navInfo(address(fund));
    }

    function test_IntegrationBasketAndSignedOracle() public {
        _setUpIntegration();

        // Fresh feed: primary drives the market.
        (uint256 usd6, bool fresh, uint8 src) = _navInfo();
        assertEq(usd6, 20e6);
        assertTrue(fresh);
        assertEq(src, uint8(INavSource.Source.PRIMARY_CHAINLINK));

        vm.prank(ALICE);
        uint256 id = market.createSell(address(fund), 10, 20e6, uint64(block.timestamp + 10 days));

        // Feed ages out; no signed report yet, so both are stale.
        vm.warp(block.timestamp + 1801);
        (, fresh, src) = _navInfo();
        assertFalse(fresh);
        assertEq(src, uint8(INavSource.Source.NONE));

        // A valid signed report takes over.
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        (uint8 v, bytes32 rr, bytes32 s) = vm.sign(SIGNER_KEY, oracle.digest(21e6, ts, until, 1));
        oracle.submit(21e6, ts, until, 1, abi.encodePacked(rr, s, v));
        (usd6, fresh, src) = _navInfo();
        assertEq(usd6, 21e6);
        assertTrue(fresh);
        assertEq(src, uint8(INavSource.Source.FALLBACK_SIGNED));

        // Both expire: the market refuses with ORACLE_STALE instead of reverting.
        vm.warp(uint256(until) + 1);
        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.SettlementRefused(id, address(fund), Codes.ORACLE_STALE, 0);
        vm.prank(BOB);
        assertFalse(market.accept(id));
    }

    function test_DustPrimaryFallsBackToSignedOracle() public {
        MockAggregator feed = new MockAggregator(8);
        feed.setRound(1663.56e8, block.timestamp);
        // Shares exist but the fund holds nothing: the NAV truncates to 0 and is not a usable price.
        MockSupply supply = new MockSupply();
        supply.set(1);
        FundNav dust = _fundNav(feed, 20e6, supply);
        NavOracle signed = new NavOracle(address(this), vm.addr(SIGNER_KEY), 1 days);
        uint64 ts = uint64(block.timestamp);
        uint64 until = ts + 1 days;
        (uint8 v, bytes32 rr, bytes32 s) = vm.sign(SIGNER_KEY, signed.digest(21e6, ts, until, 1));
        signed.submit(21e6, ts, until, 1, abi.encodePacked(rr, s, v));

        NavRouter r = new NavRouter(INavSource(address(dust)), INavSource(address(signed)));
        (uint256 usd6, uint64 navTs, bool fresh, INavSource.Source source) = r.navWithSource();
        assertEq(usd6, 21e6);
        assertEq(navTs, ts);
        assertTrue(fresh);
        assertEq(uint8(source), uint8(INavSource.Source.FALLBACK_SIGNED));
    }
}

/// mode 0: reverts; 1: empty return; 2: short return; 3: dirty words (fresh = 2).
contract BadNav {
    uint256 private immutable MODE;

    constructor(uint256 mode) {
        MODE = mode;
    }

    fallback() external {
        uint256 mode = MODE;
        assembly {
            switch mode
            case 0 { revert(0, 0) }
            case 1 { return(0, 0) }
            case 2 {
                mstore(0, 1)
                return(0, 0x60)
            }
            default {
                mstore(0x00, 1)
                mstore(0x20, timestamp())
                mstore(0x40, 2)
                mstore(0x60, 1)
                return(0, 0x80)
            }
        }
    }
}
