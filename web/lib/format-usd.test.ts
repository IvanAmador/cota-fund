import { expect, it } from "vitest";
import { formatUsd } from "./format";

it("mostra o patrimônio em USD, com duas casas", () => {
  expect(formatUsd(52_545_490_000n)).toBe("US$ 52.545,49");
  expect(formatUsd(0n)).toBe("US$ 0,00");
  expect(formatUsd(-1_000_000n)).toBe("-US$ 1,00");
  expect(formatUsd(5_000n)).toBe("US$ 0,01");
});
