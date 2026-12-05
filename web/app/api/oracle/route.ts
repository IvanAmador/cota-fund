import { NextRequest, NextResponse } from "next/server";
import { createWalletClient, parseAbi, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chain, publicClient, walletTransport } from "@/lib/chain";
import { contractAddress } from "@/lib/contracts/clients";
import { FundFactoryAbi } from "@/lib/contracts/f5-abi";
import { buildNavReport, parseFallbackNav } from "@/lib/oracle-report";
import { serialize } from "@/lib/tx-queue";
import { ensureServerGas } from "@/lib/faucet-server";
import { translateContractError } from "@/lib/revert-translation";
import { checkOperator } from "@/lib/operator-auth";
import { encodePacked, keccak256 } from "viem";

export const runtime = "nodejs";
const rates = new Map<string, number[]>();
const OracleAbi = parseAbi([
  "function signer() view returns (address)", "function maxAge() view returns (uint64)",
  "function lastNonce() view returns (uint64)",
  "function submit(uint256 navUsd6, uint64 ts, uint64 validUntil, uint64 nonce, bytes sig)",
  "error WrongSigner()", "error StaleNonce()", "error FutureTimestamp()", "error ReportExpired()",
  "error ValidityTooLong()", "error ZeroNav()", "error NonceJumpTooLarge()",
]);
const FundNavAssetsAbi = parseAbi(["function assets() view returns ((address feed, uint16 weightBps, uint256 qty, int256 price, uint256 updatedAt, uint256 valueUsd6, bool fresh)[] views)"]);
const MockAggregatorAbi = parseAbi(["function setRound(int256 answer, uint256 updatedAt)"]);

export async function POST(request: NextRequest) {
  const denied = checkOperator(request); if (denied) return denied;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const active = (rates.get(ip) ?? []).filter((time) => Date.now() - time < 60_000);
  if (active.length >= 10) return NextResponse.json({ error: "Limite de 10 pedidos por minuto excedido." }, { status: 429 });
  rates.set(ip, [...active, Date.now()]);
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corpo JSON inválido." }, { status: 400 }); }
  if (!body || typeof body !== "object" || (body as { action?: unknown }).action !== "renewFallback") return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
  if (Object.keys(body).some((key) => !["action", "fund"].includes(key))) return NextResponse.json({ error: "Parâmetros desconhecidos." }, { status: 400 });
  const requestedFund = (body as { fund?: unknown }).fund;
  const factory = contractAddress("factory");
  const client = publicClient();
  let count: bigint;
  try {
    count = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundCount" });
  } catch {
    return NextResponse.json({ error: "Não foi possível consultar os fundos registrados na factory." }, { status: 503 });
  }
  if (requestedFund !== undefined && (!Number.isInteger(requestedFund) || Number(requestedFund) < 0 || BigInt(Number(requestedFund)) >= count)) return NextResponse.json({ error: "Índice de fundo inválido." }, { status: 400 });

  const hashes: string[] = [];
  const feedHashes: string[] = [];
  const renewedFunds: number[] = [];
  let feedsRefreshed = false;
  try {
    const navUsd6 = parseFallbackNav(process.env.FALLBACK_NAV_USD6);
    const fallbackKey = chain.id === 31337
      ? keccak256(encodePacked(["string"], ["hackglina-persona-oracle"]))
      : normalizePrivateKey(process.env.ORACLE_PRIVATE_KEY);
    if (!fallbackKey) return NextResponse.json({ error: "ORACLE_PRIVATE_KEY não configurada no servidor." }, { status: 503 });
    const oracleAccount = privateKeyToAccount(fallbackKey);
    const oracleWallet = createWalletClient({ account: oracleAccount, chain, transport: walletTransport() });
    // `submit` é público: a chave do oráculo só ASSINA o relatório (EIP-712, sem gás). Quem paga o envio é o
    // deployer, que tem reabastecimento pelo faucet. No Anvil sem DEPLOYER_PRIVATE_KEY o próprio signer envia.
    const senderKey = normalizePrivateKey(process.env.DEPLOYER_PRIVATE_KEY);
    if (!senderKey && chain.id !== 31337) return NextResponse.json({ error: "DEPLOYER_PRIVATE_KEY não configurada no servidor.", hashes, feedHashes, renewedFunds, feedsRefreshed }, { status: 503 });
    const senderAccount = senderKey ? privateKeyToAccount(senderKey) : oracleAccount;
    const senderWallet = createWalletClient({ account: senderAccount, chain, transport: walletTransport() });
    if (!(await ensureServerGas(senderAccount.address, parseEther("0.0002")))) {
      return NextResponse.json({ error: "Carteira do emissor sem gás e faucet indisponível. Tente em alguns minutos.", hashes, feedHashes, renewedFunds, feedsRefreshed }, { status: 503 });
    }
    const indices = requestedFund === undefined ? Array.from({ length: Number(count) }, (_, index) => index) : [Number(requestedFund)];
    for (const index of indices) {
      const modules = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundAt", args: [BigInt(index)] });
      const address = modules.fallbackOracle;
      const [signer, maxAge, lastNonce, block] = await Promise.all([
        client.readContract({ address, abi: OracleAbi, functionName: "signer" }),
        client.readContract({ address, abi: OracleAbi, functionName: "maxAge" }),
        client.readContract({ address, abi: OracleAbi, functionName: "lastNonce" }),
        client.getBlock(),
      ]);
      if (signer.toLowerCase() !== oracleAccount.address.toLowerCase()) {
        return NextResponse.json({ error: `A chave de oráculo não corresponde ao signer do fundo ${index}.`, hashes, feedHashes, renewedFunds, feedsRefreshed }, { status: 503 });
      }
      const report = buildNavReport({ navUsd6, ts: block.timestamp, maxAge: BigInt(maxAge), lastNonce: BigInt(lastNonce), now: block.timestamp });
      const signature = await oracleWallet.signTypedData({
        domain: { name: "HackGlinaNavOracle", version: "1", chainId: chain.id, verifyingContract: address },
        types: { NavReport: [
          { name: "navUsd6", type: "uint256" }, { name: "ts", type: "uint64" },
          { name: "validUntil", type: "uint64" }, { name: "nonce", type: "uint64" },
        ] }, primaryType: "NavReport", message: report,
      });
      const hash = await serialize("deployer", async () => {
        const sent = await senderWallet.writeContract({ address, abi: OracleAbi, functionName: "submit", args: [report.navUsd6, report.ts, report.validUntil, report.nonce, signature] });
        const receipt = await client.waitForTransactionReceipt({ hash: sent });
        if (receipt.status !== "success") throw new Error("A transação de renovação do fallback reverteu.");
        return sent;
      });
      hashes.push(hash);
      renewedFunds.push(index);
    }

    const deployerKey = process.env.DEPLOYER_PRIVATE_KEY;
    if (chain.id === 31337 && deployerKey) {
      const normalized = normalizePrivateKey(deployerKey);
      if (!normalized) return NextResponse.json({ error: "DEPLOYER_PRIVATE_KEY inválida.", hashes, feedHashes, renewedFunds, feedsRefreshed }, { status: 503 });
      const deployer = privateKeyToAccount(normalized);
      const deployerWallet = createWalletClient({ account: deployer, chain, transport: walletTransport() });
      const refreshTimestamp = (await publicClient().getBlock()).timestamp;
      for (const index of indices) {
        const modules = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundAt", args: [BigInt(index)] });
        const components = await client.readContract({ address: modules.fundNav, abi: FundNavAssetsAbi, functionName: "assets" });
        for (const component of components) {
          const hash = await serialize("deployer", async () => {
            const sent = await deployerWallet.writeContract({ address: component.feed, abi: MockAggregatorAbi, functionName: "setRound", args: [component.price, refreshTimestamp] });
            await publicClient().waitForTransactionReceipt({ hash: sent });
            return sent;
          });
          feedHashes.push(hash);
        }
      }
      feedsRefreshed = true;
    }
    return NextResponse.json({ hashes, feedHashes, renewedFunds, feedsRefreshed });
  } catch (error) {
    return NextResponse.json({ error: translateContractError(error, [OracleAbi, MockAggregatorAbi]), hashes, feedHashes, renewedFunds, feedsRefreshed }, { status: 502 });
  }
}

function normalizePrivateKey(value: string | undefined): `0x${string}` | null {
  if (!value) return null;
  const key = value.startsWith("0x") ? value : `0x${value}`;
  return /^0x[0-9a-fA-F]{64}$/.test(key) ? key as `0x${string}` : null;
}
