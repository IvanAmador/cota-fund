import { describe, expect, it } from "vitest";
import { splitOffers } from "./offer-tabs";

describe("splitOffers", () => {
  it("separa ofertas abertas do histórico", () => {
    const orders = [{ status: 0 }, { status: 1 }, { status: 2 }, { status: 3 }];
    expect(splitOffers(orders)).toEqual({ open: [orders[0]], history: orders.slice(1) });
  });
});
