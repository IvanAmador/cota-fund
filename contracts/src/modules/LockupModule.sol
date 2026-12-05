// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Codes} from "../Codes.sol";
import {IComplianceModule} from "../ICompliance.sol";

/// @notice Add this module to compliance before any issuance; it tracks shares only through onMint and onTransfer hooks.
contract LockupModule is IComplianceModule, Ownable {
    struct Lot {
        uint256 qty;
        uint64 acquiredAt;
    }

    uint256 public constant MAX_LOTS = 8;

    address public immutable compliance;
    uint64 private _lockupSeconds;
    mapping(address account => Lot[] accountLots) private _lots;

    error OnlyCompliance();
    error InsufficientReleasedLots();

    event LockupUpdated(uint64 seconds_);

    constructor(address initialOwner, address compliance_) Ownable(initialOwner) {
        compliance = compliance_;
    }

    function setLockup(uint64 seconds_) external onlyOwner {
        _lockupSeconds = seconds_;
        emit LockupUpdated(seconds_);
    }

    function lockupSeconds() external view returns (uint64) {
        return _lockupSeconds;
    }

    function releasedBalance(address account) public view returns (uint256 released) {
        Lot[] storage accountLots = _lots[account];
        uint256 length = accountLots.length;
        for (uint256 i; i < length; ++i) {
            if (_isReleased(accountLots[i])) released += accountLots[i].qty;
        }
    }

    function nextReleaseIn(address account) public view returns (uint256) {
        Lot[] storage accountLots = _lots[account];
        uint256 length = accountLots.length;
        for (uint256 i; i < length; ++i) {
            Lot storage lot = accountLots[i];
            uint256 releaseAt = uint256(lot.acquiredAt) + uint256(_lockupSeconds);
            if (block.timestamp < releaseAt) return releaseAt - block.timestamp;
        }
        return 0;
    }

    function lots(address account) external view returns (Lot[] memory) {
        return _lots[account];
    }

    function youngQty(address from, uint256 qty, uint64 maxAge) external view returns (uint256 young) {
        Lot[] storage accountLots = _lots[from];
        uint256 remaining = qty;
        uint256 length = accountLots.length;
        for (uint256 i; i < length && remaining != 0; ++i) {
            Lot storage lot = accountLots[i];
            if (!_isReleased(lot)) continue;
            uint256 consumed = lot.qty < remaining ? lot.qty : remaining;
            if (block.timestamp - uint256(lot.acquiredAt) < uint256(maxAge)) young += consumed;
            remaining -= consumed;
        }
    }

    function check(address from, address, uint256 qty) external view returns (uint8 code, uint256 data) {
        if (from == address(0) || qty == 0) return (Codes.OK, 0);
        if (qty > releasedBalance(from)) return (Codes.GRACE_PERIOD, nextReleaseIn(from));
        return (Codes.OK, 0);
    }

    function onMint(address to, uint256 qty) external onlyCompliance {
        if (qty == 0) return;
        _insertLot(to, Lot(qty, uint64(block.timestamp)));
    }

    function onTransfer(address from, address to, uint256 qty) external onlyCompliance {
        if (qty == 0 || from == to) return;

        Lot[] storage senderLots = _lots[from];
        Lot[] memory moved = new Lot[](senderLots.length);
        uint256 movedCount;
        uint256 remaining = qty;
        uint256 i;

        while (i < senderLots.length && remaining != 0) {
            Lot storage lot = senderLots[i];
            if (!_isReleased(lot)) {
                ++i;
                continue;
            }

            uint256 consumed = lot.qty < remaining ? lot.qty : remaining;
            moved[movedCount++] = Lot(consumed, lot.acquiredAt);
            lot.qty -= consumed;
            remaining -= consumed;
            if (lot.qty == 0) {
                for (uint256 j = i; j + 1 < senderLots.length; ++j) senderLots[j] = senderLots[j + 1];
                senderLots.pop();
            } else {
                ++i;
            }
        }
        i = 0;
        while (i < senderLots.length && remaining != 0) {
            Lot storage lot = senderLots[i];
            uint256 consumed = lot.qty < remaining ? lot.qty : remaining;
            moved[movedCount++] = Lot(consumed, lot.acquiredAt);
            lot.qty -= consumed;
            remaining -= consumed;
            if (lot.qty == 0) {
                for (uint256 j = i; j + 1 < senderLots.length; ++j) senderLots[j] = senderLots[j + 1];
                senderLots.pop();
            } else {
                ++i;
            }
        }
        if (remaining != 0) revert InsufficientReleasedLots();

        for (uint256 j; j < movedCount; ++j) _insertLot(to, moved[j]);
    }

    function _insertLot(address account, Lot memory newLot) private {
        Lot[] storage accountLots = _lots[account];
        uint256 length = accountLots.length;

        for (uint256 i; i < length; ++i) {
            if (accountLots[i].acquiredAt == newLot.acquiredAt) {
                accountLots[i].qty += newLot.qty;
                return;
            }
        }

        accountLots.push(newLot);
        uint256 index = length;
        while (index != 0 && accountLots[index - 1].acquiredAt > newLot.acquiredAt) {
            accountLots[index] = accountLots[index - 1];
            --index;
        }
        accountLots[index] = newLot;
        if (accountLots.length > MAX_LOTS) {
            uint256 mergeAt;
            uint256 smallestGap = type(uint256).max;
            bool found;
            for (uint256 i; i + 1 < accountLots.length; ++i) {
                if (_isReleased(accountLots[i]) != _isReleased(accountLots[i + 1])) continue;
                uint256 gap = uint256(accountLots[i + 1].acquiredAt) - uint256(accountLots[i].acquiredAt);
                if (!found || gap < smallestGap) {
                    found = true;
                    smallestGap = gap;
                    mergeAt = i;
                }
            }
            assert(found);

            Lot storage earlier = accountLots[mergeAt];
            Lot storage later = accountLots[mergeAt + 1];
            earlier.qty += later.qty;
            earlier.acquiredAt = later.acquiredAt;
            for (uint256 j = mergeAt + 1; j + 1 < accountLots.length; ++j) accountLots[j] = accountLots[j + 1];
            accountLots.pop();
        }
    }

    function _isReleased(Lot storage lot) private view returns (bool) {
        return block.timestamp >= uint256(lot.acquiredAt) + uint256(_lockupSeconds);
    }

    modifier onlyCompliance() {
        if (msg.sender != compliance) revert OnlyCompliance();
        _;
    }
}
