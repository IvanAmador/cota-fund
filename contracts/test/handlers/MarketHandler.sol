// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IdentityRegistry} from "../../src/IdentityRegistry.sol";
import {FundToken} from "../../src/FundToken.sol";
import {SecondaryMarket} from "../../src/SecondaryMarket.sol";
import {INavSource} from "../../src/INavSource.sol";
import {LockupModule} from "../../src/modules/LockupModule.sol";
import {MockNav} from "../mocks/MockNav.sol";
import {Failure} from "../../src/ICompliance.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MarketHandler is Test {
    /// @dev Estado observado imediatamente antes de um aceite, no fundo da ordem (`own`) e no outro (`other`).
    struct Snapshot {
        uint256 fundIdx;
        address buyer;
        address seller;
        bool eligible;
        bool marketPaused;
        uint256 buyerUsd;
        uint256 sellerUsd;
        uint256 treasuryUsd;
        uint256 ownSupply;
        uint256 ownBuyer;
        uint256 ownSeller;
        uint256 otherSupply;
        uint256 otherBuyer;
        uint256 otherSeller;
        uint256 navUsd6;
        uint64 navTs;
        bool navFresh;
        uint8 navSource;
        uint256 expectedPenalty;
        SecondaryMarket.Quote q;
    }

    uint256 private constant BPS = 10_000;

    IdentityRegistry public immutable registry;
    SecondaryMarket public immutable market;
    IERC20 public immutable usd;
    address public immutable treasury;
    FundToken public immutable unregisteredFund;
    FundToken[] public funds;
    MockNav[] public navs;
    LockupModule[] public lockups;
    uint256[] public navBase;
    address[] public actors;

    mapping(uint256 orderId => uint256 settlements) public successfulSettlements;
    mapping(uint256 orderId => address fund) public orderFund;
    mapping(uint256 fundIdx => uint256 count) public successfulAcceptsByFund;
    mapping(uint256 fundIdx => uint256 count) public successfulCreatesByFund;
    uint256 public policyViolations;
    uint256 public valueMismatch;
    uint256 public crossFundViolations;
    uint256 public isolationViolations;
    uint256 public navMismatch;
    uint256 public lockupMismatch;
    uint256 public pausedSettlements;
    uint256 public unregisteredCreates;
    address[] private _recipientHistory;
    bool[] private _recipientWasEligible;
    uint256[] public orderIds;

    uint256 public approveCalls;
    uint256 public revokeCalls;
    uint256 public issueCalls;
    uint256 public transferCalls;
    uint256 public transferFromCalls;
    uint256 public tryTransferCalls;
    uint256 public createSellCalls;
    uint256 public createBuyCalls;
    uint256 public acceptCalls;
    uint256 public cancelCalls;
    uint256 public warpCalls;
    uint256 public setNavPriceCalls;
    uint256 public freezeCalls;
    uint256 public pauseCalls;
    uint256 public setNavSourceCalls;
    uint256 public unregisteredCreateCalls;
    uint256 public successfulTransfers;
    uint256 public successfulTransferFroms;
    uint256 public successfulTryTransfers;
    uint256 public successfulCreates;
    uint256 public successfulAccepts;
    uint256 public successfulCancels;
    uint256 public successfulIssues;

    constructor(
        IdentityRegistry registry_,
        FundToken[] memory funds_,
        MockNav[] memory navs_,
        LockupModule[] memory lockups_,
        uint256[] memory navBase_,
        FundToken unregisteredFund_,
        SecondaryMarket market_,
        IERC20 usd_,
        address treasury_,
        address[] memory actors_
    ) {
        registry = registry_;
        funds = funds_;
        navs = navs_;
        lockups = lockups_;
        navBase = navBase_;
        unregisteredFund = unregisteredFund_;
        market = market_;
        usd = usd_;
        treasury = treasury_;
        actors = actors_;
    }

    function approveActor(uint256 actorIdx, uint8 jur) external {
        address actor = _actor(actorIdx);
        uint8 jurisdiction = jur == 0 ? 1 : uint8(bound(jur, 1, 2));
        try registry.approve(actor, jurisdiction) {
            ++approveCalls;
        } catch {}
    }

    function revokeActor(uint256 actorIdx) external {
        address actor = _actor(actorIdx);
        try registry.revoke(actor) {
            ++revokeCalls;
        } catch {}
    }

    function issue(uint256 fundIdx, uint256 actorIdx, uint256 qty) external {
        FundToken fund = funds[_fundIdx(fundIdx)];
        address actor = _actor(actorIdx);
        uint256 amount = bound(qty, 1, 100);
        try fund.issue(actor, amount) {
            ++issueCalls;
            ++successfulIssues;
        } catch {}
    }

    function transfer(uint256 fundIdx, uint256 fromIdx, uint256 toIdx, uint256 qty) external {
        FundToken fund = funds[_fundIdx(fundIdx)];
        address from = _actor(fromIdx);
        address to = _actor(toIdx);
        uint256 amount = bound(qty, 0, 100);
        bool eligible = _eligible(fund, from, to, amount);
        ++transferCalls;
        vm.prank(from);
        try fund.transfer(to, amount) {
            ++successfulTransfers;
            _recordTransfer(to, eligible);
            if (!eligible) ++policyViolations;
        } catch {}
    }

    function transferFrom(uint256 fundIdx, uint256 spenderIdx, uint256 fromIdx, uint256 toIdx, uint256 qty)
        external
    {
        FundToken fund = funds[_fundIdx(fundIdx)];
        address spender = _actor(spenderIdx);
        address from = _actor(fromIdx);
        address to = _actor(toIdx);
        uint256 amount = bound(qty, 0, 100);
        bool eligible = _eligible(fund, from, to, amount);
        ++transferFromCalls;
        vm.prank(from);
        try fund.approve(spender, type(uint256).max) {} catch {}
        vm.prank(spender);
        try fund.transferFrom(from, to, amount) {
            ++successfulTransferFroms;
            _recordTransfer(to, eligible);
            if (!eligible) ++policyViolations;
        } catch {}
    }

    function tryTransfer(uint256 fundIdx, uint256 fromIdx, uint256 toIdx, uint256 qty) external {
        FundToken fund = funds[_fundIdx(fundIdx)];
        address from = _actor(fromIdx);
        address to = _actor(toIdx);
        uint256 amount = bound(qty, 0, 100);
        bool eligible = _eligible(fund, from, to, amount);
        ++tryTransferCalls;
        vm.prank(from);
        try fund.tryTransfer(to, amount) returns (bool ok) {
            if (ok) {
                ++successfulTryTransfers;
                _recordTransfer(to, eligible);
                if (!eligible) ++policyViolations;
            }
        } catch {}
    }

    function createSell(uint256 fundIdx, uint256 actorIdx, uint256 qty, uint256 priceNearNav, uint256 ttl) external {
        _create(fundIdx, actorIdx, qty, priceNearNav, ttl, true);
    }

    function createBuy(uint256 fundIdx, uint256 actorIdx, uint256 qty, uint256 priceNearNav, uint256 ttl) external {
        _create(fundIdx, actorIdx, qty, priceNearNav, ttl, false);
    }

    /// @dev Tenta criar ordem num fundo nunca registrado: deve sempre reverter com `FundNotRegistered`.
    function createInUnregistered(uint256 actorIdx, uint256 qty, bool sell) external {
        address actor = _actor(actorIdx);
        uint256 amount = bound(qty, 1, 100);
        uint64 expiry = uint64(block.timestamp + 100);
        bytes memory expected =
            abi.encodeWithSelector(SecondaryMarket.FundNotRegistered.selector, address(unregisteredFund));
        ++unregisteredCreateCalls;
        vm.prank(actor);
        if (sell) {
            try market.createSell(address(unregisteredFund), amount, 20e6, expiry) {
                ++unregisteredCreates;
            } catch (bytes memory reason) {
                if (keccak256(reason) != keccak256(expected)) ++unregisteredCreates;
            }
        } else {
            try market.createBuy(address(unregisteredFund), amount, 20e6, expiry) {
                ++unregisteredCreates;
            } catch (bytes memory reason) {
                if (keccak256(reason) != keccak256(expected)) ++unregisteredCreates;
            }
        }
    }

    function accept(uint256 takerIdx, uint256 orderIdx) external {
        if (orderIds.length == 0) return;
        address taker = _actor(takerIdx);
        uint256 id = orderIds[bound(orderIdx, 0, orderIds.length - 1)];
        SecondaryMarket.Order memory order = market.getOrder(id);
        if (order.fund != orderFund[id]) ++crossFundViolations;
        Snapshot memory s = _snapshot(id, order, taker);
        ++acceptCalls;
        vm.recordLogs();
        vm.prank(taker);
        try market.accept(id) returns (bool settled) {
            Vm.Log[] memory logs = vm.getRecordedLogs();
            if (settled) {
                ++successfulAccepts;
                ++successfulSettlements[id];
                ++successfulAcceptsByFund[s.fundIdx];
                if (!s.eligible || funds[s.fundIdx].paused()) ++policyViolations;
                if (s.marketPaused) ++pausedSettlements;
                _recordTransfer(s.buyer, s.eligible);
                _checkValue(s);
                _checkFunds(s, order);
                _checkNav(s, order, logs);
                if (s.q.penalty != s.expectedPenalty) ++lockupMismatch;
            }
        } catch {}
    }

    /// @dev Tenta liquidar a MESMA oferta duas vezes seguidas (por takers diferentes): a segunda deve ser recusada.
    function acceptTwice(uint256 firstTaker, uint256 secondTaker, uint256 orderIdx) external {
        this.accept(firstTaker, orderIdx);
        this.accept(secondTaker, orderIdx);
    }

    function cancel(uint256 makerIdx, uint256 orderIdx) external {
        if (orderIds.length == 0) return;
        address maker = _actor(makerIdx);
        uint256 id = orderIds[bound(orderIdx, 0, orderIds.length - 1)];
        ++cancelCalls;
        vm.prank(maker);
        try market.cancel(id) {
            ++successfulCancels;
        } catch {}
    }

    function warp(uint256 secs) external {
        uint256 elapsed = bound(secs, 1, 400);
        vm.warp(block.timestamp + elapsed);
        ++warpCalls;
        // A minority of calls deliberately make an oracle stale; each fund goes stale on a different cadence.
        navs[0].setTs(uint64(block.timestamp));
        navs[0].setFresh(elapsed % 29 != 0);
        navs[1].setTs(uint64(block.timestamp));
        navs[1].setFresh(elapsed % 31 != 0);
    }

    function setNavPrice(uint256 fundIdx, uint256 deltaBps, bool up) external {
        uint256 f = _fundIdx(fundIdx);
        uint256 base = navBase[f];
        uint256 delta = bound(deltaBps, 0, 1500);
        uint256 price = up ? base + (base * delta / BPS) : base - (base * delta / BPS);
        navs[f].setNav(price);
        navs[f].setTs(uint64(block.timestamp));
        ++setNavPriceCalls;
    }

    function setNavSource(uint256 fundIdx, bool fallbackSigned) external {
        navs[_fundIdx(fundIdx)].setSource(
            fallbackSigned ? INavSource.Source.FALLBACK_SIGNED : INavSource.Source.PRIMARY_CHAINLINK
        );
        ++setNavSourceCalls;
    }

    /// @dev Dono do mercado pausa (1 em cada 3 chamadas) ou despausa um fundo registrado.
    function pauseFund(uint256 fundIdx, uint256 seed) external {
        market.pauseFund(address(funds[_fundIdx(fundIdx)]), seed % 3 == 0);
        ++pauseCalls;
    }

    function freezeActor(uint256 actorIdx, bool frozen) external {
        address actor = _actor(actorIdx);
        try registry.setFrozen(actor, frozen) {
            ++freezeCalls;
        } catch {}
    }

    function fundsLength() external view returns (uint256) { return funds.length; }
    function recipientCount() external view returns (uint256) { return _recipientHistory.length; }
    function orderIdsLength() external view returns (uint256) { return orderIds.length; }
    function recipientAt(uint256 index) external view returns (address recipient, bool wasEligible) {
        return (_recipientHistory[index], _recipientWasEligible[index]);
    }

    function _create(uint256 fundIdx, uint256 actorIdx, uint256 qty, uint256 priceNearNav, uint256 ttl, bool sell)
        private
    {
        uint256 f = _fundIdx(fundIdx);
        address fund = address(funds[f]);
        address actor = _actor(actorIdx);
        uint256 amount = bound(qty, 1, 100);
        uint256 offset = bound(priceNearNav, 0, 1000);
        (uint256 currentNav,,) = navs[f].navPerShare();
        uint256 price = currentNav + currentNav * offset / BPS;
        if (bound(priceNearNav, 0, 1) == 1) price = currentNav - currentNav * offset / BPS;
        uint64 expiry = uint64(block.timestamp + bound(ttl, 1, 400));
        uint256 id;
        bool ok;
        vm.prank(actor);
        if (sell) {
            try market.createSell(fund, amount, price, expiry) returns (uint256 newId) {
                ++createSellCalls;
                (id, ok) = (newId, true);
            } catch {}
        } else {
            try market.createBuy(fund, amount, price, expiry) returns (uint256 newId) {
                ++createBuyCalls;
                (id, ok) = (newId, true);
            } catch {}
        }
        if (ok) {
            ++successfulCreates;
            ++successfulCreatesByFund[f];
            orderIds.push(id);
            orderFund[id] = fund;
        }
    }

    function _snapshot(uint256 id, SecondaryMarket.Order memory order, address taker)
        private
        view
        returns (Snapshot memory s)
    {
        s.fundIdx = address(funds[0]) == orderFund[id] ? 0 : 1;
        FundToken own = funds[s.fundIdx];
        FundToken other = funds[1 - s.fundIdx];
        s.buyer = order.side == SecondaryMarket.Side.Sell ? taker : order.maker;
        s.seller = order.side == SecondaryMarket.Side.Sell ? order.maker : taker;
        s.eligible = _eligible(own, s.seller, s.buyer, order.qty);
        s.marketPaused = market.fundInfo(address(own)).paused;
        s.buyerUsd = usd.balanceOf(s.buyer);
        s.sellerUsd = usd.balanceOf(s.seller);
        s.treasuryUsd = usd.balanceOf(treasury);
        s.ownSupply = own.totalSupply();
        s.ownBuyer = own.balanceOf(s.buyer);
        s.ownSeller = own.balanceOf(s.seller);
        s.otherSupply = other.totalSupply();
        s.otherBuyer = other.balanceOf(s.buyer);
        s.otherSeller = other.balanceOf(s.seller);
        INavSource.Source source;
        (s.navUsd6, s.navTs, s.navFresh, source) = navs[s.fundIdx].navWithSource();
        s.navSource = uint8(source);
        // Penalidade recalculada de forma independente com o lockup do fundo da ordem.
        uint256 young = lockups[s.fundIdx].youngQty(s.seller, order.qty, market.penaltyAgeSecs());
        s.expectedPenalty = Math.ceilDiv(young * order.price * market.penaltyBps(), BPS);
        s.q = market.quote(id, taker);
    }

    function _checkValue(Snapshot memory s) private {
        uint256 buyerPaid = s.buyerUsd - usd.balanceOf(s.buyer);
        uint256 sellerReceived = usd.balanceOf(s.seller) - s.sellerUsd;
        uint256 treasuryReceived = usd.balanceOf(treasury) - s.treasuryUsd;
        // Conservacao: o que saiu do comprador == o que o vendedor e a tesouraria receberam,
        // e cada parcela bate exatamente com a cotacao (memoria de calculo) vista antes do aceite.
        if (buyerPaid != sellerReceived + treasuryReceived) ++valueMismatch;
        if (buyerPaid != s.q.buyerPays) ++valueMismatch;
        if (sellerReceived != s.q.sellerReceives) ++valueMismatch;
        if (treasuryReceived != s.q.treasuryAmount) ++valueMismatch;
        if (s.q.buyerPays != s.q.sellerReceives + s.q.treasuryAmount) ++valueMismatch;
    }

    function _checkFunds(Snapshot memory s, SecondaryMarket.Order memory order) private {
        FundToken own = funds[s.fundIdx];
        FundToken other = funds[1 - s.fundIdx];
        // As cotas andam no fundo da ordem, exatamente `qty`, do vendedor para o comprador.
        if (own.balanceOf(s.seller) + order.qty != s.ownSeller) ++crossFundViolations;
        if (own.balanceOf(s.buyer) != s.ownBuyer + order.qty) ++crossFundViolations;
        // Nada muda no outro fundo, e nenhum supply muda numa liquidacao.
        if (own.totalSupply() != s.ownSupply) ++isolationViolations;
        if (other.totalSupply() != s.otherSupply) ++isolationViolations;
        if (other.balanceOf(s.buyer) != s.otherBuyer) ++isolationViolations;
        if (other.balanceOf(s.seller) != s.otherSeller) ++isolationViolations;
    }

    function _checkNav(Snapshot memory s, SecondaryMarket.Order memory order, Vm.Log[] memory logs) private {
        uint256 band = market.bandBps();
        uint256 lower = s.navUsd6 * (BPS - band) / BPS;
        uint256 upper = s.navUsd6 * (BPS + band) / BPS;
        if (!s.navFresh || order.price < lower || order.price > upper) ++navMismatch;
        bool found;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(market) || logs[i].topics[0] != SecondaryMarket.Settled.selector) continue;
            found = true;
            if (address(uint160(uint256(logs[i].topics[2]))) != address(funds[s.fundIdx])) ++crossFundViolations;
            (,,,,,,, uint8 source, uint64 navTs) =
                abi.decode(logs[i].data, (address, address, uint256, uint256, uint256, uint256, uint256, uint8, uint64));
            if (source != s.navSource || navTs != s.navTs) ++navMismatch;
        }
        if (!found) ++navMismatch;
    }

    function _fundIdx(uint256 fundIdx) private view returns (uint256) {
        return bound(fundIdx, 0, funds.length - 1);
    }

    function _actor(uint256 actorIdx) private view returns (address) {
        return actors[bound(actorIdx, 0, actors.length - 1)];
    }

    function _eligible(FundToken fund, address from, address to, uint256 amount) private view returns (bool) {
        Failure[] memory failures = fund.preview(from, to, amount);
        return failures.length == 0 && !fund.paused();
    }

    function _recordTransfer(address to, bool eligible) private {
        _recipientHistory.push(to);
        _recipientWasEligible.push(eligible);
    }
}
