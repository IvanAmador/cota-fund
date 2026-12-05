// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {INavSource} from "./INavSource.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title NavOracle
/// @notice Publishes signed, time-limited NAV reports using an EIP-712 domain.
contract NavOracle is INavSource, Ownable, EIP712 {
    bytes32 public constant NAV_REPORT_TYPEHASH =
        keccak256("NavReport(uint256 navUsd6,uint64 ts,uint64 validUntil,uint64 nonce)");
    /// @notice Largest accepted increase of the nonce in a single report.
    uint64 public constant MAX_NONCE_JUMP = 1_000_000;

    address public signer;
    uint64 public maxAge;
    uint64 public lastNonce;

    uint256 private _navUsd6;
    uint64 private _ts;
    uint64 private _validUntil;
    bool private _hasReport;

    error WrongSigner();
    error StaleNonce();
    error FutureTimestamp();
    error ReportExpired();
    error ValidityTooLong();
    error ZeroNav();
    error NonceJumpTooLarge();

    event NavUpdated(uint256 navUsd6, uint64 ts, uint64 validUntil, uint64 nonce);
    event SignerUpdated(address indexed signer);
    event MaxAgeUpdated(uint64 maxAge);

    constructor(address owner_, address signer_, uint64 maxAge_)
        Ownable(owner_)
        EIP712("HackGlinaNavOracle", "1")
    {
        signer = signer_;
        maxAge = maxAge_;
    }

    /// @notice Returns the EIP-712 digest for a NAV report.
    function digest(uint256 navUsd6, uint64 ts, uint64 validUntil, uint64 nonce)
        public
        view
        returns (bytes32)
    {
        bytes32 structHash = keccak256(abi.encode(NAV_REPORT_TYPEHASH, navUsd6, ts, validUntil, nonce));
        return _hashTypedDataV4(structHash);
    }

    /// @notice Accept a report signed by the configured oracle signer.
    function submit(uint256 navUsd6, uint64 ts, uint64 validUntil, uint64 nonce, bytes calldata sig) external {
        if (ECDSA.recover(digest(navUsd6, ts, validUntil, nonce), sig) != signer) revert WrongSigner();
        if (nonce <= lastNonce) revert StaleNonce();
        // A bounded step keeps a bogus huge nonce (e.g. type(uint64).max) from bricking the oracle.
        if (uint256(nonce) > uint256(lastNonce) + MAX_NONCE_JUMP) revert NonceJumpTooLarge();
        if (ts > block.timestamp) revert FutureTimestamp();
        if (validUntil < block.timestamp) revert ReportExpired();
        if (uint256(validUntil) > uint256(ts) + uint256(maxAge)) revert ValidityTooLong();
        if (navUsd6 == 0) revert ZeroNav();

        _navUsd6 = navUsd6;
        _ts = ts;
        _validUntil = validUntil;
        _hasReport = true;
        lastNonce = nonce;
        emit NavUpdated(navUsd6, ts, validUntil, nonce);
    }

    function navPerShare() external view returns (uint256 usd6, uint64 ts, bool fresh) {
        return (_navUsd6, _ts, _hasReport && block.timestamp <= _validUntil);
    }

    function navWithSource() external view returns (uint256 usd6, uint64 ts, bool fresh, Source source) {
        fresh = _hasReport && block.timestamp <= _validUntil;
        return (_navUsd6, _ts, fresh, fresh ? Source.FALLBACK_SIGNED : Source.NONE);
    }

    function setSigner(address signer_) external onlyOwner {
        signer = signer_;
        emit SignerUpdated(signer_);
    }

    function setMaxAge(uint64 maxAge_) external onlyOwner {
        maxAge = maxAge_;
        emit MaxAgeUpdated(maxAge_);
    }
}