import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { chain } from "@/lib/chain";

export type OperatorVerdict = { ok: true } | { ok: false; status: 401; error: string };

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function isSameOrigin(headers: Headers): boolean {
  if (headers.get("sec-fetch-site") === "same-origin") return true;
  const origin = headers.get("origin");
  const host = headers.get("host");
  if (!origin || !host) return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host.toLowerCase() === host.toLowerCase();
  } catch { return false; }
}

export function evaluateOperator(chainId: number, expected: string | undefined, provided: string | null | undefined, sameOrigin = false, strict = false): OperatorVerdict {
  const configured = !!expected?.trim();
  if (configured && provided && safeEqual(provided, expected!)) return { ok: true };
  if (!strict && ((!configured && chainId === 31337) || sameOrigin)) return { ok: true };
  return { ok: false, status: 401, error: strict ? "Informe a chave de operador." : "Requisição não autorizada." };
}

/** Devolve a resposta de recusa, ou null quando o operador está autorizado. */
export function checkOperator(request: NextRequest | Request): NextResponse | null {
  const verdict = evaluateOperator(chain.id, process.env.OPERATOR_TOKEN, request.headers.get("x-operator-token"), isSameOrigin(request.headers), process.env.OPERATOR_STRICT === "1");
  if (verdict.ok) return null;
  return NextResponse.json({ error: verdict.error, done: [], skipped: [{ item: "autorização", reason: verdict.error }] }, { status: verdict.status });
}
