import { NextRequest, NextResponse } from "next/server";
import { createWalletClient, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chain, walletTransport } from "@/lib/chain";
import { IdentityRegistryAbi } from "@/lib/contracts/f5-abi";
import { contractAddress, publicClient } from "@/lib/contracts/clients";
import { allowIssuerRequest } from "@/lib/issuer-request";
import { validateOnboardRequest } from "@/lib/onboard-request";
import { PERSONAS, personaAddress } from "@/lib/personas";
import { listApprovedAddresses } from "@/lib/contracts/identity";
import { allowGlobalOnboard, isSameOrigin, onboardMaxPerHour } from "@/lib/onboard-guard";
import { serialize } from "@/lib/tx-queue";
import { ensureServerGas } from "@/lib/faucet-server";

export const runtime = "nodejs";

const requests = new Map<string, number[]>();
let globalHits: number[] = [];
const RATE_WINDOW_MS = 60_000;
const DEFAULT_GUEST_GAS_WEI = parseEther("0.0005");

function accountFromEnv(value: string) {
  return privateKeyToAccount((value.startsWith("0x") ? value : `0x${value}`) as `0x${string}`);
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) return NextResponse.json({ error: "Origem não permitida." }, { status: 403 });
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const now = Date.now();
  for (const [key, hits] of requests) if (hits.every((time) => now - time >= RATE_WINDOW_MS)) requests.delete(key);
  const rate = allowIssuerRequest(requests.get(ip) ?? [], now);
  requests.set(ip, rate.hits);
  if (!rate.allowed) return NextResponse.json({ error: "Limite de 20 pedidos por minuto excedido." }, { status: 429 });

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corpo JSON inválido." }, { status: 400 }); }
  const input = validateOnboardRequest(body);
  if (!input) return NextResponse.json({ error: "Endereço, nome ou jurisdição inválidos." }, { status: 400 });

  const txs: { label: string; hash: `0x${string}`; status: "pending" | "success" | "reverted" }[] = [];
  try {
    const client = publicClient();
    const registry = contractAddress("registry");
    const approved = await client.readContract({ address: registry, abi: IdentityRegistryAbi, functionName: "isApproved", args: [input.address] });
    if (approved) return NextResponse.json({ error: "Já cadastrado." }, { status: 409 });
    const lower = input.address.toLowerCase();
    const reserved = PERSONAS.map((persona) => personaAddress(persona.id));
    if (reserved.some((address) => address.toLowerCase() === lower)) return NextResponse.json({ error: "Já cadastrado." }, { status: 409 });
    // Quem já foi aprovado alguma vez (inclusive revogado) não pode se reaprovar por aqui.
    if ((await listApprovedAddresses()).some((address) => address.toLowerCase() === lower)) return NextResponse.json({ error: "Já cadastrado." }, { status: 409 });

    // O teto global só é consumido por pedidos válidos e inéditos, que vão de fato gastar gás.
    const global = allowGlobalOnboard(globalHits, Date.now(), onboardMaxPerHour(process.env.ONBOARD_MAX_PER_HOUR));
    globalHits = global.hits;
    if (!global.allowed) return NextResponse.json({ error: "Limite global de cadastros por hora atingido. Tente mais tarde." }, { status: 429 });

    // Read secrets per request so runtime secret updates are picked up without a module reload.
    const deployerKey = process.env.DEPLOYER_PRIVATE_KEY;
    const gasTankKey = process.env.GAS_TANK_PRIVATE_KEY;
    const configuredGuestGas = process.env.GUEST_GAS_WEI;
    if (!deployerKey || !gasTankKey) return NextResponse.json({ error: "Carteiras de onboarding não configuradas." }, { status: 503 });

    let guestGas: bigint;
    try {
      guestGas = configuredGuestGas === undefined || configuredGuestGas.trim() === ""
        ? DEFAULT_GUEST_GAS_WEI
        : BigInt(configuredGuestGas);
      if (guestGas <= 0n) throw new Error("invalid guest gas");
    } catch {
      return NextResponse.json({ error: "GUEST_GAS_WEI inválido." }, { status: 503 });
    }

    const gasTank = accountFromEnv(gasTankKey);
    const deployer = accountFromEnv(deployerKey);
    const transport = walletTransport();
    const deployerWallet = createWalletClient({ account: deployer, chain, transport });
    const gasTankWallet = createWalletClient({ account: gasTank, chain, transport });

    // Testnet: repõe o gas tank e o deployer pelo faucet quando o saldo baixa (no-op fora da Base Sepolia).
    const [tankReady, ownerReady] = await Promise.all([
      ensureServerGas(gasTank.address, guestGas + parseEther("0.0001")),
      ensureServerGas(deployer.address, parseEther("0.0002")),
    ]);
    if (!tankReady) return NextResponse.json({ error: "Carteira de gás sem saldo e faucet indisponível. Tente em alguns minutos." }, { status: 503 });
    if (!ownerReady) return NextResponse.json({ error: "Carteira do emissor sem saldo e faucet indisponível. Tente em alguns minutos." }, { status: 503 });

    // Gás primeiro: sem saldo para o envio, nada é aprovado. Um endereço sem aprovação que recebeu gás é inofensivo.
    const gasResult = await serialize("gas-tank", async () => {
      const [balance, gasPrice] = await Promise.all([client.getBalance({ address: gasTank.address }), client.getGasPrice()]);
      const fee = 21_000n * gasPrice * 2n;
      if (balance < guestGas + fee) return null;
      const hash = await gasTankWallet.sendTransaction({ to: input.address, value: guestGas });
      const receipt = await client.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("Gas transfer transaction reverted.");
      return hash;
    });
    if (!gasResult) return NextResponse.json({ error: "Carteira de gás sem saldo suficiente." }, { status: 503 });
    const gasHash = gasResult;
    txs.push({ label: "Gás inicial enviado ao investidor", hash: gasHash, status: "success" });

    const approveHash = await serialize("deployer", () => deployerWallet.writeContract({
      address: registry,
      abi: IdentityRegistryAbi,
      functionName: "approve",
      args: [input.address, input.jurisdiction],
    }));
    const approveEntry = { label: "Identidade aprovada no registro", hash: approveHash, status: "pending" as "pending" | "success" | "reverted" };
    txs.push(approveEntry);
    const approveReceipt = await client.waitForTransactionReceipt({ hash: approveHash });
    approveEntry.status = approveReceipt.status === "success" ? "success" : "reverted";
    if (approveReceipt.status !== "success") throw new Error("Identity approval transaction reverted.");

    return NextResponse.json({ ok: true, address: input.address, txs: [gasHash, approveHash], labeledTxs: txs });
  } catch (error) {
    console.error("[onboard] falha:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Não foi possível concluir o onboarding.", labeledTxs: txs }, { status: 502 });
  }
}
