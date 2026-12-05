import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { MarketProposalView } from "./MarketProposalView";

it("mostra título, linhas e passos numerados", () => {
  const html = renderToStaticMarkup(createElement(MarketProposalView, { title: "Vender 2 CBC a US$ 20,00", status: { label: "Em andamento", variant: "pendente" }, rows: [{ term: "Fundo", value: "CBC" }], steps: [{ id: "a", title: "Aprovar cotas", status: { label: "Pronto", variant: "permitido" } }, { id: "b", title: "Criar oferta de venda", status: { label: "Bloqueado", variant: "bloqueado" } }] }));
  expect(html).toContain("1 de 2 — Aprovar cotas");
  expect(html).toContain("2 de 2 — Criar oferta de venda");
  expect(html).toContain(">Fundo</dt>");
});
