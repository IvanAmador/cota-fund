import type { FundOverview, ReadDeps } from "./deps";
import { toJson } from "./serialize";

export async function getFundOverviewTool(deps: ReadDeps, a: { fundIndex?: number }): Promise<FundOverview | { status: "unverified"; message: string }> {
  try {
    const catalog = await deps.catalog();
    const fund = a.fundIndex === undefined ? catalog[0] : catalog.find((item) => item.index === a.fundIndex);
    if (!fund || !Number.isInteger(fund.index)) return { status: "unverified", message: "Entrada inválida." };
    const data = await deps.fundPublic(fund.index);
    const navSource = data.nav.source === 1 ? "Chainlink" : data.nav.source === 2 ? "Fallback assinado" : "Sem fonte";
    return { ...toJson(data), navSource };
  } catch {
    return { status: "unverified", message: "Não foi possível verificar." };
  }
}
