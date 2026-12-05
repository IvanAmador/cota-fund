// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IMarketAccept {
    function accept(uint256 id) external returns (bool);
}

contract MaliciousUSD is ERC20 {
    IMarketAccept public market;
    uint256 public orderId;
    bool public attemptReentry;
    bool public reentrySucceeded;
    bytes public reentryRevertData;

    address private _target;
    bytes private _reentryCall;

    constructor() ERC20("Malicious USD", "mUSD") {}

    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 amount) external { _mint(to, amount); }
    function configure(address market_, uint256 orderId_) external {
        market = IMarketAccept(market_);
        orderId = orderId_;
        _target = market_;
        _reentryCall = abi.encodeCall(IMarketAccept.accept, (orderId_));
        attemptReentry = true;
    }

    /// @notice Arms a one-shot reentrant call with arbitrary calldata into `target_`.
    function configureCall(address target_, bytes calldata call_) external {
        _target = target_;
        _reentryCall = call_;
        attemptReentry = true;
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        if (attemptReentry) {
            attemptReentry = false;
            bytes memory returned;
            (reentrySucceeded, returned) = _target.call(_reentryCall);
            if (!reentrySucceeded) reentryRevertData = returned;
        }
        return super.transferFrom(from, to, value);
    }
}
