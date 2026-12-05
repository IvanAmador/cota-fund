import chunks from "./generated/chunks.json";

export type Chunk = { id: string; kind: "function" | "event" | "error" | "rule" | "risk" | "contract"; contract: string; name: string; file: string; startLine: number; endLine: number; sourceSha: string; text: string; address?: string };
export const knowledgeChunks = chunks as unknown as Chunk[];
