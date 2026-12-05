import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestClient, createWalletClient, http, parseEther, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { NextRequest } from "next/server";
import { chain, publicClient, rpcUrls } from "@/lib/chain";
import { contractAddress } from "@/lib/contracts/clients";
import { IdentityRegistryAbi } from "@/lib/contracts/f5-abi";
import { personaAddress } from "@/lib/personas";
import { POST } from "@/app/api/onboard/route";

const enabled = process.env.D9_ANVIL_INTEGRATION === "1";
const deployerKey = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const gasTankKey = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const gasTank = privateKeyToAccount(gasTankKey);
const guestGasWei = 500_000_000_000_000n;
const guestGas = guestGasWei.toString();

function rpcUrl() {
  const configured = process.env.NEXT_PUBLIC_RPC_URLS;
  if (!configured) throw new Error("NEXT_PUBLIC_RPC_URLS must point to the integration Anvil.");
  return rpcUrls(configured)[0];
}

async function onboard(address: string, jurisdiction = 1) {
  return POST(new NextRequest("http://localhost/api/onboard", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.20" },
    body: JSON.stringify({ address, name: "Teste", jurisdiction }),
  }));
}

describe.skipIf(!enabled)("onboarding no Anvil", () => {
  const testClient = createTestClient({ chain, mode: "anvil", transport: http(rpcUrl()) });
  let snapshotId: `0x${string}`;

  beforeEach(async () => {
    process.env.DEPLOYER_PRIVATE_KEY = deployerKey;
    process.env.GAS_TANK_PRIVATE_KEY = gasTankKey;
    process.env.GUEST_GAS_WEI = guestGas;
    snapshotId = await testClient.snapshot();
    await testClient.request({ method: "anvil_setBalance", params: [gasTank.address, toHex(parseEther("1"))] } as never);
  });

  afterEach(async () => { await testClient.revert({ id: snapshotId }); });

  it("aprova e envia o valor fixo de gás; uma segunda chamada não paga novamente", async () => {
    const guest = privateKeyToAccount(`0x${"2".repeat(64)}`);
    const response = await onboard(guest.address);
    expect(response.status).toBe(200);
    expect(await publicClient().readContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "isApproved", args: [guest.address] })).toBe(true);
    expect(await publicClient().getBalance({ address: guest.address })).toBe(guestGasWei);

    const duplicate = await onboard(guest.address);
    expect(duplicate.status).toBe(409);
    expect(await publicClient().getBalance({ address: guest.address })).toBe(guestGasWei);
  });

  it("processa dois investidores simultâneos com endereços diferentes", async () => {
    const guests = ["3", "4"].map((digit) => privateKeyToAccount(`0x${digit.repeat(64)}`));
    const responses = await Promise.all(guests.map((guest) => onboard(guest.address)));
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    for (const guest of guests) {
      expect(await publicClient().readContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "isApproved", args: [guest.address] })).toBe(true);
      expect(await publicClient().getBalance({ address: guest.address })).toBe(guestGasWei);
    }
  });

  it("rejeita jurisdição 9 e recusa sem aprovar quando o tanque está vazio", async () => {
    const invalidGuest = privateKeyToAccount(`0x${"5".repeat(64)}`);
    expect((await onboard(invalidGuest.address, 9)).status).toBe(400);
    expect(await publicClient().readContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "isApproved", args: [invalidGuest.address] })).toBe(false);

    const emptyTankGuest = privateKeyToAccount(`0x${"6".repeat(64)}`);
    await testClient.request({ method: "anvil_setBalance", params: [gasTank.address, "0x0"] } as never);
    expect((await onboard(emptyTankGuest.address)).status).toBe(503);
    expect(await publicClient().readContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "isApproved", args: [emptyTankGuest.address] })).toBe(false);
  });

  it("recusa endereço de persona fixa e investidor já revogado", async () => {
    expect((await onboard(personaAddress("C"))).status).toBe(409);
    const guest = privateKeyToAccount(`0x${"7".repeat(64)}`);
    expect((await onboard(guest.address)).status).toBe(200);
    const deployer = privateKeyToAccount(deployerKey);
    const wallet = createWalletClient({ account: deployer, chain, transport: http(rpcUrl()) });
    const hash = await wallet.writeContract({ address: contractAddress("registry"), abi: IdentityRegistryAbi, functionName: "revoke", args: [guest.address] });
    await publicClient().waitForTransactionReceipt({ hash });
    expect((await onboard(guest.address)).status).toBe(409);
  });
});
