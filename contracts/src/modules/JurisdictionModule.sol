// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Codes} from "../Codes.sol";
import {IdentityRegistry} from "../IdentityRegistry.sol";
import {IComplianceModule} from "../ICompliance.sol";

contract JurisdictionModule is Ownable, IComplianceModule {
    IdentityRegistry public immutable registry;
    address public immutable compliance;
    mapping(uint8 jurisdiction => bool isAllowed) public allowed;

    error OnlyCompliance();
    event JurisdictionAllowedUpdated(uint8 indexed jurisdiction, bool allowed);

    constructor(address initialOwner, IdentityRegistry registry_, address compliance_) Ownable(initialOwner) {
        registry = registry_;
        compliance = compliance_;
    }

    function setAllowed(uint8 jurisdiction, bool isAllowed) external onlyOwner {
        allowed[jurisdiction] = isAllowed;
        emit JurisdictionAllowedUpdated(jurisdiction, isAllowed);
    }

    function check(address from, address to, uint256) external view returns (uint8 code, uint256 data) {
        if (from != address(0)) {
            uint8 fromJurisdiction = registry.jurisdictionOf(from);
            if (!allowed[fromJurisdiction]) return (Codes.JURISDICTION_NOT_ALLOWED, fromJurisdiction);
        }
        uint8 toJurisdiction = registry.jurisdictionOf(to);
        if (!allowed[toJurisdiction]) return (Codes.JURISDICTION_NOT_ALLOWED, toJurisdiction);
        return (Codes.OK, 0);
    }

    function onMint(address, uint256) external onlyCompliance {}

    function onTransfer(address, address, uint256) external onlyCompliance {}

    modifier onlyCompliance() {
        if (msg.sender != compliance) revert OnlyCompliance();
        _;
    }
}
