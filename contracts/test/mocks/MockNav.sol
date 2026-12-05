// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {INavSource} from "../../src/INavSource.sol";

contract MockNav is INavSource {
    uint256 private _nav;
    uint64 private _ts;
    bool private _fresh;
    Source private _source = Source.PRIMARY_CHAINLINK;

    constructor(uint256 nav_, uint64 ts_, bool fresh_) {
        _nav = nav_;
        _ts = ts_;
        _fresh = fresh_;
    }

    function setNav(uint256 nav_) external {
        _nav = nav_;
    }

    function setTs(uint64 ts_) external {
        _ts = ts_;
    }

    function setFresh(bool fresh_) external {
        _fresh = fresh_;
    }

    function navPerShare() external view returns (uint256 usd6, uint64 ts, bool fresh) {
        return (_nav, _ts, _fresh);
    }

    function setSource(INavSource.Source source_) external {
        _source = source_;
    }

    function navWithSource() external view returns (uint256 usd6, uint64 ts, bool fresh, Source source) {
        return (_nav, _ts, _fresh, _source);
    }
}
