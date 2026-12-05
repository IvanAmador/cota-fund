import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CODES, duracao, explain, jurisdicao, jurisdicaoNome, LINHAS_PREVIA, montarPrevia } from "./explain";
import { formatTusd } from "./format";

describe("CODES", () => {
  it("espelha contracts/src/Codes.sol", () => {
    const sol = readFileSync(new URL("../../contracts/src/Codes.sol", import.meta.url), "utf8");
    const doContrato = [...sol.matchAll(/uint8 internal constant (\w+) = (\d+);/g)].map((m) => [m[1], Number(m[2])]);
    expect(Object.fromEntries(doContrato)).toEqual(CODES);
  });
});

describe("explain", () => {
  it("orienta o deposito de tUSD", () => {
    expect(explain(CODES.INSUFFICIENT_FUNDS).acao).toContain("Depositar tUSD");
  });
  it("toda regra conhecida tem mensagem e ação", () => {
    for (const code of Object.values(CODES).filter((c) => c > 0)) {
      const e = explain(code, 5n);
      expect(e.name).not.toBe("UNKNOWN");
      expect(e.mensagem.length).toBeGreaterThan(10);
      expect(e.acao.length).toBeGreaterThan(5);
    }
  });

  it("carência sem lote a liberar não diz 'faltam 0 s'", () => {
    const e = explain(CODES.GRACE_PERIOD, 0n);
    expect(e.mensagem).toContain("não tem cotas liberadas");
    expect(e.mensagem).not.toContain("0 s");
  });
  it("carência mostra o tempo restante", () => {
    const e = explain(CODES.GRACE_PERIOD, 161n);
    expect(e.mensagem).toContain("2 min 41 s");
    expect(e.estado).toBe("pendente");
  });

  it("concentração mostra o máximo recebível", () => {
    expect(explain(CODES.CONCENTRATION_LIMIT, 25n).mensagem).toContain("25");
  });

  it("capacidade excedida mostra as cotas restantes", () => {
    const e = explain(CODES.CAPACITY_EXCEEDED, 40n);
    expect(e.name).toBe("CAPACITY_EXCEEDED");
    expect(e.mensagem).toContain("40");
  });

  it("oráculo velho é desatualizado, não bloqueado", () => {
    expect(explain(CODES.ORACLE_STALE, 7200n).estado).toBe("desatualizado");
  });

  it("código desconhecido não quebra", () => {
    const e = explain(99);
    expect(e.name).toBe("UNKNOWN");
    expect(e.mensagem).toContain("99");
  });
});

describe("textos de tela", () => {
  it("não inventa o endereço 0x0000 quando o contrato não informa a conta", () => {
    expect(explain(CODES.RECIPIENT_NOT_APPROVED, 0n).mensagem).toBe("O destinatário não está aprovado ou foi revogado.");
    expect(explain(CODES.SENDER_NOT_APPROVED, 0n).mensagem).toBe("O remetente não está aprovado para este fundo.");
    expect(explain(CODES.FROZEN, 0n).mensagem).toBe("A conta está congelada pelo emissor.");
  });

  it("mostra o endereço quando o contrato informa a conta", () => {
    expect(explain(CODES.RECIPIENT_NOT_APPROVED, 0xabcn).mensagem).toContain("0x0000…0abc");
  });

  it("nomeia a jurisdição", () => {
    expect([1, 2, 9].map(jurisdicao)).toEqual(["BR", "PT", "US"]);
    expect(jurisdicao(0)).toBe("—");
    expect(jurisdicao(7)).toBe("código 7");
    expect(explain(CODES.JURISDICTION_NOT_ALLOWED, 9n).mensagem).toContain("(Estados Unidos)");
  });

  it("concorda o singular de cota", () => {
    expect(explain(CODES.CONCENTRATION_LIMIT, 1n).mensagem).toContain("no máximo 1 cota.");
    expect(explain(CODES.CAPACITY_EXCEEDED, 1n).mensagem).toContain("Resta 1 cota.");
    expect(explain(CODES.CAPACITY_EXCEEDED, 40n).mensagem).toContain("Restam 40 cotas.");
  });
});

describe("duracao", () => {
  it("formata segundos, minutos, horas e dias", () => {
    expect(duracao(45)).toBe("45 s");
    expect(duracao(161)).toBe("2 min 41 s");
    expect(duracao(3 * 3600 + 5 * 60)).toBe("3 h 5 min");
    expect(duracao(90 * 86400)).toBe("90 d 0 h");
  });
});

describe("montarPrevia", () => {
  it("sem falhas: 5 linhas permitidas", () => {
    const l = montarPrevia([]);
    expect(l).toHaveLength(5);
    expect(l.every((x) => x.estado === "permitido")).toBe(true);
  });

  it("carência bloqueia só a linha de carência", () => {
    const l = montarPrevia([{ code: CODES.GRACE_PERIOD, data: 161n }]);
    expect(l.filter((x) => x.estado === "bloqueado").map((x) => x.id)).toEqual(["carencia"]);
  });

  it("remetente e destinatário não aprovados caem na mesma linha; congelado e pausado em Fundo ativo", () => {
    expect(montarPrevia([{ code: CODES.SENDER_NOT_APPROVED, data: 1n }])[0].estado).toBe("bloqueado");
    expect(montarPrevia([{ code: CODES.RECIPIENT_NOT_APPROVED, data: 1n }])[0].estado).toBe("bloqueado");
    expect(montarPrevia([{ code: CODES.FROZEN, data: 1n }])[4].estado).toBe("bloqueado");
    expect(montarPrevia([{ code: CODES.PAUSED, data: 0n }])[4].estado).toBe("bloqueado");
  });
});

describe("mensagens de bloqueio legíveis", () => {
  it("preço fora da faixa: data é o NAV", () => {
    const m = explain(CODES.PRICE_OUT_OF_BAND, 20_000_000n, { bandBps: 1_000n }).mensagem;
    expect(m).toContain("±10%");
    expect(m).toContain("US$ 20,00");
    expect(m).not.toContain("bps");
  });
  it("data zero é omitido", () => {
    expect(explain(CODES.ORACLE_STALE, 0n).mensagem).not.toMatch(/0 s/);
    expect(explain(CODES.ATTESTATION_EXPIRED, 0n).mensagem).not.toContain("validade");
    expect(explain(CODES.PRICE_OUT_OF_BAND, 0n).mensagem).not.toContain("0,00");
    expect(explain(CODES.JURISDICTION_NOT_ALLOWED, 0n).mensagem).not.toContain("—");
  });
  it("atestação vencida mostra a data", () => {
    expect(explain(CODES.ATTESTATION_EXPIRED, 1_796_299_200n).mensagem).toContain("03/12/2026");
  });
  it("oráculo velho manda aguardar um novo preço", () => {
    expect(explain(CODES.ORACLE_STALE, 7200n).acao).toBe("Aguarde um novo preço e tente de novo.");
  });
  it("valores em tUSD e sem jargão", () => {
    expect(explain(CODES.INSUFFICIENT_FUNDS, 12_500_000n).mensagem).toContain("US$ 12,50");
    expect(explain(CODES.QUOTE_CHANGED, 21_000_000n).mensagem).toContain("US$ 21,00");
    for (const code of [CODES.FUNDS_ALLOWANCE, CODES.SHARES_ALLOWANCE]) {
      const a = explain(code, 0n);
      expect(a.mensagem + a.acao).not.toContain("allowance");
    }
    expect(explain(CODES.FUNDS_ALLOWANCE, 3_000_000n).mensagem).toContain("US$ 3,00");
  });
  it("formata tUSD com duas casas", () => {
    expect(formatTusd(20_400_000n)).toBe("US$ 20,40");
    expect(formatTusd(1_234_567_890_000n)).toBe("US$ 1.234.567,89");
  });
  it("jurisdição por nome e sem lista fixa", () => {
    const e = explain(CODES.JURISDICTION_NOT_ALLOWED, 9n);
    expect(e.mensagem).toContain("Estados Unidos");
    expect(e.acao).not.toContain("BR ou PT");
    expect([1, 2, 9, 0, 7].map(jurisdicaoNome)).toEqual(["Brasil", "Portugal", "Estados Unidos", "—", "código 7"]);
  });
  it("a primeira linha da prévia fala de remetente e destinatário", () => {
    expect(LINHAS_PREVIA[0].nome).toBe("Remetente e destinatário aprovados");
  });
});
