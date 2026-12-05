// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Cadastro de identidades. Jurisdição diferente de zero significa "cadastrado".
contract IdentityRegistry is Ownable {
    struct Identity {
        bool approved;
        uint8 jur;
        bool frozen;
    }

    mapping(address who => Identity identity) private identities;

    event Approved(address indexed who, uint8 jurisdiction);
    event Revoked(address indexed who);
    event Frozen(address indexed who, bool frozen);
    event Removed(address indexed who);

    error NotRegistered();
    error AccountFrozen();
    error InvalidJurisdiction();

    constructor(address initialOwner) Ownable(initialOwner) {}

    function approve(address who, uint8 jurisdiction) external onlyOwner {
        if (jurisdiction == 0) revert InvalidJurisdiction();
        Identity storage identity = identities[who];
        identity.approved = true;
        identity.jur = jurisdiction;
        emit Approved(who, jurisdiction);
    }

    function revoke(address who) external onlyOwner {
        identities[who].approved = false;
        emit Revoked(who);
    }

    function setFrozen(address who, bool frozen) external onlyOwner {
        if (identities[who].jur == 0) revert NotRegistered();
        identities[who].frozen = frozen;
        emit Frozen(who, frozen);
    }

    /// @notice Encerra o cadastro, ao contrário de `revoke`, que o mantém. Cotas que a carteira tenha ficam
    /// paradas. Congelados não saem: um novo cadastro nasceria sem o congelamento.
    function remove(address who) external onlyOwner {
        Identity storage identity = identities[who];
        if (identity.jur == 0) revert NotRegistered();
        if (identity.frozen) revert AccountFrozen();
        delete identities[who];
        emit Removed(who);
    }

    function isApproved(address who) external view returns (bool) {
        return identities[who].approved;
    }

    function jurisdictionOf(address who) external view returns (uint8) {
        return identities[who].jur;
    }

    function isFrozen(address who) external view returns (bool) {
        return identities[who].frozen;
    }
}
