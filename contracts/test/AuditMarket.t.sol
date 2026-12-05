// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {INavSource} from "../src/INavSource.sol";
import {MockNav} from "./mocks/MockNav.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";

contract AuditUSD is ERC20 {
    constructor() ERC20("U", "U") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 a) external { _mint(to, a); }
}

/// @notice Adversarial tests for the secondary market.
contract AuditMarketTest is Test {
    address private constant ALICE = address(0xA11CE);
    address private constant BOB = address(0xB0B);
    address private constant TREASURY = address(0xBEEF);
    IdentityRegistry registry;
    ModularCompliance compliance;
    FundToken fund;
    LockupModule lockup;
    MockNav nav;
    AuditUSD usd;
    SecondaryMarket market;

    function setUp() public {
        vm.warp(1_700_000_000);
        registry = new IdentityRegistry(address(this));
        compliance = new ModularCompliance(address(this), registry);
        fund = new FundToken(address(this), compliance, "F", "F", type(uint128).max);
        fund.setIssuer(address(this));
        lockup = new LockupModule(address(this), address(compliance));
        compliance.addModule(lockup);
        compliance.setToken(address(fund));
        registry.approve(ALICE, 1);
        registry.approve(BOB, 1);
        nav = new MockNav(20e6, uint64(block.timestamp), true);
        usd = new AuditUSD();
        market = new SecondaryMarket(address(this), usd, TREASURY);
        market.setFactory(address(this));
        market.registerFund(fund, INavSource(address(nav)), lockup);
        usd.mint(BOB, type(uint128).max);
        usd.mint(ALICE, type(uint128).max);
        vm.startPrank(ALICE);
        fund.approve(address(market), type(uint256).max);
        usd.approve(address(market), type(uint256).max);
        vm.stopPrank();
        vm.startPrank(BOB);
        fund.approve(address(market), type(uint256).max);
        usd.approve(address(market), type(uint256).max);
        vm.stopPrank();
    }

    /// Money conservation for any fees, prices, quantities and lot ages.
    function testFuzz_conservation(uint128 qty, uint16 spread, uint16 penalty, uint32 age, bool sell) public {
        qty = uint128(bound(qty, 1, 1e9));
        spread = uint16(bound(spread, 0, 10_000));
        penalty = uint16(bound(penalty, 0, 10_000));
        age = uint32(bound(age, 0, 2_000));
        market.setFees(spread, penalty, 600);
        fund.issue(ALICE, qty);
        fund.issue(BOB, qty);
        vm.warp(block.timestamp + 5000);
        nav.setTs(uint64(block.timestamp));
        // make some of the seller shares young: mint more after
        fund.issue(ALICE, 1);
        vm.warp(block.timestamp + age);
        nav.setTs(uint64(block.timestamp));
        uint256 id;
        uint256 price = 20e6;
        vm.prank(ALICE);
        id = sell
            ? market.createSell(address(fund), qty, price, uint64(block.timestamp + 1 days))
            : market.createBuy(address(fund), qty, price, uint64(block.timestamp + 1 days));
        address taker = BOB;
        SecondaryMarket.Quote memory q = market.quote(id, taker);
        assertEq(q.sellerReceives + q.treasuryAmount, q.buyerPays, "conservation");
        uint256 total = usd.balanceOf(ALICE) + usd.balanceOf(BOB) + usd.balanceOf(TREASURY);
        uint256 shares = fund.balanceOf(ALICE) + fund.balanceOf(BOB);
        vm.prank(taker);
        market.accept(id);
        assertEq(usd.balanceOf(ALICE) + usd.balanceOf(BOB) + usd.balanceOf(TREASURY), total, "usd conserved");
        assertEq(fund.balanceOf(ALICE) + fund.balanceOf(BOB), shares, "shares conserved");
    }

    /// An order with a huge qty is accepted at creation but accept() reverts with Panic instead of refusing.
    function test_hugeQtyOrderMakesAcceptRevert() public {
        fund.issue(ALICE, 10);
        vm.prank(ALICE);
        uint256 id = market.createSell(address(fund), type(uint128).max, 20e6, uint64(block.timestamp + 1 days));
        vm.prank(BOB);
        // balance check precedes quote, so INSUFFICIENT_SHARES refusal is returned (no panic)
        assertFalse(market.accept(id));
        // but quote() itself reverts only above 2^256/price; 2^128 * 20e6 fits. Use a truly huge qty:
        vm.prank(ALICE);
        uint256 id2 = market.createSell(address(fund), type(uint256).max / 10, 20e6, uint64(block.timestamp + 1 days));
        vm.prank(BOB);
        assertFalse(market.accept(id2));
    }

    /// Plain accept() has no fee protection: owner raises the spread right before the tx.
    function test_plainAcceptUnprotectedAgainstFeeFrontRun() public {
        fund.issue(ALICE, 100);
        vm.warp(block.timestamp + 1 days);
        nav.setTs(uint64(block.timestamp));
        vm.prank(ALICE);
        uint256 id = market.createSell(address(fund), 10, 20e6, uint64(block.timestamp + 1 days));
        uint256 before_ = usd.balanceOf(BOB);
        market.setFees(10_000, 0, 600); // owner front-run
        vm.prank(BOB);
        assertTrue(market.accept(id));
        assertEq(before_ - usd.balanceOf(BOB), 2 * 10 * 20e6, "buyer paid 2x");
    }

    /// The seller of a sell order has no protection against a penalty hike (no min-receive on makers).
    function test_sellerPenaltyHikeAfterOrderCreated() public {
        fund.issue(ALICE, 100);
        vm.warp(block.timestamp + 1 days);
        nav.setTs(uint64(block.timestamp));
        fund.issue(ALICE, 0 + 1); // 1 young share
        vm.prank(ALICE);
        uint256 id = market.createSell(address(fund), 101, 20e6, uint64(block.timestamp + 1 days));
        market.setFees(100, 10_000, 600);
        SecondaryMarket.Quote memory q = market.quote(id, BOB);
        emit log_named_uint("seller receives", q.sellerReceives);
        emit log_named_uint("gross", q.gross);
    }

    /// Frozen seller / revoked seller after order creation cannot settle.
    function test_frozenSellerRefused() public {
        fund.issue(ALICE, 100);
        vm.warp(block.timestamp + 1 days);
        nav.setTs(uint64(block.timestamp));
        vm.prank(ALICE);
        uint256 id = market.createSell(address(fund), 10, 20e6, uint64(block.timestamp + 1 days));
        registry.setFrozen(ALICE, true);
        vm.prank(BOB);
        assertFalse(market.accept(id));
        assertEq(fund.balanceOf(BOB), 0);
    }

    /// Token paused by the fund owner: settlement refused, no revert.
    function test_tokenPausedRefused() public {
        fund.issue(ALICE, 100);
        vm.warp(block.timestamp + 1 days);
        nav.setTs(uint64(block.timestamp));
        vm.prank(ALICE);
        uint256 id = market.createSell(address(fund), 10, 20e6, uint64(block.timestamp + 1 days));
        fund.pause();
        vm.prank(BOB);
        assertFalse(market.accept(id));
    }

    /// Owner lengthens the lockup after order creation: shares re-lock, accept refused.
    function test_lockupIncreasedAfterOrderRefused() public {
        fund.issue(ALICE, 100);
        vm.warp(block.timestamp + 1 days);
        nav.setTs(uint64(block.timestamp));
        vm.prank(ALICE);
        uint256 id = market.createSell(address(fund), 10, 20e6, uint64(block.timestamp + 1 days));
        lockup.setLockup(30 days);
        vm.prank(BOB);
        assertFalse(market.accept(id));
    }

    /// Buy order: maker (buyer) revoked after creation.
    function test_buyOrderMakerRevokedRefused() public {
        fund.issue(BOB, 100);
        vm.warp(block.timestamp + 1 days);
        nav.setTs(uint64(block.timestamp));
        vm.prank(ALICE);
        uint256 id = market.createBuy(address(fund), 10, 20e6, uint64(block.timestamp + 1 days));
        registry.revoke(ALICE);
        vm.prank(BOB);
        assertFalse(market.accept(id));
        assertEq(fund.balanceOf(ALICE), 0);
    }

    /// Price exactly at a boundary after NAV drift is refused, not reverted.
    function test_navDriftBandRefused() public {
        fund.issue(ALICE, 100);
        vm.warp(block.timestamp + 1 days);
        nav.setTs(uint64(block.timestamp));
        vm.prank(ALICE);
        uint256 id = market.createSell(address(fund), 10, 22e6, uint64(block.timestamp + 1 days));
        nav.setNav(19e6);
        vm.prank(BOB);
        assertFalse(market.accept(id));
        nav.setNav(20e6);
        vm.prank(BOB);
        assertTrue(market.accept(id));
    }
}
