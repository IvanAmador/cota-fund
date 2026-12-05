// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FundToken} from "./FundToken.sol";
import {FundNav, IShareSupply} from "./FundNav.sol";
import {INavSource} from "./INavSource.sol";
import {NavOracle} from "./NavOracle.sol";
import {NavRouter} from "./NavRouter.sol";
import {Attestation} from "./Attestation.sol";
import {Subscription} from "./Subscription.sol";

/// @title FundPricingFactory
/// @notice Pricing and issuance side of a fund (`FundNav`, fallback oracle, router, attestation and
///         `Subscription`), deployed and wired for `FundFactory` only.
/// @dev Split out of `FundFactory` to keep each contract under the EIP-170/EIP-3860 size limits. It is
///      deployed separately and bound to its `FundFactory` at construction.
contract FundPricingFactory {
    struct Pricing {
        address fundNav;
        address fallbackOracle;
        address router;
        address attestation;
        address subscription;
    }

    address public immutable factory;

    error NotFactory();
    error ZeroAddress();

    constructor(address factory_) {
        if (factory_ == address(0)) revert ZeroAddress();
        factory = factory_;
    }

    /// @param owner owner of the fallback oracle and the attestation (the fund creator)
    function deployPricing(
        FundNav.AssetInit[] calldata assets,
        uint256 initialNavUsd6,
        uint256 authorizedShares,
        IERC20 usd,
        FundToken token,
        address owner,
        address fallbackSigner,
        uint64 fallbackMaxAge
    ) external returns (Pricing memory p) {
        if (msg.sender != factory) revert NotFactory();

        FundNav fundNav = new FundNav(assets, initialNavUsd6, authorizedShares, usd, IShareSupply(address(token)));
        NavOracle oracle = new NavOracle(owner, fallbackSigner, fallbackMaxAge);
        NavRouter router = new NavRouter(INavSource(address(fundNav)), INavSource(address(oracle)));
        Attestation attestation = new Attestation(owner);
        Subscription subscription = new Subscription(token, INavSource(address(router)), fundNav, attestation, usd);
        fundNav.setSubscription(address(subscription));

        p = Pricing({
            fundNav: address(fundNav),
            fallbackOracle: address(oracle),
            router: address(router),
            attestation: address(attestation),
            subscription: address(subscription)
        });
    }
}
