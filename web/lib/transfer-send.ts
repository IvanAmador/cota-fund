import { isAddress } from "viem";

export function autoFund(i: { pinned: number | null; manual: boolean; requested: number | null; funds: readonly number[]; holding: number | undefined }): number | undefined {
  if (i.pinned !== null) return i.pinned;
  if (i.manual) return undefined;
  if (i.requested !== null && i.funds.includes(i.requested)) return i.requested;
  return i.holding;
}

export function sendControl(i: { raw: string; amount: bigint; balance: bigint | undefined; loading: boolean; failed: boolean; current: boolean; blocked: boolean; busy: boolean }): { button: "send" | "force"; enabled: boolean; hint: string | null } {
  const button = i.blocked ? "force" : "send";
  let hint: string | null = null;
  if (i.raw && !isAddress(i.raw)) hint = "Endereço inválido. Cole os 42 caracteres ou limpe o campo.";
  else if (i.amount <= 0n) hint = "Informe a quantidade.";
  else if (i.balance !== undefined && i.amount > i.balance) hint = `Saldo insuficiente: você tem ${i.balance.toLocaleString("pt-BR")} ${i.balance === 1n ? "cota" : "cotas"}.`;
  return { button, enabled: !hint && i.balance !== undefined && !i.loading && !i.failed && i.current && !i.busy, hint };
}
