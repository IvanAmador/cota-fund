import type { ReadDeps } from "./deps";

export async function listFundsTool(deps: ReadDeps): Promise<{ fundIndex: number; symbol: string; name: string }[] | { status: "unverified"; message: string }> {
  try {
    return (await deps.catalog()).map(({ index, symbol, name }) => ({ fundIndex: index, symbol, name }));
  } catch {
    return { status: "unverified", message: "Não foi possível verificar." };
  }
}
