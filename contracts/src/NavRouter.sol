// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {INavSource} from "./INavSource.sol";

/// @notice Prefers the primary (Chainlink) NAV, falls back to the signed oracle,
/// and otherwise reports the primary's values as not fresh. Never reverts on stale children.
contract NavRouter is INavSource {
    INavSource public immutable primary;
    INavSource public immutable fallbackSource;

    constructor(INavSource primary_, INavSource fallback_) {
        primary = primary_;
        fallbackSource = fallback_;
    }

    /// @notice NAV per share of the selected source.
    /// @dev When `fresh == false`, `usd6` and `ts` are the primary's values and are informational only
    ///      (they may be partial or zero). Consumers must check `fresh` before using them.
    function navPerShare() external view returns (uint256 usd6, uint64 ts, bool fresh) {
        (usd6, ts, fresh,) = _select();
    }

    /// @notice Same as `navPerShare`, plus the source used (`NONE` when nothing is fresh).
    /// @dev `usd6` and `ts` are informational only when `fresh == false`; check `fresh` first.
    function navWithSource() external view returns (uint256 usd6, uint64 ts, bool fresh, Source source) {
        return _select();
    }

    /// @dev Both public views share this single read. A child that reverts, has no code, or returns
    ///      malformed data counts as unavailable (not fresh, zero values). If both children are not
    ///      fresh, the primary's values are returned (zeros if it was unavailable) with NONE.
    function _select() private view returns (uint256 usd6, uint64 ts, bool fresh, Source source) {
        (usd6, ts, fresh) = _read(primary);
        if (fresh) return (usd6, ts, true, Source.PRIMARY_CHAINLINK);

        (uint256 fUsd6, uint64 fTs, bool fFresh) = _read(fallbackSource);
        if (fFresh) return (fUsd6, fTs, true, Source.FALLBACK_SIGNED);

        return (usd6, ts, false, Source.NONE);
    }

    /// @dev Raw staticcall so reverts, EOAs, short data and out-of-range words never revert here.
    function _read(INavSource child) private view returns (uint256 usd6, uint64 ts, bool fresh) {
        address target = address(child);
        bytes4 selector = INavSource.navWithSource.selector;
        bool ok;
        uint256 rawTs;
        uint256 rawFresh;
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr, selector)
            ok := staticcall(gas(), target, ptr, 4, ptr, 0x80)
            if lt(returndatasize(), 0x80) { ok := 0 }
            if ok {
                usd6 := mload(ptr)
                rawTs := mload(add(ptr, 0x20))
                rawFresh := mload(add(ptr, 0x40))
            }
        }
        if (!ok || rawTs > type(uint64).max || rawFresh > 1) return (0, 0, false);
        // casting to 'uint64' is safe because rawTs <= type(uint64).max was checked
        // forge-lint: disable-next-line(unsafe-typecast)
        return (usd6, uint64(rawTs), rawFresh == 1);
    }
}
