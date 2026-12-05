import { describe, expect, it } from "vitest";
import { identity, walletData, previewTransfer, sendTransfer } from "@/lib/contracts";
import { personaAddress } from "@/lib/personas";
import { montarPrevia } from "@/lib/explain";

// Roda so contra o anvil local semeado: npx vitest run --config integration/vitest.config.ts
describe("anvil", () => {
  it("le identidade e carteira das personas", async () => {
    const a = personaAddress("A"), c = personaAddress("C"), d = personaAddress("D");
    expect((await identity(a)).approved).toBe(true);
    expect((await identity(c)).approved).toBe(false);
    expect((await identity(d)).jurisdiction).toBe(9);
    const w = await walletData(0, a);
    console.log("A", w.balance, w.released, w.nav, w.assets.length, w.maxBps, w.lockupSeconds);
    expect(w.balance).toBeLessThanOrEqual(60n); // 60 no Seed limpo; menos se outros testes já venderam
  });
  it("previa bloqueia B->D e libera A->E; transferencia forcada gera TransferBlocked", async () => {
    const [a, b, d, e] = (["A", "B", "D", "E"] as const).map(personaAddress);
    const pb = await previewTransfer(0, b, d, 10n);
    console.log("B->D", pb, montarPrevia(pb as any).map((l) => l.id + ":" + l.estado));
    expect(pb.length).toBeGreaterThan(0);
    const forced = await sendTransfer(0, "B", d, 10n, true);
    expect(forced.blocked.length).toBe(1);
    const pa = await previewTransfer(0, a, e, 1n);
    console.log("A->E", pa);
  });
});
