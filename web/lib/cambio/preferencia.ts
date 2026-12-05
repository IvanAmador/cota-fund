export type Moeda = "tUSD" | "BRL";
export function lerMoeda(storage?: Pick<Storage, "getItem">): Moeda {
  try { return (storage ?? window.localStorage).getItem("d9-moeda") === "BRL" ? "BRL" : "tUSD"; } catch { return "tUSD"; }
}
export function salvarMoeda(m: Moeda, storage?: Pick<Storage, "setItem">): void {
  try { (storage ?? window.localStorage).setItem("d9-moeda", m); } catch { /* armazenamento opcional */ }
}
