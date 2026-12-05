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
import {JurisdictionModule} from "../src/modules/JurisdictionModule.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {MaxBalanceModule, IBalanceSource} from "../src/modules/MaxBalanceModule.sol";
import {MockAggregator} from "./mocks/MockAggregator.sol";

/// @notice Adversarial audit tests for the fund accounting logic.
contract AuditFundLogicTest is Test {
    uint64 private constant MAX_AGE = 1 days;
    uint256 private constant CAP = 1_000_000;
    address private alice = address(0xA11CE);
    address private bob = address(0xB0B);

    IdentityRegistry registry;
    FundToken fund;
    FundNav fundNav;
    Subscription sub;
    MockUSD usd;
    MockAggregator btc;
    MockAggregator eth;
    LockupModule lockup;

    function _setup(uint256 initialNav, uint16 wBtc, uint16 wEth, uint8 btcDec) internal {
        vm.warp(1_700_000_000);
        registry = new IdentityRegistry(address(this));
        ModularCompliance c = new ModularCompliance(address(this), registry);
        fund = new FundToken(address(this), c, "F", "F", CAP);
        JurisdictionModule j = new JurisdictionModule(address(this), registry, address(c));
        lockup = new LockupModule(address(this), address(c));
        MaxBalanceModule mb = new MaxBalanceModule(address(this), IBalanceSource(address(fund)), address(c), CAP);
        c.addModule(j);
        c.addModule(lockup);
        c.addModule(mb);
        c.setToken(address(fund));
        j.setAllowed(1, true);
        mb.setMaxBps(10_000);
        registry.approve(alice, 1);
        registry.approve(bob, 1);
        btc = new MockAggregator(8);
        btc.setRound(60_000e8, block.timestamp);
        eth = new MockAggregator(8);
        eth.setRound(3_000e8, block.timestamp);
        usd = new MockUSD();
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](2);
        as_[0] = FundNav.AssetInit(address(btc), wBtc, btcDec, 8, MAX_AGE);
        as_[1] = FundNav.AssetInit(address(eth), wEth, 18, 8, MAX_AGE);
        fundNav = new FundNav(as_, initialNav, CAP, IERC20(address(usd)), IShareSupply(address(fund)));
        NavOracle o = new NavOracle(address(this), address(0x516), 1 days);
        NavRouter r = new NavRouter(INavSource(address(fundNav)), INavSource(address(o)));
        Attestation a = new Attestation(address(this));
        a.attest(type(uint128).max, uint64(block.timestamp + 3650 days), "I");
        sub = new Subscription(fund, INavSource(address(r)), fundNav, a, IERC20(address(usd)));
        fundNav.setSubscription(address(sub));
        fund.setIssuer(address(sub));
        usd.mint(alice, type(uint128).max);
        usd.mint(bob, type(uint128).max);
        vm.prank(alice);
        usd.approve(address(sub), type(uint256).max);
        vm.prank(bob);
        usd.approve(address(sub), type(uint256).max);
    }

    /// Random subscriptions with random price moves: PL conserved, NAV never falls, extraction <= dust.
    function testFuzz_subscribeSequence(uint8 seed, uint256[6] memory qtys, uint256[6] memory moves) public {
        _setup(1e6 + uint256(seed) * 1e5, 2500, 5000, 8);
        for (uint256 i; i < 6; i++) {
            uint256 q = bound(qtys[i], 1, 5_000);
            btc.setRound(int256(bound(moves[i], 1_000e8, 500_000e8)), block.timestamp);
            eth.setRound(int256(bound(moves[i] >> 64, 100e8, 20_000e8)), block.timestamp);
            uint256 supply = fund.totalSupply();
            uint256 plBefore = fundNav.plUsd6();
            (uint256 navBefore,, bool ok) = fundNav.navPerShare();
            if (!ok) continue;
            uint256 phys = fundNav.physicalCashUsd6();
            vm.prank(i % 2 == 0 ? alice : bob);
            sub.subscribe(q);
            uint256 paid = q * navBefore;
            assertEq(fundNav.plUsd6(), plBefore + paid, "PL conservation");
            assertEq(fundNav.physicalCashUsd6(), phys + paid, "physical cash");
            (uint256 navAfter,, bool ok2) = fundNav.navPerShare();
            assertTrue(ok2);
            if (supply > 0) {
                assertGe(navAfter, navBefore, "nav never falls on subscription");
                assertLe(q * navAfter, paid + q, "extraction <= 1 usd6/share");
            }
        }
    }

    /// Dust: repeated 1-share subscriptions at a floored NAV.
    function test_dustLoop_1share() public {
        _setup(10_000, 2500, 5000, 8);
        vm.prank(alice);
        sub.subscribe(1000);
        btc.setRound(60_001e8, block.timestamp);
        eth.setRound(3_001e8, block.timestamp);
        (uint256 nav0,,) = fundNav.navPerShare();
        emit log_named_uint("nav floor", nav0);
        emit log_named_uint("true nav x1e6", fundNav.plUsd6() * 1e6 / fund.totalSupply());
        for (uint256 i; i < 50; i++) {
            vm.prank(bob);
            sub.subscribe(1);
        }
        emit log_named_uint("bob paid", 50 * nav0);
        emit log_named_uint("bob value", fund.balanceOf(bob) * fundNav.plUsd6() / fund.totalSupply());
    }

    /// Wrong assetDecimals (BTC as 0 decimals) silently keeps the fund in cash.
    function test_wrongAssetDecimals_fundSilentlyAllCash() public {
        _setup(1e6, 2500, 5000, 0);
        vm.prank(alice);
        sub.subscribe(100);
        assertEq(fundNav.assets()[0].qty, 0);
    }

    /// Price crash to the floor: NAV usability.
    function test_crashPrices() public {
        _setup(10_000, 100, 100, 8);
        vm.prank(alice);
        sub.subscribe(10);
        btc.setRound(1, block.timestamp);
        eth.setRound(1, block.timestamp);
        (uint256 nav,, bool fresh) = fundNav.navPerShare();
        emit log_named_uint("nav", nav);
        assertTrue(fresh);
    }

    /// Prices at MAX_ANSWER (1e20).
    function test_maxAnswerSubscribe() public {
        _setup(1e6, 2500, 5000, 8);
        vm.prank(alice);
        sub.subscribe(10);
        btc.setRound(int256(1e20), block.timestamp);
        eth.setRound(int256(1e20), block.timestamp);
        vm.prank(bob);
        sub.subscribe(10);
    }

    /// Lot-merge griefing against a long-term holder's sale penalty.
    function test_lotMergeGriefingRaisesVictimPenalty() public {
        _setup(1e6, 2500, 5000, 8);
        vm.prank(alice);
        sub.subscribe(100);
        vm.warp(block.timestamp + 30 days);
        for (uint256 i; i < 9; i++) {
            btc.setRound(60_000e8, block.timestamp);
            eth.setRound(3_000e8, block.timestamp);
            vm.prank(bob);
            sub.subscribe(1);
            vm.warp(block.timestamp + 1 hours);
        }
        uint256 youngBefore = lockup.youngQty(alice, 100, 600);
        // bob (with 8 distinct lots) sends one share at a time to alice
        for (uint256 i; i < 8; i++) {
            vm.prank(bob);
            fund.transfer(alice, 1);
        }
        emit log_named_uint("young before", youngBefore);
        emit log_named_uint("young after", lockup.youngQty(alice, 108, 600));
        emit log_named_uint("alice lots", lockup.lots(alice).length);
        LockupModule.Lot[] memory ls = lockup.lots(alice);
        for (uint256 i; i < ls.length; i++) {
            emit log_named_uint("lot qty", ls[i].qty);
            emit log_named_uint("lot age (s)", block.timestamp - ls[i].acquiredAt);
        }
    }
}
