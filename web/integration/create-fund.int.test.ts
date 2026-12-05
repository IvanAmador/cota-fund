// Requer Anvil na porta 8545 com Deploy + Seed executados.
// Rodar com: D9_ANVIL_INTEGRATION=1 npx vitest run --config integration/vitest.config.ts integration/create-fund.int.test.ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chain, publicClient } from "@/lib/chain";
import { contractAddress } from "@/lib/contracts/clients";
import { AttestationAbi, FundFactoryAbi, FundNavReadAbi, IdentityRegistryAbi, MockUSDAbi, SubscriptionAbi } from "@/lib/contracts/f5-abi";
import { FundTokenAbi } from "@/lib/generated/abis";
import { demoOracleAddress, personaAddress, personaKey } from "@/lib/personas";

const enabled = process.env.D9_ANVIL_INTEGRATION === "1";
const deployer = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");

describe.skipIf(!enabled)("criação de fundo no Anvil", () => {
  // O teste cria um fundo real; o snapshot desfaz isso para o catálogo ficar só com os 2 fundos do seed.
  const testClient = createTestClient({ chain, mode: "anvil", transport: http() });
  let snapshotId: `0x${string}`;
  beforeEach(async () => { snapshotId = await testClient.snapshot(); });
  afterEach(async () => { await testClient.revert({ id: snapshotId }); });

  it("cria um fundo 25/25, e a primeira subscrição passa a 100% do teto sem mudar o NAV", async () => {
    const client = publicClient();
    const factory = contractAddress("factory");
    const before = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundCount" });
    const seedAssets = await client.readContract({ address: contractAddress("fund0_fundNav"), abi: FundNavReadAbi, functionName: "assets" });
    const wallet = createWalletClient({ account: deployer, chain, transport: http() });
    const hash = await wallet.writeContract({
      address: factory,
      abi: FundFactoryAbi,
      functionName: "createFund",
      args: [{
        name: "Fundo Integração",
        symbol: "INTG",
        basket: [
          { feed: seedAssets[0].feed, weightBps: 2500, assetDecimals: 18 },
          { feed: seedAssets[1].feed, weightBps: 2500, assetDecimals: 8 },
        ],
        lockupSeconds: 180n,
        maxBps: 10_000,
        jurisdictions: [1, 2],
        fallbackSigner: demoOracleAddress(),
        fallbackMaxAge: 86_400n,
        authorizedShares: 100n,
        initialNavUsd6: 10_000_000n,
      }],
    });
    const receipt = await client.waitForTransactionReceipt({ hash });
    expect(receipt.status).toBe("success");
    const after = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundCount" });
    expect(after).toBe(before + 1n);

    const created = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundAt", args: [before] });
    const registry = contractAddress("registry");
    const usd = contractAddress("usd");
    const buyer = personaAddress("E"); // aprovada na jurisdição 2, já permitida no fundo novo
    const send = async (request: Parameters<typeof wallet.writeContract>[0]) => client.waitForTransactionReceipt({ hash: await wallet.writeContract(request) });
    await send({ address: created.attestation, abi: AttestationAbi, functionName: "attest", args: [10_000_000_000n, BigInt(Math.floor(Date.now() / 1000) + 86_400), "Emissor de teste"] });
    await send({ address: registry, abi: IdentityRegistryAbi, functionName: "approve", args: [buyer, 2] });
    await send({ address: usd, abi: MockUSDAbi, functionName: "mint", args: [buyer, 1_000_000_000n] });
    const buyerWallet = createWalletClient({ account: privateKeyToAccount(personaKey("E")), chain, transport: http() });
    await client.waitForTransactionReceipt({ hash: await buyerWallet.writeContract({ address: usd, abi: MockUSDAbi, functionName: "approve", args: [created.subscription, 1_000_000_000n] }) });
    await client.waitForTransactionReceipt({ hash: await buyerWallet.writeContract({ address: created.subscription, abi: SubscriptionAbi, functionName: "subscribe", args: [100n] }) });

    // 100 cotas a US$ 10 = 100% do teto, pagos ao FundNav; NAV continua 10.
    const supply = await client.readContract({ address: created.token, abi: FundTokenAbi, functionName: "totalSupply" });
    expect(supply).toBe(100n);
    const nav = await client.readContract({ address: created.fundNav, abi: FundNavReadAbi, functionName: "navWithSource" });
    expect(nav[2]).toBe(true);
    expect(nav[0]).toBe(10_000_000n);
    expect(await client.readContract({ address: created.fundNav, abi: FundNavReadAbi, functionName: "plUsd6" })).toBe(1_000_000_000n);
    expect(await client.readContract({ address: created.fundNav, abi: FundNavReadAbi, functionName: "physicalCashUsd6" })).toBe(1_000_000_000n);
  });
});
