import { describe, expect, it } from "vitest";
import { applyTourEvent, currentAction, emptyProgress, readProgress, writeProgress, guidedQuantity, nextStep, normalizeStep, previousStep, readRoteiro, ROTEIRO_STEPS, writeRoteiro } from "./roteiro-core";

describe("roteiro-core", () => {
  const last = ROTEIRO_STEPS.length;

  it("avança, volta e limita os passos", () => {
    expect(nextStep(last)).toBe(last);
    expect(previousStep(1)).toBe(1);
    expect(normalizeStep(99)).toBe(last);
    expect(normalizeStep("2")).toBe(1);
  });

  it("persiste o passo na sessão e remove ao encerrar", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) };
    writeRoteiro(storage, 3); expect(readRoteiro(storage)).toBe(3); writeRoteiro(storage, null); expect(readRoteiro(storage)).toBeNull();
  });

  it("cada cena cria a própria situação: válida, subscrição + carência, jurisdição e concentração", () => {
    const scenes = ROTEIRO_STEPS.filter((step) => step.route === "/transferir" || step.route === "/subscrever");
    expect(scenes.map((step) => [step.route, step.persona, step.recipient, step.amount, step.fund])).toEqual([
      ["/transferir", "A", "B", "one", undefined],
      ["/subscrever", "B", undefined, "one", 2],
      ["/transferir", "B", "A", "all", 2],
      ["/transferir", "A", "D", "one", undefined],
      ["/transferir", "A", "E", "over-limit", undefined],
      ["/transferir", "A", "C", "one", undefined],
    ]);
  });

  it("a carência é mostrada logo depois de uma subscrição (transferências preservam a data do lote)", () => {
    const blocked = ROTEIRO_STEPS.findIndex((step) => step.amount === "all");
    expect(ROTEIRO_STEPS[blocked - 1]).toMatchObject({ route: "/subscrever", persona: "B", fund: ROTEIRO_STEPS[blocked].fund });
  });

  it("o texto não promete prazo de carência diferente do contrato", () => {
    for (const step of ROTEIRO_STEPS) expect(step.text).not.toMatch(/10 minutos/);
  });
});

describe("guidedQuantity", () => {
  it("one envia uma cota", () => {
    expect(guidedQuantity("one", { senderBalance: 40n })).toBe(1n);
  });

  it("all pega o saldo inteiro, inclusive o que está em carência", () => {
    expect(guidedQuantity("all", { senderBalance: 43n })).toBe(43n);
    expect(guidedQuantity("all", { senderBalance: 0n })).toBe(1n);
  });

  it("over-limit passa uma cota do limite do destinatário", () => {
    // limite 50% de 200 = 100; Inês com 100 -> 1 cota já estoura; com 95 -> 6.
    expect(guidedQuantity("over-limit", { senderBalance: 43n, recipientBalance: 100n, authorizedShares: 200n, maxBps: 5000 })).toBe(1n);
    expect(guidedQuantity("over-limit", { senderBalance: 43n, recipientBalance: 95n, authorizedShares: 200n, maxBps: 5000 })).toBe(6n);
  });

  it("over-limit sem dados do destinatário cai para uma cota", () => {
    expect(guidedQuantity("over-limit", { senderBalance: 43n })).toBe(1n);
  });
});

describe("progresso do roteiro", () => {
  const memory = () => {
    const values = new Map<string, string>();
    return { values, getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v), removeItem: (k: string) => void values.delete(k) };
  };
  const created = () => applyTourEvent(emptyProgress(6), { step: 6, name: "market-created", offer: { fund: 0, id: "12" } });

  it("tem 10 passos e o último convida a explorar", () => {
    expect(ROTEIRO_STEPS).toHaveLength(10);
    expect(ROTEIRO_STEPS[9].links?.map((l) => l.href)).toEqual(["/carteira", "/emissor#funds", "/emissor#investors", "/entrar#investor-name", "/mercado"]);
    expect(ROTEIRO_STEPS[9].agent?.label).toBe("Perguntar ao assistente");
  });

  it("o passo 2 chama o botão apenas de Subscrever", () => {
    expect(ROTEIRO_STEPS[1].actions[0].label).toBe("Clique em Subscrever");
  });

  it("nenhum texto fala em chave de operador", () => {
    expect(JSON.stringify(ROTEIRO_STEPS)).not.toMatch(/chave de operador/i);
  });

  it("evento de outro passo não marca nada", () => {
    const p = emptyProgress(4);
    expect(applyTourEvent(p, { step: 3, name: "transfer-blocked" })).toBe(p);
  });

  it("ação posterior marca as anteriores", () => {
    const p = applyTourEvent(emptyProgress(3), { step: 3, name: "transfer-blocked", fund: 2 });
    expect(p.done).toEqual(["preview", "force"]);
    expect(currentAction(p)).toBeUndefined();
  });

  it("subscrição de outro fundo não conclui o passo 2", () => {
    expect(applyTourEvent(emptyProgress(2), { step: 2, name: "subscribed", fund: 0 }).done).toEqual([]);
    expect(applyTourEvent(emptyProgress(2), { step: 2, name: "subscribed", fund: 2 }).done).toEqual(["subscribe"]);
  });

  it("resultado inesperado orienta e mantém a ação", () => {
    const p = applyTourEvent(emptyProgress(3), { step: 3, name: "transfer-ok", fund: 2 });
    expect(p.done).toEqual([]);
    expect(p.message).toMatch(/passo 2/);
  });

  it("falha mostra o motivo sem marcar", () => {
    const p = applyTourEvent(emptyProgress(1), { step: 1, name: "failed", message: "sem rede" });
    expect(p).toMatchObject({ done: [], message: "sem rede" });
  });

  it("oferta que sumiu volta a criar; depois do aceite é ignorado", () => {
    const gone = applyTourEvent(created(), { step: 6, name: "market-offer-gone" });
    expect(gone.done).toEqual([]);
    expect(gone.offer).toBeUndefined();
    expect(gone.message).toContain("#12");
    const accepted = applyTourEvent(created(), { step: 6, name: "market-accepted" });
    expect(applyTourEvent(accepted, { step: 6, name: "market-offer-gone" })).toBe(accepted);
  });

  it("progresso sobrevive a recarregar e ignora lixo ou outro passo", () => {
    const storage = memory();
    writeProgress(storage, created());
    expect(readProgress(storage, 6)).toEqual(created());
    expect(readProgress(storage, 7)).toEqual(emptyProgress(7));
    for (const junk of ["{lixo", "null", '{"step":6}']) {
      storage.values.set("d9-roteiro-progress", junk);
      expect(readProgress(storage, 6)).toEqual(emptyProgress(6));
    }
    writeProgress(storage, null);
    expect(storage.values.size).toBe(0);
  });
});

describe("envio direto para a carteira revogada", () => {
  it("vem depois da revogação, é recusado pelo contrato e a recusa conclui o passo", () => {
    const step = ROTEIRO_STEPS[7];
    expect(ROTEIRO_STEPS[6].route).toBe("/burlar");
    expect(step).toMatchObject({ route: "/transferir", persona: "A", recipient: "C", doneText: "Recusada pelo contrato: destinatário não aprovado." });
    expect(step.actions.map((a) => a.on)).toEqual(["preview-blocked", "transfer-blocked"]);
    const done = applyTourEvent(emptyProgress(8), { step: 8, name: "transfer-blocked" });
    expect(currentAction(done)).toBeUndefined();
    expect(applyTourEvent(emptyProgress(8), { step: 8, name: "transfer-ok" }).message).toMatch(/aceitou o envio/);
  });
});
