// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {INavSource} from "./INavSource.sol";
import {IAggregatorV3} from "./IAggregatorV3.sol";

interface IShareSupply {
    function totalSupply() external view returns (uint256);
}

/// @title FundNav
/// @notice Fund accounting: aggregate simulated positions plus an accounting cash balance, priced by
///         Chainlink X/USD feeds. NAV per share = (cash + marked positions) / totalSupply, or the
///         initial NAV while no share exists.
/// @dev Each subscription pays tUSD to this contract; `onSubscribe` then "buys" simulated exposure at
///      the target weights and keeps the remainder (including truncation dust) as accounting cash, so
///      `PL_new == PL_old + paid` exactly and the NAV per share is unchanged by a subscription.
///      A misbehaving feed never makes a view revert; it only makes the primary NAV not fresh. There
///      is never a partial sum: any missing, stale, future-dated or non-positive feed makes the NAV
///      unavailable. All positions are summed at the highest common scale and truncated to usd6 once.
///      Overflow bound: accepted answer <= 1e20 and scale spread <= 1e30, so each term is
///      qty * 1e50; quantities stay far below 1e24 raw units, so the sum of 5 terms fits in 2^256.
contract FundNav is INavSource {
    struct AssetInit {
        address feed;
        uint16 weightBps;
        uint8 assetDecimals;
        uint8 feedDecimals;
        uint64 maxAge; // seconds
    }

    struct AssetView {
        address feed;
        uint16 weightBps;
        uint256 qty;
        int256 price; // raw feed answer (0 when the call failed)
        uint256 updatedAt;
        uint256 valueUsd6; // this position alone, truncated (display only)
        bool fresh;
    }

    struct Asset {
        address feed;
        uint16 weightBps;
        uint8 assetDecimals;
        uint8 feedDecimals;
        uint64 maxAge;
        uint256 qty;
    }

    error InvalidAssets();
    error DuplicateFeed(address feed);
    error FeedNotFresh(address feed);
    error NotSubscription();
    error NotFactory();
    error AlreadyBound();
    error InvalidParams();

    uint256 public constant MAX_ASSETS = 5;
    uint256 public constant MAX_ANSWER = 1e20;
    uint256 public constant MAX_SCALE = 30;
    uint256 public constant MIN_WEIGHT_BPS = 100;
    uint256 public constant MIN_INITIAL_NAV_USD6 = 10_000;

    uint256 public immutable authorizedShares;
    uint256 public immutable initialNavUsd6;
    IERC20 public immutable usd;
    IShareSupply public immutable token;
    address public immutable factory;

    address public subscription;
    uint256 public cashUsd6; // accounting cash: PL not applied to simulated exposure

    Asset[] private _assets;
    uint256 private immutable _maxScale; // S
    uint256 private immutable _pow; // 10^S

    constructor(
        AssetInit[] memory assets_,
        uint256 initialNavUsd6_,
        uint256 authorizedShares_,
        IERC20 usd_,
        IShareSupply token_
    ) {
        uint256 n = assets_.length;
        if (n == 0 || n > MAX_ASSETS) revert InvalidAssets();
        if (initialNavUsd6_ < MIN_INITIAL_NAV_USD6 || authorizedShares_ == 0) revert InvalidParams();
        if (address(usd_) == address(0) || address(token_) == address(0)) revert InvalidParams();

        uint256 maxScale = 0;
        uint256 totalWeight = 0;
        for (uint256 i; i < n; i++) {
            AssetInit memory a = assets_[i];
            if (a.feed == address(0) || a.weightBps < MIN_WEIGHT_BPS) revert InvalidAssets();
            uint256 scale = uint256(a.assetDecimals) + uint256(a.feedDecimals);
            if (scale > MAX_SCALE) revert InvalidAssets();
            for (uint256 j; j < i; j++) {
                if (assets_[j].feed == a.feed) revert DuplicateFeed(a.feed);
            }
            totalWeight += a.weightBps;
            if (scale > maxScale) maxScale = scale;
            Asset memory asset = Asset({
                feed: a.feed,
                weightBps: a.weightBps,
                assetDecimals: a.assetDecimals,
                feedDecimals: a.feedDecimals,
                maxAge: a.maxAge,
                qty: 0
            });
            (,, bool usable, bool fresh) = _read(asset);
            if (!usable || !fresh) revert FeedNotFresh(a.feed);
            _assets.push(asset);
        }
        if (totalWeight > 10_000) revert InvalidAssets();

        _maxScale = maxScale;
        _pow = 10 ** maxScale;
        initialNavUsd6 = initialNavUsd6_;
        authorizedShares = authorizedShares_;
        usd = usd_;
        token = token_;
        factory = msg.sender;
    }

    /// @notice Binds the fund's `Subscription`, the only caller allowed to apply subscriptions.
    function setSubscription(address subscription_) external {
        if (msg.sender != factory) revert NotFactory();
        if (subscription != address(0)) revert AlreadyBound();
        if (subscription_ == address(0)) revert InvalidParams();
        subscription = subscription_;
    }

    /// @notice Applies a payment at the target weights: buys simulated exposure and keeps the rest as cash.
    /// @dev Must be called before the matching shares are issued. Reverts if any feed is not fresh.
    function onSubscribe(uint256 paidUsd6) external {
        if (msg.sender != subscription) revert NotSubscription();

        uint256 n = _assets.length;
        uint256[] memory answers = new uint256[](n);
        uint256 oldSum = 0;
        for (uint256 i; i < n; i++) {
            Asset memory a = _assets[i];
            (int256 answer,, bool usable, bool fresh) = _read(a);
            if (!usable || !fresh) revert FeedNotFresh(a.feed);
            // casting to 'uint256' is safe because usable implies answer > 0
            // forge-lint: disable-next-line(unsafe-typecast)
            answers[i] = uint256(answer);
            oldSum += _term(a, answers[i]);
        }
        uint256 oldPl = cashUsd6 + Math.mulDiv(oldSum, 1e6, _pow);

        uint256 newSum = 0;
        for (uint256 i; i < n; i++) {
            Asset storage a = _assets[i];
            uint256 target = Math.mulDiv(paidUsd6, a.weightBps, 10_000);
            uint256 scale = uint256(a.assetDecimals) + uint256(a.feedDecimals);
            a.qty += Math.mulDiv(target, 10 ** scale, answers[i] * 1e6);
            newSum += _term(a, answers[i]);
        }
        cashUsd6 = oldPl + paidUsd6 - Math.mulDiv(newSum, 1e6, _pow);
    }

    /// @notice NAV per share in usd6, the oldest feed `updatedAt`, and whether it can be used.
    /// @dev `usd6` and `ts` are informational only when `fresh == false`; check `fresh` first.
    function navPerShare() external view returns (uint256 usd6, uint64 ts, bool fresh) {
        return _nav();
    }

    /// @notice Same as `navPerShare`, plus `PRIMARY_CHAINLINK` when fresh and `NONE` otherwise.
    function navWithSource() external view returns (uint256 usd6, uint64 ts, bool fresh, Source source) {
        (usd6, ts, fresh) = _nav();
        source = fresh ? Source.PRIMARY_CHAINLINK : Source.NONE;
    }

    /// @notice Marked value of the simulated positions; `fresh == false` means the value is not usable.
    function positionsValueUsd6() external view returns (uint256 value, uint64 ts, bool fresh) {
        uint256 sum;
        (sum, ts, fresh) = _positions();
        value = fresh ? Math.mulDiv(sum, 1e6, _pow) : 0;
    }

    /// @notice Accounting cash plus marked positions; 0 when any feed is unusable.
    function plUsd6() external view returns (uint256) {
        (uint256 sum,, bool fresh) = _positions();
        return fresh ? cashUsd6 + Math.mulDiv(sum, 1e6, _pow) : 0;
    }

    /// @notice tUSD actually held by this contract (everything investors paid); never added to the PL.
    function physicalCashUsd6() external view returns (uint256) {
        return usd.balanceOf(address(this));
    }

    /// @notice On-chain calculation memory: per asset feed, weight, quantity, price, value and freshness.
    function assets() external view returns (AssetView[] memory views) {
        uint256 n = _assets.length;
        views = new AssetView[](n);
        for (uint256 i; i < n; i++) {
            Asset memory a = _assets[i];
            (int256 answer, uint256 updatedAt, bool usable, bool fresh_) = _read(a);
            views[i] = AssetView({
                feed: a.feed,
                weightBps: a.weightBps,
                qty: a.qty,
                price: answer,
                updatedAt: updatedAt,
                valueUsd6: usable ? Math.mulDiv(_term(a, uint256(answer)), 1e6, _pow) : 0,
                fresh: fresh_
            });
        }
    }

    function _nav() internal view returns (uint256 usd6, uint64 ts, bool fresh) {
        uint256 sum;
        (sum, ts, fresh) = _positions();
        if (!fresh) return (0, ts, false);

        uint256 supply = token.totalSupply();
        if (supply == 0) return (initialNavUsd6, ts, true);

        usd6 = (cashUsd6 + Math.mulDiv(sum, 1e6, _pow)) / supply;
        // A NAV that truncates to 0 is not a usable price.
        if (usd6 == 0) fresh = false;
    }

    /// @dev Sum of qty * answer at the common scale S, the oldest `updatedAt`, and whether every feed is fresh.
    function _positions() internal view returns (uint256 sum, uint64 ts, bool fresh) {
        uint256 n = _assets.length;
        ts = type(uint64).max;
        fresh = true;
        for (uint256 i; i < n; i++) {
            Asset memory a = _assets[i];
            (int256 answer, uint256 updatedAt, bool usable, bool fresh_) = _read(a);
            if (usable) {
                // casting to 'uint256' is safe because usable implies answer > 0
                // forge-lint: disable-next-line(unsafe-typecast)
                sum += _term(a, uint256(answer));
            }
            if (!fresh_) fresh = false;
            // casting to 'uint64' is safe because larger values are clamped first
            // forge-lint: disable-next-line(unsafe-typecast)
            uint64 t = updatedAt > type(uint64).max ? type(uint64).max : uint64(updatedAt);
            if (t < ts) ts = t;
        }
    }

    /// @dev qty * answer at the common scale S. Caller guarantees 0 < answer <= MAX_ANSWER.
    function _term(Asset memory a, uint256 answer) private view returns (uint256) {
        uint256 scale = uint256(a.assetDecimals) + uint256(a.feedDecimals);
        return a.qty * answer * 10 ** (_maxScale - scale);
    }

    /// @dev Reads latestRoundData with a raw staticcall so that a reverting feed, an EOA, a contract
    ///      without the function, short return data or out-of-range words never revert here.
    ///      Only the first 5 words of return data are copied.
    /// @return answer raw answer (0 if the call failed)
    /// @return updatedAt raw updatedAt (0 if the call failed)
    /// @return usable the answer can be priced (call ok, 0 < answer <= MAX_ANSWER)
    /// @return fresh usable and every freshness rule holds
    function _read(Asset memory a)
        private
        view
        returns (int256 answer, uint256 updatedAt, bool usable, bool fresh)
    {
        address feed = a.feed;
        bytes4 selector = IAggregatorV3.latestRoundData.selector;
        bool ok = false;
        uint256 roundId = 0;
        uint256 answeredInRound = 0;
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr, selector)
            ok := staticcall(gas(), feed, ptr, 4, ptr, 0xa0)
            if lt(returndatasize(), 0xa0) { ok := 0 }
            if ok {
                roundId := mload(ptr)
                answer := mload(add(ptr, 0x20))
                updatedAt := mload(add(ptr, 0x60))
                answeredInRound := mload(add(ptr, 0x80))
            }
        }
        if (!ok || roundId > type(uint80).max || answeredInRound > type(uint80).max) {
            return (0, 0, false, false);
        }
        // casting to 'uint256' is safe because answer > 0 is checked first
        // forge-lint: disable-next-line(unsafe-typecast)
        usable = answer > 0 && uint256(answer) <= MAX_ANSWER;
        fresh = usable && roundId != 0 && updatedAt != 0 && updatedAt <= block.timestamp && answeredInRound >= roundId
            && block.timestamp - updatedAt <= a.maxAge;
    }
}
