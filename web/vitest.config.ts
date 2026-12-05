import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

// A rede dos testes segue o manifesto sincronizado (npm run sync), igual ao app.
const manifest = readFileSync(new URL("./lib/generated/deployment.ts", import.meta.url), "utf8");
const chainId = /deploymentChainId = (\d+)/.exec(manifest)?.[1] ?? "31337";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: { include: ["lib/**/*.test.ts", "agent/**/*.test.ts"], env: { NEXT_PUBLIC_CHAIN_ID: chainId } },
});
