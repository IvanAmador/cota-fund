import { describe, expect, it } from "vitest";
import { readMarket, quoteOrder, sendMarketAction } from "@/lib/contracts";
import { personaAddress } from "@/lib/personas";

// Exemplo-âncora do spec: 20 cotas a 20,40 => comprador paga 412,08, vendedor recebe 399,84, tesouraria 12,24.
// Requer anvil semeado, carência de A vencida (>180 s depois do Seed) e NAV de 20,00.
// Com lote de A mais velho que 600 s a penalidade é 0 (vendedor recebe 408,00); com lote novo, 399,84.
// Rodar: NEXT_PUBLIC_CHAIN_ID=31337 npx vitest run --config integration/vitest.config.ts integration/anchor.int.test.ts
describe("exemplo-âncora no anvil", () => {
  it("A vende 20 cotas a 20,40 e B compra; a conta bate com o spec", async () => {
    const A = personaAddress("A"), B = personaAddress("B");
    const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 3600);
    await sendMarketAction(0, "A", "fundApprove", { amount: 20n });
    await sendMarketAction(0, "B", "usdApprove", { amount: 1_000_000_000n });
    const created = await sendMarketAction(0, "A", "createSell", { qty: 20n, price: 20_400_000n, expiresAt });
    const snap = await readMarket(0, B);
    const order = snap.orders.find((o) => o.maker.toLowerCase() === A.toLowerCase() && o.qty === 20n && o.price === 20_400_000n)!;
    expect(order, "oferta criada " + created.hash).toBeTruthy();
    const q = await quoteOrder(order.id, B);
    console.log("quote", q);
    expect(q.buyerPays).toBe(412_080_000n);
    // A penalidade de 2% só incide sobre lotes com menos de 600 s (penaltyAgeSecs); com lote antigo ela é 0.
    expect(q.sellerReceives).toBe(q.gross - q.penalty);
    expect(q.treasuryAmount).toBe(q.spread + q.penalty);
    expect([0n, 8_160_000n]).toContain(q.penalty);
    const r = await sendMarketAction(0, "B", "accept", { id: order.id, maxBuyerPays: q.buyerPays, minSellerReceives: q.sellerReceives });
    console.log("refused", r.refused);
    expect(r.refused).toEqual([]);
  });
});
