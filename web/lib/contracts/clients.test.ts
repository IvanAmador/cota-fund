import { expect, it, vi } from "vitest";
import { explorerAddressLink } from "./clients";
import { explorerBase } from "@/lib/chain";

it("usa a base configurada e preserva a ausência de explorador", () => {
  const address = "0x0000000000000000000000000000000000000001";
  vi.stubEnv("NEXT_PUBLIC_EXPLORER_URL", "https://explorer.example/");
  expect(explorerAddressLink(address)).toBe(`https://explorer.example/address/${address}`);
  vi.stubEnv("NEXT_PUBLIC_EXPLORER_URL", "");
  const base = explorerBase();
  expect(explorerAddressLink(address)).toBe(base ? `${base}/address/${address}` : null);
  vi.unstubAllEnvs();
});
