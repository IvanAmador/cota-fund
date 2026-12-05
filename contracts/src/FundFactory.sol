// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IdentityRegistry} from "./IdentityRegistry.sol";
import {ModularCompliance} from "./ModularCompliance.sol";
import {FundToken} from "./FundToken.sol";
import {LockupModule} from "./modules/LockupModule.sol";
import {FundCoreFactory} from "./FundCoreFactory.sol";
import {IAggregatorV3} from "./IAggregatorV3.sol";
import {INavSource} from "./INavSource.sol";
import {FundNav} from "./FundNav.sol";
import {FundPricingFactory} from "./FundPricingFactory.sol";
import {SecondaryMarket} from "./SecondaryMarket.sol";

/// @title FundFactory
/// @notice Creates a fully wired fund in one transaction and registers it in the shared market.
/// @dev The rule core (compliance, token, modules) is deployed by `core`, a `FundCoreFactory` this
/// contract creates in its constructor; a single contract would exceed the EIP-170 size limit.
contract FundFactory is Ownable {
    struct BasketItem {
        address feed;
        uint16 weightBps;
        uint8 assetDecimals;
    }

    struct CreateParams {
        string name;
        string symbol;
        BasketItem[] basket;
        uint64 lockupSeconds;
        uint16 maxBps;
        uint8[] jurisdictions;
        address fallbackSigner;
        uint64 fallbackMaxAge;
        uint256 authorizedShares;
        uint256 initialNavUsd6;
    }

    struct FundContracts {
        address token;
        address compliance;
        address jurisdiction;
        address lockup;
        address maxBalance;
        address fundNav;
        address fallbackOracle;
        address router;
        address attestation;
        address subscription;
    }

    struct FeedConfig {
        bool allowed;
        uint8 decimals;
        uint64 maxAge;
    }

    uint256 public constant MAX_BASKET = 5;
    uint64 public constant MAX_LOCKUP = 365 days;
    uint16 public constant MIN_MAX_BPS = 100;
    uint16 public constant MAX_MAX_BPS = 10_000;
    uint16 public constant MIN_WEIGHT_BPS = 100;
    uint16 public constant MAX_TOTAL_WEIGHT_BPS = 10_000;
    uint256 public constant MIN_INITIAL_NAV_USD6 = 10_000;

    IdentityRegistry public immutable registry;
    SecondaryMarket public immutable market;
    IERC20 public immutable usd;
    address public immutable treasury;
    FundCoreFactory public immutable core;
    /// @notice Pricing/issuance helper, deployed separately (size limits) and bound once by the owner.
    FundPricingFactory public pricing;

    mapping(address feed => FeedConfig config) private _feeds;
    FundContracts[] private _funds;

    error FeedNotAllowed(address feed);
    error InvalidBasket();
    error InvalidParams();
    error ZeroAddress();
    error PricingNotSet();
    error PricingAlreadySet();

    event FeedSet(address indexed feed, uint8 decimals, uint64 maxAge);
    event FeedRemoved(address indexed feed);
    event FundCreated(uint256 indexed index, address indexed token, string name);

    constructor(address owner_, IdentityRegistry registry_, SecondaryMarket market_, IERC20 usd_, address treasury_)
        Ownable(owner_)
    {
        if (
            address(registry_) == address(0) || address(market_) == address(0) || address(usd_) == address(0)
                || treasury_ == address(0)
        ) revert ZeroAddress();
        registry = registry_;
        market = market_;
        usd = usd_;
        treasury = treasury_;
        core = new FundCoreFactory(registry_);
    }

    /// @notice Binds the pricing helper, which must have been deployed with this factory as its owner.
    function setPricingFactory(FundPricingFactory pricing_) external onlyOwner {
        if (address(pricing) != address(0)) revert PricingAlreadySet();
        if (address(pricing_) == address(0) || pricing_.factory() != address(this)) revert InvalidParams();
        pricing = pricing_;
    }

    /// @notice Allowlists a Chainlink X/USD feed (proxy address), copying its decimals now.
    function setFeed(address feed, uint64 maxAge) external onlyOwner {
        if (maxAge == 0) revert InvalidParams();
        uint8 decimals = IAggregatorV3(feed).decimals();
        _feeds[feed] = FeedConfig(true, decimals, maxAge);
        emit FeedSet(feed, decimals, maxAge);
    }

    /// @notice Removes a feed from the allowlist. Funds already created keep their copied config.
    function removeFeed(address feed) external onlyOwner {
        delete _feeds[feed];
        emit FeedRemoved(feed);
    }

    function feedInfo(address feed) external view returns (bool allowed, uint8 decimals, uint64 maxAge) {
        FeedConfig memory c = _feeds[feed];
        return (c.allowed, c.decimals, c.maxAge);
    }

    function fundCount() external view returns (uint256) {
        return _funds.length;
    }

    function fundAt(uint256 index) external view returns (FundContracts memory) {
        return _funds[index];
    }

    /// @notice Deploys and wires every contract of a fund, registers it in the market and hands
    /// ownership to the caller. The factory owns nothing afterwards.
    function createFund(CreateParams calldata p) external onlyOwner returns (FundContracts memory f) {
        if (p.lockupSeconds > MAX_LOCKUP) revert InvalidParams();
        if (p.maxBps < MIN_MAX_BPS || p.maxBps > MAX_MAX_BPS) revert InvalidParams();
        if (p.jurisdictions.length == 0) revert InvalidParams();
        if (address(pricing) == address(0)) revert PricingNotSet();
        if (p.authorizedShares == 0 || p.initialNavUsd6 < MIN_INITIAL_NAV_USD6) revert InvalidParams();
        FundNav.AssetInit[] memory assets = _assets(p.basket);

        _deployCore(f, p);

        FundPricingFactory.Pricing memory pr = pricing.deployPricing(
            assets,
            p.initialNavUsd6,
            p.authorizedShares,
            usd,
            FundToken(f.token),
            msg.sender,
            p.fallbackSigner,
            p.fallbackMaxAge
        );
        f.fundNav = pr.fundNav;
        f.fallbackOracle = pr.fallbackOracle;
        f.router = pr.router;
        f.attestation = pr.attestation;
        f.subscription = pr.subscription;

        FundToken(f.token).setIssuer(f.subscription);
        FundToken(f.token).lockIssuer();
        market.registerFund(FundToken(f.token), INavSource(f.router), LockupModule(f.lockup));
        _handOver(f);

        _funds.push(f);
        emit FundCreated(_funds.length - 1, f.token, p.name);
    }

    function _assets(BasketItem[] calldata basket) private view returns (FundNav.AssetInit[] memory as_) {
        uint256 n = basket.length;
        if (n == 0 || n > MAX_BASKET) revert InvalidBasket();
        as_ = new FundNav.AssetInit[](n);
        uint256 totalWeight;
        for (uint256 i; i < n; ++i) {
            BasketItem calldata item = basket[i];
            FeedConfig memory c = _feeds[item.feed];
            if (!c.allowed) revert FeedNotAllowed(item.feed);
            if (item.weightBps < MIN_WEIGHT_BPS) revert InvalidBasket();
            totalWeight += item.weightBps;
            for (uint256 j; j < i; ++j) {
                if (basket[j].feed == item.feed) revert InvalidBasket();
            }
            as_[i] = FundNav.AssetInit({
                feed: item.feed,
                weightBps: item.weightBps,
                assetDecimals: item.assetDecimals,
                feedDecimals: c.decimals,
                maxAge: c.maxAge
            });
        }
        if (totalWeight > MAX_TOTAL_WEIGHT_BPS) revert InvalidBasket();
    }

    function _deployCore(FundContracts memory f, CreateParams calldata p) private {
        FundCoreFactory.Core memory c =
            core.deployCore(p.name, p.symbol, p.lockupSeconds, p.maxBps, p.jurisdictions, p.authorizedShares);
        if (ModularCompliance(c.compliance).registry() != registry) revert InvalidParams();
        f.token = c.token;
        f.compliance = c.compliance;
        f.jurisdiction = c.jurisdiction;
        f.lockup = c.lockup;
        f.maxBalance = c.maxBalance;
    }

    function _handOver(FundContracts memory f) private {
        Ownable(f.token).transferOwnership(msg.sender);
        Ownable(f.compliance).transferOwnership(msg.sender);
        Ownable(f.jurisdiction).transferOwnership(msg.sender);
        Ownable(f.lockup).transferOwnership(msg.sender);
        Ownable(f.maxBalance).transferOwnership(msg.sender);
    }
}
