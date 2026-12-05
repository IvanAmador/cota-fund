import { parseEther, type Address } from "viem";
import { chain } from "@/lib/chain";
import { publicClient } from "@/lib/contracts/clients";
import { ensureFunded, type FaucetDeps } from "@/lib/faucet";

const BASE_SEPOLIA_ID = 84532;

/** Reabastecimento das carteiras de servidor (deployer e gas tank): repõe abaixo de 0,003 ETH até 0,01 ETH. */
export const SERVER_WALLET_MIN = parseEther("0.003");
export const SERVER_WALLET_TARGET = parseEther("0.01");

/** Só na Base Sepolia e com credencial CDP no servidor; fora disso o reabastecimento fica desligado. */
export function faucetEnabled(): boolean {
  return chain.id === BASE_SEPOLIA_ID && Boolean(process.env.CDP_API_KEY_ID && process.env.CDP_API_KEY_SECRET);
}

let cdpClient: Promise<{ evm: { requestFaucet: (args: { address: string; network: "base-sepolia"; token: "eth" }) => Promise<unknown> } }> | undefined;

function cdp() {
  cdpClient ??= import("@coinbase/cdp-sdk").then(({ CdpClient }) => new CdpClient() as never);
  return cdpClient;
}

function deps(): FaucetDeps {
  return {
    getBalance: (address) => publicClient().getBalance({ address }),
    claim: async (address) => {
      const client = await cdp();
      await client.evm.requestFaucet({ address, network: "base-sepolia", token: "eth" });
    },
  };
}

/**
 * Garante gás numa carteira de servidor antes de uma transação. Devolve `true` se a rota pode seguir:
 * faucet desligado (a rota usa a checagem de saldo que já tinha) ou saldo suficiente para `need`.
 */
export async function ensureServerGas(address: Address, need: bigint): Promise<boolean> {
  if (!faucetEnabled()) return true;
  const result = await ensureFunded({ address, min: SERVER_WALLET_MIN, target: SERVER_WALLET_TARGET, need }, deps());
  return result.sufficient;
}
