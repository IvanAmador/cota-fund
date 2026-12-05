import { NextRequest, NextResponse } from "next/server";
import { dataSaoPaulo } from "@/lib/cambio/convert";
import { validarDatas } from "@/lib/cambio/datas";
import { permitir } from "@/lib/cambio/limite";
import { servicoCambio } from "@/lib/cambio/server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
export async function GET(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  if (!permitir(ip, Date.now())) return NextResponse.json({ error: "Limite de pedidos excedido." }, { status: 429, headers });
  const datas = validarDatas(request.nextUrl.searchParams.get("datas"), dataSaoPaulo(Date.now() / 1000));
  if (!datas) return NextResponse.json({ error: "Datas inválidas." }, { status: 400, headers });
  return NextResponse.json({ taxas: await servicoCambio.historico(datas) }, { headers });
}
