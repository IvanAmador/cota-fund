// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {Codes} from "../src/Codes.sol";
import {Failure, IComplianceModule} from "../src/ICompliance.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {JurisdictionModule} from "../src/modules/JurisdictionModule.sol";

contract HookProbe is IComplianceModule {
    address public compliance;
    uint256 public mintCalls;
    uint256 public transferCalls;
    constructor(address compliance_) { compliance = compliance_; }
    function check(address, address, uint256) external pure returns (uint8, uint256) { return (0, 0); }
    function onMint(address, uint256) external { require(msg.sender == compliance, "only compliance"); mintCalls++; }
    function onTransfer(address, address, uint256) external { require(msg.sender == compliance, "only compliance"); transferCalls++; }
}

contract ModularComplianceTest is Test {
    IdentityRegistry private registry;
    ModularCompliance private compliance;
    JurisdictionModule private jurisdiction;
    address private owner;
    address private constant TOKEN = address(0x7000);
    address private constant ALICE = address(0xA11CE);
    address private constant BOB = address(0xB0B);
    address private constant CAROL = address(0xCA401);

    function setUp() public {
        owner = address(this);
        registry = new IdentityRegistry(owner);
        compliance = new ModularCompliance(owner, registry);
        jurisdiction = new JurisdictionModule(owner, registry, address(compliance));
        compliance.addModule(IComplianceModule(address(jurisdiction)));
        compliance.setToken(TOKEN);
        registry.approve(ALICE, 1); registry.approve(BOB, 2); registry.approve(CAROL, 3);
        jurisdiction.setAllowed(1, true); jurisdiction.setAllowed(2, true); jurisdiction.setAllowed(3, true);
    }

    function test_AllApprovedPasses() public {
        Failure memory failure = compliance.firstFailure(ALICE, BOB, 10);
        assertEq(failure.code, 0); assertEq(failure.data, 0);
        assertEq(compliance.checkAll(ALICE, BOB, 10).length, 0);
    }
    function test_SenderNotApprovedFirst() public {
        registry.revoke(ALICE);
        assertEq(compliance.firstFailure(ALICE, BOB, 10).code, Codes.SENDER_NOT_APPROVED);
    }
    function test_RecipientNotApproved() public {
        registry.revoke(BOB);
        assertEq(compliance.firstFailure(ALICE, BOB, 10).code, Codes.RECIPIENT_NOT_APPROVED);
    }
    function test_JurisdictionBlocked() public {
        jurisdiction.setAllowed(2, false);
        Failure memory failure = compliance.firstFailure(ALICE, BOB, 10);
        assertEq(failure.code, Codes.JURISDICTION_NOT_ALLOWED); assertEq(failure.data, 2);
    }
    function test_CheckAllReturnsEveryFailureInOrder() public {
        registry.revoke(ALICE); jurisdiction.setAllowed(2, false);
        Failure[] memory failures = compliance.checkAll(ALICE, BOB, 10);
        assertEq(failures.length, 2); assertEq(failures[0].code, Codes.SENDER_NOT_APPROVED);
        assertEq(failures[1].code, Codes.JURISDICTION_NOT_ALLOWED); assertEq(failures[1].data, 2);
    }
    function test_FrozenSenderBlocked() public {
        registry.setFrozen(ALICE, true);
        assertEq(compliance.firstFailure(ALICE, BOB, 10).code, Codes.FROZEN);
    }
    function test_FrozenRecipientBlocked() public {
        registry.setFrozen(BOB, true);
        assertEq(compliance.firstFailure(ALICE, BOB, 10).code, Codes.FROZEN);
        assertEq(compliance.firstFailure(address(0), BOB, 1).code, Codes.FROZEN);
    }
    function test_FrozenIsReportedAfterNumberedRules() public {
        registry.revoke(ALICE); registry.setFrozen(ALICE, true); jurisdiction.setAllowed(2, false);
        Failure[] memory failures = compliance.checkAll(ALICE, BOB, 10);
        assertEq(failures.length, 3);
        assertEq(failures[0].code, Codes.SENDER_NOT_APPROVED);
        assertEq(failures[1].code, Codes.JURISDICTION_NOT_ALLOWED);
        assertEq(failures[2].code, Codes.FROZEN);
    }

    function test_ConfigurationEvents() public {
        HookProbe probe = new HookProbe(address(compliance));
        vm.expectEmit(true, false, false, true, address(compliance)); emit ModularCompliance.ModuleAdded(address(probe));
        compliance.addModule(probe);
        vm.expectEmit(true, false, false, true, address(compliance)); emit ModularCompliance.TokenSet(address(0x7001));
        compliance.setToken(address(0x7001));
        vm.expectEmit(true, false, false, true, address(compliance)); emit ModularCompliance.ModuleRemoved(address(probe));
        compliance.removeModule(probe);
        vm.expectEmit(true, false, false, true, address(jurisdiction)); emit JurisdictionModule.JurisdictionAllowedUpdated(9, true);
        jurisdiction.setAllowed(9, true);
    }
    function test_OnlyTokenCanCallMoved() public {
        vm.expectRevert(ModularCompliance.OnlyToken.selector); compliance.moved(ALICE, BOB, 10);
        vm.prank(TOKEN); compliance.moved(ALICE, BOB, 10);
    }
    function test_MintSkipsSenderRules() public {
        jurisdiction.setAllowed(2, false);
        assertEq(compliance.firstFailure(address(0), BOB, 1).code, Codes.JURISDICTION_NOT_ALLOWED);
        jurisdiction.setAllowed(2, true);
        assertEq(compliance.firstFailure(address(0), BOB, 1).code, 0);
    }
    function test_OnlyOwnerManagesModules() public {
        HookProbe probe = new HookProbe(address(compliance)); vm.prank(ALICE);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, ALICE)); compliance.addModule(probe);
    }
    function test_ModuleHooksOnlyCompliance() public {
        vm.expectRevert(JurisdictionModule.OnlyCompliance.selector); jurisdiction.onMint(BOB, 5);
        HookProbe probe = new HookProbe(address(compliance)); compliance.addModule(probe);
        vm.prank(TOKEN); compliance.minted(BOB, 5); assertEq(probe.mintCalls(), 1);
        vm.prank(TOKEN); compliance.moved(ALICE, BOB, 3); assertEq(probe.transferCalls(), 1);
    }
}
