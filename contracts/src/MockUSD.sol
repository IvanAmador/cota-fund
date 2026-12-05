// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract MockUSD is ERC20, ERC20Burnable, Ownable {
    uint256 public constant FAUCET_AMOUNT = 10_000e6;
    uint256 public constant FAUCET_WINDOW = 1 hours;

    mapping(address => uint256) public faucetWindowStart;
    mapping(address => uint256) public faucetMinted;

    error FaucetLimit(uint256 availableAfter);

    event FaucetUsed(address indexed who, uint256 amount);

    constructor() ERC20("Test USD", "tUSD") Ownable(msg.sender) {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function faucet() external {
        uint256 windowStart = faucetWindowStart[msg.sender];
        uint256 minted = faucetMinted[msg.sender];
        if ((windowStart == 0 && minted == 0) || block.timestamp >= windowStart + FAUCET_WINDOW) {
            windowStart = block.timestamp;
            faucetWindowStart[msg.sender] = windowStart;
            minted = 0;
            faucetMinted[msg.sender] = minted;
        }

        uint256 amount = FAUCET_AMOUNT - minted;
        if (amount == 0) revert FaucetLimit(windowStart + FAUCET_WINDOW - block.timestamp);

        faucetMinted[msg.sender] = minted + amount;
        _mint(msg.sender, amount);
        emit FaucetUsed(msg.sender, amount);
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}
