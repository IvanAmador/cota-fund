import { knowledgeChunks, type Chunk } from "@/agent/knowledge/chunks";
import { searchChunks } from "@/agent/knowledge/search";

export function publicChunk({ id, contract, name, file, startLine, endLine, text, address }: Chunk) {
  return { id, contract, name, file, startLine, endLine, address, text: text.slice(0, 800) };
}
export function searchKnowledge(query: string) {
  return searchChunks(query, knowledgeChunks, 5).map(publicChunk);
}
