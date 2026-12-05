// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Script} from "forge-std/Script.sol";
import {Deploy} from "./Deploy.s.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {FundToken} from "../src/FundToken.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {NavOracle} from "../src/NavOracle.sol";
import {FundNav} from "../src/FundNav.sol";
import {Subscription} from "../src/Subscription.sol";
import {Attestation} from "../src/Attestation.sol";
import {FundFactory} from "../src/FundFactory.sol";
import {MockAggregator} from "../test/mocks/MockAggregator.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Re-seed the local demo after each reset. Every share is bought through the fund's `Subscription`
/// at the NAV (20 USD), so the fund holds the money; all lots enter the 180-second grace period.
/// Funds 0 and 1 are small (200 shares) and get the same personas and quantities, which fill them;
/// fund 2 stays open for new investors.
/// The identity registry is shared by all funds, and all funds receive attestations.
///
/// Testnet safety: `run` first calls `preflight` (fresh primary feeds, deployer gas, sane persona gas) and
/// reverts with a clear message before broadcasting anything. tUSD is minted from the on-chain NAV of each
/// fund plus a 20% margin (non-local chains), only for what a persona still lacks.
/// Idempotent re-run after a partial failure: identities and attestations are re-applied (harmless), gas and
/// tUSD are only topped up to the target, and a persona that already holds its quantity in a fund is skipped.
/// Not covered: the final `finish` (revoke C) and `seedAllowances` are naturally repeatable.
contract Seed is Script {
    uint256 public constant ATTESTED_MAX_USD6 = 100_000e6;
    uint256 public constant DEMO_NAV_USD6 = 20e6;
    uint256 public constant SEEDED_FUNDS = 2;

    /// @dev Extra tUSD on non-local chains, because subscriptions use the real NAV, not the fixed 20.
    uint256 public constant TUSD_MARGIN_BPS = 2000;
    /// @dev Gas the deployer keeps for its own transactions (deploy-side seed txs, submitNav, finish).
    uint256 public constant DEPLOYER_GAS_RESERVE = 0.005 ether;
    uint256 public constant MIN_PERSONA_GAS = 0.0001 ether;

    error OracleKeyMismatch(address oracle, address keyAddress, address signer);

    function personaKey(string memory persona) public pure returns (uint256) {
        return uint256(keccak256(abi.encodePacked("hackglina-persona-", persona)));
    }

    function personaAddress(string memory persona) public pure returns (address) {
        return vm.addr(personaKey(persona));
    }

    /// @dev These are public, valueless test keys only. Never fund or reuse them for real assets.
    /// Whole seed in one call, for tests: personas act through pranks.
    function seed(Deploy.Deployed memory d) public {
        prepare(d);
        subscribeAll(d, false);
        finish(d);
    }

    /// @notice Owner side of the seed: identities, attestations and the tUSD each persona pays.
    function prepare(Deploy.Deployed memory d) public {
        IdentityRegistry registry = IdentityRegistry(d.registry);

        registry.approve(personaAddress("A"), 1);
        registry.approve(personaAddress("B"), 1);
        registry.approve(personaAddress("C"), 1);
        registry.approve(personaAddress("D"), 9);
        registry.approve(personaAddress("E"), 2);

        for (uint256 i; i < d.funds.length; ++i) {
            Attestation(d.funds[i].attestation).attest(
                ATTESTED_MAX_USD6, uint64(block.timestamp + 365 days), "Emissor ficticio"
            );
        }

        // Each persona pays NAV x shares in each seeded fund it has not bought yet, read from the chain
        // (plus a margin off the local chain); A, B, D and E also keep 50,000 tUSD. Only the shortfall is minted.
        MockUSD usd = MockUSD(d.usd);
        (string[4] memory names, uint256[4] memory qtys) = _holders();
        for (uint256 i; i < names.length; ++i) {
            address who = personaAddress(names[i]);
            uint256 need = _pendingCost(d, who, qtys[i]);
            if (block.chainid != 31337) need += need * TUSD_MARGIN_BPS / 10_000;
            if (_isUsdPersona(names[i])) need += 50_000e6;
            uint256 have = usd.balanceOf(who);
            if (have < need) usd.mint(who, need - have);
        }
        // D holds no shares but keeps tUSD.
        address dAddr = personaAddress("D");
        if (usd.balanceOf(dAddr) < 50_000e6) usd.mint(dAddr, 50_000e6 - usd.balanceOf(dAddr));
    }

    function _isUsdPersona(string memory name) private pure returns (bool) {
        bytes32 h = keccak256(bytes(name));
        return h == keccak256("A") || h == keccak256("B") || h == keccak256("E");
    }

    /// @dev tUSD still owed by `who` for `qty` shares in each seeded fund where it holds less than `qty`.
    function _pendingCost(Deploy.Deployed memory d, address who, uint256 qty) private view returns (uint256 cost) {
        for (uint256 j; j < SEEDED_FUNDS; ++j) {
            if (FundToken(d.funds[j].token).balanceOf(who) >= qty) continue;
            (uint256 navUsd6,,) = FundNav(d.funds[j].fundNav).navPerShare();
            if (navUsd6 == 0) navUsd6 = DEMO_NAV_USD6;
            cost += qty * navUsd6;
        }
    }

    /// @notice Checks before broadcasting anything: the primary feeds of every fund are fresh (the same rule
    /// as `FundNav`), the deployer can pay the persona gas top-ups plus its own transactions, and the per-persona
    /// gas target is not trivially low. Reverts with a readable message.
    function preflight(Deploy.Deployed memory d, address deployer, uint256 personaGasWei) public view {
        for (uint256 i; i < d.funds.length; ++i) {
            FundNav.AssetView[] memory views = FundNav(d.funds[i].fundNav).assets();
            for (uint256 j; j < views.length; ++j) {
                require(
                    views[j].fresh,
                    string.concat("Seed: stale primary feed ", vm.toString(views[j].feed), " in fund ", vm.toString(i))
                );
            }
            (, , bool fresh) = FundNav(d.funds[i].fundNav).navPerShare();
            require(fresh, string.concat("Seed: primary NAV not fresh in fund ", vm.toString(i)));
        }
        require(personaGasWei >= MIN_PERSONA_GAS, "Seed: PERSONA_GAS_WEI too low");
        uint256 shortfall = _gasShortfall(personaGasWei);
        require(
            deployer.balance >= shortfall + DEPLOYER_GAS_RESERVE,
            string.concat(
                "Seed: deployer gas balance too low; need ", vm.toString(shortfall + DEPLOYER_GAS_RESERVE),
                " wei, has ", vm.toString(deployer.balance)
            )
        );
    }

    function _gasNames() private pure returns (string[6] memory) {
        return ["A", "B", "C", "D", "E", "oracle"];
    }

    function _gasShortfall(uint256 weiEach) private view returns (uint256 total) {
        string[6] memory names = _gasNames();
        for (uint256 i; i < names.length; ++i) {
            uint256 bal = personaAddress(names[i]).balance;
            if (bal < weiEach) total += weiEach - bal;
        }
    }

    /// @notice The demo supply: 200 shares in each seeded fund (its full authorized capacity), every one bought
    /// through `Subscription.subscribe`.
    /// Needs gas in each persona wallet when `broadcastMode` is true.
    function subscribeAll(Deploy.Deployed memory d, bool broadcastMode) public {
        (string[4] memory names, uint256[4] memory qtys) = _holders();
        for (uint256 i; i < names.length; ++i) {
            if (broadcastMode) vm.startBroadcast(personaKey(names[i]));
            else vm.startPrank(personaAddress(names[i]));
            for (uint256 j; j < SEEDED_FUNDS; ++j) {
                // Already subscribed (re-run after a partial failure; a later transfer must not trigger a re-buy): skip.
                if (FundToken(d.funds[j].token).balanceOf(personaAddress(names[i])) > 0) continue;
                IERC20(d.usd).approve(d.funds[j].subscription, type(uint256).max);
                Subscription(d.funds[j].subscription).subscribe(qtys[i]);
            }
            if (broadcastMode) vm.stopBroadcast();
            else vm.stopPrank();
        }
    }

    /// @notice C holds shares in every fund but is no longer approved.
    function finish(Deploy.Deployed memory d) public {
        IdentityRegistry(d.registry).revoke(personaAddress("C"));
    }

    /// @dev 60 + 30 + 15 + 95 = 200 = `Deploy.SEEDED_AUTHORIZED_SHARES`; each holder stays within 100 shares.
    function _holders() private pure returns (string[4] memory names, uint256[4] memory qtys) {
        names = ["A", "B", "C", "E"];
        qtys = [uint256(60), 30, 15, 95];
    }

    /// @notice The key that signs fallback NAV reports on this chain.
    /// @dev Chain 31337 uses the public persona key. On every other chain the key comes from the
    ///      environment (`ORACLE_PRIVATE_KEY`) and must belong to the oracle's configured signer.
    function oracleKey() public view returns (uint256) {
        if (block.chainid == 31337) return personaKey("oracle");
        return vm.envUint("ORACLE_PRIVATE_KEY");
    }

    /// @notice Publish a fresh signed NAV report on every fund's fallback oracle, valid for the
    /// oracle's own `maxAge` (the longest validity it accepts).
    function submitNav(Deploy.Deployed memory d, uint256 navUsd6) public {
        uint256 key = oracleKey();
        for (uint256 i; i < d.funds.length; ++i) {
            _submitNav(NavOracle(d.funds[i].fallbackOracle), navUsd6, key);
        }
    }

    function _submitNav(NavOracle oracle, uint256 navUsd6, uint256 key) private {
        address keyAddress = vm.addr(key);
        address signer = oracle.signer();
        if (keyAddress != signer) revert OracleKeyMismatch(address(oracle), keyAddress, signer);
        uint64 ts = uint64(block.timestamp);
        uint64 validUntil = ts + oracle.maxAge();
        uint64 nonce = oracle.lastNonce() + 1;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, oracle.digest(navUsd6, ts, validUntil, nonce));
        oracle.submit(navUsd6, ts, validUntil, nonce, abi.encodePacked(r, s, v));
    }

    /// @notice Renew every fund's fallback report (and, on chain 31337, the local mock feeds).
    function refreshFallbacks(Deploy.Deployed memory d, uint256 navUsd6) public {
        if (block.chainid == 31337) refreshFeeds(d);
        submitNav(d, navUsd6);
    }

    /// @notice Entry point: `forge script script/Seed.s.sol --sig "refreshFallbacks()" --broadcast`.
    /// Re-signs a fallback report for every fund in the manifest. Run it before the demo and again
    /// before a day has passed (the report expires after the oracle's `maxAge`).
    function refreshFallbacks() external {
        uint256 privateKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        Deploy.Deployed memory d = readManifest(vm.readFile(path));
        vm.startBroadcast(privateKey);
        refreshFallbacks(d, vm.envOr("FALLBACK_NAV_USD6", DEMO_NAV_USD6));
        vm.stopBroadcast();
    }

    /// @notice Local feeds only (`MockAggregator`): republish each feed's price with `updatedAt = now`.
    function refreshFeeds(Deploy.Deployed memory d) public {
        for (uint256 i; i < d.funds.length; ++i) {
            FundNav.AssetView[] memory views = FundNav(d.funds[i].fundNav).assets();
            for (uint256 j; j < views.length; ++j) {
                MockAggregator(views[j].feed).setRound(views[j].price, block.timestamp);
            }
        }
    }

    /// @notice Approve the market (every fund token and tUSD) and every Subscription (tUSD) from each
    /// demo wallet, locally or through broadcasts.
    function seedAllowances(Deploy.Deployed memory d, bool broadcastMode) public {
        string[4] memory names = ["A", "B", "D", "E"];
        for (uint256 i; i < names.length; ++i) {
            if (broadcastMode) vm.startBroadcast(personaKey(names[i]));
            else vm.startPrank(personaAddress(names[i]));
            IERC20(d.usd).approve(d.market, type(uint256).max);
            for (uint256 j; j < d.funds.length; ++j) {
                FundToken(d.funds[j].token).approve(d.market, type(uint256).max);
                IERC20(d.usd).approve(d.funds[j].subscription, type(uint256).max);
            }
            if (broadcastMode) vm.stopBroadcast();
            else vm.stopPrank();
        }
    }

    /// @notice Tops up native gas of the demo wallets to `weiEach` from the deployer account (only the shortfall).
    function fundPersonaGas(uint256 weiEach) public {
        string[6] memory names = _gasNames();
        for (uint256 i; i < names.length; ++i) {
            address who = personaAddress(names[i]);
            if (who.balance < weiEach) payable(who).transfer(weiEach - who.balance);
        }
    }

    /// @notice Rebuild `Deploy.Deployed` from the flat manifest written by `Deploy.run`.
    function readManifest(string memory json) public pure returns (Deploy.Deployed memory d) {
        d.registry = vm.parseJsonAddress(json, ".registry");
        d.usd = vm.parseJsonAddress(json, ".usd");
        d.market = vm.parseJsonAddress(json, ".market");
        d.factory = vm.parseJsonAddress(json, ".factory");
        d.treasury = vm.parseJsonAddress(json, ".treasury");
        uint256 count = vm.parseJsonUint(json, ".fundCount");
        d.funds = new FundFactory.FundContracts[](count);
        for (uint256 i; i < count; ++i) {
            string memory k = string.concat(".fund", vm.toString(i), "_");
            d.funds[i] = FundFactory.FundContracts({
                token: vm.parseJsonAddress(json, string.concat(k, "token")),
                compliance: vm.parseJsonAddress(json, string.concat(k, "compliance")),
                jurisdiction: vm.parseJsonAddress(json, string.concat(k, "jurisdiction")),
                lockup: vm.parseJsonAddress(json, string.concat(k, "lockup")),
                maxBalance: vm.parseJsonAddress(json, string.concat(k, "maxBalance")),
                fundNav: vm.parseJsonAddress(json, string.concat(k, "fundNav")),
                fallbackOracle: vm.parseJsonAddress(json, string.concat(k, "fallbackOracle")),
                router: vm.parseJsonAddress(json, string.concat(k, "router")),
                attestation: vm.parseJsonAddress(json, string.concat(k, "attestation")),
                subscription: vm.parseJsonAddress(json, string.concat(k, "subscription"))
            });
        }
    }

    function run() external {
        uint256 privateKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        Deploy.Deployed memory d = readManifest(vm.readFile(path));

        uint256 personaGas = vm.envOr("PERSONA_GAS_WEI", uint256(0.002 ether));
        if (block.chainid != 31337) preflight(d, vm.addr(privateKey), personaGas);

        vm.startBroadcast(privateKey);
        if (block.chainid == 31337) refreshFeeds(d);
        prepare(d);
        fundPersonaGas(personaGas);
        submitNav(d, DEMO_NAV_USD6);
        vm.stopBroadcast();

        subscribeAll(d, true);

        vm.startBroadcast(privateKey);
        finish(d);
        vm.stopBroadcast();
        seedAllowances(d, true);
    }
}
