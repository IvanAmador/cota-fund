// Execute com o servidor já iniciado; AGENT_ENABLED=0 ou 1 deve corresponder ao servidor.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const base = process.env.BASE_URL ?? "http://localhost:3000";
const enabled = process.env.AGENT_ENABLED !== "0";
const dir = path.resolve("../Docs/agent-shots");
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, locale: "pt-BR" });
    const statusResponse = page.waitForResponse(response => response.url().includes("/api/agent/status"));
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await statusResponse;
    const button = page.getByRole("button", { name: "Abrir assistente" });
    if (!enabled) {
      if (await button.count()) throw new Error("Botão do assistente aparece desligado");
      await page.close();
      continue;
    }
    await button.click();
    const input = page.getByRole("textbox", { name: "Mensagem para o assistente" });
    await input.waitFor();
    if (!await input.evaluate(element => document.activeElement === element)) throw new Error("Campo não recebeu foco");
    await page.keyboard.press("Escape");
    if (!await button.evaluate(element => document.activeElement === element)) throw new Error("Foco não voltou ao botão");
    await button.click();
    await input.fill("Por que uma transferência pode ser bloqueada?");
    await page.getByRole("button", { name: "Enviar" }).click();
    await page.locator('[title="Fonte recuperada; a fundamentação da resposta não é verificada"]').first().waitFor({ timeout: 60000 });
    await page.screenshot({ path: path.join(dir, `agent-${enabled ? "on" : "off"}-${width}.png`) });
    await page.close();
  }
} finally { await browser.close(); }
