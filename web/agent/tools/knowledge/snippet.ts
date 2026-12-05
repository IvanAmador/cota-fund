import { getChunk } from "@/agent/knowledge/search";
import { publicChunk } from "./search";

export function getSnippet(id: string, retrieved: Set<string>) {
  if (!retrieved.has(id)) return { error: "fonte não recuperada" };
  const chunk = getChunk(id);
  return chunk ? publicChunk(chunk) : { error: "fonte não recuperada" };
}
