import { describe, expect, it } from "vitest";
import { readMarket, quoteOrder, sendMarketAction, fundAddress } from "@/lib/contracts";
import { personaAddress } from "@/lib/personas";
import { publicClient } from "@/lib/contracts/clients";
import { SecondaryMarketAbi } from "@/lib/generated/abis";
import { deployment } from "@/lib/generated/deployment";

// Roda somente com anvil semeado: npx vitest run --config integration/vitest.config.ts integration/market.int.test.ts
describe("mercado no Anvil semeado", () => {
  it("lista ordens do fundo e consulta a cotação por persona", async () => {
    const persona = "A" as const;
    const maker = personaAddress(persona);
    let market = await readMarket(0, maker);

    if (market.orders.length === 0) {
      // createSell valida aprovação/NAV, mas a carência só é checada na liquidação.
      const nav = market.nav.usd6;
      const result = await sendMarketAction(0, persona, "createSell", {
        qty: 1n,
        price: nav,
        expiresAt: BigInt(Math.floor(Date.now() / 1000) + 3_600),
      });
      expect(result.receipt.status).toBe("success");
      market = await readMarket(0, maker);
    }

    expect(market.orders.length).toBeGreaterThan(0);
    const order = market.orders[0];
    const quote = await quoteOrder(order.id, maker);
    expect(quote.gross).toBe(order.qty * order.price);
    expect(quote.buyerPays).toBeGreaterThanOrEqual(quote.gross);
    expect(order.fund).toBe(fundAddress(0));

    const onChainOrder = await publicClient().readContract({
      address: deployment.market,
      abi: SecondaryMarketAbi,
      functionName: "getOrder",
      args: [order.id],
    });
    expect(onChainOrder.maker.toLowerCase()).toBe(order.maker.toLowerCase());
  });
});
