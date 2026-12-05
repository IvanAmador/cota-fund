import { parseAbi, type Address } from "viem";
import { FundFactoryAbi } from "@/lib/contracts/f5-abi";
import { contractAddress, publicClient, rememberFundContracts } from "@/lib/contracts/clients";
import { rememberFundOptions, type FundOption } from "@/lib/funds";

const TokenMetadataAbi = parseAbi([
  "function symbol() view returns (string)",
  "function name() view returns (string)",
]);

let cachedFunds: FundOption[] | undefined;
let cachedAt = 0;

export function invalidateFundCatalog(): void {
  cachedFunds = undefined;
  cachedAt = 0;
}

export async function loadFundCatalog(): Promise<FundOption[]> {
  if (cachedFunds && Date.now() - cachedAt < 5_000) return cachedFunds;
  const client = publicClient();
  const factory = contractAddress("factory");
  const count = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundCount" });
  const funds = await Promise.all(Array.from({ length: Number(count) }, async (_, index) => {
    const modules = await client.readContract({ address: factory, abi: FundFactoryAbi, functionName: "fundAt", args: [BigInt(index)] });
    const entries: Record<string, Address> = {
      token: modules.token,
      compliance: modules.compliance,
      jurisdiction: modules.jurisdiction,
      lockup: modules.lockup,
      maxBalance: modules.maxBalance,
      fundNav: modules.fundNav,
      fallbackOracle: modules.fallbackOracle,
      router: modules.router,
      attestation: modules.attestation,
      subscription: modules.subscription,
    };
    rememberFundContracts(index, entries);
    const [symbol, name] = await Promise.all([
      client.readContract({ address: modules.token, abi: TokenMetadataAbi, functionName: "symbol" }),
      client.readContract({ address: modules.token, abi: TokenMetadataAbi, functionName: "name" }),
    ]);
    return { index, symbol, name };
  }));
  rememberFundOptions(funds);
  cachedFunds = funds;
  cachedAt = Date.now();
  return funds;
}

