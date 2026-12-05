import type { Chunk } from "./chunks";
export function extractChunks(file: { path: string; content: string }): Chunk[];
export function buildKnowledge(input: { sources: { path: string; content: string }[]; deployment: Record<string, string>; readme: string; rules: string; contracts?: string }): Chunk[];
