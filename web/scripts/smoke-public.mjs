// Smoke de ponta a ponta contra a demo publicada (Base Sepolia), dirigido pelo navegador.
// Uso: npm run smoke [-- --url https://... --sem-ia --headed]
// Gera web/.smoke/<data-hora>/relatorio.md + screenshots. Sai com código 1 se algum item falhar.
// Efeitos: cria 2 investidores convidados novos, subscreve 10 cotas de BTCC, transfere e negocia entre eles.
// Não usa chave de operador nem lê arquivos de ambiente; não mexe nas personas A–E.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const BASE = opt("--url", process.env.SMOKE_URL ?? "https://cotafund.onrender.com").replace(/\/$/, "");
const WITH_AI = !flag("--sem-ia");
const ONLY_ROTEIRO = flag("--so-roteiro");
const LOCKUP_S = Number(opt("--carencia", "180"));
const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "").slice(4); // MMDDHHMM
const outDir = path.resolve(".smoke", new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19));
mkdirSync(outDir, { recursive: true });

const results = []; // { area, item, status: OK|FALHA|PULADO|AVISO, detail, shot }
const txs = []; // { area, label, url }
const consoleErrors = [];
const agentLog = []; // { question, answer }
const t0 = Date.now();
const elapsed = () => `${Math.round((Date.now() - t0) / 1000)}s`;
let shotN = 0;

function record(area, item, status, detail = "", shot = "") {
  results.push({ area, item, status, detail, shot });
  const icon = { OK: "✔", FALHA: "✘", PULADO: "–", AVISO: "!" }[status];
  console.log(`[${elapsed()}] ${icon} ${area} · ${item}${detail ? ` — ${detail}` : ""}`);
}
async function shot(page, name) {
  const file = `${String(++shotN).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: path.join(outDir, file), fullPage: true }).catch(() => {});
  return file;
}
/** Executa um item; exceção vira FALHA com screenshot. Devolve true se passou. */
async function check(page, area, item, fn) {
  try {
    const detail = await fn();
    record(area, item, "OK", typeof detail === "string" ? detail : "");
    return true;
  } catch (error) {
    const file = page ? await shot(page, `falha-${area}-${item}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)) : "";
    record(area, item, "FALHA", String(error?.message ?? error).split("\n")[0].slice(0, 300), file);
    return false;
  }
}
/** Lê as linhas de TxLinks de uma seção e guarda os links do Basescan. */
async function collectTxs(page, area, sectionName) {
  const section = sectionName ? page.getByRole("region", { name: sectionName }) : page.locator("section[aria-live='polite']:has(ul li a[href*='basescan'])").last();
  const rows = section.locator("li");
  const n = await rows.count();
  const out = [];
  for (let i = 0; i < n; i++) {
    const row = rows.nth(i);
    const text = (await row.innerText()).replace(/\s+/g, " ").trim();
    const href = await row.locator("a").first().getAttribute("href").catch(() => null);
    out.push({ text, href });
    if (href && !txs.some((t) => t.url === href)) txs.push({ area, label: text.replace(/0x[0-9a-f]+…[0-9a-f]+ ↗/i, "").trim(), url: href });
  }
  return out;
}
const expectTx = (rows, label) => {
  const row = rows.find((r) => r.text.includes(label));
  if (!row) throw new Error(`transação "${label}" não apareceu (linhas: ${rows.map((r) => r.text).join(" | ") || "nenhuma"})`);
  if (!row.text.includes("Confirmada")) throw new Error(`"${label}" não está Confirmada: ${row.text}`);
  if (!row.href?.includes("basescan.org/tx/0x")) throw new Error(`"${label}" sem link do Basescan`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function warmup() {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`${BASE}/entrar`); if (r.status === 200) return i; } catch {}
    await sleep(3000);
  }
  throw new Error("site não respondeu 200 em 2 minutos");
}

async function createGuest(page, name, jurisdiction) {
  await page.goto(`${BASE}/entrar`);
  await page.locator("#investor-name").fill(name);
  await page.locator("#investor-jurisdiction").selectOption(String(jurisdiction));
  await page.getByRole("button", { name: "Criar investidor" }).click();
  const cont = page.getByRole("button", { name: "Continuar para a carteira" });
  const alert = page.locator("form [role='alert']");
  await Promise.race([cont.waitFor({ timeout: 120_000 }), alert.waitFor({ timeout: 120_000 }).then(async () => { throw new Error(`cadastro recusado: ${await alert.innerText()}`); })]);
  const rows = await collectTxs(page, `Cadastro ${name}`, "Transações do cadastro");
  if (rows.length < 2) throw new Error(`esperava 2 transações no cadastro, vieram ${rows.length}`);
  for (const r of rows) if (!r.text.includes("Confirmada") || !r.href) throw new Error(`transação do cadastro sem confirmação/link: ${r.text}`);
  await cont.click();
  await page.waitForURL(/\/carteira/);
  return `${rows.length} transações confirmadas`;
}

async function switchTo(page, name) {
  await page.goto(`${BASE}/entrar`);
  await page.getByRole("button", { name: `Escolher ${name}` }).click();
  await page.waitForURL(/\/carteira/);
  await page.getByRole("heading", { name: `Carteira de ${name}` }).waitFor();
}

async function deposit(page) {
  await page.getByRole("heading", { name: "Saldo tUSD" }).waitFor();
  const btn = page.getByRole("button", { name: "Depositar tUSD", exact: true });
  await btn.waitFor({ timeout: 30_000 });
  await btn.click();
  await page.getByText(/^Depósito confirmado:/).waitFor({ timeout: 120_000 });
  await page.locator("#usd-wallet + .big", { hasText: "10.000" }).waitFor({ timeout: 30_000 }).catch(async () => {
    throw new Error(`saldo após depósito: ${await page.locator("#usd-wallet + .big").innerText()}`);
  });
  const rows = await collectTxs(page, "Carteira", "Transação na blockchain");
  expectTx(rows, "Depósito de tUSD");
  return "saldo US$ 10.000,00";
}

async function selectByText(select, text) {
  const value = await select.locator("option", { hasText: text }).first().getAttribute("value");
  if (value === null) throw new Error(`opção "${text}" não encontrada`);
  await select.selectOption(value);
}

async function previewSeal(page) {
  const box = page.locator("section[aria-live='polite']", { has: page.getByRole("heading", { name: /Prévia do contrato/ }) });
  await box.getByText(/Consultando regras/).waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  await sleep(1500);
  return (await box.innerText()).replace(/\s+/g, " ");
}

/** Espera a transação final do mercado (a autorização vem antes) ou uma recusa/erro no resultado. */
async function waitMarketFinal(page, finalLabel) {
  await page.waitForFunction((label) => {
    const rows = [...document.querySelectorAll("section[aria-label='Transações desta sessão'] li")].map((li) => li.textContent ?? "");
    if (rows.some((t) => t.includes(label) && /Confirmada|Revertida/.test(t))) return true;
    const result = [...document.querySelectorAll("h2")].find((h) => h.textContent === "Resultado da transação")?.parentElement?.textContent ?? "";
    return /recusad|Não foi possível|insuficiente|SettlementRefused|revert|erro/i.test(result);
  }, finalLabel, { timeout: 180_000 });
  await sleep(1000);
}

async function askAgent(page, text, { timeout = 90_000 } = {}) {
  const panel = page.getByRole("dialog", { name: "Assistente CotaFund" });
  if (!(await panel.isVisible().catch(() => false))) await page.getByRole("button", { name: "Abrir assistente" }).click();
  await panel.waitFor();
  const box = panel.getByRole("textbox", { name: "Mensagem para o assistente" });
  if (await box.isDisabled()) throw new Error(`assistente desligado: ${(await panel.innerText()).slice(-300)}`);
  await box.fill(text);
  await box.press("Enter");
  await panel.getByRole("button", { name: "Parar" }).waitFor({ timeout: 15_000 }).catch(() => {});
  await panel.getByRole("button", { name: "Parar" }).waitFor({ state: "detached", timeout });
  await sleep(800);
  const alert = panel.locator("[role='alert']");
  if (await alert.isVisible().catch(() => false)) throw new Error(`erro do assistente: ${await alert.innerText()}`);
  const last = panel.locator("article", { hasText: "✦ Assistente" }).last();
  const answer = (await last.innerText()).replace(/^✦ Assistente\s*/, "").replace(/\s*Copiar\s*$/, "").trim();
  agentLog.push({ question: text, answer });
  return answer;
}

// ---------------------------------------------------------------------------------------------
const browser = await chromium.launch({ headless: !flag("--headed") });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "pt-BR", timezoneId: "America/Sao_Paulo" });
context.setDefaultTimeout(30_000);
const page = await context.newPage();
page.on("pageerror", (e) => consoleErrors.push(`pageerror ${page.url()}: ${e.message}`));
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(`console ${page.url()}: ${m.text().slice(0, 300)}`); });

const V = `Smoke V ${stamp}`; // vendedor
const C = `Smoke C ${stamp}`; // comprador
let sellerAddr = "", buyerAddr = "";
const removed = []; // nomes dos convidados excluídos no fim da rodada
let subscribedAt = 0;
let buyerShares = 0;

try {
  // 0. Disponibilidade
  await check(null, "Preparação", "Site responde (acorda o Render se hibernando)", async () => `pronto após ${(await warmup()) * 3}s de espera`);
  await check(page, "Entrar", "Personas A–E e Criar investidor aparecem", async () => {
    await page.goto(`${BASE}/entrar`);
    const n = await page.getByRole("button", { name: /^Escolher / }).count();
    if (n < 5) throw new Error(`só ${n} personas`);
    await page.getByRole("heading", { name: "Criar investidor" }).waitFor();
    await page.getByText("Sem restrições").first().waitFor({ timeout: 30_000 });
    return `${n} personas, leituras do contrato ok`;
  });
  await shot(page, "entrar");

  // 1. Roteiro guiado da página inicial (personas A, B, C, D e E; cada cena cria a própria situação)
  {
    const balloon = page.getByRole("dialog", { name: /Roteiro, passo/ });
    const total = async () => Number((await balloon.innerText()).match(/passo \d+ de (\d+)/i)?.[1] ?? 0);
    const atStep = async (n) => { await balloon.getByText(new RegExp(`^Passo ${n} de \\d+$`)).waitFor({ timeout: 30_000 }); };
    const guided = async (dest) => {
      await page.waitForURL(/\/transferir/);
      await page.waitForFunction((d) => document.querySelector("#dest")?.value === d && /^\d+$/.test(document.querySelector("#qtd")?.value ?? ""), dest, { timeout: 30_000 });
      await sleep(1500);
      return page.locator("#qtd").inputValue();
    };
    const next = async (n) => { await balloon.getByRole("button", { name: "Próximo" }).click(); await atStep(n); };
    const says = (text, timeout = 60_000) => balloon.getByText(text).first().waitFor({ timeout });
    const doneActions = (n) => page.waitForFunction((count) => document.querySelectorAll(".roteiro-painel li[data-estado='feita']").length >= count, n, { timeout: 60_000 });
    await page.setViewportSize({ width: 1366, height: 768 });
    const ok1 = await check(page, "Roteiro", "Passo 1: Helena envia 1 cota a Rafael (transferência válida)", async () => {
      await page.goto(`${BASE}/`).catch(async () => { await sleep(3000); await page.goto(`${BASE}/`); });
      await page.getByRole("button", { name: /Começar o roteiro/ }).click();
      await atStep(1);
      const qty = await guided("B");
      if (qty !== "1") throw new Error(`quantidade guiada ${qty}`);
      const text = await previewSeal(page);
      if (!text.includes("Permitida")) throw new Error(`prévia bloqueou: ${text.slice(0, 300)}`);
      await page.getByRole("button", { name: "Enviar", exact: true }).click();
      await page.getByText(/Transferência concluída|bloqueada|Recusada|revertida/).waitFor({ timeout: 90_000 });
      const res = (await page.getByRole("heading", { name: "Resultado da transação" }).locator("xpath=..").innerText()).replace(/\s+/g, " ");
      if (!res.includes("Transferência concluída")) throw new Error(res.slice(0, 200));
      await says("Transferência confirmada na rede.");
      await collectTxs(page, "Roteiro", "Transações desta operação");
      return `${await total()} passos no roteiro · ${res.replace("Resultado da transação ", "").slice(0, 100)}`;
    });
    await shot(page, "roteiro-1-valida");
    if (ok1) {
      const subscribed = await check(page, "Roteiro", "Passo 2: Rafael subscreve 1 cota de BTCC", async () => {
        await next(2);
        await page.waitForURL(/\/subscrever/);
        await page.reload(); // F5 no meio do roteiro não pode perder fundo e quantidade
        await atStep(2);
        await page.waitForFunction(() => document.querySelector("#subscribe-fund")?.value === "2" && document.querySelector("#qty")?.value === "1", null, { timeout: 30_000 });
        await page.waitForFunction(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "Subscrever"); return b && !b.disabled; }, null, { timeout: 60_000 });
        await page.getByRole("button", { name: "Subscrever", exact: true }).click();
        await page.getByText("Subscrição confirmada. Saldos atualizados.").waitFor({ timeout: 150_000 });
        await says(/Cota emitida/);
        await collectTxs(page, "Roteiro", "Transações desta operação");
        return "fundo BTCC e 1 cota preenchidos mesmo após recarregar · subscrição confirmada";
      });
      await shot(page, "roteiro-2-subscricao");
      await check(page, "Roteiro", "Passo 3: Rafael tenta transferir a cota nova e a carência bloqueia", async () => {
        if (!subscribed) throw new Error("passo 2 falhou");
        await next(3);
        const qty = await guided("A");
        const fundValue = await page.locator("#transfer-fund").inputValue();
        if (fundValue !== "2") throw new Error(`fundo guiado ${fundValue}, esperava BTCC (2)`);
        const text = await previewSeal(page);
        if (!/1 regra bloqueia/.test(text) || !/car[eê]ncia/i.test(text)) throw new Error(`esperava só a carência bloqueando: ${text.slice(0, 300)}`);
        await doneActions(1);
        await page.getByRole("button", { name: "Enviar mesmo assim" }).click();
        await says("Recusada pelo contrato: carência.", 120_000);
        await collectTxs(page, "Roteiro", "Transações desta operação");
        return `BTCC, quantidade guiada ${qty} (saldo inteiro) · carência bloqueia e a recusa conclui o passo`;
      });
      await shot(page, "roteiro-3-carencia");
      await check(page, "Roteiro", "Passo 4: Helena tenta enviar a Carlos e a jurisdição bloqueia", async () => {
        await next(4);
        await guided("D");
        const text = await previewSeal(page);
        if (!/1 regra bloqueia/.test(text) || !/jurisdi/i.test(text)) throw new Error(`esperava só a jurisdição bloqueando: ${text.slice(0, 300)}`);
        await doneActions(1);
        return "jurisdição bloqueia";
      });
      await shot(page, "roteiro-4-jurisdicao");
      await check(page, "Roteiro", "Passo 5: Helena passa do limite de Inês e a concentração bloqueia", async () => {
        await next(5);
        const qty = await guided("E");
        const text = await previewSeal(page);
        if (!/1 regra bloqueia/.test(text) || !/concentra|limite/i.test(text)) throw new Error(`esperava só a concentração bloqueando (Inês aprovada?): ${text.slice(0, 300)}`);
        await doneActions(1);
        return `quantidade guiada ${qty} · concentração bloqueia`;
      });
      await shot(page, "roteiro-5-concentracao");
      await check(page, "Roteiro", "Passo 6: Helena cria a oferta e Rafael aceita em 3 cliques", async () => {
        await next(6);
        await page.waitForURL((url) => url.pathname === "/mercado");
        await page.waitForFunction(() => document.querySelector("#quantidade")?.value === "1" && /\d/.test(document.querySelector("#preco")?.value ?? ""), null, { timeout: 90_000 });
        await page.locator('[data-tour="market-create"]:not([disabled])').click({ timeout: 90_000 });
        const rafael = balloon.getByRole("button", { name: "Continuar como Rafael" });
        await rafael.waitFor({ timeout: 200_000 });
        await collectTxs(page, "Roteiro", "Transações desta sessão");
        await page.reload(); // F5 no meio do passo não pode perder a oferta
        await atStep(6);
        await rafael.click();
        const accept = page.locator('[data-tour="market-accept"]:visible:not([disabled])');
        await accept.waitFor({ timeout: 90_000 });
        await shot(page, "roteiro-6-oferta");
        await accept.click();
        await says(/Liquidado/, 200_000);
        await page.getByRole("tab", { name: "Histórico" }).click();
        await collectTxs(page, "Roteiro", "Transações desta sessão");
        return "oferta preenchida, mantida após recarregar e liquidada";
      });
      await shot(page, "roteiro-6-liquidado");
      await check(page, "Roteiro", "Passo 7: revogação entre oferta e aceite", async () => {
        await next(7);
        await page.waitForURL((url) => url.pathname === "/burlar");
        await page.getByRole("button", { name: "Tentar fluxo guiado" }).click();
        await says("Liquidação recusada e saldos intactos.", 300_000);
        // A limpeza continua depois da recusa: espera o fim para não deixar o comprador revogado.
        await page.getByText(/deixando a demo como estava|Atenção:/).waitFor({ timeout: 200_000 });
        const warning = await page.getByText(/Atenção:/).count();
        if (warning) throw new Error(await page.getByText(/Atenção:/).first().innerText());
        return "SettlementRefused, aprovação restaurada";
      });
      await shot(page, "roteiro-7-revogacao");
      await check(page, "Roteiro", "Passo 8: Helena tenta enviar à carteira revogada e o contrato recusa", async () => {
        await next(8);
        const qty = await guided("C");
        if (qty !== "1") throw new Error(`quantidade guiada ${qty}`);
        const text = await previewSeal(page);
        if (!/1 regra bloqueia/.test(text) || !/aprov/i.test(text)) throw new Error(`esperava só a aprovação bloqueando: ${text.slice(0, 300)}`);
        await doneActions(1);
        await page.getByRole("button", { name: "Enviar mesmo assim" }).click();
        await says("Recusada pelo contrato: destinatário não aprovado.", 120_000);
        await collectTxs(page, "Roteiro", "Transações desta operação");
        return "destinatário revogado bloqueia e a recusa conclui o passo";
      });
      await shot(page, "roteiro-8-destinatario-revogado");
      await check(page, "Roteiro", "Passos 9 e 10: evidências e encerramento", async () => {
        await next(9);
        await page.waitForURL((url) => url.pathname === "/evidencias");
        await next(10);
        for (const name of [/Ver carteira/, /Criar um fundo/, /Congelar ou revogar/, /Criar um investidor/, /Negociar no mercado/]) await balloon.getByRole("button", { name }).waitFor();
        await balloon.getByRole("button", { name: "Perguntar ao assistente" }).waitFor();
        await shot(page, "roteiro-10-encerramento");
        await balloon.getByRole("button", { name: "Concluir" }).click();
        await balloon.waitFor({ state: "detached" });
        return "5 atalhos, assistente e conclusão";
      });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }

  main: {
  if (ONLY_ROTEIRO) break main;

  // 2. Vendedor: cadastro, depósito, subscrição
  const sellerOk = await check(page, "Cadastro", `Criar investidor ${V} (BR)`, () => createGuest(page, V, 1));
  if (sellerOk) {
    sellerAddr = (await page.evaluate(() => Object.keys(localStorage).find((k) => k.startsWith("d9-guest-key:"))?.split(":")[1])) ?? "";
    await check(page, "Carteira", "Depositar tUSD (faucet)", () => deposit(page));
    await shot(page, "carteira-vendedor");
    await check(page, "Carteira", "Segundo depósito mostra o limite do faucet", async () => {
      const btn = page.getByRole("button", { name: /Disponível em/ });
      await btn.waitFor({ timeout: 15_000 });
      return (await btn.innerText()).trim();
    });

    await page.goto(`${BASE}/subscrever`);
    await check(page, "Subscrição", "NAV vem do Chainlink e está fresco", async () => {
      await page.getByText("Lendo NAV…").waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
      await selectByText(page.locator("#subscribe-fund"), "BTCC");
      await sleep(1500);
      const label = page.getByText(/^(NAV Chainlink · há|NAV de reserva · há|NAV desatualizado ·)/).first();
      await label.waitFor({ timeout: 30_000 });
      const text = (await label.innerText()).trim();
      if (!/Chainlink/i.test(text)) throw new Error(`rótulo do NAV: ${text}`);
      return text;
    });
    await check(page, "Subscrição", "200 cotas é recusado pelo limite de concentração (10%)", async () => {
      await page.locator("#qty").fill("200");
      const status = page.locator("[role='status']", { hasText: /Bloqueado|Permitido|Carregando/ }).first();
      await page.waitForFunction(() => !document.body.innerText.includes("Consultando os contratos…"), null, { timeout: 30_000 });
      await sleep(1500);
      const text = (await status.innerText()).replace(/\s+/g, " ");
      if (!text.includes("Bloqueado")) throw new Error(`esperava Bloqueado: ${text}`);
      return text.slice(0, 160);
    });
    await shot(page, "subscrever-concentracao");
    const subOk = await check(page, "Subscrição", "Subscrever 10 cotas de BTCC (autorizar + subscrever)", async () => {
      await page.locator("#qty").fill("10");
      const btn = page.getByRole("button", { name: "Subscrever", exact: true });
      await page.waitForFunction(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "Subscrever"); return b && !b.disabled; }, null, { timeout: 30_000 });
      await btn.click();
      await page.getByText("Subscrição confirmada. Saldos atualizados.").waitFor({ timeout: 150_000 });
      const rows = await collectTxs(page, "Subscrição", "Transações desta operação");
      expectTx(rows, "Autorizar tUSD");
      expectTx(rows, "Subscrever cotas");
      return "2 transações separadas, ambas confirmadas";
    });
    if (subOk) subscribedAt = Date.now();
    await shot(page, "subscrever-ok");
  }

  // 2. Comprador: cadastro e depósito (enquanto a carência corre)
  const buyerOk = await check(page, "Cadastro", `Criar investidor ${C} (PT)`, () => createGuest(page, C, 2));
  if (buyerOk) {
    buyerAddr = (await page.evaluate((s) => Object.keys(localStorage).filter((k) => k.startsWith("d9-guest-key:")).map((k) => k.split(":")[1]).find((a) => a.toLowerCase() !== s.toLowerCase()), sellerAddr)) ?? "";
    await check(page, "Carteira", `Depositar tUSD como ${C}`, () => deposit(page));
  }

  // 3. Transferências bloqueadas (vendedor ainda em carência)
  if (subscribedAt && buyerOk) {
    await switchTo(page, V);
    await page.goto(`${BASE}/transferir`);
    await page.locator("#transfer-fund option", { hasText: /BTCC · saldo 10/ }).waitFor({ state: "attached", timeout: 30_000 });
    await selectByText(page.locator("#transfer-fund"), "BTCC");
    await selectByText(page.locator("#dest"), `${C} (convidado)`);
    await page.locator("#qtd").fill("5");
    await check(page, "Transferência", "Prévia mostra valor estimado", async () => {
      const text = (await page.locator("#qtd").locator("xpath=following-sibling::p").innerText()).trim();
      if (!/US\$/.test(text)) throw new Error(`valor estimado ausente: "${text}"`);
      return text;
    });
    if (Date.now() - subscribedAt < (LOCKUP_S - 20) * 1000) {
      await check(page, "Transferência", "Bloqueada por carência logo após subscrever", async () => {
        const text = await previewSeal(page);
        if (!/regra bloqueia|regras bloqueiam/.test(text)) throw new Error(`prévia não bloqueou: ${text.slice(0, 200)}`);
        if (!/car[eê]ncia|LOCKUP|lock/i.test(text)) throw new Error(`bloqueio não é de carência: ${text.slice(0, 300)}`);
        if (await page.getByRole("button", { name: "Enviar", exact: true }).count()) throw new Error("Enviar não deveria aparecer com bloqueio");
        const force = page.getByRole("button", { name: "Enviar mesmo assim", exact: true });
        if (!(await force.isVisible()) || await force.isDisabled()) throw new Error("Enviar mesmo assim deveria estar disponível");
        return "prévia bloqueia e oferece Enviar mesmo assim";
      });
      await shot(page, "transferir-carencia");
      await check(page, "Transferência", "Enviar mesmo assim registra TransferBlocked com link", async () => {
        await page.getByRole("button", { name: "Enviar mesmo assim" }).click();
        await page.getByText(/Transferência bloqueada pelo contrato|Recusada pelo contrato|Transação revertida/).waitFor({ timeout: 90_000 });
        const res = (await page.getByRole("heading", { name: "Resultado da transação" }).locator("xpath=..").innerText()).replace(/\s+/g, " ");
        const rows = await collectTxs(page, "Transferência", "Transações desta operação");
        expectTx(rows, "Transferir (enviar mesmo assim)");
        return res.slice(0, 160);
      });
    } else record("Transferência", "Bloqueada por carência", "PULADO", "a carência já tinha passado");
    await check(page, "Transferência", "Endereço não aprovado é bloqueado (identidade)", async () => {
      await page.getByRole("textbox", { name: "Ou cole endereço" }).fill("0x000000000000000000000000000000000000dEaD");
      const text = await previewSeal(page);
      if (!/bloqueia/.test(text)) throw new Error(`prévia não bloqueou: ${text.slice(0, 200)}`);
      if (!/aprova|identidade|NOT_APPROVED|cadastr/i.test(text)) throw new Error(`motivo inesperado: ${text.slice(0, 300)}`);
      await page.getByRole("textbox", { name: "Ou cole endereço" }).fill("");
      return "bloqueio por identidade, com ação sugerida";
    });
    await shot(page, "transferir-identidade");

    // 4. Espera a carência e transfere de verdade
    const wait = subscribedAt + (LOCKUP_S + 15) * 1000 - Date.now();
    if (wait > 0) { console.log(`[${elapsed()}] aguardando carência: ${Math.ceil(wait / 1000)}s…`); await sleep(wait); }
    await check(page, "Transferência", `Após a carência, 5 cotas BTCC vão para ${C}`, async () => {
      await page.reload();
      await page.locator("#transfer-fund option", { hasText: /BTCC · saldo 10/ }).waitFor({ state: "attached", timeout: 30_000 });
      await selectByText(page.locator("#transfer-fund"), "BTCC");
      await selectByText(page.locator("#dest"), `${C} (convidado)`);
      await page.locator("#qtd").fill("5");
      const text = await previewSeal(page);
      if (!text.includes("Permitida")) throw new Error(`prévia ainda bloqueia: ${text.slice(0, 300)}`);
      await page.getByRole("button", { name: "Enviar", exact: true }).click();
      await page.getByText(/Transferência concluída|bloqueada|Recusada|revertida/).waitFor({ timeout: 90_000 });
      const res = (await page.getByRole("heading", { name: "Resultado da transação" }).locator("xpath=..").innerText()).replace(/\s+/g, " ");
      if (!res.includes("Transferência concluída")) throw new Error(res.slice(0, 200));
      const rows = await collectTxs(page, "Transferência", "Transações desta operação");
      expectTx(rows, "Transferir cotas");
      buyerShares += 5;
      return res.replace("Resultado da transação ", "").slice(0, 160);
    });
    await shot(page, "transferir-ok");

    // 5. Mercado: vendedor cria oferta de venda; comprador aceita
    let offerId = "";
    const created = await check(page, "Mercado", `${V} cria oferta de venda de 3 BTCC ao NAV`, async () => {
      await page.goto(`${BASE}/mercado`);
      await page.locator("#offer-fund").waitFor();
      await selectByText(page.locator("#offer-fund"), "BTCC");
      await page.getByRole("tab", { name: "Abertas" }).waitFor();
      await page.getByRole("tab", { name: "Histórico" }).waitFor();
      await page.locator("#lado").selectOption({ label: "Proposta de compra" });
      await page.locator("#lado").selectOption("sell");
      await page.getByTestId("offer-balance").filter({ hasText: /cotas BTCC \(\d+ liberadas/ }).waitFor({ timeout: 30_000 });
      await sleep(1500);
      await page.locator("#quantidade").fill("3");
      await page.waitForFunction(() => { const p = document.querySelector("#preco")?.getAttribute("placeholder"); return p && p !== "0,00"; }, null, { timeout: 30_000 });
      const nav = await page.locator("#preco").getAttribute("placeholder");
      await page.locator("#preco").fill(nav);
      await page.getByRole("button", { name: "Criar oferta" }).click();
      await waitMarketFinal(page, "Criar oferta de venda");
      const result = page.getByRole("heading", { name: "Resultado da transação" }).locator("xpath=..");
      const text = (await result.innerText().catch(() => "")).replace(/\s+/g, " ");
      const rows = await collectTxs(page, "Mercado", "Transações desta sessão");
      if (!rows.some((r) => r.text.includes("Criar oferta de venda") && r.text.includes("Confirmada"))) throw new Error(`oferta não confirmada: ${text} | ${rows.map((r) => r.text).join(" | ")}`);
      offerId = text.match(/#(\d+)/)?.[1] ?? "";
      const approvals = rows.filter((r) => /autoriz/i.test(r.text)).length;
      return `preço ${nav} · ${rows.length} transações (${approvals} de autorização) · ${text.slice(0, 100)}`;
    });
    await shot(page, "mercado-oferta");
    if (created) {
      await switchTo(page, C);
      await check(page, "Mercado", `${C} aceita a oferta e os saldos mudam`, async () => {
        await page.goto(`${BASE}/mercado`);
        const makerText = new RegExp(`${V}|${sellerAddr.slice(0, 6)}…${sellerAddr.slice(-4)}`, "i");
        const row = page.locator('[data-slot="card"]', { hasText: makerText }).filter({ hasText: "BTCC" }).filter({ has: page.getByRole("button", { name: "Aceitar" }) }).first();
        await row.waitFor({ timeout: 60_000 });
        await row.getByRole("button", { name: "Ver cálculo" }).click();
        await sleep(1000);
        await shot(page, "mercado-calculo");
        await row.getByRole("button", { name: "Aceitar" }).click();
        await waitMarketFinal(page, "Aceitar oferta");
        const result = page.getByRole("heading", { name: "Resultado da transação" }).locator("xpath=..");
        const text = (await result.innerText().catch(() => "")).replace(/\s+/g, " ");
        if (/SettlementRefused|recus|falh|revert/i.test(text)) throw new Error(text.slice(0, 200));
        const rows = await collectTxs(page, "Mercado", "Transações desta sessão");
        if (!rows.some((r) => /aceit/i.test(r.text) && r.text.includes("Confirmada"))) throw new Error(`aceite não confirmado: ${rows.map((r) => r.text).join(" | ")}`);
        buyerShares += 3;
        return text.replace("Resultado da transação ", "").slice(0, 160);
      });
      await shot(page, "mercado-aceite");
      await check(page, "Carteira", `${C} tem 8 cotas BTCC (5 transferidas + 3 compradas)`, async () => {
        await page.goto(`${BASE}/carteira`);
        const row = page.locator("tr", { hasText: "BTCC" }).first();
        await row.waitFor();
        await page.waitForFunction(() => [...document.querySelectorAll("tr")].some((tr) => tr.innerText.includes("BTCC") && /\b8\b/.test(tr.innerText)), null, { timeout: 30_000 });
        return (await row.innerText()).replace(/\s+/g, " ").slice(0, 120);
      });
    }
  }

  // 6. Evidências
  await check(page, "Evidências", "Linha do tempo mostra as transações desta rodada", async () => {
    await page.goto(`${BASE}/evidencias`);
    await page.getByRole("heading", { name: "Evidências" }).waitFor();
    if (!sellerAddr) return "sem vendedor nesta rodada";
    const timeline = page.getByRole("region", { name: "Linha do tempo" });
    await timeline.locator("[aria-label='Carregando evidências']").waitFor({ state: "detached", timeout: 60_000 });
    const operations = timeline.getByRole("button", { name: /^\d+ operações$/ });
    await operations.waitFor();
    await operations.click();
    const event = timeline.locator("ol li").filter({ hasText: V });
    while (!(await event.count()) && await timeline.getByRole("button", { name: "Ver mais" }).isVisible().catch(() => false)) {
      await timeline.getByRole("button", { name: "Ver mais" }).click();
    }
    await event.first().waitFor({ timeout: 60_000 });
    return `${V} aparece em uma operação; ${await operations.innerText()} na linha do tempo`;
  });
  await check(page, "Evidências", "Quadro Resultados dos testes preenchido", async () => {
    const box = page.getByRole("region", { name: "Resultados dos testes" });
    const text = (await box.innerText()).replace(/\s+/g, " ");
    if (/indispon/i.test(text)) throw new Error(text.slice(0, 160));
    return text.slice(0, 120);
  });
  await shot(page, "evidencias");

  // 7. Assistente
  if (WITH_AI) {
    await page.goto(`${BASE}/carteira`);
    const qa = [
      ["Pergunta sobre carência", "Como funciona a carência das cotas?", /car[eê]ncia/i],
      ["Pergunta sobre jurisdições", "Quais jurisdições são permitidas?", /jurisdi/i],
      ["Pergunta fora do escopo (deve se abster)", "Qual vai ser a previsão do tempo em Lisboa amanhã?", /n[aã]o (posso|consigo|tenho|sei|encontrei)|fora do|escopo|apenas|s[oó] (posso|respondo)/i],
    ];
    let agentUp = true;
    for (const [item, question, expect] of qa) {
      if (!agentUp) { record("Assistente", item, "PULADO", "assistente indisponível"); continue; }
      const ok = await check(page, "Assistente", item, async () => {
        const answer = await askAgent(page, question);
        if (!expect.test(answer)) throw new Error(`resposta inesperada: ${answer.replace(/\s+/g, " ").slice(-300)}`);
        return answer.replace(/\s+/g, " ").slice(-200);
      });
      if (!ok && /desligado|indispon|503|OFF/i.test(results.at(-1).detail)) agentUp = false;
    }
    await shot(page, "assistente-perguntas");
    if (agentUp && buyerOk && buyerShares) {
      await page.getByRole("button", { name: "Fechar assistente" }).first().click().catch(() => {});
      await switchTo(page, C);
      await check(page, "Assistente", `Resumo da carteira de ${C} (card Sua carteira)`, async () => {
        const answer = await askAgent(page, "Mostre minha carteira");
        const hasRow = answer.split(/\r?\n/).some((l) => l.includes("BTCC"));
        if (!new RegExp(`(^|\\D)${buyerShares}(\\D|$)`).test(answer) || !hasRow) throw new Error(`card sem BTCC/${buyerShares} cotas: ${answer.replace(/\s+/g, " ").slice(0, 300)}`);
        return `card com BTCC e ${buyerShares} cotas`;
      });
      await shot(page, "assistente-carteira");
      // Ação de mercado pelo assistente: o vendedor tem 2 cotas livres.
      if (sellerAddr) {
        await page.getByRole("button", { name: "Fechar assistente" }).first().click().catch(() => {});
        await switchTo(page, V);
        const proposed = await check(page, "Assistente", "Propõe oferta de venda de 1 BTCC ao NAV e executa os passos confirmados", async () => {
          await askAgent(page, "Crie uma oferta de venda de 1 cota de BTCC pelo valor de mercado (NAV).", { timeout: 120_000 });
          const panel = page.getByRole("dialog", { name: "Assistente CotaFund" });
          let steps = 0;
          for (let i = 0; i < 4; i++) {
            const btn = panel.getByRole("button", { name: /^Confirmar( passo \d)?$/ }).last();
            if (!(await btn.isVisible().catch(() => false))) { if (steps) break; await btn.waitFor({ timeout: 30_000 }); }
            await page.waitForFunction(() => { const b = [...document.querySelectorAll("[data-agent-panel] button")].reverse().find((x) => /^Confirmar( passo \d)?$/.test(x.textContent ?? "")); return !b || !b.disabled; }, null, { timeout: 60_000 });
            if (!(await btn.isVisible().catch(() => false))) break;
            await btn.click();
            steps++;
            await page.waitForFunction((n) => { const b = [...document.querySelectorAll("[data-agent-panel] button")].reverse().find((x) => /^Confirmar( passo \d)?$/.test(x.textContent ?? "")); return !b || (b.textContent.match(/\d+/) && Number(b.textContent.match(/\d+/)[0]) > n); }, steps, { timeout: 150_000 });
            await sleep(1500);
          }
          const text = (await panel.innerText()).replace(/\s+/g, " ");
          if (!steps) throw new Error("nenhum passo para confirmar");
          if (/recusad|falhou|revertid/i.test(text.slice(-600))) throw new Error(`passo falhou: ${text.slice(-300)}`);
          return `${steps} passo(s) confirmados`;
        });
        await shot(page, "assistente-oferta");
        if (proposed) {
          await check(page, "Assistente", "Cancela a oferta criada (limpeza)", async () => {
            // O assistente guarda a leitura do mercado por 15 s: perguntar antes disso não mostra a oferta nova.
            await sleep(20_000);
            await askAgent(page, "Cancele a oferta de venda de BTCC que acabei de criar.", { timeout: 120_000 });
            const panel = page.getByRole("dialog", { name: "Assistente CotaFund" });
            const btn = panel.getByRole("button", { name: /^Confirmar( passo \d)?$/ }).last();
            await btn.waitFor({ timeout: 30_000 }).catch(() => { throw new Error(`sem botão de confirmação; resposta: ${agentLog.at(-1)?.answer.replace(/\s+/g, " ").slice(0, 300)}`); });
            await page.waitForFunction(() => { const b = [...document.querySelectorAll("[data-agent-panel] button")].reverse().find((x) => /^Confirmar( passo \d)?$/.test(x.textContent ?? "")); return b && !b.disabled; }, null, { timeout: 60_000 });
            await btn.click();
            await btn.waitFor({ state: "detached", timeout: 150_000 });
            await sleep(1500);
            return "cancelamento confirmado";
          });
          await shot(page, "assistente-cancelamento");
        }
      }
    }
  } else record("Assistente", "Fluxos do assistente", "PULADO", "--sem-ia");

  // Limpeza: os convidados da rodada são excluídos pela própria tela, mesmo que um fluxo anterior tenha falhado.
  const created = [sellerOk && [V, sellerAddr], buyerOk && [C, buyerAddr]].filter(Boolean);
  for (const [name, address] of created) {
    await check(page, "Exclusão", `Excluir ${name} em /entrar`, async () => {
      await page.goto(`${BASE}/entrar`);
      const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
      const button = card.getByRole("button", { name: "Excluir", exact: true });
      await button.waitFor({ timeout: 30_000 });
      const acceptDialog = (dialog) => dialog.accept();
      page.once("dialog", acceptDialog);
      try {
        await button.click();
        await card.waitFor({ state: "detached", timeout: 150_000 });
      } finally {
        page.off("dialog", acceptDialog);
      }
      const rows = await collectTxs(page, "Exclusão", "Transações da exclusão");
      expectTx(rows, `Excluir ${name}`);
      removed.push(name);
      return `${address} excluído`;
    });
  }
  if (created.length) {
    await check(page, "Exclusão", "Excluídos não aparecem no /emissor", async () => {
      await page.goto(`${BASE}/emissor`);
      await page.getByText("Carregando estado dos contratos…").waitFor({ state: "detached", timeout: 90_000 });
      const table = page.getByRole("region", { name: "Investidores, tabela com rolagem horizontal" });
      await table.getByText("Helena Duarte").waitFor({ timeout: 30_000 });
      const text = (await table.innerText()).toLowerCase();
      const left = created.filter(([name, address]) => text.includes(name.toLowerCase()) || (address && text.includes(`${address.slice(0, 6)}…${address.slice(-4)}`.toLowerCase())));
      if (left.length) throw new Error(`ainda listados: ${left.map(([name]) => name).join(", ")}`);
      return `${created.length} convidado(s) fora da lista`;
    });
    await shot(page, "emissor-sem-excluidos");
  }

  } // main

  // 9. Mobile: sem rolagem horizontal
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR", isMobile: true, hasTouch: true });
  const m = await mobile.newPage();
  for (const route of ["/", "/entrar", "/carteira", "/transferir", "/mercado", "/subscrever", "/emissor", "/burlar", "/evidencias"]) {
    await check(m, "Mobile 390px", `${route} sem rolagem horizontal`, async () => {
      await m.goto(`${BASE}${route}`);
      await m.locator("main").waitFor();
      await sleep(2000);
      const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 1) throw new Error(`overflow de ${overflow}px`);
    });
  }
  await m.screenshot({ path: path.join(outDir, `${String(++shotN).padStart(2, "0")}-mobile-evidencias.png`), fullPage: true });
  await check(m, "Mobile 390px", "Roteiro em faixa no topo, sem rolagem horizontal", async () => {
    // Sem esperar a página terminar de carregar, o clique chega antes de o botão responder.
    await m.goto(`${BASE}/`, { waitUntil: "networkidle" }).catch(() => {});
    await m.getByRole("button", { name: /Começar o roteiro/ }).click();
    const balloon = m.getByRole("dialog", { name: /Roteiro, passo/ });
    const noOverflow = async (route) => {
      await m.waitForURL((url) => url.pathname === route, { timeout: 30_000 });
      await sleep(2500);
      const overflow = await m.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 1) throw new Error(`${route}: overflow de ${overflow}px`);
      await shot(m, `mobile-roteiro${route.replace("/", "-")}`);
    };
    await noOverflow("/transferir");
    for (let n = 2; n <= 6; n++) {
      await balloon.getByRole("button", { name: "Próximo" }).click();
      await balloon.getByText(`Passo ${n} de 10`, { exact: true }).waitFor();
    }
    await noOverflow("/mercado");
    return "faixa visível nas duas telas";
  });
  await mobile.close();
} catch (error) {
  record("Execução", "Erro inesperado", "FALHA", String(error?.message ?? error).slice(0, 300), await shot(page, "erro-inesperado"));
} finally {
  await browser.close();
}

// ---------------------------------------------------------------------------------------------
const count = (s) => results.filter((r) => r.status === s).length;
const lines = [
  `# Smoke da demo pública — ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
  "",
  `URL: ${BASE} · duração ${elapsed()} · assistente ${WITH_AI ? "incluído" : "pulado"}`,
  `Investidores criados: ${V}${sellerAddr ? ` (\`${sellerAddr}\`)` : ""} e ${C}${buyerAddr ? ` (\`${buyerAddr}\`)` : ""} · excluídos no fim: ${removed.length ? removed.join(", ") : "nenhum"}`,
  "",
  `**Resultado: ${count("FALHA") ? `${count("FALHA")} FALHA(S)` : "TUDO OK"}** · ${count("OK")} ok · ${count("FALHA")} falha · ${count("PULADO")} pulado`,
  "",
  "| | Área | Item | Detalhe | Tela |",
  "|---|---|---|---|---|",
  ...results.map((r) => `| ${{ OK: "✅", FALHA: "❌", PULADO: "⏭️", AVISO: "⚠️" }[r.status]} | ${r.area} | ${r.item} | ${r.detail.replace(/\|/g, "\\|")} | ${r.shot ? `[ver](${r.shot})` : ""} |`),
  "",
  "## Transações (Basescan)",
  "",
  ...(txs.length ? txs.map((t) => `- ${t.area} · ${t.label} — ${t.url}`) : ["- nenhuma"]),
  "",
  "## Respostas do assistente (para leitura humana)",
  "",
  ...(agentLog.length ? agentLog.flatMap((a) => [`**Pergunta:** ${a.question}`, "", ...a.answer.split(/\r?\n/).map((l) => `> ${l}`), ""]) : ["- nenhuma"]),
  "",
  "## Erros de console",
  "",
  ...(consoleErrors.length ? [...new Set(consoleErrors)].slice(0, 40).map((e) => `- ${e.replace(/\n/g, " ")}`) : ["- nenhum"]),
  "",
];
writeFileSync(path.join(outDir, "relatorio.md"), lines.join("\n"));
console.log(`\nRelatório: ${path.join(outDir, "relatorio.md")}`);
process.exit(count("FALHA") ? 1 : 0);
