import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExemploConversa } from "@/components/home/ExemploConversa";

describe("exemplo de conversa na home", () => {
  const html = () => renderToStaticMarkup(createElement(ExemploConversa));

  it("mostra a proposta de um passo só, como o assistente usa", () => {
    expect(html()).toContain("Criar oferta de venda");
    expect(html()).toMatch(/>Confirmar<\/button>/);
    expect(html()).not.toContain("passo");
    expect(html()).not.toMatch(/\d de \d/);
    expect(html()).not.toContain("Aprovar cotas");
  });

  it("usa o título, as linhas e os rótulos do cartão real", () => {
    const out = html();
    expect(out).toContain("Vender 2 CBC a US$ 20,00");
    expect(out).toContain("0% (igual ao NAV)");
    expect(out).toContain("Rafael Moreira");
    expect(out).toContain(">Validade da oferta</dt>");
    expect(out).toContain("Aguardando você");
    expect(out).toContain("Pronto");
  });

  it("o botão do exemplo tem a aparência do real e não recebe foco", () => {
    const button = html().match(/<button[^>]*>Confirmar<\/button>/)?.[0] ?? "";
    expect(button).not.toMatch(/\sdisabled(=|\s|>)/);
    expect(button).toContain('tabindex="-1"');
    expect(button).toContain('aria-disabled="true"');
  });
});
