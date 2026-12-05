// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IdentityRegistry} from "./IdentityRegistry.sol";
import {ModularCompliance} from "./ModularCompliance.sol";
import {FundToken} from "./FundToken.sol";
import {JurisdictionModule} from "./modules/JurisdictionModule.sol";
import {LockupModule} from "./modules/LockupModule.sol";
import {MaxBalanceModule, IBalanceSource} from "./modules/MaxBalanceModule.sol";

/// @title FundCoreFactory
/// @notice Rule core of a fund (compliance, token and the three modules), deployed and wired for
/// `FundFactory` only. Split out of `FundFactory` to keep each contract under the EIP-170 size limit.
/// @dev Every contract is handed to the calling factory, which finishes the setup and hands it on.
contract FundCoreFactory {
    struct Core {
        address token;
        address compliance;
        address jurisdiction;
        address lockup;
        address maxBalance;
    }

    address public immutable factory;
    IdentityRegistry public immutable registry;

    error NotFactory();

    constructor(IdentityRegistry registry_) {
        factory = msg.sender;
        registry = registry_;
    }

    function deployCore(
        string calldata name,
        string calldata symbol,
        uint64 lockupSeconds,
        uint16 maxBps,
        uint8[] calldata jurisdictions,
        uint256 authorizedShares
    ) external returns (Core memory c) {
        if (msg.sender != factory) revert NotFactory();
        ModularCompliance compliance = new ModularCompliance(address(this), registry);
        FundToken token = new FundToken(address(this), compliance, name, symbol, authorizedShares);
        JurisdictionModule jurisdiction = new JurisdictionModule(address(this), registry, address(compliance));
        LockupModule lockup = new LockupModule(address(this), address(compliance));
        MaxBalanceModule maxBalance =
            new MaxBalanceModule(address(this), IBalanceSource(address(token)), address(compliance), authorizedShares);

        compliance.addModule(jurisdiction);
        compliance.addModule(lockup);
        compliance.addModule(maxBalance);
        compliance.setToken(address(token));
        for (uint256 i; i < jurisdictions.length; ++i) {
            jurisdiction.setAllowed(jurisdictions[i], true);
        }
        lockup.setLockup(lockupSeconds);
        maxBalance.setMaxBps(maxBps);

        c = Core({
            token: address(token),
            compliance: address(compliance),
            jurisdiction: address(jurisdiction),
            lockup: address(lockup),
            maxBalance: address(maxBalance)
        });
        Ownable(c.token).transferOwnership(msg.sender);
        Ownable(c.compliance).transferOwnership(msg.sender);
        Ownable(c.jurisdiction).transferOwnership(msg.sender);
        Ownable(c.lockup).transferOwnership(msg.sender);
        Ownable(c.maxBalance).transferOwnership(msg.sender);
    }
}
