import { describe, expect, it } from "vitest";
import { createLatest, currentValue } from "./latest-request";

describe("leituras concorrentes", () => {
  it("só a requisição mais recente continua válida", () => {
    const start = createLatest();
    const first = start();
    expect(first()).toBe(true);
    const second = start();
    expect(first()).toBe(false);
    expect(second()).toBe(true);
  });
  it("valor de outra chave ou com erro não é exibido", () => {
    const data = { key: "a", value: 1 };
    expect(currentValue({ data, error: undefined }, "a")).toBe(1);
    expect(currentValue({ data, error: undefined }, "b")).toBeUndefined();
    expect(currentValue({ data, error: new Error("falha") }, "a")).toBeUndefined();
    expect(currentValue({ data: undefined, error: undefined }, "a")).toBeUndefined();
  });
});
