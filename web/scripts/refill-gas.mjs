// Recarrega uma carteira na Base Sepolia pelo faucet da Coinbase, sob demanda (o mesmo faucet que o site usa).
// Uso, em web/: node --env-file=.env.local scripts/refill-gas.mjs <endereco> [alvo em ETH, padrao 0.007]
// Precisa de CDP_API_KEY_ID e CDP_API_KEY_SECRET no ambiente. Nenhum valor de chave é impresso.
import { createPublicClient, formatEther, http, isAddress, parseEther } from "viem";
import { baseSepolia } from "viem/chains";
import { claimPaced } from "./refill-loop.mjs";

const [address, targetText = "0.007"] = process.argv.slice(2);
const CLAIM_WEI = parseEther("0.0001"); // o faucet libera 0,0001 ETH por pedido
const MAX_CLAIMS = 100;

function fail(message) {
  console.error(message);
  process.exit(1);
}
if (!address || !isAddress(address)) fail("Informe o endereço: node --env-file=.env.local scripts/refill-gas.mjs 0x… [alvo]");
if (!process.env.CDP_API_KEY_ID || !process.env.CDP_API_KEY_SECRET) fail("CDP_API_KEY_ID e CDP_API_KEY_SECRET não estão no ambiente.");

const client = createPublicClient({ chain: baseSepolia, transport: http("https://base-sepolia-rpc.publicnode.com") });
const balance = () => client.getBalance({ address });
const target = parseEther(targetText);
const start = await balance();
console.log(`saldo atual: ${formatEther(start)} ETH · alvo: ${formatEther(target)} ETH`);
if (start >= target) process.exit(0);

let remaining = Number((target - start + CLAIM_WEI - 1n) / CLAIM_WEI);
if (remaining > MAX_CLAIMS) remaining = MAX_CLAIMS;
const { CdpClient } = await import("@coinbase/cdp-sdk");
const cdp = new CdpClient();
const claimed = await claimPaced({
  count: remaining,
  claim: () => cdp.evm.requestFaucet({ address, network: "base-sepolia", token: "eth" }),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log: (line) => console.log(line),
});

// Os envios do faucet levam alguns blocos para aparecer.
const expected = start + BigInt(claimed) * CLAIM_WEI;
let now = await balance();
for (let attempt = 0; attempt < 30 && now < expected; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  now = await balance();
}
console.log(`saldo final: ${formatEther(now)} ETH (${claimed} pedidos aceitos)`);
if (now < target) process.exit(1);
