export function formatTusd(usd6: bigint): string {
  const negativo = usd6 < 0n;
  const centavos = ((negativo ? -usd6 : usd6) + 5_000n) / 10_000n;
  const inteiro = (centavos / 100n).toLocaleString("pt-BR");
  return `${negativo ? "-" : ""}US$ ${inteiro},${(centavos % 100n).toString().padStart(2, "0")}`;
}
export const formatNumber=(n:bigint|number,digits=0)=>Number(n).toLocaleString("pt-BR",{maximumFractionDigits:digits});
export function formatDuration(seconds:bigint|number){let s=Number(seconds);if(s<60)return `${s} s`;const d=Math.floor(s/86400);s-=d*86400;const h=Math.floor(s/3600);s-=h*3600;const m=Math.floor(s/60);s-=m*60;return d?`${d} d ${h} h`:h?`${h} h ${m} min`:`${m} min ${s} s`}
/** "1 cota" / "2 cotas". Texto já formatado passa como veio. */
export function cotas(n:bigint|number|string){const t=typeof n==="string"?n:n.toLocaleString("pt-BR");return `${t} ${t==="1"?"cota":"cotas"}`}

/** Soma de valores em tUSD e cotas, apresentada em USD (1 tUSD = 1 USD na demo). */
export function formatUsd(usd6: bigint): string {
  return formatTusd(usd6);
}
