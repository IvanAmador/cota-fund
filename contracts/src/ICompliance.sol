// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

struct Failure {
    uint8 code;
    uint256 data;
}

interface IComplianceModule {
    function check(address from, address to, uint256 qty) external view returns (uint8 code, uint256 data);
    function onMint(address to, uint256 qty) external;
    function onTransfer(address from, address to, uint256 qty) external;
}

