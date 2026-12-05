// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Script} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";
import {FundFactory} from "../src/FundFactory.sol";
import {FundPricingFactory} from "../src/FundPricingFactory.sol";
import {MockAggregator} from "../test/mocks/MockAggregator.sol";

/// @notice Deploys the platform (registry, tUSD, market, factory), the feed allowlist and three demo funds.
/// @dev On chain 31337 the feeds are local `MockAggregator`s with the 29/11/2026 prices; elsewhere the
///      Base Sepolia Chainlink X/USD proxies are used (never the underlying aggregators).
contract Deploy is Script {
    struct Deployed {
        address registry;
        address usd;
        address market;
        address factory;
        address treasury;
        FundFactory.FundContracts[] funds;
    }

    // Feed order used everywhere: ETH, BTC, LINK, wstETH, cbETH.
    uint256 internal constant ETH = 0;
    uint256 internal constant BTC = 1;
    uint256 internal constant LINK = 2;
    uint256 internal constant WSTETH = 3;
    uint256 internal constant CBETH = 4;

    address internal constant ETH_USD = 0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1;
    address internal constant BTC_USD = 0x0FB99723Aee6f420beAD13e6bBB79b7E6F034298;
    address internal constant LINK_USD = 0xb113F5A928BCfF189C998ab20d753a47F9dE5A61;
    address internal constant WSTETH_USD = 0xcdb419E41134A9D88D5673067B33B64D7e21Fb6c;
    address internal constant CBETH_USD = 0x3c65e28D357a37589e1C7C86044a9f44dDC17134;

    uint64 internal constant MAX_AGE_20M = 1800; // heartbeat 1200 s
    uint64 internal constant MAX_AGE_24H = 93_600; // heartbeat 86400 s

    uint256 public constant INITIAL_NAV_USD6 = 20e6;
    uint256 public constant AUTHORIZED_SHARES = 1000;
    uint64 public constant LOCKUP_SECONDS = 180;
    uint16 public constant MAX_BPS = 1000;
    /// @dev Funds 0 and 1 are small and fully subscribed by the four seeded holders (A 60, B 30, C 15, E 95).
    /// 200 shares at 50% keep the per-wallet limit at 100 shares, the same absolute limit as a 1000-share fund at 10%.
    uint256 public constant SEEDED_AUTHORIZED_SHARES = 200;
    uint16 public constant SEEDED_MAX_BPS = 5000;
    uint64 public constant FALLBACK_MAX_AGE = 1 days;

    function baseSepoliaFeeds() public pure returns (address[5] memory) {
        return [ETH_USD, BTC_USD, LINK_USD, WSTETH_USD, CBETH_USD];
    }

    /// @notice Local feeds with the 29/11/2026 prices (8 decimals); `Seed.refreshFeeds` keeps them fresh.
    function deployMockFeeds() public returns (address[5] memory feeds) {
        int256[5] memory prices = [int256(1663.56e8), 60_246e8, 9.26e8, 2077.82e8, 1902.68e8];
        for (uint256 i; i < 5; ++i) {
            MockAggregator feed = new MockAggregator(8);
            feed.setRound(prices[i], block.timestamp);
            feeds[i] = address(feed);
        }
    }

    function feedMaxAges() public pure returns (uint64[5] memory) {
        return [MAX_AGE_20M, MAX_AGE_20M, MAX_AGE_20M, MAX_AGE_24H, MAX_AGE_24H];
    }

    function deployAll(address owner, address oracleSigner, address treasury, address[5] memory feeds)
        public
        returns (Deployed memory d)
    {
        IdentityRegistry registry = new IdentityRegistry(owner);
        MockUSD usd = new MockUSD();
        usd.transferOwnership(owner);
        SecondaryMarket market = new SecondaryMarket(owner, usd, treasury);
        FundFactory factory = new FundFactory(owner, registry, market, IERC20(address(usd)), treasury);
        market.setFactory(address(factory));
        factory.setPricingFactory(new FundPricingFactory(address(factory)));

        uint64[5] memory maxAges = feedMaxAges();
        for (uint256 i; i < 5; ++i) {
            factory.setFeed(feeds[i], maxAges[i]);
        }

        d.registry = address(registry);
        d.usd = address(usd);
        d.market = address(market);
        d.factory = address(factory);
        d.treasury = treasury;
        d.funds = _createDemoFunds(factory, feeds, oracleSigner);
    }

    /// @notice (0) "Cripto Blue-chip" CBC: ETH 50%, BTC 30%, LINK 20%; (1) "ETH Staking" ETHS: ETH 40%,
    /// wstETH 30%, cbETH 30%; (2) "Bitcoin Core" BTCC: BTC 60%, ETH 25%, LINK 15%. All launch at a
    /// 20 USD share value; CBC and ETHS are small (200 authorized shares, 50% per wallet) so four personas fill
    /// them, BTCC stays open with 1000 authorized shares and a 10% limit. The weights are the target composition.
    function _createDemoFunds(FundFactory factory, address[5] memory feeds, address oracleSigner)
        internal
        returns (FundFactory.FundContracts[] memory out)
    {
        out = new FundFactory.FundContracts[](3);
        FundFactory.CreateParams memory p = _params(
            "Cripto Blue-chip", "CBC", [feeds[ETH], feeds[BTC], feeds[LINK]], [uint16(5000), 3000, 2000],
            [uint8(18), 8, 18], oracleSigner
        );
        p.authorizedShares = SEEDED_AUTHORIZED_SHARES;
        p.maxBps = SEEDED_MAX_BPS;
        out[0] = factory.createFund(p);
        p = _params(
            "ETH Staking", "ETHS", [feeds[ETH], feeds[WSTETH], feeds[CBETH]], [uint16(4000), 3000, 3000],
            [uint8(18), 18, 18], oracleSigner
        );
        p.authorizedShares = SEEDED_AUTHORIZED_SHARES;
        p.maxBps = SEEDED_MAX_BPS;
        out[1] = factory.createFund(p);
        out[2] = factory.createFund(
            _params(
                "Bitcoin Core", "BTCC", [feeds[BTC], feeds[ETH], feeds[LINK]], [uint16(6000), 2500, 1500],
                [uint8(8), 18, 18], oracleSigner
            )
        );
    }

    function _params(
        string memory name,
        string memory symbol,
        address[3] memory basketFeeds,
        uint16[3] memory weightsBps,
        uint8[3] memory assetDecimals,
        address oracleSigner
    ) internal pure returns (FundFactory.CreateParams memory p) {
        FundFactory.BasketItem[] memory basket = new FundFactory.BasketItem[](3);
        for (uint256 i; i < 3; ++i) {
            address feed = basketFeeds[i];
            basket[i] = FundFactory.BasketItem({
                feed: feed, weightBps: weightsBps[i], assetDecimals: assetDecimals[i]
            });
        }
        uint8[] memory jurisdictions = new uint8[](2);
        jurisdictions[0] = 1;
        jurisdictions[1] = 2;
        p = FundFactory.CreateParams({
            name: name,
            symbol: symbol,
            basket: basket,
            lockupSeconds: LOCKUP_SECONDS,
            maxBps: MAX_BPS,
            jurisdictions: jurisdictions,
            fallbackSigner: oracleSigner,
            fallbackMaxAge: FALLBACK_MAX_AGE,
            authorizedShares: AUTHORIZED_SHARES,
            initialNavUsd6: INITIAL_NAV_USD6
        });
    }

    /// @notice Fallback signer and treasury addresses for this chain.
    /// @dev Chain 31337 (local anvil) uses the public persona-derived keys, which anyone can read in
    ///      this repository. On every other chain both addresses come from the environment
    ///      (`ORACLE_SIGNER`, `TREASURY`) so that no public key can sign NAV reports or hold fees.
    function resolveRoles() public view returns (address oracleSigner, address treasury) {
        if (block.chainid == 31337) {
            oracleSigner = vm.addr(uint256(keccak256(abi.encodePacked("hackglina-persona-oracle"))));
            treasury = vm.addr(uint256(keccak256(abi.encodePacked("hackglina-persona-treasury"))));
        } else {
            oracleSigner = vm.envAddress("ORACLE_SIGNER");
            treasury = vm.envAddress("TREASURY");
        }
    }

    /// @notice Feeds for this chain: local mocks on 31337, the Chainlink proxies on Base Sepolia (84532).
    /// @dev Any other chain reverts: the Base Sepolia addresses mean nothing elsewhere.
    function feedsForChain() public returns (address[5] memory) {
        if (block.chainid == 31337) return deployMockFeeds();
        require(
            block.chainid == 84532,
            string.concat("Deploy: unsupported chain id ", vm.toString(block.chainid), " (only 31337 and 84532)")
        );
        return baseSepoliaFeeds();
    }

    function run() external returns (Deployed memory d) {
        uint256 privateKey = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address owner = vm.addr(privateKey);
        (address oracleSigner, address treasury) = resolveRoles();
        vm.startBroadcast(privateKey);
        address[5] memory feeds = feedsForChain();
        d = deployAll(owner, oracleSigner, treasury, feeds);
        vm.stopBroadcast();
        _writeManifest(d);
    }

    function _writeManifest(Deployed memory d) internal {
        string memory root = "deployment";
        vm.serializeAddress(root, "registry", d.registry);
        vm.serializeAddress(root, "usd", d.usd);
        vm.serializeAddress(root, "market", d.market);
        vm.serializeAddress(root, "factory", d.factory);
        vm.serializeAddress(root, "treasury", d.treasury);
        string memory json = vm.serializeUint(root, "fundCount", d.funds.length);
        for (uint256 i; i < d.funds.length; ++i) {
            json = _serializeFund(root, i, d.funds[i]);
        }
        vm.writeJson(json, string.concat("deployments/", vm.toString(block.chainid), ".json"));
    }

    function _serializeFund(string memory root, uint256 i, FundFactory.FundContracts memory f)
        internal
        returns (string memory json)
    {
        string memory k = string.concat("fund", vm.toString(i), "_");
        vm.serializeAddress(root, string.concat(k, "token"), f.token);
        vm.serializeAddress(root, string.concat(k, "compliance"), f.compliance);
        vm.serializeAddress(root, string.concat(k, "lockup"), f.lockup);
        vm.serializeAddress(root, string.concat(k, "fundNav"), f.fundNav);
        vm.serializeAddress(root, string.concat(k, "fallbackOracle"), f.fallbackOracle);
        vm.serializeAddress(root, string.concat(k, "router"), f.router);
        vm.serializeAddress(root, string.concat(k, "attestation"), f.attestation);
        vm.serializeAddress(root, string.concat(k, "subscription"), f.subscription);
        vm.serializeAddress(root, string.concat(k, "maxBalance"), f.maxBalance);
        json = vm.serializeAddress(root, string.concat(k, "jurisdiction"), f.jurisdiction);
    }
}
