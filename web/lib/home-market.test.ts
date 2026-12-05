import { beforeEach, describe, expect, it, vi } from "vitest";
import { iconesDaCesta } from "./cestas";
import { carregarMercado, limparCacheDecimais, proximoEstado, type AtivoLido, type LeitorMercado, type MercadoHome } from "./home-market";

const eth = "0x4aDC67696bA383F43DD60A9e78F2C97Fbbfc7cb1";
const btc = "0x0FB99723Aee6f420beAD13e6bBB79b7E6F034298";
const ativo = (feed: string, fresh = true): AtivoLido => ({ feed, weightBps: 5000, price: 12345n, updatedAt: 10n, fresh });

function leitorFalso(): LeitorMercado {
  return {
    catalogo: async () => [{ index: 0, symbol: "AAA", name: "Primeiro" }, { index: 1, symbol: "BBB", name: "Segundo" }],
    bloco: async () => 42n,
    ativos: async (i) => i === 0 ? [ativo(eth), ativo(btc)] : [ativo(eth.toLowerCase(), false)],
    nav: async () => ({ usd6: 1_000_000n, ts: 10n, fresh: true, source: 1 }),
    decimais: async () => 2,
  };
}

beforeEach(() => limparCacheDecimais());

describe("carregador da home", () => {
  it("repete o feed uma vez e separa o frescor por fundo", async () => {
    const leitor = leitorFalso();
    const decimais = vi.spyOn(leitor, "decimais");
    const dados = await carregarMercado(leitor, () => 123);
    const linhas = dados.precos.filter((linha) => linha.feed.toLowerCase() === eth.toLowerCase());
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).toMatchObject({ validoEm: ["AAA"], invalidoEm: ["BBB"], preco: { estado: "ok", valor: "123,45", ts: 10 } });
    expect(decimais).toHaveBeenCalledTimes(2);
    expect(dados).toMatchObject({ bloco: 42n, lidoEm: 123 });
    expect(iconesDaCesta(0)).toEqual(["eth", "btc"]);
  });

  it("marca não confiável quando nenhum fundo considera válido", async () => {
    const leitor = leitorFalso();
    leitor.ativos = async () => [ativo(eth, false)];
    const dados = await carregarMercado(leitor);
    expect(dados.precos[0]).toMatchObject({ preco: { estado: "nao-confiavel" }, validoEm: [], invalidoEm: ["AAA", "BBB"] });
  });

  it.each([[0n, 10n], [-1n, 10n], [5n, 0n]])("preço %s com horário %s é indisponível", async (price, updatedAt) => {
    const leitor = leitorFalso();
    leitor.ativos = async () => [{ ...ativo(eth), price, updatedAt }];
    expect((await carregarMercado(leitor)).precos[0].preco).toEqual({ estado: "indisponivel" });
  });

  it("falha de decimais atinge só aquele feed e permite nova tentativa", async () => {
    const leitor = leitorFalso();
    const decimais = vi.fn(async (feed: string) => {
      if (feed.toLowerCase() === eth.toLowerCase()) throw new Error("feed indisponível");
      return 2;
    });
    leitor.decimais = decimais;
    const dados = await carregarMercado(leitor);
    expect(dados.precos.find((linha) => linha.feed.toLowerCase() === eth.toLowerCase())?.preco).toEqual({ estado: "indisponivel" });
    expect(dados.precos.find((linha) => linha.feed.toLowerCase() === btc.toLowerCase())?.preco.estado).toBe("ok");
    await carregarMercado(leitor);
    expect(decimais).toHaveBeenCalledTimes(3);
  });

  it("NAV exige frescor e fonte conhecida, preservando a fonte alternativa", async () => {
    const leitor = leitorFalso();
    leitor.nav = async (i) => i === 0 ? { usd6: 1n, ts: 10n, fresh: false, source: 1 } : { usd6: 2n, ts: 20n, fresh: true, source: 0 };
    let dados = await carregarMercado(leitor);
    expect(dados.fundos.map((fundo) => fundo.nav)).toEqual([{ estado: "indisponivel" }, { estado: "indisponivel" }]);
    leitor.nav = async () => ({ usd6: 3n, ts: 30n, fresh: true, source: 2 });
    dados = await carregarMercado(leitor);
    expect(dados.fundos[0].nav).toEqual({ estado: "ok", usd6: 3n, ts: 30, fonte: 2 });
  });

  it("falha em um fundo mantém os outros", async () => {
    const leitor = leitorFalso();
    const originais = leitor.ativos;
    leitor.ativos = async (i) => { if (i === 1) throw new Error("falha"); return originais(i); };
    leitor.bloco = async () => { throw new Error("bloco indisponível"); };
    const dados = await carregarMercado(leitor);
    expect(dados.fundos[1].cesta).toBeNull();
    expect(dados.fundos[0].cesta).not.toBeNull();
    expect(dados.fundos[1].nav.estado).toBe("ok");
    expect(dados.bloco).toBeNull();
  });

  it("catálogo vazio devolve listas vazias", async () => {
    const leitor = leitorFalso();
    leitor.catalogo = async () => [];
    const dados = await carregarMercado(leitor);
    expect(dados.fundos).toEqual([]);
    expect(dados.precos).toEqual([]);
  });

  it("cargas concorrentes leem o catálogo uma vez", async () => {
    const leitor = leitorFalso();
    const catalogo = vi.spyOn(leitor, "catalogo");
    const [primeira, segunda] = await Promise.all([carregarMercado(leitor), carregarMercado(leitor)]);
    expect(catalogo).toHaveBeenCalledTimes(1);
    expect(primeira).toBe(segunda);
  });

  it("falha do catálogo rejeita e permite nova carga", async () => {
    const leitor = leitorFalso();
    const catalogo = leitor.catalogo;
    leitor.catalogo = async () => { throw new Error("catálogo indisponível"); };
    await expect(carregarMercado(leitor)).rejects.toThrow("catálogo indisponível");
    leitor.catalogo = catalogo;
    expect((await carregarMercado(leitor)).fundos).toHaveLength(2);
  });

  it("falha depois de sucesso vira desatualizado com os dados", () => {
    const dados: MercadoHome = { fundos: [], precos: [], bloco: 42n, lidoEm: 123 };
    expect(proximoEstado({ fase: "pronto", dados }, { tipo: "falha" })).toEqual({ fase: "desatualizado", dados });
    expect(proximoEstado({ fase: "carregando" }, { tipo: "falha" })).toEqual({ fase: "erro" });
    expect(proximoEstado(proximoEstado({ fase: "pronto", dados }, { tipo: "inicio" }), { tipo: "falha" })).toEqual({ fase: "desatualizado", dados });
    expect(proximoEstado({ fase: "carregando" }, { tipo: "ok", dados })).toEqual({ fase: "pronto", dados });
  });
});
