import { NextRequest, NextResponse } from "next/server";
import { createWalletClient, parseAbi, parseAbiItem, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chain, publicClient, walletTransport } from "@/lib/chain";
import { contractAddress, REGISTRY, MARKET, USD } from "@/lib/contracts/clients";
import { deployment } from "@/lib/generated/deployment";
import { SecondaryMarketAbi } from "@/lib/generated/abis";
import { IdentityRegistryAbi, AttestationAbi, JurisdictionModuleAbi, LockupModuleAbi, MaxBalanceModuleAbi, MockUSDAbi } from "@/lib/contracts/f5-abi";
import { personaAddress } from "@/lib/personas";
import { collectLogs } from "@/lib/logs";
import { serialize } from "@/lib/tx-queue";
import { checkOperator } from "@/lib/operator-auth";
import { initialFundParams } from "@/lib/reset-params";
import { translateContractError } from "@/lib/revert-translation";

export const runtime = "nodejs";
const requests = new Map<string, number[]>();
const MarketResetAbi = parseAbi([
  "function status(uint256 id) view returns (uint8)",
  "function cancel(uint256 id)",
  "error UnknownOrder()", "error NotMaker()", "error TransferRestricted(uint8 code, uint256 data)",
]);
const FundFactoryTokenAbi = parseAbi(["function paused() view returns (bool)", "function unpause()", "error OwnableUnauthorizedAccount(address account)"]);

export async function POST(request: NextRequest) {
  const denied = checkOperator(request);
  if (denied) return denied;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const recent = (requests.get(ip) ?? []).filter((time) => Date.now() - time < 60_000);
  if (recent.length >= 3) return NextResponse.json({ done: [], skipped: [{ item: "reinício", reason: "Limite de 3 reinícios por minuto excedido." }] }, { status: 429 });
  requests.set(ip, [...recent, Date.now()]);

  const keyText = process.env.DEPLOYER_PRIVATE_KEY;
  if (!keyText) return NextResponse.json({ done: [], skipped: [{ item: "reinício", reason: "DEPLOYER_PRIVATE_KEY não configurada no servidor." }] }, { status: 503 });
  const privateKey = (keyText.startsWith("0x") ? keyText : `0x${keyText}`) as `0x${string}`;
  let account: ReturnType<typeof privateKeyToAccount>;
  try {
    account = privateKeyToAccount(privateKey);
  } catch {
    return NextResponse.json({ done: [], skipped: [{ item: "reinício", reason: "DEPLOYER_PRIVATE_KEY inválida no servidor." }] }, { status: 503 });
  }
  const wallet = createWalletClient({ account, chain, transport: walletTransport() });
  const done: string[] = [];
  const txs: { label: string; hash: Hex; status: "success" | "reverted" }[] = [];
  const skipped: { item: string; reason: string }[] = [];
  const client = publicClient();

  async function transact(item: string, action: () => Promise<`0x${string}`>) {
    try {
      const hash = await serialize("deployer", async () => {
        const sent = await action();
        await client.waitForTransactionReceipt({ hash: sent });
        return sent;
      });
      const receipt = await client.waitForTransactionReceipt({ hash });
      txs.push({ label: item, hash, status: receipt.status === "success" ? "success" : "reverted" });
      if (receipt.status !== "success") throw new Error("transação revertida");
      done.push(item);
    } catch (error) {
      skipped.push({ item, reason: translateContractError(error, [IdentityRegistryAbi, AttestationAbi, JurisdictionModuleAbi, LockupModuleAbi, MaxBalanceModuleAbi, MockUSDAbi]) });
    }
  }

  const seedPersonas = [
    { id: "A" as const, jurisdiction: 1 }, { id: "B" as const, jurisdiction: 1 },
    { id: "C" as const, jurisdiction: 1 }, { id: "D" as const, jurisdiction: 9 },
    { id: "E" as const, jurisdiction: 2 },
  ];
  for (const person of seedPersonas) {
    const address = personaAddress(person.id);
    await transact(`identidade ${person.id}: aprovada em ${person.jurisdiction}`, () => wallet.writeContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "approve", args: [address, person.jurisdiction] }));
    await transact(`identidade ${person.id}: descongelada`, () => wallet.writeContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "setFrozen", args: [address, false] }));
  }
  await transact("identidade C: revogada conforme estado final do Seed", () => wallet.writeContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "revoke", args: [personaAddress("C")] }));

  const fundCount = Number(deployment.fundCount);
  const now = BigInt(Math.floor(Date.now() / 1000));
  for (let fund = 0; fund < fundCount; fund += 1) {
    const initial = initialFundParams(fund);
    if (!initial) {
      skipped.push({ item: `fundo ${fund}`, reason: "Criado depois do Seed: sem parâmetros iniciais conhecidos, atestação, limite, carência e jurisdições não foram alterados." });
      continue;
    }
    const attestation = contractAddress(`fund${fund}_attestation`);
    const maxBalance = contractAddress(`fund${fund}_maxBalance`);
    const lockup = contractAddress(`fund${fund}_lockup`);
    const jurisdiction = contractAddress(`fund${fund}_jurisdiction`);
    await transact(`fundo ${fund}: atestação Seed (US$ ${(initial.attestedMaxUsd6 / 1_000_000n).toLocaleString("pt-BR")},00, 365 dias)`, () => wallet.writeContract({ address: attestation, abi: AttestationAbi, functionName: "attest", args: [initial.attestedMaxUsd6, now + 365n * 24n * 60n * 60n, "Emissor fictício"] }));
    await transact(`fundo ${fund}: limite ${initial.maxBps / 100}%`, () => wallet.writeContract({ address: maxBalance, abi: MaxBalanceModuleAbi, functionName: "setMaxBps", args: [initial.maxBps] }));
    await transact(`fundo ${fund}: carência ${initial.lockupSeconds} s`, () => wallet.writeContract({ address: lockup, abi: LockupModuleAbi, functionName: "setLockup", args: [initial.lockupSeconds] }));
    for (const code of [1, 2, 9]) {
      await transact(`fundo ${fund}: jurisdição ${code} ${code === 1 || code === 2 ? "permitida" : "bloqueada"}`, () => wallet.writeContract({ address: jurisdiction, abi: JurisdictionModuleAbi, functionName: "setAllowed", args: [code, code === 1 || code === 2] }));
    }
  }

  await cancelOpenOffers(account.address, (id) => serialize("deployer", async () => { const h = await wallet.writeContract({ address: MARKET, abi: MarketResetAbi, functionName: "cancel", args: [id] }); const r = await client.waitForTransactionReceipt({ hash: h }); txs.push({ label: `oferta ${id}: cancelada`, hash: h, status: r.status === "success" ? "success" : "reverted" }); return h; }), done, skipped);
  await topUpUsd((to, amount) => serialize("deployer", async () => { const h = await wallet.writeContract({ address: USD, abi: MockUSDAbi, functionName: "mint", args: [to, amount] }); const r = await client.waitForTransactionReceipt({ hash: h }); txs.push({ label: `mint de tUSD para ${to.slice(0, 8)}…`, hash: h, status: r.status === "success" ? "success" : "reverted" }); return h; }), done, skipped);
  for (let fund = 0; fund < fundCount; fund += 1) {
    const token = contractAddress(`fund${fund}_token`);
    try {
      const paused = await client.readContract({ address: token, abi: FundFactoryTokenAbi, functionName: "paused" });
      if (paused) await transact(`fundo ${fund}: despausado`, () => wallet.writeContract({ address: token, abi: FundFactoryTokenAbi, functionName: "unpause" }));
    } catch (error) {
      skipped.push({ item: `fundo ${fund}: estado de pausa`, reason: translateContractError(error, [FundFactoryTokenAbi]) });
    }
    try {
      const marketInfo = await client.readContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "fundInfo", args: [token] });
      if (marketInfo.paused) {
        await transact(`fundo ${fund}: reativado no mercado`, () => wallet.writeContract({ address: MARKET, abi: SecondaryMarketAbi, functionName: "pauseFund", args: [token, false] }));
      }
    } catch (error) {
      skipped.push({ item: `fundo ${fund}: estado no mercado`, reason: translateContractError(error, [SecondaryMarketAbi]) });
    }
  }

  try {
    const oracleResponse = await fetch(new URL("/api/oracle", request.url), {
      method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip, "origin": new URL(request.url).origin, "sec-fetch-site": "same-origin", ...(request.headers.get("x-operator-token") ? { "x-operator-token": request.headers.get("x-operator-token") as string } : {}) },
      body: JSON.stringify({ action: "renewFallback" }),
    });
    const oracleResult = await oracleResponse.json();
    for (const [index, hash] of (Array.isArray(oracleResult.hashes) ? oracleResult.hashes : []).entries()) txs.push({ label: `fallback do oráculo renovado (${index + 1})`, hash, status: "success" });
    for (const [index, hash] of (Array.isArray(oracleResult.feedHashes) ? oracleResult.feedHashes : []).entries()) txs.push({ label: `feed simulado atualizado (${index + 1})`, hash, status: "success" });
    if (Array.isArray(oracleResult.renewedFunds) && oracleResult.renewedFunds.length > 0) {
      done.push(`fallback renovado para fundos ${oracleResult.renewedFunds.join(", ")}`);
    }
    if (oracleResult.feedsRefreshed && Array.isArray(oracleResult.feedHashes)) done.push(`${oracleResult.feedHashes.length} feeds simulados atualizados`);
    else if (chain.id === 31337 && oracleResponse.ok) skipped.push({ item: "feeds simulados", reason: "DEPLOYER_PRIVATE_KEY ausente; o fallback foi renovado, mas os feeds Chainlink simulados não foram republicados." });
    if (!oracleResponse.ok) skipped.push({ item: "fallback e feeds simulados", reason: oracleResult.error ?? "Rota do oráculo recusou a renovação." });
  } catch (error) {
    skipped.push({ item: "fallback e feeds simulados", reason: error instanceof Error ? error.message : "Falha ao chamar rota do oráculo." });
  }

  skipped.push({ item: "saldos de cotas A–E", reason: "Não restaurados: forcedTransfer chama ModularCompliance.moved e o LockupModule.onTransfer pode falhar por lotes ainda em carência; mesmo quando passa, cria lotes novos e não volta o relógio." });
  skipped.push({ item: "subscrições, caixa e posições dos fundos", reason: "Não voltam no tempo: cada subscrição já aumentou o PL, o caixa físico e as quantidades de cada ativo; reiniciar não desfaz isso." });
  skipped.push({ item: "limite do faucet tUSD", reason: "MockUSD não expõe setter para faucetWindowStart/faucetMinted; a janela por carteira não pode ser reiniciada pelo servidor." });
  return NextResponse.json({ done, skipped, txs });
}

async function cancelOpenOffers(owner: Address, cancel: (id: bigint) => Promise<Hex>, done: string[], skipped: { item: string; reason: string }[]) {
  const event = parseAbiItem("event OrderCreated(uint256 indexed id, address indexed fund, address indexed maker, uint8 side, uint256 qty, uint256 price, uint64 expiresAt)");
  try {
    const logs = await collectLogs((fromBlock, toBlock) => publicClient().getLogs({ address: MARKET, event, fromBlock, toBlock }));
    for (const log of logs) {
      const id = log.args.id;
      const maker = log.args.maker;
      if (id === undefined || !maker) continue;
      const status = await publicClient().readContract({ address: MARKET, abi: MarketResetAbi, functionName: "status", args: [id] });
      if (status !== 0) continue;
      if (maker.toLowerCase() !== owner.toLowerCase()) {
        skipped.push({ item: `oferta ${id}`, reason: "Só o maker pode cancelar; a chave do deployer não é o criador desta oferta." });
        continue;
      }
      try {
        const hash = await cancel(id);
        const receipt = await publicClient().waitForTransactionReceipt({ hash });
        if (receipt.status === "success") done.push(`oferta ${id} cancelada`);
        else skipped.push({ item: `oferta ${id}`, reason: "A transação de cancelamento reverteu." });
      } catch (error) {
        skipped.push({ item: `oferta ${id}`, reason: translateContractError(error, [MarketResetAbi]) });
      }
    }
  } catch (error) {
    skipped.push({ item: "ofertas abertas", reason: `Não foi possível consultar OrderCreated: ${error instanceof Error ? error.message : "erro de RPC"}` });
  }
}

async function topUpUsd(mint: (to: Address, amount: bigint) => Promise<Hex>, done: string[], skipped: { item: string; reason: string }[]) {
  for (const id of ["A", "B", "D", "E"] as const) {
    const address = personaAddress(id);
    try {
      const balance = await publicClient().readContract({ address: USD, abi: MockUSDAbi, functionName: "balanceOf", args: [address] });
      const target = 50_000_000_000n;
      if (balance >= target) {
        if (balance > target) skipped.push({ item: `saldo tUSD ${id}`, reason: "O saldo excede US$ 50.000,00 e MockUSD não oferece burn; não é possível reduzir ao valor do Seed." });
        else done.push(`saldo tUSD ${id} já está no valor Seed`);
        continue;
      }
      const hash = await mint(address, target - balance);
      const receipt = await publicClient().waitForTransactionReceipt({ hash });
      if (receipt.status === "success") done.push(`saldo tUSD ${id} completado até 50.000`);
      else skipped.push({ item: `saldo tUSD ${id}`, reason: "A transação de mint reverteu." });
    } catch (error) {
      skipped.push({ item: `saldo tUSD ${id}`, reason: translateContractError(error, [MockUSDAbi]) });
    }
  }
  try {
    const balanceC = await publicClient().readContract({ address: USD, abi: MockUSDAbi, functionName: "balanceOf", args: [personaAddress("C")] });
    if (balanceC === 0n) done.push("saldo tUSD C já está no valor Seed (zero)");
    else skipped.push({ item: "saldo tUSD C", reason: "O Seed deixa C sem tUSD; MockUSD não oferece burn para reduzir o saldo atual." });
  } catch (error) {
    skipped.push({ item: "saldo tUSD C", reason: translateContractError(error, [MockUSDAbi]) });
  }
}
