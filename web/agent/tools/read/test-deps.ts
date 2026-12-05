import { vi } from "vitest";
import type { ReadDeps } from "./deps";

export function testReadDeps(overrides: Partial<ReadDeps> = {}): ReadDeps {
  return { catalog: vi.fn(), wallet: vi.fn(), fundPublic: vi.fn(), preview: vi.fn(), market: vi.fn(), freshMarket: vi.fn(), openOrdersOf: vi.fn(), allowances: vi.fn(), blockTime: vi.fn(), marketPublic: vi.fn(), marketPaused: vi.fn(), order: vi.fn(), quote: vi.fn(), requirements: vi.fn(), shareBalance: vi.fn(), ...overrides };
}
