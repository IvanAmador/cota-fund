// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IAggregatorV3} from "../../src/IAggregatorV3.sol";

contract MockAggregator is IAggregatorV3 {
    uint8 private _decimals;
    uint80 private _roundId;
    int256 private _answer;
    uint256 private _updatedAt;
    bool private _revert;
    bool private _incomplete;

    constructor(uint8 decimals_) {
        _decimals = decimals_;
    }

    function setRound(int256 answer, uint256 updatedAt) external {
        _roundId++;
        _answer = answer;
        _updatedAt = updatedAt;
    }

    function setRevert(bool revert_) external {
        _revert = revert_;
    }

    /// @dev When set, answeredInRound < roundId.
    function setIncomplete(bool incomplete_) external {
        _incomplete = incomplete_;
    }

    function setDecimals(uint8 decimals_) external {
        _decimals = decimals_;
    }

    function decimals() external view returns (uint8) {
        return _decimals;
    }

    function latestRoundData()
        external
        view
        returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)
    {
        require(!_revert, "MockAggregator: revert");
        roundId = _roundId;
        answeredInRound = _incomplete && roundId > 0 ? roundId - 1 : roundId;
        return (roundId, _answer, _updatedAt, _updatedAt, answeredInRound);
    }
}
