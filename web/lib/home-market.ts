import { parseAbi, type Address } from "viem";
import { lembrarCesta } from "./cestas";
import { contractAddress, publicClient } from "./contracts/clients";
import { FundNavReadAbi, NavReadAbi } from "./contracts/f5-abi";
import { formatScaled } from "./format-price";
import { loadFundCatalog } from "./fund-catalog-core";
import type { FundOption } from "./funds";
import type { IconKey } from "./icons";
import { feedDetails } from "./nav-evidence";

export type AtivoLido = { feed: string; weightBps: number; price: bigint; updatedAt: bigint; fresh: boolean };
export type NavLido = { usd6: bigint; ts: bigint; fresh: boolean; source: number };
export interface LeitorMercado {
  catalogo(): Promise<FundOption[]>;
  bloco(): Promise<bigint>;
  ativos(i: number): Promise<readonly AtivoLido[]>;
  nav(i: number): Promise<NavLido>;
  decimais(feed: string): Promise<number>;
}
export type NavCartao = { estado: "ok"; usd6: bigint; ts: number; fonte: 1 | 2 } | { estado: "indisponivel" };
export type FundoCartao = FundOption & { cesta: { feed: string; nome: string; icon: IconKey; pesoBps: number }[] | null; nav: NavCartao };
export type LinhaPreco = { feed: string; nome: string; icon: IconKey; preco: { estado: "ok" | "nao-confiavel"; valor: string; ts: number } | { estado: "indisponivel" }; validoEm: string[]; invalidoEm: string[] };
export type MercadoHome = { fundos: FundoCartao[]; precos: LinhaPreco[]; bloco: bigint | null; lidoEm: number };
export type EstadoHome = { fase: "carregando" | "pronto" | "erro" | "desatualizado"; dados?: MercadoHome };

const FeedAbi = parseAbi(["function decimals() view returns (uint8)"]);
const leitorPadrao: LeitorMercado = {
  catalogo: loadFundCatalog,
  bloco: () => publicClient().getBlockNumber(),
  ativos: (i) => publicClient().readContract({ address: contractAddress(`fund${i}_fundNav`), abi: FundNavReadAbi, functionName: "assets" }),
  async nav(i) {
    const [usd6, ts, fresh, source] = await publicClient().readContract({ address: contractAddress(`fund${i}_router`), abi: NavReadAbi, functionName: "navWithSource" });
    return { usd6, ts, fresh, source };
  },
  decimais: (feed) => publicClient().readContract({ address: feed as Address, abi: FeedAbi, functionName: "decimals" }),
};

const cacheDecimais = new Map<string, number>();
let emAndamento: Promise<MercadoHome> | undefined;

export function limparCacheDecimais(): void { cacheDecimais.clear(); }

async function lerMercado(leitor: LeitorMercado, agora: () => number): Promise<MercadoHome> {
  const catalogo = await leitor.catalogo();
  const [blocoResultado, leituras] = await Promise.all([
    Promise.resolve().then(() => leitor.bloco()).then((bloco) => bloco, () => null),
    Promise.all(catalogo.map(async (fundo) => Promise.allSettled([
      Promise.resolve().then(() => leitor.ativos(fundo.index)),
      Promise.resolve().then(() => leitor.nav(fundo.index)),
    ] as const))),
  ]);
  const feeds = new Map<string, { ativo: AtivoLido; nome: string; icon: IconKey; validoEm: string[]; invalidoEm: string[] }>();
  const fundos: FundoCartao[] = catalogo.map((fundo, i) => {
    const [ativos, nav] = leituras[i];
    let cesta: FundoCartao["cesta"] = null;
    if (ativos.status === "fulfilled") {
      lembrarCesta(fundo.index, ativos.value.map((ativo) => ativo.feed));
      cesta = ativos.value.map((ativo, index) => {
        const detalhes = feedDetails(ativo.feed, index);
        const chave = ativo.feed.toLowerCase();
        let item = feeds.get(chave);
        if (!item) {
          item = { ativo, nome: detalhes.name, icon: detalhes.icon, validoEm: [], invalidoEm: [] };
          feeds.set(chave, item);
        }
        (ativo.fresh ? item.validoEm : item.invalidoEm).push(fundo.symbol);
        return { feed: ativo.feed, nome: detalhes.name, icon: detalhes.icon, pesoBps: ativo.weightBps };
      });
    }
    const valor = nav.status === "fulfilled" ? nav.value : undefined;
    const navCartao: NavCartao = valor?.fresh && (valor.source === 1 || valor.source === 2)
      ? { estado: "ok", usd6: valor.usd6, ts: Number(valor.ts), fonte: valor.source }
      : { estado: "indisponivel" };
    return { ...fundo, cesta, nav: navCartao };
  });
  const precos = await Promise.all([...feeds.entries()].map(async ([chave, item]): Promise<LinhaPreco> => {
    let decimais = cacheDecimais.get(chave);
    if (decimais === undefined) {
      try {
        const lidos = await leitor.decimais(item.ativo.feed);
        if (Number.isInteger(lidos) && lidos >= 0 && lidos <= 255) {
          decimais = lidos;
          cacheDecimais.set(chave, lidos);
        }
      } catch { /* Este preço fica indisponível; a próxima carga pode tentar novamente. */ }
    }
    const { ativo, nome, icon, validoEm, invalidoEm } = item;
    const preco: LinhaPreco["preco"] = decimais === undefined || ativo.price <= 0n || ativo.updatedAt === 0n
      ? { estado: "indisponivel" }
      : { estado: validoEm.length ? "ok" : "nao-confiavel", valor: formatScaled(ativo.price, decimais, 2, 2), ts: Number(ativo.updatedAt) };
    return { feed: ativo.feed, nome, icon, preco, validoEm, invalidoEm };
  }));
  return { fundos, precos, bloco: blocoResultado, lidoEm: agora() };
}

export function carregarMercado(leitor: LeitorMercado = leitorPadrao, agora: () => number = Date.now): Promise<MercadoHome> {
  if (emAndamento) return emAndamento;
  const carga = lerMercado(leitor, agora);
  emAndamento = carga.finally(() => { emAndamento = undefined; });
  return emAndamento;
}

export function proximoEstado(anterior: EstadoHome, evento: { tipo: "inicio" } | { tipo: "ok"; dados: MercadoHome } | { tipo: "falha" }): EstadoHome {
  if (evento.tipo === "ok") return { fase: "pronto", dados: evento.dados };
  if (evento.tipo === "inicio") return anterior.dados ? { fase: "carregando", dados: anterior.dados } : { fase: "carregando" };
  return anterior.dados ? { fase: "desatualizado", dados: anterior.dados } : { fase: "erro" };
}
