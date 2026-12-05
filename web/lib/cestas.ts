import type { IconKey } from "./icons";
import { feedDetails } from "./nav-evidence";

const cestas = new Map<number, IconKey[]>();
const pendentes = new Map<number, Promise<IconKey[]>>();

export function lembrarCesta(fundIndex: number, feeds: readonly string[]): void {
  cestas.set(fundIndex, feeds.map((feed, index) => feedDetails(feed, index).icon));
}

export function iconesDaCesta(fundIndex: number): IconKey[] {
  return [...(cestas.get(fundIndex) ?? [])];
}

async function lerDoContrato(fundIndex: number): Promise<string[]> {
  const [{ contractAddress, publicClient }, { FundNavReadAbi }, { loadFundCatalog }] = await Promise.all([
    import("./contracts/clients"), import("./contracts/f5-abi"), import("./fund-catalog-core"),
  ]);
  // Fundos criados na demo só têm endereço conhecido depois do catálogo.
  const endereco = () => contractAddress(`fund${fundIndex}_fundNav`);
  let fundNav: ReturnType<typeof endereco>;
  try { fundNav = endereco(); } catch { await loadFundCatalog(); fundNav = endereco(); }
  const ativos = await publicClient().readContract({ address: fundNav, abi: FundNavReadAbi, functionName: "assets" });
  return ativos.map((ativo) => ativo.feed);
}

/** Devolve a cesta lembrada ou lê do contrato uma única vez; falhas não ficam guardadas. */
export function carregarCesta(fundIndex: number, ler: (fundIndex: number) => Promise<readonly string[]> = lerDoContrato): Promise<IconKey[]> {
  if (cestas.has(fundIndex)) return Promise.resolve(iconesDaCesta(fundIndex));
  let carga = pendentes.get(fundIndex);
  if (!carga) {
    carga = ler(fundIndex)
      .then((feeds) => { lembrarCesta(fundIndex, feeds); return iconesDaCesta(fundIndex); })
      .finally(() => { pendentes.delete(fundIndex); });
    pendentes.set(fundIndex, carga);
  }
  return carga;
}
