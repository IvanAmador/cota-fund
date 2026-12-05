import { describe, expect, it } from "vitest";
import { formatPrice, formatScaled } from "./format-price";
describe("formata??o de valores escalados", () => {
  it("formata pre?os em d?lares com precis?o bigint", () => {
    expect(formatPrice(166011000000n)).toBe("US$ 1.660,11");
    expect(formatPrice(123456789n)).toBe("US$ 1,234568");
    expect(formatPrice(999999999999999999999999n, 8)).toBe("US$ 10.000.000.000.000.000,00");
    expect(formatPrice(-125000000n)).toBe("US$ -1,25");
  });
  it("formata quantidades", () => { expect(formatScaled(1204052922896707962n, 18, 4, 4)).toBe("1,2041"); });
});
