import { NextResponse } from "next/server";
import { servicoCambio } from "@/lib/cambio/server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  return NextResponse.json(await servicoCambio.atual(), { headers: { "Cache-Control": "no-store" } });
}
