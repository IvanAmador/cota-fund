// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {Seed} from "../script/Seed.s.sol";
import {IdentityRegistry} from "../src/IdentityRegistry.sol";
import {ModularCompliance} from "../src/ModularCompliance.sol";
import {FundToken} from "../src/FundToken.sol";
import {Codes, TransferRestricted} from "../src/Codes.sol";
import {Failure} from "../src/ICompliance.sol";
import {JurisdictionModule} from "../src/modules/JurisdictionModule.sol";
import {LockupModule} from "../src/modules/LockupModule.sol";
import {MaxBalanceModule} from "../src/modules/MaxBalanceModule.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {NavOracle} from "../src/NavOracle.sol";
import {NavRouter} from "../src/NavRouter.sol";
import {FundNav} from "../src/FundNav.sol";
import {INavSource} from "../src/INavSource.sol";
import {Attestation} from "../src/Attestation.sol";
import {SecondaryMarket} from "../src/SecondaryMarket.sol";
import {FundFactory} from "../src/FundFactory.sol";

contract DeployTest is Test {
    Deploy private deployer;
    Seed private seeder;
    address[5] private feeds;

    address private registryAddr;
    address private usdAddr;
    address private marketAddr;
    address private factoryAddr;
    address private treasuryAddr;
    FundFactory.FundContracts[] private funds;

    function setUp() public {
        deployer = new Deploy();
        seeder = new Seed();
        feeds = deployer.deployMockFeeds();
        Deploy.Deployed memory d = deployer.deployAll(
            address(deployer), seeder.personaAddress("oracle"), seeder.personaAddress("treasury"), feeds
        );
        registryAddr = d.registry;
        usdAddr = d.usd;
        marketAddr = d.market;
        factoryAddr = d.factory;
        treasuryAddr = d.treasury;
        for (uint256 i; i < d.funds.length; ++i) funds.push(d.funds[i]);
        _seedForTest();
    }

    function _d() private view returns (Deploy.Deployed memory d) {
        d.registry = registryAddr;
        d.usd = usdAddr;
        d.market = marketAddr;
        d.factory = factoryAddr;
        d.treasury = treasuryAddr;
        d.funds = funds;
    }

    function _seedForTest() private {
        vm.startPrank(address(deployer));
        IdentityRegistry(registryAddr).transferOwnership(address(seeder));
        MockUSD(usdAddr).transferOwnership(address(seeder));
        for (uint256 i; i < funds.length; ++i) {
            FundFactory.FundContracts memory f = funds[i];
            FundToken(f.token).transferOwnership(address(seeder));
            ModularCompliance(f.compliance).transferOwnership(address(seeder));
            JurisdictionModule(f.jurisdiction).transferOwnership(address(seeder));
            LockupModule(f.lockup).transferOwnership(address(seeder));
            MaxBalanceModule(f.maxBalance).transferOwnership(address(seeder));
            NavOracle(f.fallbackOracle).transferOwnership(address(seeder));
            Attestation(f.attestation).transferOwnership(address(seeder));
        }
        vm.stopPrank();

        Deploy.Deployed memory d = _d();
        seeder.refreshFeeds(d);
        seeder.seed(d);
        seeder.submitNav(d, 20e6);
        seeder.seedAllowances(d, false);
    }

    function _revertCode(bytes memory reason) private pure returns (uint8 code) {
        assembly {
            code := mload(add(reason, 36))
        }
    }

    function _moduleAt(address compliance, uint256 i) private view returns (address) {
        // ModularCompliance keeps its private module array at storage slot 1.
        bytes32 slot = bytes32(uint256(1));
        return address(uint160(uint256(vm.load(compliance, bytes32(uint256(keccak256(abi.encode(slot))) + i)))));
    }

    function test_DeployCreatesThreeFundsWithTargetNav() public view {
        assertEq(funds.length, 3);
        assertEq(FundToken(funds[0].token).name(), "Cripto Blue-chip");
        assertEq(FundToken(funds[0].token).symbol(), "CBC");
        assertEq(FundToken(funds[1].token).name(), "ETH Staking");
        assertEq(FundToken(funds[1].token).symbol(), "ETHS");
        assertEq(FundToken(funds[2].token).name(), "Bitcoin Core");
        assertEq(FundToken(funds[2].token).symbol(), "BTCC");

        address[3] memory blueChip = [feeds[0], feeds[1], feeds[2]];
        address[3] memory staking = [feeds[0], feeds[3], feeds[4]];
        address[3] memory bitcoinCore = [feeds[1], feeds[0], feeds[2]];
        address[3][3] memory baskets = [blueChip, staking, bitcoinCore];
        for (uint256 i; i < 3; ++i) {
            (uint256 navUsd6,, bool fresh, INavSource.Source source) = NavRouter(funds[i].router).navWithSource();
            assertTrue(fresh);
            assertEq(uint256(source), uint256(INavSource.Source.PRIMARY_CHAINLINK));
            assertEq(navUsd6, 20e6); // NAV is invariant under subscription: shares are bought at 20 USD

            FundNav.AssetView[] memory views = FundNav(funds[i].fundNav).assets();
            assertEq(views.length, 3);
            for (uint256 j; j < 3; ++j) {
                assertEq(views[j].feed, baskets[i][j]);
                assertTrue(views[j].fresh);
            }
        }

        // Weights 50/30/20 and 40/30/30 of the 4,000 USD paid by the 200 seeded shares.
        FundNav.AssetView[] memory cbc = FundNav(funds[0].fundNav).assets();
        assertApproxEqRel(cbc[0].valueUsd6, 2_000e6, 0.0001e18);
        assertApproxEqRel(cbc[1].valueUsd6, 1_200e6, 0.0001e18);
        assertApproxEqRel(cbc[2].valueUsd6, 800e6, 0.0001e18);
        FundNav.AssetView[] memory eths = FundNav(funds[1].fundNav).assets();
        assertApproxEqRel(eths[0].valueUsd6, 1_600e6, 0.0001e18);
        assertApproxEqRel(eths[1].valueUsd6, 1_200e6, 0.0001e18);
        assertApproxEqRel(eths[2].valueUsd6, 1_200e6, 0.0001e18);

        // The fund holds the money: PL equals what was paid; the physical cash is everything paid.
        for (uint256 i; i < 2; ++i) {
            FundNav fn = FundNav(funds[i].fundNav);
            assertEq(fn.plUsd6(), 4_000e6);
            assertEq(fn.physicalCashUsd6(), 4_000e6);
            assertEq(fn.cashUsd6() + _positions(fn), 4_000e6);
            assertEq(fn.authorizedShares(), 200);
            assertEq(fn.initialNavUsd6(), 20e6);
        }
    }

    function _positions(FundNav fn) private view returns (uint256 value) {
        (value,,) = fn.positionsValueUsd6();
    }

    function test_DeployWiresMarketFactory() public view {
        SecondaryMarket market = SecondaryMarket(marketAddr);
        FundFactory factory = FundFactory(factoryAddr);
        assertEq(market.factory(), factoryAddr);
        assertEq(market.owner(), address(deployer));
        assertEq(address(market.usd()), usdAddr);
        assertEq(market.treasury(), treasuryAddr);
        assertEq(market.penaltyAgeSecs(), 600);
        assertEq(factory.owner(), address(deployer));
        assertEq(address(factory.registry()), registryAddr);
        assertEq(address(factory.market()), marketAddr);
        assertEq(factory.fundCount(), 3);

        uint64[5] memory maxAges = [uint64(1800), 1800, 1800, 93_600, 93_600];
        for (uint256 i; i < 5; ++i) {
            (bool allowed, uint8 decimals, uint64 maxAge) = factory.feedInfo(feeds[i]);
            assertTrue(allowed);
            assertEq(decimals, 8);
            assertEq(maxAge, maxAges[i]);
        }

        for (uint256 i; i < funds.length; ++i) {
            FundFactory.FundContracts memory f = funds[i];
            assertEq(factory.fundAt(i).token, f.token);
            SecondaryMarket.FundInfo memory info = market.fundInfo(f.token);
            assertTrue(info.registered);
            assertEq(address(info.nav), f.router);
            assertEq(address(info.lockup), f.lockup);

            ModularCompliance compliance = ModularCompliance(f.compliance);
            assertEq(compliance.token(), f.token);
            assertEq(address(compliance.registry()), registryAddr);
            assertEq(uint256(vm.load(f.compliance, bytes32(uint256(1)))), 3);
            assertEq(_moduleAt(f.compliance, 0), f.jurisdiction);
            assertEq(_moduleAt(f.compliance, 1), f.lockup);
            assertEq(_moduleAt(f.compliance, 2), f.maxBalance);
            assertEq(FundToken(f.token).issuer(), f.subscription);
            assertTrue(JurisdictionModule(f.jurisdiction).allowed(1));
            assertTrue(JurisdictionModule(f.jurisdiction).allowed(2));
            assertTrue(!JurisdictionModule(f.jurisdiction).allowed(9));
            assertEq(LockupModule(f.lockup).lockupSeconds(), 180);
            assertEq(NavOracle(f.fallbackOracle).signer(), seeder.personaAddress("oracle"));
        }
    }

    function test_SeedMatchesPersonasPerFund() public view {
        IdentityRegistry registry = IdentityRegistry(registryAddr);
        for (uint256 i; i < funds.length; ++i) {
            FundToken token = FundToken(funds[i].token);
            if (i < seeder.SEEDED_FUNDS()) {
                assertEq(token.totalSupply(), 200);
                assertEq(token.balanceOf(seeder.personaAddress("A")), 60);
                assertEq(token.balanceOf(seeder.personaAddress("B")), 30);
                assertEq(token.balanceOf(seeder.personaAddress("C")), 15);
                assertEq(token.balanceOf(seeder.personaAddress("D")), 0);
                assertEq(token.balanceOf(seeder.personaAddress("E")), 95);
                // Seeded funds are full with only A, B, C and E: 100 shares per wallet at 50% of 200.
                assertEq(MaxBalanceModule(funds[i].maxBalance).maxBps(), 5000);
            } else {
                assertEq(token.totalSupply(), 0);
                assertEq(MaxBalanceModule(funds[i].maxBalance).maxBps(), 1000);
            }

            Attestation attestation = Attestation(funds[i].attestation);
            assertTrue(attestation.valid());
            assertEq(attestation.maxValueUsd6(), 100_000e6);
            assertEq(attestation.validUntil(), block.timestamp + 365 days);
            assertEq(attestation.issuerLabel(), "Emissor ficticio");

            (uint256 navUsd6,, bool fresh) = NavOracle(funds[i].fallbackOracle).navPerShare();
            assertEq(navUsd6, 20e6);
            assertTrue(fresh);
        }
        assertTrue(registry.isApproved(seeder.personaAddress("A")));
        assertTrue(registry.isApproved(seeder.personaAddress("B")));
        assertTrue(registry.isApproved(seeder.personaAddress("D")));
        assertTrue(registry.isApproved(seeder.personaAddress("E")));
        assertEq(registry.jurisdictionOf(seeder.personaAddress("A")), 1);
        assertEq(registry.jurisdictionOf(seeder.personaAddress("E")), 2);
        assertEq(registry.jurisdictionOf(seeder.personaAddress("D")), 9);
        assertTrue(!registry.isApproved(seeder.personaAddress("C")));
    }

    function test_ThirdFundIsOpenAfterSeed() public view {
        FundToken token = FundToken(funds[2].token);
        assertEq(token.symbol(), "BTCC");
        assertEq(token.totalSupply(), 0);
        assertEq(FundNav(funds[2].fundNav).authorizedShares(), 1000);
        assertTrue(Attestation(funds[2].attestation).valid());
    }

    function test_SeededFundsStayFullySubscribed() public view {
        for (uint256 i; i < 2; ++i) {
            assertEq(FundToken(funds[i].token).totalSupply(), FundNav(funds[i].fundNav).authorizedShares());
        }
    }

    function test_SeedApprovalsPerFundToken() public view {
        MockUSD usd = MockUSD(usdAddr);
        string[4] memory names = ["A", "B", "D", "E"];
        for (uint256 i; i < names.length; ++i) {
            address wallet = seeder.personaAddress(names[i]);
            assertEq(usd.balanceOf(wallet), 50_000e6);
            assertEq(usd.allowance(wallet, marketAddr), type(uint256).max);
            for (uint256 j; j < funds.length; ++j) {
                assertEq(FundToken(funds[j].token).allowance(wallet, marketAddr), type(uint256).max);
                assertEq(usd.allowance(wallet, funds[j].subscription), type(uint256).max);
            }
        }
    }

    function test_PersonaAddressIsDerivedFromItsPublicKey() public view {
        string[5] memory names = ["A", "B", "C", "D", "E"];
        for (uint256 i; i < names.length; ++i) {
            assertEq(seeder.personaAddress(names[i]), vm.addr(seeder.personaKey(names[i])));
        }
    }

    function test_SeededTransfersRespectGraceJurisdictionAndConcentration() public {
        for (uint256 i; i < seeder.SEEDED_FUNDS(); ++i) {
            _assertTransferRules(FundToken(funds[i].token));
        }
    }

    function _assertTransferRules(FundToken token) private {
        address a = seeder.personaAddress("A");
        address b = seeder.personaAddress("B");
        address e = seeder.personaAddress("E");
        address c = seeder.personaAddress("C");
        address dPersona = seeder.personaAddress("D");
        uint256 start = vm.getBlockTimestamp();

        vm.prank(a);
        assertTrue(!token.tryTransfer(b, 1));
        vm.warp(start + 181);
        vm.prank(a);
        assertTrue(token.tryTransfer(b, 1));

        // Issuance goes through Subscription only; the compliance preview answers for a mint.
        Failure[] memory cFailures = token.preview(address(0), c, 1);
        assertEq(cFailures[0].code, Codes.RECIPIENT_NOT_APPROVED);
        Failure[] memory dFailures = token.preview(address(0), dPersona, 1);
        assertEq(dFailures[0].code, Codes.JURISDICTION_NOT_ALLOWED);

        // E holds 95 and the per-wallet limit is 100 shares in every seeded fund.
        vm.prank(a);
        assertTrue(token.tryTransfer(e, 6) == false);
        vm.prank(a);
        assertTrue(token.tryTransfer(e, 5));
        vm.warp(start);
    }

    function test_FullScenarioOfferAcceptAndRefusal() public {
        vm.warp(block.timestamp + 181);
        _settleFirstOffer(funds[1].token);
        _assertRevokedBuyerRefused(funds[1].token);
        // The other fund is untouched by the trade.
        assertEq(FundToken(funds[0].token).balanceOf(seeder.personaAddress("A")), 60);
        assertEq(FundToken(funds[0].token).balanceOf(seeder.personaAddress("B")), 30);
    }

    function _settleFirstOffer(address fundToken) private {
        SecondaryMarket market = SecondaryMarket(marketAddr);
        FundToken fund = FundToken(fundToken);
        MockUSD usd = MockUSD(usdAddr);
        address a = seeder.personaAddress("A");
        address b = seeder.personaAddress("B");
        uint256 expiry = block.timestamp + 1 days;

        vm.prank(a);
        uint256 id = market.createSell(fundToken, 10, 20e6, uint64(expiry));
        SecondaryMarket.Quote memory q = market.quote(id, b);
        uint256 aUsdBefore = usd.balanceOf(a);
        uint256 bUsdBefore = usd.balanceOf(b);
        uint256 treasuryBefore = usd.balanceOf(treasuryAddr);
        vm.prank(b);
        assertTrue(market.acceptWithLimits(id, q.buyerPays, q.sellerReceives));
        assertEq(uint256(market.status(id)), uint256(SecondaryMarket.Status.Settled));
        assertEq(fund.balanceOf(a), 50);
        assertEq(fund.balanceOf(b), 40);
        assertEq(usd.balanceOf(a), aUsdBefore + q.sellerReceives);
        assertEq(usd.balanceOf(b), bUsdBefore - q.buyerPays);
        assertEq(usd.balanceOf(treasuryAddr), treasuryBefore + q.treasuryAmount);
    }

    function _assertRevokedBuyerRefused(address fundToken) private {
        SecondaryMarket market = SecondaryMarket(marketAddr);
        address a = seeder.personaAddress("A");
        address b = seeder.personaAddress("B");
        uint64 expiry = uint64(block.timestamp + 1 days);
        vm.prank(a);
        uint256 id2 = market.createSell(fundToken, 5, 20e6, expiry);
        vm.prank(address(seeder));
        IdentityRegistry(registryAddr).revoke(b);
        uint256[4] memory beforeBalances = [
            FundToken(fundToken).balanceOf(a),
            FundToken(fundToken).balanceOf(b),
            MockUSD(usdAddr).balanceOf(a),
            MockUSD(usdAddr).balanceOf(b)
        ];
        vm.expectEmit(true, true, false, true, address(market));
        emit SecondaryMarket.SettlementRefused(id2, fundToken, 2, 0);
        vm.prank(b);
        assertTrue(!market.accept(id2));
        assertEq(uint256(market.status(id2)), uint256(SecondaryMarket.Status.Open));
        assertEq(FundToken(fundToken).balanceOf(a), beforeBalances[0]);
        assertEq(FundToken(fundToken).balanceOf(b), beforeBalances[1]);
        assertEq(MockUSD(usdAddr).balanceOf(a), beforeBalances[2]);
        assertEq(MockUSD(usdAddr).balanceOf(b), beforeBalances[3]);
    }

    function test_StaleNavBlocksNewOrders() public {
        // Past every mock feed's maxAge and the fallback report's validity (the oracle's maxAge, 1 day).
        vm.warp(block.timestamp + deployer.FALLBACK_MAX_AGE() + 1);
        for (uint256 i; i < funds.length; ++i) {
            (,, bool fresh) = NavRouter(funds[i].router).navPerShare();
            assertTrue(!fresh);
            vm.prank(seeder.personaAddress("A"));
            vm.expectRevert(abi.encodeWithSelector(TransferRestricted.selector, Codes.ORACLE_STALE, 0));
            SecondaryMarket(marketAddr).createSell(funds[i].token, 10, 20e6, uint64(block.timestamp + 1 days));
        }
    }

    function test_FallbackCoversStaleFeedsUntilRefresh() public {
        // ETH feed older than 1800 s: primary stale, the signed fallback (valid 3600 s) takes over.
        vm.warp(block.timestamp + 1801);
        for (uint256 i; i < funds.length; ++i) {
            (uint256 navUsd6,, bool fresh, INavSource.Source source) = NavRouter(funds[i].router).navWithSource();
            assertTrue(fresh);
            assertEq(uint256(source), uint256(INavSource.Source.FALLBACK_SIGNED));
            assertEq(navUsd6, 20e6);
        }
        seeder.refreshFeeds(_d());
        for (uint256 i; i < funds.length; ++i) {
            (,, bool fresh, INavSource.Source source) = NavRouter(funds[i].router).navWithSource();
            assertTrue(fresh);
            assertEq(uint256(source), uint256(INavSource.Source.PRIMARY_CHAINLINK));
        }
    }

    function test_LocalRolesArePersonaDerived() public view {
        assertEq(block.chainid, 31337);
        (address oracleSigner, address treasury) = deployer.resolveRoles();
        assertEq(oracleSigner, seeder.personaAddress("oracle"));
        assertEq(treasury, seeder.personaAddress("treasury"));
        assertEq(seeder.oracleKey(), seeder.personaKey("oracle"));
    }

    function test_FeedsForChainRejectsUnsupportedChains() public {
        vm.chainId(1);
        vm.expectRevert(bytes("Deploy: unsupported chain id 1 (only 31337 and 84532)"));
        deployer.feedsForChain();
        vm.chainId(84532);
        address[5] memory expected = deployer.baseSepoliaFeeds();
        address[5] memory got = deployer.feedsForChain();
        for (uint256 i; i < 5; ++i) assertEq(got[i], expected[i]);
    }

    function test_PreflightPassesWithFreshFeedsAndGas() public {
        address dep = makeAddr("deployer-gas");
        vm.deal(dep, 1 ether);
        seeder.preflight(_d(), dep, 0.002 ether);
    }

    function test_PreflightRejectsStaleFeedLowGasAndTinyPersonaGas() public {
        address dep = makeAddr("deployer-gas");
        vm.deal(dep, 1 ether);
        vm.expectRevert(bytes("Seed: PERSONA_GAS_WEI too low"));
        seeder.preflight(_d(), dep, 1);

        address poor = makeAddr("poor-deployer");
        vm.expectRevert();
        seeder.preflight(_d(), poor, 0.002 ether);

        vm.warp(block.timestamp + 2 days);
        vm.expectRevert();
        seeder.preflight(_d(), dep, 0.002 ether);
    }

    function test_SeedRerunAfterPartialFailureIsIdempotent() public {
        Deploy.Deployed memory d = _d();
        address a = seeder.personaAddress("A");
        uint256 usdBefore = MockUSD(usdAddr).balanceOf(a);
        uint256 supplyBefore = FundToken(funds[0].token).totalSupply();
        seeder.prepare(d);
        seeder.subscribeAll(d, false);
        assertEq(FundToken(funds[0].token).totalSupply(), supplyBefore);
        assertEq(MockUSD(usdAddr).balanceOf(a), usdBefore);
    }

    function test_NonLocalRolesComeFromEnv() public {
        address envSigner = makeAddr("env-oracle-signer");
        address envTreasury = makeAddr("env-treasury");
        vm.setEnv("ORACLE_SIGNER", vm.toString(envSigner));
        vm.setEnv("TREASURY", vm.toString(envTreasury));
        vm.chainId(84532);
        (address oracleSigner, address treasury) = deployer.resolveRoles();
        assertEq(oracleSigner, envSigner);
        assertEq(treasury, envTreasury);
        assertTrue(oracleSigner != seeder.personaAddress("oracle"));
        assertTrue(treasury != seeder.personaAddress("treasury"));
    }

    function test_NonLocalSeedSignsWithEnvKeyMatchingSigner() public {
        (address realSigner, uint256 realKey) = makeAddrAndKey("testnet-oracle");
        for (uint256 i; i < funds.length; ++i) {
            vm.prank(address(seeder));
            NavOracle(funds[i].fallbackOracle).setSigner(realSigner);
        }
        vm.chainId(84532);

        // A key that does not match the oracle's signer is refused before anything is signed.
        uint256 wrongKey = seeder.personaKey("oracle");
        vm.setEnv("ORACLE_PRIVATE_KEY", vm.toString(wrongKey));
        vm.expectRevert(
            abi.encodeWithSelector(
                Seed.OracleKeyMismatch.selector, funds[0].fallbackOracle, vm.addr(wrongKey), realSigner
            )
        );
        seeder.submitNav(_d(), 21e6);

        vm.setEnv("ORACLE_PRIVATE_KEY", vm.toString(realKey));
        assertEq(seeder.oracleKey(), realKey);
        seeder.submitNav(_d(), 21e6);
        for (uint256 i; i < funds.length; ++i) {
            (uint256 navUsd6,, bool fresh) = NavOracle(funds[i].fallbackOracle).navPerShare();
            assertEq(navUsd6, 21e6);
            assertTrue(fresh);
        }
    }

    function test_FallbackLastsTheOracleMaxAge() public {
        uint256 start = block.timestamp;
        uint64 maxAge = NavOracle(funds[0].fallbackOracle).maxAge();
        assertEq(maxAge, deployer.FALLBACK_MAX_AGE());
        vm.warp(start + maxAge);
        for (uint256 i; i < funds.length; ++i) {
            (,, bool fresh, INavSource.Source source) = NavRouter(funds[i].router).navWithSource();
            assertTrue(fresh);
            assertEq(uint256(source), uint256(INavSource.Source.FALLBACK_SIGNED));
        }
        vm.warp(start + maxAge + 1);
        for (uint256 i; i < funds.length; ++i) {
            (,, bool fresh) = NavRouter(funds[i].router).navPerShare();
            assertTrue(!fresh);
        }
    }

    function test_RefreshFallbacksRenewsEveryFund() public {
        vm.warp(block.timestamp + 3 days);
        seeder.refreshFallbacks(_d(), 20e6);
        for (uint256 i; i < funds.length; ++i) {
            NavOracle oracle = NavOracle(funds[i].fallbackOracle);
            (uint256 navUsd6,, bool fresh) = oracle.navPerShare();
            assertEq(navUsd6, 20e6);
            assertTrue(fresh);
            assertEq(oracle.lastNonce(), 2);
            // Local mock feeds were republished too, so the primary is back.
            (,, bool routerFresh, INavSource.Source source) = NavRouter(funds[i].router).navWithSource();
            assertTrue(routerFresh);
            assertEq(uint256(source), uint256(INavSource.Source.PRIMARY_CHAINLINK));
        }
        // Primary lapses again: the renewed fallback covers the market.
        vm.warp(block.timestamp + 1801);
        for (uint256 i; i < funds.length; ++i) {
            (,, bool fresh, INavSource.Source source) = NavRouter(funds[i].router).navWithSource();
            assertTrue(fresh);
            assertEq(uint256(source), uint256(INavSource.Source.FALLBACK_SIGNED));
        }
    }

    function test_SubmitNavAgainRefreshes() public {
        vm.warp(block.timestamp + 3601);
        seeder.submitNav(_d(), 21e6);
        for (uint256 i; i < funds.length; ++i) {
            NavOracle oracle = NavOracle(funds[i].fallbackOracle);
            (uint256 navUsd6,, bool fresh) = oracle.navPerShare();
            assertEq(navUsd6, 21e6);
            assertTrue(fresh);
            assertEq(oracle.lastNonce(), 2);
        }
    }
}
