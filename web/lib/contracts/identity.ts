import { parseAbiItem, type Address } from "viem";
import { IdentityRegistryAbi } from "@/lib/generated/abis";
import { FundFactoryAbi, FundReadAbi } from "./f5-abi";
import { PERSONAS, personaAddress } from "@/lib/personas";
import { collectLogs } from "@/lib/logs";
import { contractAddress, publicClient, REGISTRY } from "./clients";

const ApprovedEvent = parseAbiItem("event Approved(address indexed who,uint8 jurisdiction)");

export function excludePersonas(addresses: readonly Address[]): Address[] {
  const personas = new Set([...PERSONAS.map((persona) => personaAddress(persona.id))].map((a) => a.toLowerCase()));
  return addresses.filter((address) => !personas.has(address.toLowerCase()));
}

/** Endereços de convidados que já foram aprovados, incluindo os revogados depois. */
export async function listApprovedAddresses(): Promise<Address[]> {
  const logs = await collectLogs((fromBlock, toBlock) => publicClient().getLogs({ address: REGISTRY, event: ApprovedEvent, fromBlock, toBlock }));
  const unique = new Map<string, Address>();
  for (const log of logs) {
    const address = log.args.who;
    if (address) unique.set(address.toLowerCase(), address);
  }
  return excludePersonas([...unique.values()]);
}

export async function jurisdictionOf(who: Address): Promise<number> {
  return Number(await publicClient().readContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "jurisdictionOf", args: [who] }));
}

/** Só quem tem cadastro atual (país diferente de zero). Se a leitura falhar, o item continua visível. */
export async function filterRegistered<T extends { address: Address }>(items: readonly T[], read: (who: Address) => Promise<number>): Promise<T[]> {
  const keep = await Promise.all(items.map((item) => read(item.address).then((jurisdiction) => jurisdiction !== 0, () => true)));
  return items.filter((_, index) => keep[index]);
}

/** Convidados cadastrados agora: revogados continuam, excluídos saem. */
export async function listRegisteredGuests(): Promise<Address[]> {
  const addresses = await listApprovedAddresses();
  return (await filterRegistered(addresses.map((address) => ({ address })), jurisdictionOf)).map((item) => item.address);
}

/** Cotas da carteira somadas em todos os fundos da factory. */
export async function totalShares(who: Address): Promise<bigint> {
  const client = publicClient();
  const factory = contractAddress("factory");
  const count = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundCount" });
  const balances = await Promise.all(Array.from({ length: Number(count) }, async (_, index) => {
    const fund = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundAt", args: [BigInt(index)] });
    return client.readContract({ address: fund.token, abi: FundReadAbi, functionName: "balanceOf", args: [who] });
  }));
  return balances.reduce((sum, value) => sum + value, 0n);
}

export async function identity(who: Address) {
  const client = publicClient();
  const [approved, jurisdiction, frozen] = await Promise.all([
    client.readContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "isApproved", args: [who] }),
    client.readContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "jurisdictionOf", args: [who] }),
    client.readContract({ address: REGISTRY, abi: IdentityRegistryAbi, functionName: "isFrozen", args: [who] }),
  ]);
  return { approved, jurisdiction: Number(jurisdiction), frozen };
}
