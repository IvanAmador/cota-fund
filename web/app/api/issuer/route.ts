import { NextRequest, NextResponse } from "next/server";
import { createWalletClient, decodeEventLog, parseEther, encodePacked, keccak256 } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chain, walletTransport } from "@/lib/chain";
import { IdentityRegistryAbi, AttestationAbi, JurisdictionModuleAbi, LockupModuleAbi, MaxBalanceModuleAbi, FundFactoryAbi } from "@/lib/contracts/f5-abi";
import { publicClient } from "@/lib/contracts/clients";
import { contractAddress, REGISTRY } from "@/lib/contracts/clients";
import { personaAddress } from "@/lib/personas";
import { allowIssuerRequest, validateIssuerRequest } from "@/lib/issuer-request";
import { translateContractError } from "@/lib/revert-translation";
import { serialize } from "@/lib/tx-queue";
import { ensureServerGas } from "@/lib/faucet-server";
import { checkOperator } from "@/lib/operator-auth";
import { listApprovedAddresses } from "@/lib/contracts/identity";

export const runtime = "nodejs";
const requests = new Map<string, number[]>();

async function addressFor(action: string, fund: number) {
  const contract = action === "attest" ? "attestation" : action === "setMaxBps" ? "maxBalance" : action === "setLockup" ? "lockup" : "jurisdiction";
  const deployed = await publicClient().readContract({
    address: contractAddress("factory"),
    abi: FundFactoryAbi,
    functionName: "fundAt",
    args: [BigInt(fund)],
  });
  return deployed[contract];
}

export async function POST(request: NextRequest) {
  const denied = checkOperator(request);
  if (denied) return denied;
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const rate = allowIssuerRequest(requests.get(ip) ?? [], Date.now());
  requests.set(ip, rate.hits);
  if (!rate.allowed) return NextResponse.json({ error: "Limite de 20 pedidos por minuto excedido." }, { status: 429 });

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corpo JSON inválido." }, { status: 400 }); }
  const input = validateIssuerRequest(body);
  if (!input) return NextResponse.json({ error: "Ação, persona ou parâmetros inválidos." }, { status: 400 });

  const fund = input.fund ?? 0;
  if (input.action !== "createFund") {
    try {
      const count = await publicClient().readContract({ address: contractAddress("factory"), abi: FundFactoryAbi, functionName: "fundCount" });
      if (fund < 0 || BigInt(fund) >= count) return NextResponse.json({ error: "Índice de fundo inexistente." }, { status: 400 });
    } catch {
      return NextResponse.json({ error: "Não foi possível consultar os fundos registrados na factory." }, { status: 503 });
    }
  }
  const privateKey = process.env.DEPLOYER_PRIVATE_KEY;
  if (!privateKey) return NextResponse.json({ error: "DEPLOYER_PRIVATE_KEY não configurada no servidor." }, { status: 503 });

  try {
    const account = privateKeyToAccount((privateKey.startsWith("0x") ? privateKey : `0x${privateKey}`) as `0x${string}`);
    const wallet = createWalletClient({ account, chain, transport: walletTransport() });
    // Testnet: repõe o gás do deployer pelo faucet quando o saldo baixa (no-op fora da Base Sepolia).
    if (!(await ensureServerGas(account.address, parseEther("0.0005")))) {
      return NextResponse.json({ error: "Carteira do emissor sem saldo e faucet indisponível. Tente em alguns minutos." }, { status: 503 });
    }
    let hash: `0x${string}`;
    if (input.action === "createFund") {
      const oracleKey = chain.id === 31337 ? keccak256(encodePacked(["string"], ["hackglina-persona-oracle"])) : process.env.ORACLE_PRIVATE_KEY;
      const normalizedOracleKey = oracleKey?.startsWith("0x") ? oracleKey : oracleKey ? `0x${oracleKey}` : "";
      if (!/^0x[0-9a-fA-F]{64}$/.test(normalizedOracleKey)) return NextResponse.json({ error: "ORACLE_PRIVATE_KEY não configurada ou inválida no servidor." }, { status: 503 });
      let fallbackSigner: `0x${string}`;
      try { fallbackSigner = privateKeyToAccount(normalizedOracleKey as `0x${string}`).address; }
      catch { return NextResponse.json({ error: "ORACLE_PRIVATE_KEY inválida no servidor." }, { status: 503 }); }
      const factory = contractAddress("factory");
      const client = publicClient();
      const checks = await Promise.all(input.basket!.map((item) => client.readContract({
        address: factory,
        abi: FundFactoryAbi,
        functionName: "feedInfo",
        args: [item.feed as `0x${string}`],
      })));
      const rejected = checks.findIndex((info) => !info[0]);
      if (rejected >= 0) return NextResponse.json({ error: `O feed ${input.basket![rejected].feed} não está permitido pela factory.` }, { status: 400 });
      const invalidScale = checks.findIndex((info, index) => input.basket![index].assetDecimals + Number(info[1]) > 30);
      if (invalidScale >= 0) return NextResponse.json({ error: `As casas decimais do ativo e do feed ${input.basket![invalidScale].feed} excedem o limite do contrato.` }, { status: 400 });
      hash = await serialize("deployer", () => wallet.writeContract({
        address: factory,
        abi: FundFactoryAbi,
        functionName: "createFund",
        args: [{
          name: input.name!,
          symbol: input.symbol!,
          basket: input.basket!.map((item) => ({ feed: item.feed as `0x${string}`, weightBps: item.weightBps, assetDecimals: item.assetDecimals })),
          lockupSeconds: 180n,
          maxBps: input.maxBps ?? 1000,
          jurisdictions: [1, 2],
          fallbackSigner,
          fallbackMaxAge: 86_400n,
          authorizedShares: BigInt(input.authorizedShares!),
          initialNavUsd6: BigInt(input.initialNavUsd6!),
        }],
      }));
      const receipt = await client.waitForTransactionReceipt({ hash });
      const createdLog = receipt.logs.find((log) => {
        if (log.address.toLowerCase() !== factory.toLowerCase()) return false;
        try {
          return decodeEventLog({ abi: FundFactoryAbi, eventName: "FundCreated", data: log.data, topics: log.topics }).eventName === "FundCreated";
        } catch {
          return false;
        }
      });
      if (!createdLog) throw new Error("A factory confirmou a transação sem emitir FundCreated.");
      const createdEvent = decodeEventLog({ abi: FundFactoryAbi, eventName: "FundCreated", data: createdLog.data, topics: createdLog.topics });
      const index = createdEvent.args.index;
      const created = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundAt", args: [index] });
      return NextResponse.json({ hash, index: Number(index), token: created.token });
    } else if (["revoke", "approve", "freeze", "unfreeze", "remove"].includes(input.action)) {
      let who: `0x${string}`;
      if (input.address) {
        const approvedAddresses = await listApprovedAddresses();
        if (!approvedAddresses.some((candidate) => candidate.toLowerCase() === input.address!.toLowerCase())) {
          return NextResponse.json({ error: "O endereço não consta entre os investidores aprovados." }, { status: 400 });
        }
        who = input.address;
      } else {
        who = personaAddress(input.persona!);
      }
      if (input.action === "remove") hash = await serialize("deployer", () => wallet.writeContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "remove", args: [who] }));
      else if (input.action === "revoke") hash = await serialize("deployer", () => wallet.writeContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "revoke", args: [who] }));
      else if (input.action === "freeze" || input.action === "unfreeze") hash = await serialize("deployer", () => wallet.writeContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "setFrozen", args: [who, input.action === "freeze"] }));
      else {
        const stored = await publicClient().readContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "jurisdictionOf", args: [who] });
        const jurisdiction = input.jurisdiction ?? Number(stored);
        hash = await serialize("deployer", () => wallet.writeContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "approve", args: [who, jurisdiction] }));
      }
    } else {
      const address = await addressFor(input.action, fund);
      if (input.action === "attest") {
        hash = await serialize("deployer", () => wallet.writeContract({ address, abi: AttestationAbi, functionName: "attest", args: [BigInt(input.valueUsd6!), BigInt(input.validUntil!), "Emissor fictício"] }));
      } else if (input.action === "setMaxBps") {
        hash = await serialize("deployer", () => wallet.writeContract({ address, abi: MaxBalanceModuleAbi, functionName: "setMaxBps", args: [input.maxBps!] }));
      } else if (input.action === "setLockup") {
        hash = await serialize("deployer", () => wallet.writeContract({ address, abi: LockupModuleAbi, functionName: "setLockup", args: [BigInt(input.seconds!)] }));
      } else {
        hash = await serialize("deployer", () => wallet.writeContract({ address, abi: JurisdictionModuleAbi, functionName: "setAllowed", args: [input.jurisdiction!, input.allowed!] }));
      }
    }
    return NextResponse.json({ hash });
  } catch (error) {
    return NextResponse.json({ error: translateContractError(error, [IdentityRegistryAbi, AttestationAbi, JurisdictionModuleAbi, LockupModuleAbi, MaxBalanceModuleAbi, FundFactoryAbi]) }, { status: 502 });
  }
}
