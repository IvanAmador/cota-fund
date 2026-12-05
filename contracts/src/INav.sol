// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

interface INav {
    function navPerShare() external view returns (uint256 usd6, uint64 ts, bool fresh);
}
