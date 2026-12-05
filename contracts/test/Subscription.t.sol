// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {Attestation} from "../src/Attestation.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {INavSource} from "../src/INavSource.sol";
import {FundNav, IShareSupply} from "../src/FundNav.sol";
import {MockAggregator} from "./mocks/MockAggregator.sol";
import {Subscription} from "../src/Subscription.sol";
import {Codes, TransferRestricted} from "../src/Codes.sol";
import {JurisdictionModule} from "../src/modules/JurisdictionModule.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {MaxBalanceModule, IBalanceSource} from "../src/modules/MaxBalanceModule.sol";
import {MockNav} from "./mocks/MockNav.sol";
import {MaliciousUSD} from "./mocks/MaliciousUSD.sol";

contract SubscriptionTest is Test {
    address private owner = address(this);
    address private alice = address(0xA11CE);
    address private bob = address(0xB0B);
    address private outsider = address(0xBAD);
    uint8 private constant JURISDICTION = 1;
    uint256 private constant NAV = 100e6;
    uint256 private constant MAX_VALUE = 10_000e6; // 100 shares at NAV
    uint64 private constant LOCKUP = 100;
    uint64 private constant VALIDITY = 30 days;
    uint256 private constant CAPACITY = 200;

    IdentityRegistry private registry;
    ModularCompliance private compliance;
    FundToken private fund;
    LockupModule private lockup;
    MaxBalanceModule private maxBalance;
    MockNav private nav;
    Attestation private attestation;
    MockUSD private usd;
    Subscription private subscription;
    FundNav private fundNav;
    MockAggregator private feed;

    function setUp() public {
        vm.warp(1_700_000_000);
        registry = new IdentityRegistry(owner);
        compliance = new ModularCompliance(owner, registry);
        fund = new FundToken(owner, compliance, "Fund Token", "FUND", CAPACITY);
        JurisdictionModule jurisdiction = new JurisdictionModule(owner, registry, address(compliance));
        lockup = new LockupModule(owner, address(compliance));
        maxBalance = new MaxBalanceModule(owner, IBalanceSource(address(fund)), address(compliance), CAPACITY);
        compliance.addModule(jurisdiction);
        compliance.addModule(lockup);
        compliance.addModule(maxBalance);
        compliance.setToken(address(fund));
        jurisdiction.setAllowed(JURISDICTION, true);
        maxBalance.setMaxBps(10000);
        lockup.setLockup(LOCKUP);
        registry.approve(alice, JURISDICTION);
        registry.approve(bob, JURISDICTION);

        nav = new MockNav(NAV, uint64(block.timestamp), true);
        attestation = new Attestation(owner);
        attestation.attest(MAX_VALUE, uint64(block.timestamp) + VALIDITY, "Issuer");
        usd = new MockUSD();
        feed = new MockAggregator(8);
        feed.setRound(1e8, block.timestamp);
        fundNav = _newFundNav(IERC20(address(usd)));
        subscription = new Subscription(fund, nav, fundNav, attestation, IERC20(address(usd)));
        fundNav.setSubscription(address(subscription));
        fund.setIssuer(address(subscription));

        _fundBuyer(alice, 1_000_000e6);
    }

    function _newFundNav(IERC20 payment) private returns (FundNav) {
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](1);
        as_[0] = FundNav.AssetInit({
            feed: address(feed), weightBps: 5_000, assetDecimals: 6, feedDecimals: 8, maxAge: 400 days
        });
        return new FundNav(as_, NAV, CAPACITY, payment, IShareSupply(address(fund)));
    }

    function _fundBuyer(address buyer, uint256 amount) private {
        usd.mint(buyer, amount);
        vm.prank(buyer);
        usd.approve(address(subscription), type(uint256).max);
    }

    function _restricted(uint8 code, uint256 data) private pure returns (bytes memory) {
        return abi.encodeWithSelector(TransferRestricted.selector, code, data);
    }

    function test_SubscribeCreatesLotAndCharges() public {
        uint256 usdBefore = usd.balanceOf(alice);
        vm.expectEmit(true, false, false, true, address(subscription));
        emit Subscription.Subscribed(
            alice, 30, NAV, uint8(INavSource.Source.PRIMARY_CHAINLINK), uint64(block.timestamp), 3_000e6, 30, MAX_VALUE
        );
        vm.prank(alice);
        subscription.subscribe(30);

        assertEq(fund.balanceOf(alice), 30);
        assertEq(fund.totalSupply(), 30);
        assertEq(usd.balanceOf(alice), usdBefore - 3_000e6);
        assertEq(usd.balanceOf(address(fundNav)), 3_000e6);
        LockupModule.Lot[] memory lots = lockup.lots(alice);
        assertEq(lots.length, 1);
        assertEq(lots[0].qty, 30);
        assertEq(lots[0].acquiredAt, uint64(block.timestamp));
        assertEq(lockup.nextReleaseIn(alice), LOCKUP);
        assertEq(lockup.releasedBalance(alice), 0);
    }

    function test_SubscribeWithLimitWithinLimitSucceeds() public {
        vm.prank(alice);
        subscription.subscribeWithLimit(30, 3_000e6, uint64(block.timestamp + 60));
        assertEq(fund.balanceOf(alice), 30);
        assertEq(usd.balanceOf(address(fundNav)), 3_000e6);
    }

    function test_SubscribeWithLimitRevertsWhenPriceRisesAfterQuote() public {
        uint256 maxPay = 30 * NAV; // quoted at the old NAV
        nav.setNav(NAV + 1e6);
        vm.expectRevert(abi.encodeWithSelector(Subscription.PriceAboveLimit.selector, 30 * (NAV + 1e6), maxPay));
        vm.prank(alice);
        subscription.subscribeWithLimit(30, maxPay, uint64(block.timestamp + 60));
        assertEq(fund.balanceOf(alice), 0);
    }

    function test_SubscribeWithLimitRevertsAfterDeadline() public {
        uint64 deadline = uint64(block.timestamp + 60);
        vm.warp(deadline + 1);
        nav.setTs(uint64(block.timestamp));
        vm.expectRevert(Subscription.DeadlineExpired.selector);
        vm.prank(alice);
        subscription.subscribeWithLimit(30, type(uint256).max, deadline);
        // The deadline itself is still valid.
        vm.prank(alice);
        subscription.subscribeWithLimit(30, type(uint256).max, deadline + 1);
        assertEq(fund.balanceOf(alice), 30);
    }

    function test_RemovedInvestorCannotSubscribe() public {
        registry.remove(alice);
        vm.expectRevert(_restricted(Codes.RECIPIENT_NOT_APPROVED, 0));
        vm.prank(alice);
        subscription.subscribe(1);
        assertEq(fund.balanceOf(alice), 0);
    }

    function test_ZeroQuantityReverts() public {
        vm.expectRevert(Subscription.ZeroQuantity.selector);
        vm.prank(alice);
        subscription.subscribe(0);
    }

    function test_StaleOracleBlocks() public {
        nav.setFresh(false);
        vm.expectRevert(_restricted(Codes.ORACLE_STALE, 0));
        vm.prank(alice);
        subscription.subscribe(1);
        assertEq(fund.totalSupply(), 0);
    }

    function test_FallbackSourceBlocks() public {
        nav.setSource(INavSource.Source.FALLBACK_SIGNED);
        vm.expectRevert(_restricted(Codes.ORACLE_FALLBACK, 0));
        vm.prank(alice);
        subscription.subscribe(1);
        assertEq(fund.totalSupply(), 0);
        assertEq(usd.balanceOf(address(fundNav)), 0);
    }

    function test_ZeroNavBlocks() public {
        nav.setNav(0);
        uint256 usdBefore = usd.balanceOf(alice);
        vm.expectRevert(_restricted(Codes.ORACLE_STALE, 0));
        vm.prank(alice);
        subscription.subscribe(1_000_000);
        assertEq(fund.balanceOf(alice), 0);
        assertEq(fund.totalSupply(), 0);
        assertEq(usd.balanceOf(alice), usdBefore);
        assertEq(usd.balanceOf(address(fundNav)), 0);
    }

    function test_StaleCheckedBeforeSource() public {
        nav.setFresh(false);
        nav.setSource(INavSource.Source.FALLBACK_SIGNED);
        vm.expectRevert(_restricted(Codes.ORACLE_STALE, 0));
        vm.prank(alice);
        subscription.subscribe(1);
    }

    function test_AttestationExpiredBlocksIssuanceButNotTransfers() public {
        vm.prank(alice);
        subscription.subscribe(10);

        vm.warp(block.timestamp + VALIDITY + 1);
        assertTrue(!attestation.valid());
        vm.expectRevert(_restricted(Codes.ATTESTATION_EXPIRED, 0));
        vm.prank(alice);
        subscription.subscribe(1);

        vm.prank(alice);
        assertTrue(fund.transfer(bob, 4));
        assertEq(fund.balanceOf(alice), 6);
        assertEq(fund.balanceOf(bob), 4);
        assertEq(fund.totalSupply(), 10);
    }

    function test_OverCollateralBlocks() public {
        vm.prank(alice);
        subscription.subscribe(40);

        // headroom is 6_000e6 at NAV 100e6: 60 shares still issuable
        vm.expectRevert(_restricted(Codes.OVER_COLLATERAL, 60));
        vm.prank(alice);
        subscription.subscribe(61);

        vm.prank(alice);
        subscription.subscribe(60);
        assertEq(fund.totalSupply(), 100);
        assertEq(fund.totalSupply() * NAV, MAX_VALUE);

        vm.expectRevert(_restricted(Codes.OVER_COLLATERAL, 0));
        vm.prank(alice);
        subscription.subscribe(1);
        assertEq(usd.balanceOf(address(fundNav)), 100 * NAV);
    }

    function test_ConcentrationAppliesToSubscription() public {
        _fundBuyer(bob, 1_000_000e6);
        vm.prank(bob);
        subscription.subscribe(20);
        maxBalance.setMaxBps(2500);
        uint256 usdBefore = usd.balanceOf(alice);
        uint256 fundBefore = usd.balanceOf(address(fundNav));

        // limit is 25% of the 200 authorized shares: alice may receive at most 50
        vm.expectRevert(_restricted(Codes.CONCENTRATION_LIMIT, 50));
        vm.prank(alice);
        subscription.subscribe(51);

        assertEq(usd.balanceOf(alice), usdBefore);
        assertEq(usd.balanceOf(address(fundNav)), fundBefore);
        assertEq(fund.balanceOf(alice), 0);
        assertEq(fund.totalSupply(), 20);
    }

    function test_UnapprovedBuyerBlocks() public {
        _fundBuyer(outsider, 1_000e6);
        vm.expectRevert(_restricted(Codes.RECIPIENT_NOT_APPROVED, 0));
        vm.prank(outsider);
        subscription.subscribe(1);
        assertEq(usd.balanceOf(outsider), 1_000e6);
        assertEq(fund.totalSupply(), 0);
    }

    function test_InsufficientFundsRevertsAtomically() public {
        _fundBuyer(bob, 299e6);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, bob, 299e6, 300e6)
        );
        vm.prank(bob);
        subscription.subscribe(3);
        assertEq(fund.balanceOf(bob), 0);
        assertEq(fund.totalSupply(), 0);
        assertEq(usd.balanceOf(bob), 299e6);
        assertEq(usd.balanceOf(address(fundNav)), 0);
    }

    function test_ReentrantPaymentTokenBlocked() public {
        MaliciousUSD bad = new MaliciousUSD();
        FundNav badNav = _newFundNav(IERC20(address(bad)));
        Subscription badSub = new Subscription(fund, nav, badNav, attestation, IERC20(address(bad)));
        badNav.setSubscription(address(badSub));
        fund.setIssuer(address(badSub));
        bad.mint(alice, 1_000e6);
        vm.prank(alice);
        bad.approve(address(badSub), type(uint256).max);
        bad.configureCall(address(badSub), abi.encodeCall(Subscription.subscribe, (1)));

        vm.prank(alice);
        badSub.subscribe(2);

        assertTrue(!bad.reentrySucceeded());
        assertEq(bad.reentryRevertData(), abi.encodeWithSelector(ReentrancyGuard.ReentrancyGuardReentrantCall.selector));
        assertEq(fund.balanceOf(alice), 2);
        assertEq(fund.totalSupply(), 2);
        assertEq(bad.balanceOf(address(badNav)), 200e6);
    }

    function test_OwnerCannotIssueDirectly() public {
        // Issuance without payment would dilute the NAV, so the owner has no mint power.
        vm.expectRevert(FundToken.NotIssuer.selector);
        fund.issue(bob, 1);
        assertEq(fund.totalSupply(), 0);
    }

    function test_SubscribePaysFundNavNotAnyoneElse() public {
        vm.prank(alice);
        subscription.subscribe(10);
        assertEq(usd.balanceOf(address(fundNav)), 10 * NAV);
        assertEq(fundNav.physicalCashUsd6(), 10 * NAV);
        // 50% target weight at a price of 1 USD, 6-decimal asset: half of the payment becomes simulated exposure
        assertEq(fundNav.plUsd6(), 10 * NAV);
        assertEq(fundNav.cashUsd6(), 5 * NAV);
    }

    function test_CapacityExceededRevertsWithRemaining() public {
        vm.prank(alice);
        subscription.subscribe(100);
        assertEq(fund.totalSupply(), 100);

        // capacity 200: 100 remain; asking for 101 exceeds it before the collateral cap is looked at
        vm.expectRevert(_restricted(Codes.CAPACITY_EXCEEDED, 100));
        vm.prank(alice);
        subscription.subscribe(101);
        assertEq(fund.totalSupply(), 100);
    }

    function test_FundTokenIssueRespectsCap() public {
        vm.expectRevert(FundToken.CapExceeded.selector);
        vm.prank(address(subscription));
        fund.issue(alice, CAPACITY + 1);
    }

    function test_OnlyConfiguredIssuerMintsViaSubscription() public {
        assertEq(fund.issuer(), address(subscription));
        vm.prank(alice);
        subscription.subscribe(5);
        assertEq(fund.balanceOf(alice), 5);

        vm.expectRevert(FundToken.NotIssuer.selector);
        vm.prank(outsider);
        fund.issue(outsider, 1);

        // A second Subscription is neither the token's issuer nor the fund's bound subscription.
        Subscription other = new Subscription(fund, nav, fundNav, attestation, IERC20(address(usd)));
        vm.prank(alice);
        usd.approve(address(other), type(uint256).max);
        uint256 usdBefore = usd.balanceOf(alice);
        vm.expectRevert(FundNav.NotSubscription.selector);
        vm.prank(alice);
        other.subscribe(1);
        assertEq(usd.balanceOf(alice), usdBefore);
        assertEq(fund.totalSupply(), 5);
    }

    function test_ConstructorStoresImmutables() public view {
        assertEq(address(subscription.fund()), address(fund));
        assertEq(address(subscription.nav()), address(nav));
        assertEq(address(subscription.attestation()), address(attestation));
        assertEq(address(subscription.usd()), address(usd));
        assertEq(address(subscription.fundNav()), address(fundNav));
    }

    function test_ConstructorRejectsZeroAddresses() public {
        IERC20 u = IERC20(address(usd));
        vm.expectRevert(Subscription.ZeroAddress.selector);
        new Subscription(FundToken(address(0)), nav, fundNav, attestation, u);
        vm.expectRevert(Subscription.ZeroAddress.selector);
        new Subscription(fund, INavSource(address(0)), fundNav, attestation, u);
        vm.expectRevert(Subscription.ZeroAddress.selector);
        new Subscription(fund, nav, FundNav(address(0)), attestation, u);
        vm.expectRevert(Subscription.ZeroAddress.selector);
        new Subscription(fund, nav, fundNav, Attestation(address(0)), u);
        vm.expectRevert(Subscription.ZeroAddress.selector);
        new Subscription(fund, nav, fundNav, attestation, IERC20(address(0)));
    }
}
