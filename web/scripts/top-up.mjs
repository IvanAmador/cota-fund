// Repõe ETH de testnet pelo faucet da Coinbase até um alvo. Uso (Base Sepolia):
//   node --env-file=../.env --env-file=.env.local scripts/top-up.mjs <endereco> [alvoEmEth=0.0025]
// Requer CDP_API_KEY_ID e CDP_API_KEY_SECRET no ambiente. Não faz nada se o saldo já atingir o alvo.
import { createPublicClient, http, parseEther, formatEther, getAddress } from "viem";
import { baseSepolia } from "viem/chains";
import { CdpClient } from "@coinbase/cdp-sdk";

const [rawAddress, targetEth = "0.0025"] = process.argv.slice(2);
if (!rawAddress) { console.error("uso: top-up.mjs <endereco> [alvoEmEth]"); process.exit(1); }
const address = getAddress(rawAddress);
const target = parseEther(targetEth);
const CLAIM = parseEther("0.0001");
const rpc = (process.env.BASE_SEPOLIA_RPC_URL ?? process.env.NEXT_PUBLIC_RPC_URLS ?? "").split(",")[0] || undefined;
const client = createPublicClient({ chain: baseSepolia, transport: http(rpc) });

const balance = await client.getBalance({ address });
if (balance >= target) { console.log(`${address}: ${formatEther(balance)} ETH, ja atinge ${targetEth}.`); process.exit(0); }
const claims = Math.min(100, Number((target - balance + CLAIM - 1n) / CLAIM));
const cdp = new CdpClient();
let ok = 0;
for (let i = 0; i < claims; i += 5) {
  const size = Math.min(5, claims - i);
  const res = await Promise.allSettled(Array.from({ length: size }, () => cdp.evm.requestFaucet({ address, network: "base-sepolia", token: "eth" })));
  ok += res.filter((r) => r.status === "fulfilled").length;
  const failed = res.find((r) => r.status === "rejected");
  if (failed) { console.error(`faucet recusou: ${failed.reason?.message ?? failed.reason}`); break; }
}
await new Promise((r) => setTimeout(r, 4000));
console.log(`${address}: ${ok}/${claims} claims, saldo ${formatEther(await client.getBalance({ address }))} ETH.`);
process.exit(ok === claims ? 0 : 1);
