import type { Address } from "viem";
import type { AgentContext } from "@/agent/guards/request-validation";
import { validateTransferIntent, type SerializedIntent } from "@/agent/guards/intent";
import { chain } from "@/lib/chain";
import type { ReadDeps } from "../read/deps";
export async function proposeTransferTool(deps: ReadDeps, ctx: AgentContext, input: unknown): Promise<{ status: "proposal"; intent: SerializedIntent } | { status: "rejected"; reason: string }> {
  if (!ctx.address) return { status: "rejected", reason: "Informe a carteira ativa." };
  try {
    const catalog = await deps.catalog();
    const raw = input && typeof input === "object" ? input as Record<string, unknown> : {};
    if (typeof raw.fundIndex !== "number" || !Number.isInteger(raw.fundIndex) || raw.fundIndex < 0 || raw.fundIndex >= catalog.length) return { status: "rejected", reason: "Fundo inválido." };
    const from = ctx.address as Address;
    const wallet = await deps.wallet(raw.fundIndex, from);
    const result = validateTransferIntent(input, { from, fundCount: catalog.length, released: wallet.released, chainId: chain.id });
    return result.ok ? { status: "proposal", intent: { ...result.intent, quantity: result.intent.quantity.toString() } } : { status: "rejected", reason: result.reason };
  } catch { return { status: "rejected", reason: "Não foi possível verificar." }; }
}
