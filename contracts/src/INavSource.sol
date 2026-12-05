// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {INav} from "./INav.sol";

interface INavSource is INav {
    enum Source { NONE, PRIMARY_CHAINLINK, FALLBACK_SIGNED }

    function navWithSource() external view returns (uint256 usd6, uint64 ts, bool fresh, Source source);
}
