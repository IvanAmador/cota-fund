// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Codes} from "../src/Codes.sol";
import {MaxBalanceModule, IBalanceSource} from "../src/modules/MaxBalanceModule.sol";

contract MockBalanceSource is IBalanceSource {
    mapping(address account => uint256 balance) private balances;
    uint256 private supply;

    function setBalance(address account, uint256 balance) external {
        balances[account] = balance;
    }

    function setTotalSupply(uint256 totalSupply_) external {
        supply = totalSupply_;
    }

    function balanceOf(address account) external view returns (uint256) {
        return balances[account];
    }

    function totalSupply() external view returns (uint256) {
        return supply;
    }
}

contract MaxBalanceModuleTest is Test {
    MockBalanceSource private token;
    MaxBalanceModule private module;
    address private constant ALICE = address(0xA11CE);
    address private constant BOB = address(0xB0B);
    address private constant OTHER_COMPLIANCE = address(0xC011);

    function setUp() public {
        token = new MockBalanceSource();
        module = new MaxBalanceModule(address(this), IBalanceSource(address(token)), OTHER_COMPLIANCE, 100);
        token.setTotalSupply(100);
    }

    function test_ExactlyTenPercentAllowed() public {
        token.setBalance(BOB, 5);
        (uint8 code, uint256 data) = module.check(ALICE, BOB, 5);
        assertEq(code, Codes.OK);
        assertEq(data, 0);
    }

    function test_OneAboveBlocked() public {
        token.setBalance(BOB, 8);
        (uint8 code, uint256 data) = module.check(ALICE, BOB, 3);
        assertEq(code, Codes.CONCENTRATION_LIMIT);
        assertEq(data, 2);
    }

    function test_limit_is_percent_of_authorized() public {
        // authorized 100, 1000 bps: receiving 10 passes, 11 fails with data == 10, whatever the supply is.
        token.setTotalSupply(0);
        (uint8 code, uint256 data) = module.check(address(0), BOB, 10);
        assertEq(code, Codes.OK);
        assertEq(data, 0);
        (code, data) = module.check(address(0), BOB, 11);
        assertEq(code, Codes.CONCENTRATION_LIMIT);
        assertEq(data, 10);
    }

    function test_single_holder_up_to_limit_without_others() public {
        token.setTotalSupply(0);
        (uint8 code,) = module.check(address(0), ALICE, 10);
        assertEq(code, Codes.OK);
        token.setBalance(ALICE, 10);
        token.setTotalSupply(10);
        (code,) = module.check(address(0), ALICE, 1);
        assertEq(code, Codes.CONCENTRATION_LIMIT);
    }

    function test_huge_authorized_cap_does_not_overflow() public {
        MaxBalanceModule big = new MaxBalanceModule(
            address(this), IBalanceSource(address(token)), OTHER_COMPLIANCE, type(uint256).max
        );
        (uint8 code,) = big.check(address(0), BOB, 1);
        assertEq(code, Codes.OK);
    }

    function test_first_mint_beyond_cap_returns_max_receivable() public {
        token.setTotalSupply(0);
        module.setMaxBps(2500);
        (uint8 code, uint256 data) = module.check(address(0), BOB, 26);
        assertEq(code, Codes.CONCENTRATION_LIMIT);
        assertEq(data, 25); // authorized * bps / 10000
        assertEq(module.authorizedShares(), 100);
    }

    function test_SelfTransferAtLimitAllowed() public {
        token.setBalance(BOB, 10);
        (uint8 code, uint256 data) = module.check(BOB, BOB, 100);
        assertEq(code, Codes.OK);
        assertEq(data, 0);
    }

    function test_ParameterChangeEmitsEvent() public {
        vm.expectEmit(true, true, true, true, address(module));
        emit MaxBalanceModule.MaxBpsChanged(1000, 2500);
        module.setMaxBps(2500);
        assertEq(module.maxBps(), 2500);
    }

    function test_OnlyOwnerSetsMaxBps() public {
        vm.prank(ALICE);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, ALICE));
        module.setMaxBps(2000);
    }

    function test_MaxBpsAbove10000UsesCustomError() public {
        vm.expectRevert(MaxBalanceModule.MaxBpsTooHigh.selector);
        module.setMaxBps(10001);
    }


    function test_HooksOnlyCompliance() public {
        vm.expectRevert(MaxBalanceModule.OnlyCompliance.selector);
        module.onMint(BOB, 1);
        vm.expectRevert(MaxBalanceModule.OnlyCompliance.selector);
        module.onTransfer(ALICE, BOB, 1);

        vm.startPrank(OTHER_COMPLIANCE);
        module.onMint(BOB, 1);
        module.onTransfer(ALICE, BOB, 1);
        vm.stopPrank();
    }
}
