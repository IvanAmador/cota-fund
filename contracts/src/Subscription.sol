// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {FundToken} from "./FundToken.sol";
import {INavSource} from "./INavSource.sol";
import {FundNav} from "./FundNav.sol";
import {Attestation} from "./Attestation.sol";
import {Codes, TransferRestricted} from "./Codes.sol";
import {Failure} from "./ICompliance.sol";

/// @title Subscription
/// @notice Capacity- and collateral-capped primary issuance for one fund: the buyer pays `qty * navUsd6`
/// in `usd` to the fund's `FundNav`, which applies it at the target weights, and receives `qty` newly
/// issued shares, in a single atomic call.
/// @dev Configure this contract as the fund's `issuer` (the only address that can mint). The cap is
/// checked per emission at the NAV of the moment: `(totalSupply + qty) * navUsd6 <= attestation.maxValueUsd6`.
/// It is NOT continuous collateral; if the NAV rises later, the total value may exceed the attestation,
/// which is only a declaration of trust in the issuer. The fund owner can no longer mint directly.
contract Subscription is ReentrancyGuard {
    using SafeERC20 for IERC20;

    FundToken public immutable fund;
    INavSource public immutable nav;
    FundNav public immutable fundNav;
    Attestation public immutable attestation;
    IERC20 public immutable usd;

    error ZeroQuantity();
    error ZeroAddress();
    /// @notice The computed payment exceeds the buyer's `maxPaymentUsd6`.
    error PriceAboveLimit(uint256 payment, uint256 max);
    /// @notice `block.timestamp` is past the buyer's `deadline`.
    error DeadlineExpired();

    event Subscribed(
        address indexed buyer,
        uint256 qty,
        uint256 navUsd6,
        uint8 source,
        uint64 navTs,
        uint256 paid,
        uint256 supplyAfter,
        uint256 attestedMax
    );

    constructor(FundToken fund_, INavSource nav_, FundNav fundNav_, Attestation attestation_, IERC20 usd_) {
        if (
            address(fund_) == address(0) || address(nav_) == address(0) || address(fundNav_) == address(0)
                || address(attestation_) == address(0) || address(usd_) == address(0)
        ) revert ZeroAddress();
        fund = fund_;
        nav = nav_;
        fundNav = fundNav_;
        attestation = attestation_;
        usd = usd_;
    }

    /// @notice Buys `qty` new shares at the current primary NAV. Any failure reverts payment and issuance.
    /// @dev Check order: zero qty; NAV not fresh; source not PRIMARY_CHAINLINK; NAV of zero (ORACLE_STALE);
    /// attestation invalid; authorized capacity; collateral cap; compliance preview for the mint.
    function subscribe(uint256 qty) external nonReentrant {
        _subscribe(qty, type(uint256).max);
    }

    /// @notice Same as `subscribe`, with price protection: reverts `DeadlineExpired` if
    /// `block.timestamp > deadline` and `PriceAboveLimit` if `qty * navUsd6 > maxPaymentUsd6`.
    function subscribeWithLimit(uint256 qty, uint256 maxPaymentUsd6, uint64 deadline) external nonReentrant {
        if (block.timestamp > deadline) revert DeadlineExpired();
        _subscribe(qty, maxPaymentUsd6);
    }

    function _subscribe(uint256 qty, uint256 maxPaymentUsd6) internal {
        if (qty == 0) revert ZeroQuantity();

        (uint256 navUsd6, uint64 navTs, bool fresh, INavSource.Source source) = nav.navWithSource();
        if (!fresh) revert TransferRestricted(Codes.ORACLE_STALE, 0);
        if (source != INavSource.Source.PRIMARY_CHAINLINK) revert TransferRestricted(Codes.ORACLE_FALLBACK, 0);
        // A zero price is not a usable price: it would make issuance free and bypass the cap.
        if (navUsd6 == 0) revert TransferRestricted(Codes.ORACLE_STALE, 0);
        if (!attestation.valid()) revert TransferRestricted(Codes.ATTESTATION_EXPIRED, 0);

        uint256 supply = fund.totalSupply();
        uint256 capacity = fund.authorizedShares();
        if (supply + qty > capacity) revert TransferRestricted(Codes.CAPACITY_EXCEEDED, capacity - supply);

        uint256 paid = qty * navUsd6;
        if (paid > maxPaymentUsd6) revert PriceAboveLimit(paid, maxPaymentUsd6);
        uint256 headroom = attestation.headroom(supply * navUsd6);
        if (headroom < paid) revert TransferRestricted(Codes.OVER_COLLATERAL, headroom / navUsd6);

        Failure[] memory failures = fund.preview(address(0), msg.sender, qty);
        if (failures.length != 0) revert TransferRestricted(failures[0].code, failures[0].data);

        // The NAV above was read before any state change; the fund applies the payment before the shares
        // exist, so the NAV per share is the same after the subscription.
        usd.safeTransferFrom(msg.sender, address(fundNav), paid);
        fundNav.onSubscribe(paid);
        fund.issue(msg.sender, qty);

        emit Subscribed(
            msg.sender, qty, navUsd6, uint8(source), navTs, paid, fund.totalSupply(), attestation.maxValueUsd6()
        );
    }
}
