import type { Address, Hex } from "viem";
import { publicClient } from "@/lib/contracts/clients";
import { removeGuest } from "@/lib/guests";
import { jurisdictionOf } from "@/lib/contracts/identity";
import { operatorFetch } from "@/lib/operator-fetch";

type Outcome = "success" | "reverted";
export interface RemovalDeps {
  send: (address: Address) => Promise<Hex>;
  wait: (hash: Hex) => Promise<Outcome>;
  jurisdictionOf: (address: Address) => Promise<number>;
}

export function removalConfirmText(name: string, shares: bigint): string {
  const base = `Excluir ${name}? O cadastro é encerrado no contrato: o endereço deixa de poder enviar ou receber cotas e não pode se cadastrar de novo por esta tela. O histórico continua público na blockchain.`;
  if (shares === 0n) return base;
  const stuck = shares === 1n ? "1 cota fica parada" : `${shares.toLocaleString("pt-BR")} cotas ficam paradas`;
  return `${base} ${stuck} na carteira.`;
}

/** O registro local e a chave só são apagados depois da transação confirmada. */
export async function removeInvestor(address: Address, deps: RemovalDeps): Promise<Hex> {
  const hash = await deps.send(address);
  if (await deps.wait(hash) !== "success") {
    const jurisdiction = await deps.jurisdictionOf(address).catch(() => null);
    if (jurisdiction === 0) {
      removeGuest(address);
      throw new Error("Este investidor não está cadastrado.");
    }
    throw new Error("Transação revertida.");
  }
  removeGuest(address);
  return hash;
}

/** Envio pela rota do emissor; `onTx` alimenta a lista de transações da tela. */
export function issuerRemovalDeps(onTx: (hash: Hex, status: "pending" | Outcome) => void): RemovalDeps {
  return {
    jurisdictionOf,
    send: async (address) => {
      const response = await operatorFetch("/api/issuer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "remove", address }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "A exclusão foi recusada.");
      onTx(result.hash, "pending");
      return result.hash;
    },
    wait: async (hash) => {
      const receipt = await publicClient().waitForTransactionReceipt({ hash });
      onTx(hash, receipt.status);
      return receipt.status;
    },
  };
}
