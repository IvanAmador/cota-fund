// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FundNav, IShareSupply} from "../../src/FundNav.sol";
import {IAggregatorV3} from "../../src/IAggregatorV3.sol";
import {MockUSD} from "../../src/MockUSD.sol";
import {MockSupply} from "../FundNav.t.sol";

interface IAggregatorProxy {
    function aggregator() external view returns (address);
}

/// @notice Integration only, against real Chainlink feeds on Base Sepolia.
///         Runs with `forge test --profile fork`; excluded from the default suite.
/// @dev The plan lists the public proxies, which contracts can read. The underlying aggregators
///      are kept here for reference only: they answer `decimals()`, but `latestRoundData()` reverts
///      with "No access" unless msg.sender == tx.origin, so a contract cannot read them. Each
///      proxy's `aggregator()` is checked against its reference aggregator.
contract FundNavForkTest is Test {
    // Underlying aggregators (reference only; not readable by contracts).
    address internal constant ETH_USD_AGG = 0xa24A68DD788e1D7eb4CA517765CFb2b7e217e7a3;
    address internal constant BTC_USD_AGG = 0x961AD289351459A45fC90884eF3AB0278ea95DDE;
    address internal constant LINK_USD_AGG = 0xAc6DB6d5538Cd07f58afee9dA736ce192119017B;
    address internal constant WSTETH_USD_AGG = 0x2b6730496635540e8E5cec17980A5a22dDE6167d;
    address internal constant CBETH_USD_AGG = 0xCd701e3450AD9706F09b9d82166bE852132Ca059;

    // Public proxies readable by contracts (plan Global Constraints).
    address internal constant ETH_USD = 0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1;
    address internal constant BTC_USD = 0x0FB99723Aee6f420beAD13e6bBB79b7E6F034298;
    address internal constant LINK_USD = 0xb113F5A928BCfF189C998ab20d753a47F9dE5A61;
    address internal constant WSTETH_USD = 0xcdb419E41134A9D88D5673067B33B64D7e21Fb6c;
    address internal constant CBETH_USD = 0x3c65e28D357a37589e1C7C86044a9f44dDC17134;

    uint64 internal constant MAX_AGE_20M = 1800; // heartbeat 1200 s
    uint64 internal constant MAX_AGE_24H = 93600; // heartbeat 86400 s

    function setUp() public {
        vm.createSelectFork(vm.envOr("BASE_SEPOLIA_RPC_URL", string("https://sepolia.base.org")));
    }

    function test_FeedsHave8Decimals() public view {
        address[5] memory aggs = [ETH_USD_AGG, BTC_USD_AGG, LINK_USD_AGG, WSTETH_USD_AGG, CBETH_USD_AGG];
        for (uint256 i; i < aggs.length; i++) {
            assertEq(IAggregatorV3(aggs[i]).decimals(), 8);
        }
        address[5] memory proxies = [ETH_USD, BTC_USD, LINK_USD, WSTETH_USD, CBETH_USD];
        for (uint256 i; i < proxies.length; i++) {
            assertEq(IAggregatorV3(proxies[i]).decimals(), 8);
        }
    }

    function test_ProxiesPointToReferenceAggregators() public view {
        assertEq(IAggregatorProxy(ETH_USD).aggregator(), ETH_USD_AGG);
        assertEq(IAggregatorProxy(BTC_USD).aggregator(), BTC_USD_AGG);
        assertEq(IAggregatorProxy(LINK_USD).aggregator(), LINK_USD_AGG);
        assertEq(IAggregatorProxy(WSTETH_USD).aggregator(), WSTETH_USD_AGG);
        assertEq(IAggregatorProxy(CBETH_USD).aggregator(), CBETH_USD_AGG);
    }

    function test_RealFundNavBlueChip() public {
        // ETH 50%, BTC 30%, LINK 20%.
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](3);
        as_[0] = _init(ETH_USD, 5000, 18, MAX_AGE_20M);
        as_[1] = _init(BTC_USD, 3000, 8, MAX_AGE_20M);
        as_[2] = _init(LINK_USD, 2000, 18, MAX_AGE_20M);
        _checkFund(as_);
    }

    function test_RealFundNavEthLsts() public {
        // ETH 40%, wstETH 30%, cbETH 30% (the last two on a 24 h heartbeat).
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](3);
        as_[0] = _init(ETH_USD, 4000, 18, MAX_AGE_20M);
        as_[1] = _init(WSTETH_USD, 3000, 18, MAX_AGE_24H);
        as_[2] = _init(CBETH_USD, 3000, 18, MAX_AGE_24H);
        _checkFund(as_);
    }

    function _checkFund(FundNav.AssetInit[] memory as_) internal {
        MockSupply supply = new MockSupply();
        MockUSD usd = new MockUSD();
        FundNav nav = new FundNav(as_, 20e6, 1000, IERC20(address(usd)), IShareSupply(address(supply)));
        nav.setSubscription(address(this));

        // Supply 0: the launch price.
        (uint256 usd6,, bool fresh) = nav.navPerShare();
        assertEq(usd6, 20e6);
        assertTrue(fresh);

        // Buy 1000 shares at 20 USD, then the positions mark to the real prices.
        nav.onSubscribe(20_000e6);
        supply.set(1000);
        (uint256 navUsd6, uint64 ts, bool freshNav) = nav.navPerShare();
        emit log_named_uint("navPerShare usd6", navUsd6);
        emit log_named_uint("oldest updatedAt", ts);
        assertTrue(freshNav);
        assertEq(navUsd6, 20e6);
        assertEq(nav.plUsd6(), 20_000e6);

        FundNav.AssetView[] memory v = nav.assets();
        for (uint256 i; i < v.length; i++) {
            emit log_named_address("feed", v[i].feed);
            emit log_named_int("price", v[i].price);
            emit log_named_uint("valueUsd6", v[i].valueUsd6);
            assertGt(v[i].price, 0);
        }
    }

    /// Real-world "never reverts": the access-controlled aggregator reverts for contracts, so the
    /// fund cannot be created on it (the feed is not fresh from a contract's point of view).
    function test_AggregatorDeniesContractReads() public {
        FundNav.AssetInit[] memory as_ = new FundNav.AssetInit[](1);
        as_[0] = _init(ETH_USD_AGG, 10_000, 18, MAX_AGE_20M);
        MockSupply supply = new MockSupply();
        MockUSD usd = new MockUSD();
        vm.expectRevert(abi.encodeWithSelector(FundNav.FeedNotFresh.selector, ETH_USD_AGG));
        new FundNav(as_, 20e6, 1000, IERC20(address(usd)), IShareSupply(address(supply)));
    }

    function _init(address feed, uint16 weightBps, uint8 assetDec, uint64 maxAge)
        internal
        view
        returns (FundNav.AssetInit memory)
    {
        return FundNav.AssetInit({
            feed: feed,
            weightBps: weightBps,
            assetDecimals: assetDec,
            feedDecimals: IAggregatorV3(feed).decimals(),
            maxAge: maxAge
        });
    }
}
