// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Codes, TransferRestricted} from "./Codes.sol";
import {Failure} from "./ICompliance.sol";
import {ModularCompliance} from "./ModularCompliance.sol";

contract FundToken is ERC20, Ownable {
    ModularCompliance public immutable compliance;
    uint256 public immutable authorizedShares;
    address public issuer;
    bool public issuerLocked;
    bool public paused;
    bool private _forcedTransfer;

    event TransferBlocked(address indexed from, address indexed to, uint256 qty, uint8 code, uint256 data);
    event ForcedTransfer(address indexed from, address indexed to, uint256 qty);
    event IssuerUpdated(address indexed issuer);
    event Paused(address by);
    event Unpaused(address by);

    error NotIssuer();
    error CapExceeded();
    error IssuerLocked();

    constructor(
        address initialOwner,
        ModularCompliance compliance_,
        string memory name_,
        string memory symbol_,
        uint256 authorizedShares_
    ) ERC20(name_, symbol_) Ownable(initialOwner) {
        compliance = compliance_;
        authorizedShares = authorizedShares_;
    }

    function decimals() public pure override returns (uint8) {
        return 0;
    }

    function setIssuer(address issuer_) external onlyOwner {
        if (issuerLocked) revert IssuerLocked();
        issuer = issuer_;
        emit IssuerUpdated(issuer_);
    }

    /// @notice Freezes the issuer for good. The factory calls it before handing the fund over, so the new
    /// owner cannot reassign the mint power and issue shares without payment.
    function lockIssuer() external onlyOwner {
        issuerLocked = true;
    }

    /// @notice Only the issuer (the fund's `Subscription`) mints: issuance without payment would dilute
    /// the NAV. The authorized share count is a hard ceiling on the total supply.
    function issue(address to, uint256 qty) external {
        if (msg.sender != issuer) revert NotIssuer();
        if (totalSupply() + qty > authorizedShares) revert CapExceeded();
        _mint(to, qty);
    }

    function tryTransfer(address to, uint256 qty) external returns (bool) {
        Failure memory failure = _failure(msg.sender, to, qty);
        if (failure.code != Codes.OK) {
            emit TransferBlocked(msg.sender, to, qty, failure.code, failure.data);
            return false;
        }
        _transfer(msg.sender, to, qty);
        return true;
    }

    function preview(address from, address to, uint256 qty) external view returns (Failure[] memory failures) {
        failures = compliance.checkAll(from, to, qty);
        if (!paused) return failures;

        Failure[] memory withPause = new Failure[](failures.length + 1);
        withPause[0] = Failure(Codes.PAUSED, 0);
        for (uint256 i; i < failures.length; ++i) withPause[i + 1] = failures[i];
        return withPause;
    }

    function pause() external onlyOwner {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function forcedTransfer(address from, address to, uint256 qty) external onlyOwner {
        if (paused) revert TransferRestricted(Codes.PAUSED, 0);
        if (!compliance.registry().isApproved(to)) {
            revert TransferRestricted(Codes.RECIPIENT_NOT_APPROVED, 0);
        }
        if (compliance.registry().isFrozen(to)) revert TransferRestricted(Codes.FROZEN, 0);
        _forcedTransfer = true;
        _transfer(from, to, qty);
        _forcedTransfer = false;
        emit ForcedTransfer(from, to, qty);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (paused) revert TransferRestricted(Codes.PAUSED, 0);
        if (!_forcedTransfer) {
            Failure memory failure = compliance.firstFailure(from, to, value);
            if (failure.code != Codes.OK) revert TransferRestricted(failure.code, failure.data);
        }

        super._update(from, to, value);
        if (from == address(0)) compliance.minted(to, value);
        else compliance.moved(from, to, value);
    }

    function _failure(address from, address to, uint256 qty) private view returns (Failure memory failure) {
        if (paused) return Failure(Codes.PAUSED, 0);
        return compliance.firstFailure(from, to, qty);
    }
}
