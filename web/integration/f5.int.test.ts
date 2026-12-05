// Requer Anvil na porta 8545 com Deploy + Seed executados.
// Rodar com: D9_ANVIL_INTEGRATION=1 npx vitest run --config integration/vitest.config.ts integration/f5.int.test.ts
import { describe, expect, it } from "vitest";
import { createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chain, publicClient } from "@/lib/chain";
import { contractAddress } from "@/lib/contracts/clients";
import { AttestationAbi, FundNavReadAbi, FundReadAbi, MockUSDAbi, NavReadAbi, SubscriptionAbi } from "@/lib/contracts/f5-abi";
import { revertData } from "@/lib/revert-data";
import { decodeTransferRestricted } from "@/lib/decode";
import { CODES } from "@/lib/explain";
import { personaAccount, personaAddress } from "@/lib/personas";
import { buildNavReport } from "@/lib/oracle-report";

const enabled = process.env.D9_ANVIL_INTEGRATION === "1";
const deployer = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");

describe.skipIf(!enabled)("F5 integrado com Anvil semeado", () => {
  it("renova a atestação do fundo com o owner local", async () => {
    const address = contractAddress("fund0_attestation");
    const wallet = createWalletClient({ account: deployer, chain, transport: http() });
    const now = BigInt(Math.floor(Date.now() / 1000));
    const hash = await wallet.writeContract({ address, abi: AttestationAbi, functionName: "attest", args: [100_000_000_000n, now + 365n * 24n * 60n * 60n, "Emissor fictício"] });
    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    expect(receipt.status).toBe("success");
    expect(await publicClient().readContract({ address, abi: AttestationAbi, functionName: "valid" })).toBe(true);
  });

  it("subscreve uma cota quando o NAV Chainlink estiver fresco", async ({ skip }) => {
    const nav = await publicClient().readContract({ address: contractAddress("fund0_router"), abi: NavReadAbi, functionName: "navWithSource" });
    if (!nav[2] || nav[3] !== 1) skip("O NAV primário Chainlink não está fresco neste momento.");
    const account = personaAccount("A");
    const wallet = createWalletClient({ account, chain, transport: http() });
    const usd = contractAddress("usd");
    const sub = contractAddress("fund0_subscription");
    const qty = 1n;
    const supply = await publicClient().readContract({ address: contractAddress("fund0_token"), abi: FundReadAbi, functionName: "totalSupply" });
    const authorized = await publicClient().readContract({ address: contractAddress("fund0_fundNav"), abi: FundNavReadAbi, functionName: "authorizedShares" });
    if (supply >= authorized) {
      // O Seed emite todas as cotas autorizadas: a próxima subscrição é recusada por capacidade.
      const failure = await publicClient().simulateContract({ account: personaAddress("A"), address: sub, abi: SubscriptionAbi, functionName: "subscribe", args: [qty] }).then(() => null, (error: unknown) => decodeTransferRestricted(revertData(error)!));
      expect(failure).toEqual({ code: CODES.CAPACITY_EXCEEDED, data: 0n });
      return;
    }
    const payment = qty * nav[0];
    const balance = await publicClient().readContract({ address: usd, abi: MockUSDAbi, functionName: "balanceOf", args: [personaAddress("A")] });
    if (balance < payment) skip("Persona A não tem tUSD suficiente para a subscrição de integração.");
    const approveHash = await wallet.writeContract({ address: usd, abi: MockUSDAbi, functionName: "approve", args: [sub, payment] });
    await publicClient().waitForTransactionReceipt({ hash: approveHash });
    const hash = await wallet.writeContract({ address: sub, abi: SubscriptionAbi, functionName: "subscribe", args: [qty] });
    const receipt = await publicClient().waitForTransactionReceipt({ hash });
    expect(receipt.status).toBe("success");
  });

  it("monta o relatório de renovação fallback com nonce seguinte e maxAge", () => {
    const report = buildNavReport({ navUsd6: 20_000_000n, ts: 1_000n, maxAge: 86_400n, lastNonce: 8n, now: 1_001n });
    expect(report).toEqual({ navUsd6: 20_000_000n, ts: 1_000n, validUntil: 87_400n, nonce: 9n });
  });
});
