import type { UIMessage } from "ai";
import { z } from "zod";
import type { AgentConfig } from "@/agent/config";
import { sanitizeText } from "@/agent/guards/sanitize";

export type AgentContext = { route: string; fundIndex?: number; address?: string };
export const AgentContextSchema: z.ZodType<AgentContext> = z.object({
  route: z.string().max(64).regex(/^\/[A-Za-z0-9_\-\/]*$/),
  fundIndex: z.number().int().min(0).max(99).optional(),
  address: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional(),
});
export type AgentRequest = { messages: UIMessage[]; context: AgentContext };

export async function readBodyCapped(req: Request, maxBytes: number): Promise<{ ok: true; text: string } | { ok: false; status: 413 }> {
  const length = req.headers.get("content-length");
  if (length !== null && Number(length) > maxBytes) return { ok: false, status: 413 };
  if (!req.body) return { ok: true, text: "" };
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      text += decoder.decode(value, { stream: true });
    }
    return { ok: true, text: text + decoder.decode() };
  } finally {
    reader.releaseLock();
  }
}

export function validateAgentRequest(rawBody: string, cfg: Pick<AgentConfig, "maxMessages" | "maxInputChars">):
  { ok: true; value: AgentRequest } | { ok: false; status: 400 | 413; error: string } {
  const invalid = { ok: false, status: 400, error: "Requisição inválida." } as const;
  const tooLarge = { ok: false, status: 413, error: "Requisição muito grande." } as const;
  let raw: unknown;
  try { raw = JSON.parse(rawBody); } catch { return invalid; }
  if (!raw || typeof raw !== "object") return invalid;
  const data = raw as Record<string, unknown>;
  const context = AgentContextSchema.safeParse(data.context);
  if (!context.success || !Array.isArray(data.messages) || data.messages.length === 0) return invalid;
  if (data.messages.length > cfg.maxMessages) return tooLarge;
  const messages: UIMessage[] = [];
  let userChars = 0;
  for (const [index, item] of data.messages.entries()) {
    if (!item || typeof item !== "object") return invalid;
    const message = item as Record<string, unknown>;
    if ((message.role !== "user" && message.role !== "assistant") || !Array.isArray(message.parts)) return invalid;
    const parts: { type: "text"; text: string }[] = [];
    for (const itemPart of message.parts) {
      if (!itemPart || typeof itemPart !== "object") return invalid;
      const part = itemPart as Record<string, unknown>;
      if (part.type !== "text") continue;
      if (typeof part.text !== "string") return invalid;
      const text = sanitizeText(part.text, Number.MAX_SAFE_INTEGER);
      if (text) parts.push({ type: "text", text });
    }
    if (message.role === "user") {
      if (!parts.length) return invalid;
      userChars += parts.reduce((total, part) => total + part.text.length, 0);
      if (userChars > cfg.maxInputChars) return tooLarge;
    }
    if (parts.length) messages.push({ id: typeof message.id === "string" ? message.id : `m${index}`, role: message.role, parts });
  }
  const last = data.messages[data.messages.length - 1] as Record<string, unknown>;
  if (last.role !== "user") return invalid;
  return { ok: true, value: { messages, context: context.data } };
}
