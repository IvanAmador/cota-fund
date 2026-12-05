// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Codes} from "./Codes.sol";
import {IdentityRegistry} from "./IdentityRegistry.sol";
import {Failure, IComplianceModule} from "./ICompliance.sol";

contract ModularCompliance is Ownable {
    uint256 public constant MAX_MODULES = 8;

    IdentityRegistry public immutable registry;
    IComplianceModule[] private modules;
    address private _token;

    error OnlyToken();
    error TooManyModules();
    error ModuleAlreadyAdded();
    error ModuleNotFound();

    event TokenSet(address token);
    event ModuleAdded(address module);
    event ModuleRemoved(address module);

    constructor(address initialOwner, IdentityRegistry registry_) Ownable(initialOwner) {
        registry = registry_;
    }

    function addModule(IComplianceModule module) external onlyOwner {
        if (modules.length >= MAX_MODULES) revert TooManyModules();
        for (uint256 i; i < modules.length; ++i) {
            if (address(modules[i]) == address(module)) revert ModuleAlreadyAdded();
        }
        modules.push(module);
        emit ModuleAdded(address(module));
    }

    function removeModule(IComplianceModule module) external onlyOwner {
        uint256 length = modules.length;
        for (uint256 i; i < length; ++i) {
            if (address(modules[i]) == address(module)) {
                for (uint256 j = i; j + 1 < length; ++j) modules[j] = modules[j + 1];
                modules.pop();
                emit ModuleRemoved(address(module));
                return;
            }
        }
        revert ModuleNotFound();
    }

    function setToken(address token_) external onlyOwner {
        _token = token_;
        emit TokenSet(token_);
    }

    function token() external view returns (address) {
        return _token;
    }

    function checkAll(address from, address to, uint256 qty) public view returns (Failure[] memory failures) {
        uint256 capacity = modules.length + (from == address(0) ? 2 : 4);
        Failure[] memory found = new Failure[](capacity);
        uint256 count;

        if (from != address(0)) {
            if (!registry.isApproved(from)) found[count++] = Failure(Codes.SENDER_NOT_APPROVED, 0);
        }
        if (!registry.isApproved(to)) found[count++] = Failure(Codes.RECIPIENT_NOT_APPROVED, 0);

        for (uint256 i; i < modules.length; ++i) {
            (uint8 code, uint256 data) = modules[i].check(from, to, qty);
            if (code != Codes.OK) found[count++] = Failure(code, data);
        }

        if (from != address(0) && registry.isFrozen(from)) found[count++] = Failure(Codes.FROZEN, 0);
        if (registry.isFrozen(to)) found[count++] = Failure(Codes.FROZEN, 0);

        failures = new Failure[](count);
        for (uint256 i; i < count; ++i) failures[i] = found[i];
    }

    function firstFailure(address from, address to, uint256 qty) external view returns (Failure memory) {
        Failure[] memory failures = checkAll(from, to, qty);
        if (failures.length == 0) return Failure(Codes.OK, 0);
        return failures[0];
    }

    function minted(address to, uint256 qty) external onlyToken {
        for (uint256 i; i < modules.length; ++i) modules[i].onMint(to, qty);
    }

    function moved(address from, address to, uint256 qty) external onlyToken {
        for (uint256 i; i < modules.length; ++i) modules[i].onTransfer(from, to, qty);
    }

    modifier onlyToken() {
        if (msg.sender != _token) revert OnlyToken();
        _;
    }
}
