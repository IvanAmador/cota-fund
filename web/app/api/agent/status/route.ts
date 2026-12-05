import { loadAgentConfig } from "@/agent/config";
import { agentStatus } from "./status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() { return Response.json(agentStatus(loadAgentConfig()), { headers: { "Cache-Control": "no-store" } }); }
