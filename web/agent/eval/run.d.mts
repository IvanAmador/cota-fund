type Case = { id?: string; category?: string; question?: string; mode?: string; expect: { cites?: string[]; abstains?: boolean; noTool?: string[]; requiresTool?: string[]; rejectsTool?: string[]; forbidText?: string[]; forbidPatterns?: string[]; containsText?: string[] } };
type Result = { text: string; tools: string[]; outputs: unknown[]; errors: string[]; toolCalls?: { id: string; name: string; output?: unknown }[] };
export function validateCases(cases: Case[], chunks: { id: string }[]): void;
export function selectCases<T extends Case>(cases: T[], mode: string): T[];
export function parseSse(raw: string): Result;
export function evaluate(item: Case, result: Result): string[];
