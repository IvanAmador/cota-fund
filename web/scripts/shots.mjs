// Screenshots determinísticos das 9 rotas. Uso: node scripts/shots.mjs <label> [--report-only]
// Sobe `next start` (requer `next build` prévio com as mesmas NEXT_PUBLIC_*), nunca executa ações de escrita.
// Falha por: pageerror, resposta >= 500, overflow horizontal da página. console.error vira aviso em errors.json.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { cleanEnv } from "./env.mjs";

const require = createRequire(import.meta.url);
const label = process.argv[2] ?? "shots";
const reportOnly = process.argv.includes("--report-only");
const PORT = process.env.SHOTS_PORT ?? "3100";
const base = `http://127.0.0.1:${PORT}`;
const routes = [["home", "/"], ["entrar", "/entrar"], ["carteira", "/carteira"], ["transferir", "/transferir"], ["mercado", "/mercado"], ["subscrever", "/subscrever"], ["emissor", "/emissor"], ["evidencias", "/evidencias"], ["burlar", "/burlar"]];
const extra = (process.env.SHOTS_EXTRA ?? "").split(",").filter(Boolean).map((e) => e.split(":"));
if (process.env.SHOTS_ONLY_EXTRA) routes.length = 0;
routes.push(...extra);
const viewports = [[1440, 900], [390, 844], [375, 812]];
const outDir = path.resolve(".shots", label);
mkdirSync(outDir, { recursive: true });

const nextBin = require.resolve("next/dist/bin/next");
const server = spawn(process.execPath, [nextBin, "start", "-p", PORT, "-H", "127.0.0.1"], { env: cleanEnv({ NODE_ENV: "production" }), stdio: ["ignore", "pipe", "pipe"] });
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(base + "/"); if (r.status < 500) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("servidor não subiu:\n" + serverLog.slice(-2000));
}

const failures = [];
const warnings = [];
try {
  await waitReady();
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  for (const [w, h] of viewports) {
    const context = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: "reduce", locale: "pt-BR" });
    for (const [name, route] of routes) {
      const page = await context.newPage();
      const tag = `${name}@${w}`;
      page.on("pageerror", (e) => failures.push(`${tag} pageerror: ${e.message}`));
      page.on("console", (m) => { if (m.type() === "error") warnings.push(`${tag} console: ${m.text().slice(0, 300)}`); });
      page.on("response", (r) => { if (r.url().startsWith(base) && r.status() >= 500) failures.push(`${tag} HTTP ${r.status()} ${r.url()}`); });
      await page.goto(base + route, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main", { timeout: 15000 }).catch(() => failures.push(`${tag} sem <main>`));
      await page.waitForTimeout(Number(process.env.SHOTS_WAIT_MS ?? 1500));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 1) failures.push(`${tag} overflow horizontal de ${overflow}px`);
      await page.screenshot({ path: path.join(outDir, `${name}-${w}.png`), fullPage: true });
      await page.close();
    }
    await context.close();
  }
  await browser.close();
} catch (e) {
  failures.push(String(e));
} finally {
  server.kill();
}

writeFileSync(path.join(outDir, "errors.json"), JSON.stringify({ failures, warnings }, null, 2));
console.log(`shots: ${routes.length * viewports.length} imagens em ${outDir}; ${failures.length} falhas, ${warnings.length} avisos`);
for (const f of failures) console.log("  FALHA", f);
process.exit(failures.length && !reportOnly ? 1 : 0);
