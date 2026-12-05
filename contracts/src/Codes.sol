// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice Codigos das regras de transferencia, na ordem de avaliacao (1 a 6).
library Codes {
    uint8 internal constant OK = 0;
    uint8 internal constant SENDER_NOT_APPROVED = 1;
    uint8 internal constant RECIPIENT_NOT_APPROVED = 2;
    uint8 internal constant JURISDICTION_NOT_ALLOWED = 3;
    uint8 internal constant GRACE_PERIOD = 4;
    uint8 internal constant CONCENTRATION_LIMIT = 5;
    uint8 internal constant FROZEN = 6;
    uint8 internal constant PAUSED = 7;
    uint8 internal constant PRICE_OUT_OF_BAND = 8;
    uint8 internal constant ORACLE_STALE = 9;
    uint8 internal constant ATTESTATION_EXPIRED = 10;
    uint8 internal constant OVER_COLLATERAL = 11;
    uint8 internal constant OFFER_NOT_OPEN = 12;
    uint8 internal constant OFFER_EXPIRED = 13;
    uint8 internal constant INSUFFICIENT_SHARES = 14;
    uint8 internal constant SHARES_ALLOWANCE = 15;
    uint8 internal constant INSUFFICIENT_FUNDS = 16;
    uint8 internal constant FUNDS_ALLOWANCE = 17;
    uint8 internal constant QUOTE_CHANGED = 18;
    uint8 internal constant ORACLE_FALLBACK = 19;
    uint8 internal constant CAPACITY_EXCEEDED = 20;
}

/// @notice Erro padrao de transferencia restrita: `code` da regra e `data` dinamico
/// (segundos de carencia restantes, maximo recebivel, jurisdicao problematica etc.).
error TransferRestricted(uint8 code, uint256 data);
