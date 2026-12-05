// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {Codes} from "../Codes.sol";
import {IComplianceModule} from "../ICompliance.sol";

interface IBalanceSource {
    function balanceOf(address) external view returns (uint256);
    function totalSupply() external view returns (uint256);
}

contract MaxBalanceModule is IComplianceModule, Ownable {
    IBalanceSource public immutable token;
    address public immutable compliance;
    uint256 public immutable authorizedShares;
    uint16 public maxBps = 1000;

    error OnlyCompliance();
    error MaxBpsTooHigh();

    event MaxBpsChanged(uint16 oldBps, uint16 newBps);

    constructor(address initialOwner, IBalanceSource token_, address compliance_, uint256 authorizedShares_)
        Ownable(initialOwner)
    {
        token = token_;
        compliance = compliance_;
        authorizedShares = authorizedShares_;
    }

    function setMaxBps(uint16 newBps) external onlyOwner {
        if (newBps > 10000) revert MaxBpsTooHigh();
        uint16 oldBps = maxBps;
        maxBps = newBps;
        emit MaxBpsChanged(oldBps, newBps);
    }

    function check(address from, address to, uint256 qty) external view returns (uint8 code, uint256 data) {
        // The limit is a share of the authorized capacity, not of the shares issued so far, so a new fund
        // can mint its first shares.
        uint256 limit = Math.mulDiv(authorizedShares, maxBps, 10000);
        uint256 recipientBalance = token.balanceOf(to);

        if (from == to) {
            return recipientBalance <= limit ? (Codes.OK, 0) : (Codes.CONCENTRATION_LIMIT, 0);
        }

        if (recipientBalance + qty > limit) {
            uint256 maxReceivable = limit > recipientBalance ? limit - recipientBalance : 0;
            return (Codes.CONCENTRATION_LIMIT, maxReceivable);
        }
        return (Codes.OK, 0);
    }

    function onMint(address, uint256) external onlyCompliance {}

    function onTransfer(address, address, uint256) external onlyCompliance {}

    modifier onlyCompliance() {
        if (msg.sender != compliance) revert OnlyCompliance();
        _;
    }
}
