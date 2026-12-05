// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {Codes, TransferRestricted} from "../src/Codes.sol";
import {Failure} from "../src/ICompliance.sol";
import {JurisdictionModule} from "../src/modules/JurisdictionModule.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {MaxBalanceModule, IBalanceSource} from "../src/modules/MaxBalanceModule.sol";

contract FundTokenTest is Test {
    address private owner = address(this);
    address private issuer = address(0x1111);
    address private alice = address(0xA11CE);
    address private bob = address(0xB0B);
    address private outsider = address(0xBAD);
    uint8 private constant JURISDICTION = 1;

    IdentityRegistry private registry;
    ModularCompliance private compliance;
    FundToken private token;
    JurisdictionModule private jurisdiction;
    LockupModule private lockup;
    MaxBalanceModule private maxBalance;

    function setUp() public {
        registry = new IdentityRegistry(owner);
        compliance = new ModularCompliance(owner, registry);
        token = new FundToken(owner, compliance, "Fund Token", "FUND", 1_000_000);
        token.setIssuer(owner);
        jurisdiction = new JurisdictionModule(owner, registry, address(compliance));
        lockup = new LockupModule(owner, address(compliance));
        maxBalance = new MaxBalanceModule(owner, IBalanceSource(address(token)), address(compliance), 1_000_000);

        compliance.addModule(jurisdiction);
        compliance.addModule(lockup);
        compliance.addModule(maxBalance);
        compliance.setToken(address(token));
        jurisdiction.setAllowed(JURISDICTION, true);
        maxBalance.setMaxBps(10000);
        registry.approve(alice, JURISDICTION);
        registry.approve(bob, JURISDICTION);
        registry.approve(owner, JURISDICTION);
        lockup.setLockup(100);
    }

    function test_MetadataFromConstructor() public {
        FundToken named = new FundToken(owner, compliance, "Fundo Teste", "FTST", 1_000_000);
        assertEq(named.name(), "Fundo Teste");
        assertEq(named.symbol(), "FTST");
        assertEq(named.decimals(), 0);
    }

    function _mint(address to, uint256 qty) private {
        token.issue(to, qty);
    }

    function test_TransferRevertsWithCodeAndData() public {
        _mint(alice, 10);
        vm.warp(block.timestamp + 20);
        uint256 remaining = lockup.nextReleaseIn(alice);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.GRACE_PERIOD, remaining));
        vm.prank(alice);
        token.transfer(bob, 1);
    }

    function test_TransferFromRevertsSameWay() public {
        _mint(alice, 10);
        vm.warp(block.timestamp + 20);
        uint256 remaining = lockup.nextReleaseIn(alice);
        vm.prank(alice);
        token.approve(outsider, 1);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.GRACE_PERIOD, remaining));
        vm.prank(outsider);
        token.transferFrom(alice, bob, 1);
    }

    function test_TryTransferEmitsBlockedAndReturnsFalse() public {
        _mint(alice, 10);
        vm.prank(alice);
        vm.expectEmit(true, true, false, true);
        emit FundToken.TransferBlocked(alice, bob, 1, Codes.GRACE_PERIOD, 100);
        assertTrue(!token.tryTransfer(bob, 1));
    }

    function test_TryTransferSuccess() public {
        _mint(alice, 10);
        vm.warp(block.timestamp + 100);
        vm.prank(alice);
        assertTrue(token.tryTransfer(bob, 3));
        assertEq(token.balanceOf(bob), 3);
    }

    function test_PreviewMatchesRevert() public {
        _mint(alice, 10);
        Failure[] memory failures = token.preview(alice, bob, 1);
        assertEq(failures.length, 1);
        assertEq(failures[0].code, Codes.GRACE_PERIOD);
        assertEq(failures[0].data, 100);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, failures[0].code, failures[0].data));
        vm.prank(alice);
        token.transfer(bob, 1);
    }

    function test_PausedBlocksEverything() public {
        _mint(alice, 10);
        token.pause();
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.PAUSED, 0));
        token.issue(bob, 1);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.PAUSED, 0));
        vm.prank(alice);
        token.transfer(bob, 0);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.PAUSED, 0));
        token.forcedTransfer(alice, bob, 1);
        Failure[] memory failures = token.preview(alice, bob, 1);
        assertEq(failures[0].code, Codes.PAUSED);
        assertEq(failures[0].data, 0);
        token.unpause();
    }

    function test_ForcedTransferToApprovedOnly() public {
        _mint(alice, 10);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.RECIPIENT_NOT_APPROVED, 0));
        token.forcedTransfer(alice, outsider, 1);
    }

    function test_ForcedTransferToFrozenRecipientReverts() public {
        _mint(alice, 10);
        registry.setFrozen(bob, true);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.FROZEN, 0));
        token.forcedTransfer(alice, bob, 1);
    }

    function test_PauseEvents() public {
        vm.expectEmit(false, false, false, true, address(token)); emit FundToken.Paused(address(this));
        token.pause();
        vm.expectEmit(false, false, false, true, address(token)); emit FundToken.Unpaused(address(this));
        token.unpause();
    }

    function test_ForcedTransferMovesLockedShares() public {
        _mint(alice, 10);
        token.forcedTransfer(alice, bob, 4);
        assertEq(token.balanceOf(alice), 6);
        assertEq(token.balanceOf(bob), 4);
        assertEq(lockup.releasedBalance(bob), 0);
    }

    function test_IssueRespectsRecipientRules() public {
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.RECIPIENT_NOT_APPROVED, 0));
        token.issue(outsider, 1);
    }

    function test_SelfTransferAndZeroQty() public {
        _mint(alice, 10);
        vm.warp(block.timestamp + 100);
        vm.prank(alice);
        assertTrue(token.transfer(alice, 1));
        vm.prank(alice);
        assertTrue(token.transfer(bob, 0));
        assertEq(token.balanceOf(alice), 10);
    }

    function test_ConcentrationOnIssuance() public {
        _mint(alice, 10);
        // The limit is a share of the authorized capacity; 0 bps makes every holder over the limit.
        maxBalance.setMaxBps(0);
        vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.CONCENTRATION_LIMIT, 0));
        _mint(alice, 1);
    }

    function test_TransferToZeroAddressReverts() public {
        _mint(alice, 10);
        vm.warp(block.timestamp + 100);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InvalidReceiver.selector, address(0)));
        vm.prank(alice);
        token.transfer(address(0), 1);
    }

    function test_OnlyIssuerCanIssue() public {
        token.setIssuer(issuer);
        vm.prank(issuer);
        token.issue(alice, 1);
        vm.prank(outsider);
        vm.expectRevert(FundToken.NotIssuer.selector);
        token.issue(bob, 1);
        // The owner has no mint power: issuance without payment would dilute the NAV.
        vm.expectRevert(FundToken.NotIssuer.selector);
        token.issue(bob, 1);
    }

    function test_issuer_can_be_locked_and_owner_cannot_reassign_it() public {
        token.setIssuer(issuer);
        token.lockIssuer();
        assertTrue(token.issuerLocked());
        vm.expectRevert(FundToken.IssuerLocked.selector);
        token.setIssuer(owner);
        vm.expectRevert(FundToken.IssuerLocked.selector);
        token.setIssuer(address(0));
        assertEq(token.issuer(), issuer);
        // locking is owner-only
        FundToken other = new FundToken(owner, compliance, "Outro", "OUT", 10);
        vm.prank(outsider);
        vm.expectRevert();
        other.lockIssuer();
    }

    function test_owner_cannot_issue_directly() public {
        token.setIssuer(issuer);
        vm.expectRevert(FundToken.NotIssuer.selector);
        token.issue(alice, 1);
        assertEq(token.totalSupply(), 0);
    }

    function test_issue_reverts_above_authorized() public {
        assertEq(token.authorizedShares(), 1_000_000);
        _mint(alice, 1_000_000);
        vm.expectRevert(FundToken.CapExceeded.selector);
        _mint(alice, 1);
        assertEq(token.totalSupply(), 1_000_000);
    }
}
