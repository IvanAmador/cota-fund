// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Attestation
/// @notice A fictional declaration of trust in an issuer; it is not proof of reserves.
contract Attestation is Ownable {
    uint256 public maxValueUsd6;
    uint64 public validUntil;
    string public issuerLabel;
    uint64 public attestedAt;

    bool private _hasAttestation;

    error ExpiryNotFuture();

    event Attested(uint256 maxValueUsd6, uint64 validUntil, string issuerLabel, uint64 attestedAt);

    constructor(address owner_) Ownable(owner_) {}

    /// @notice Records a fictional trust declaration for the configured issuer.
    function attest(uint256 maxValueUsd6_, uint64 validUntil_, string calldata issuerLabel_) external onlyOwner {
        if (validUntil_ <= block.timestamp) revert ExpiryNotFuture();

        maxValueUsd6 = maxValueUsd6_;
        validUntil = validUntil_;
        issuerLabel = issuerLabel_;
        attestedAt = uint64(block.timestamp);
        _hasAttestation = true;

        emit Attested(maxValueUsd6_, validUntil_, issuerLabel_, attestedAt);
    }

    function valid() public view returns (bool) {
        return _hasAttestation && block.timestamp <= validUntil;
    }

    function headroom(uint256 currentValueUsd6) external view returns (uint256) {
        if (!valid() || currentValueUsd6 >= maxValueUsd6) return 0;
        return maxValueUsd6 - currentValueUsd6;
    }
}