// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {console} from "forge-std/console.sol";
import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";
import {INavSource} from "../src/INavSource.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {MockNav} from "./mocks/MockNav.sol";
import {JurisdictionModule} from "../src/modules/JurisdictionModule.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {MaxBalanceModule, IBalanceSource} from "../src/modules/MaxBalanceModule.sol";
import {MarketHandler} from "./handlers/MarketHandler.sol";

contract InvariantsTest is Test {
    uint256 private constant ACTOR_COUNT = 17;
    uint256 private constant FUND_COUNT = 2;
    uint256 private constant AUTHORIZED = 1_500; // 10 seeded holders x 100, with room for the handler to mint
    address private constant TREASURY = address(0xBEEFCAFE);

    IdentityRegistry private registry;
    FundToken[] private funds;
    MaxBalanceModule[] private maxBalances;
    MockUSD private usd;
    SecondaryMarket private market;
    MarketHandler private handler;
    address[] private actors;

    function setUp() public {
        vm.warp(1_000_000);
        registry = new IdentityRegistry(address(this));
        for (uint256 i; i < ACTOR_COUNT; ++i) actors.push(address(uint160(0x1000 + i)));
        for (uint256 i; i < 12; ++i) registry.approve(actors[i], i >= 10 ? 2 : 1);

        MockNav[] memory navs = new MockNav[](FUND_COUNT);
        LockupModule[] memory lockups = new LockupModule[](FUND_COUNT);
        uint256[] memory navBase = new uint256[](FUND_COUNT);
        navBase[0] = 20e6;
        navBase[1] = 24e6;
        for (uint256 f; f < FUND_COUNT; ++f) {
            // Fund 1 is issued 700 s after fund 0, so the same seller holds lots of different ages in each fund.
            if (f == 1) vm.warp(block.timestamp + 700);
            lockups[f] = _deployFund(string.concat("Fund ", vm.toString(f)));
            navs[f] = new MockNav(navBase[f], uint64(block.timestamp), true);
        }
        (FundToken unregistered,) = _newFundCore("Unregistered");

        // Retain a jurisdiction-9 identity whose approval has been revoked, plus two revoked actors.
        registry.approve(actors[12], 9);
        registry.revoke(actors[12]);
        registry.approve(actors[15], 1);
        registry.revoke(actors[15]);
        registry.approve(actors[16], 2);
        registry.revoke(actors[16]);

        usd = new MockUSD();
        market = new SecondaryMarket(address(this), usd, TREASURY);
        market.setFactory(address(this));
        for (uint256 f; f < FUND_COUNT; ++f) market.registerFund(funds[f], INavSource(address(navs[f])), lockups[f]);
        for (uint256 i; i < ACTOR_COUNT; ++i) {
            usd.mint(actors[i], 1_000_000e6);
            vm.startPrank(actors[i]);
            for (uint256 f; f < FUND_COUNT; ++f) funds[f].approve(address(market), type(uint256).max);
            unregistered.approve(address(market), type(uint256).max);
            usd.approve(address(market), type(uint256).max);
            vm.stopPrank();
        }

        handler = new MarketHandler(
            registry, funds, navs, lockups, navBase, unregistered, market, usd, TREASURY, actors
        );
        registry.transferOwnership(address(handler));
        market.transferOwnership(address(handler));
        for (uint256 f; f < FUND_COUNT; ++f) {
            funds[f].setIssuer(address(handler)); // the handler plays the Subscription
            funds[f].transferOwnership(address(handler));
        }

        targetContract(address(handler));
        bytes4[] memory selectors = new bytes4[](17);
        selectors[0] = MarketHandler.approveActor.selector;
        selectors[1] = MarketHandler.revokeActor.selector;
        selectors[2] = MarketHandler.issue.selector;
        selectors[3] = MarketHandler.transfer.selector;
        selectors[4] = MarketHandler.transferFrom.selector;
        selectors[5] = MarketHandler.tryTransfer.selector;
        selectors[6] = MarketHandler.createSell.selector;
        selectors[7] = MarketHandler.createBuy.selector;
        selectors[8] = MarketHandler.accept.selector;
        selectors[9] = MarketHandler.cancel.selector;
        selectors[10] = MarketHandler.warp.selector;
        selectors[11] = MarketHandler.setNavPrice.selector;
        selectors[12] = MarketHandler.freezeActor.selector;
        selectors[13] = MarketHandler.acceptTwice.selector;
        selectors[14] = MarketHandler.pauseFund.selector;
        selectors[15] = MarketHandler.setNavSource.selector;
        selectors[16] = MarketHandler.createInUnregistered.selector;
        targetSelector(StdInvariant.FuzzSelector({addr: address(handler), selectors: selectors}));
    }

    function _newFundCore(string memory name) private returns (FundToken fund, ModularCompliance compliance) {
        compliance = new ModularCompliance(address(this), registry);
        fund = new FundToken(address(this), compliance, name, name, AUTHORIZED);
        fund.setIssuer(address(this));
    }

    function _deployFund(string memory name) private returns (LockupModule lockup) {
        (FundToken fund, ModularCompliance compliance) = _newFundCore(name);
        JurisdictionModule jurisdiction = new JurisdictionModule(address(this), registry, address(compliance));
        lockup = new LockupModule(address(this), address(compliance));
        MaxBalanceModule maxBalance =
            new MaxBalanceModule(address(this), IBalanceSource(address(fund)), address(compliance), AUTHORIZED);
        jurisdiction.setAllowed(1, true);
        jurisdiction.setAllowed(2, true);
        lockup.setLockup(180);
        compliance.addModule(jurisdiction);
        compliance.addModule(lockup);
        compliance.addModule(maxBalance);
        compliance.setToken(address(fund));

        maxBalance.setMaxBps(10_000);
        for (uint256 i; i < 10; ++i) fund.issue(actors[i], 100);
        maxBalance.setMaxBps(1_000);
        funds.push(fund);
        maxBalances.push(maxBalance);
    }

    function _sumBalances(FundToken fund) private view returns (uint256 sum) {
        sum = fund.balanceOf(address(market)) + fund.balanceOf(TREASURY);
        for (uint256 i; i < actors.length; ++i) sum += fund.balanceOf(actors[i]);
    }

    function invariant_SumBalancesEqualsSupply() public view {
        for (uint256 f; f < FUND_COUNT; ++f) assertEq(_sumBalances(funds[f]), funds[f].totalSupply());
    }

    function invariant_NoBalanceOverConcentration() public view {
        for (uint256 f; f < FUND_COUNT; ++f) {
            uint256 limit = AUTHORIZED * maxBalances[f].maxBps() / 10_000;
            for (uint256 i; i < actors.length; ++i) assertLe(funds[f].balanceOf(actors[i]), limit);
        }
    }

    function invariant_SupplyNeverAboveAuthorized() public view {
        for (uint256 f; f < FUND_COUNT; ++f) {
            assertLe(funds[f].totalSupply(), funds[f].authorizedShares());
        }
    }

    function invariant_OfferSettlesAtMostOnce() public view {
        for (uint256 i; i < handler.orderIdsLength(); ++i) {
            uint256 id = handler.orderIds(i);
            assertLe(handler.successfulSettlements(id), 1);
        }
    }

    function invariant_ValueConservedInSettlement() public view {
        assertEq(handler.valueMismatch(), 0);
    }

    function invariant_NoPathBypassesPolicy() public view {
        assertEq(handler.policyViolations(), 0);
    }

    function invariant_EveryRecipientWasEligible() public view {
        for (uint256 i; i < handler.recipientCount(); ++i) {
            (, bool wasEligible) = handler.recipientAt(i);
            assertTrue(wasEligible);
        }
    }

    function invariant_OrdersSettleOnlyInOwnFund() public view {
        assertEq(handler.crossFundViolations(), 0);
        for (uint256 i; i < handler.orderIdsLength(); ++i) {
            uint256 id = handler.orderIds(i);
            assertEq(market.getOrder(id).fund, handler.orderFund(id));
        }
    }

    function invariant_FundSuppliesIsolated() public view {
        for (uint256 f; f < FUND_COUNT; ++f) assertEq(_sumBalances(funds[f]), funds[f].totalSupply());
        assertEq(handler.isolationViolations(), 0);
    }

    function invariant_NavUsedIsOrdersFundNav() public view {
        assertEq(handler.navMismatch(), 0);
    }

    function invariant_LockupUsedIsOrdersFundLockup() public view {
        assertEq(handler.lockupMismatch(), 0);
    }

    function invariant_PausedFundNeverSettles() public view {
        assertEq(handler.pausedSettlements(), 0);
    }

    function invariant_UnregisteredFundNeverCreatesOrder() public view {
        assertEq(handler.unregisteredCreates(), 0);
    }

    function test_HandlerActuallyExercisesSettlements() public {
        handler.warp(180);
        handler.createSell(0, 0, 1, 0, 300);
        handler.createSell(1, 0, 1, 0, 300);
        assertEq(handler.orderIdsLength(), 2);
        assertEq(handler.orderFund(handler.orderIds(0)), address(funds[0]));
        assertEq(handler.orderFund(handler.orderIds(1)), address(funds[1]));
        handler.accept(10, 0);
        handler.accept(10, 1);
        assertEq(handler.successfulSettlements(handler.orderIds(0)), 1);
        assertEq(handler.successfulSettlements(handler.orderIds(1)), 1);
        assertEq(handler.successfulAcceptsByFund(0), 1);
        assertEq(handler.successfulAcceptsByFund(1), 1);
        // Seller (actor 0) has old lots in fund 0 and young lots in fund 1: the ghost check saw both cases.
        assertEq(handler.lockupMismatch(), 0);
        assertEq(handler.navMismatch(), 0);
        assertEq(handler.crossFundViolations(), 0);
        assertEq(handler.isolationViolations(), 0);
        handler.createInUnregistered(0, 1, true);
        assertEq(handler.unregisteredCreates(), 0);
    }

    /// @dev Evidencia de cobertura: mostra quantas acoes bem-sucedidas o fuzz produziu.
    function afterInvariant() public view {
        console.log("ok issues", handler.successfulIssues());
        console.log("ok transfers", handler.successfulTransfers());
        console.log("ok transferFroms", handler.successfulTransferFroms());
        console.log("ok tryTransfers", handler.successfulTryTransfers());
        console.log("ok creates", handler.successfulCreates());
        console.log("ok creates fund 0", handler.successfulCreatesByFund(0));
        console.log("ok creates fund 1", handler.successfulCreatesByFund(1));
        console.log("ok accepts", handler.successfulAccepts());
        console.log("ok accepts fund 0", handler.successfulAcceptsByFund(0));
        console.log("ok accepts fund 1", handler.successfulAcceptsByFund(1));
        console.log("ok cancels", handler.successfulCancels());
        console.log("pause calls", handler.pauseCalls());
        console.log("unregistered create attempts", handler.unregisteredCreateCalls());
    }
}
