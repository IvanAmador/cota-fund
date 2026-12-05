// Sonda RPCs da Base Sepolia e imprime um ranking pronto para NEXT_PUBLIC_RPC_URLS.
// Inspirado no rpc-selector (Docs/rpc-selector): chain id, avanço de bloco, janela de getLogs (degraus),
// suporte a batch JSON-RPC, vazão sob rajada e latência. Uso (de web/):
//   node --env-file=../.env --env-file=.env.local scripts/probe-rpcs.mjs [urlExtra ...]
// Candidatos: chainid.network (sem chaves), os RPCs já configurados e os URLs passados na linha de comando.
const CHAIN_ID = 84532;
const PROBE_ADDRESS = "0x4200000000000000000000000000000000000006"; // WETH predeploy: tem logs de sobra
const WINDOWS = [10, 200, 1000, 5000, 20000, 100000];
const host = (url) => { try { const u = new URL(url); return u.host + (u.pathname.length > 1 ? "/…" : ""); } catch { return "?"; } };
const hex = (n) => "0x" + BigInt(n).toString(16);

async function rpc(url, method, params = [], timeout = 12000) {
  const t = performance.now();
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(timeout) });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok && !body.error, status: res.status, result: body.result, error: body.error?.message, ms: performance.now() - t };
}

async function probe(url) {
  const r = { url, name: host(url), ok: false, notes: [] };
  try {
    const id = await rpc(url, "eth_chainId");
    if (!id.ok || Number(id.result) !== CHAIN_ID) { r.notes.push(`chainId inválido (${id.error ?? id.result})`); return r; }
    r.latency = id.ms;
    const head = await rpc(url, "eth_blockNumber"); const h = BigInt(head.result);
    await new Promise((s) => setTimeout(s, 2500));
    const head2 = BigInt((await rpc(url, "eth_blockNumber")).result);
    r.advancing = head2 > h; r.head = head2;
    // janela de getLogs (degraus)
    r.window = 0;
    for (const w of WINDOWS) {
      const q = await rpc(url, "eth_getLogs", [{ address: PROBE_ADDRESS, fromBlock: hex(head2 - BigInt(w)), toBlock: hex(head2) }], 20000);
      if (q.ok || /more than|too many results|response size/i.test(q.error ?? "")) r.window = w; else break;
    }
    // batch
    const b = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify([1, 2, 3].map((i) => ({ jsonrpc: "2.0", id: i, method: "eth_blockNumber", params: [] }))), signal: AbortSignal.timeout(12000) }).then((x) => x.json()).catch(() => null);
    r.batch = Array.isArray(b) && b.length === 3 && b.every((x) => x.result);
    // vazão: 30 eth_call em rajada
    const burst = await Promise.all(Array.from({ length: 30 }, () => rpc(url, "eth_blockNumber").catch(() => ({ ok: false }))));
    r.burstOk = burst.filter((x) => x.ok).length;
    const t = burst.filter((x) => x.ok).map((x) => x.ms).sort((a, c) => a - c); r.p50 = t[Math.floor(t.length / 2)] ?? null;
    r.ok = true;
  } catch (e) { r.notes.push(String(e.message ?? e).slice(0, 80)); }
  return r;
}

const candidates = new Map();
const add = (url) => { if (/^https?:\/\//.test(url) && !/[{}$]/.test(url)) candidates.set(url, true); };
try {
  const chains = await (await fetch("https://chainid.network/chains.json", { signal: AbortSignal.timeout(20000) })).json();
  for (const url of chains.find((c) => c.chainId === CHAIN_ID)?.rpc ?? []) add(url);
} catch (e) { console.error("chainid.network indisponível:", e.message); }
for (const url of (process.env.NEXT_PUBLIC_RPC_URLS ?? "").split(",")) add(url.trim());
add((process.env.BASE_SEPOLIA_RPC_URL ?? "").trim());
for (const url of process.argv.slice(2)) add(url);
for (const url of ["https://sepolia.base.org", "https://base-sepolia.gateway.tenderly.co", "https://base-sepolia-rpc.publicnode.com", "https://base-sepolia.drpc.org"]) add(url);

console.log(`Sondando ${candidates.size} candidatos…`);
const results = [];
for (const url of candidates.keys()) { const r = await probe(url); results.push(r); console.log(`${r.ok ? "✓" : "✗"} ${r.name}${r.notes.length ? " — " + r.notes.join("; ") : ""}`); }

const good = results.filter((r) => r.ok && r.advancing && r.burstOk >= 24 && r.window >= 200);
// ranking: janela grande > aguenta rajada > batch > latência
good.sort((a, c) => (c.window >= 20000) - (a.window >= 20000) || c.burstOk - a.burstOk || (c.batch - a.batch) || a.p50 - c.p50);
console.log("\nhost".padEnd(44) + "janela getLogs  rajada(30)  batch  p50ms");
for (const r of results.filter((x) => x.ok)) console.log(r.name.padEnd(43) + String(r.window).padStart(10) + String(r.burstOk).padStart(11) + String(r.batch).padStart(8) + String(Math.round(r.p50 ?? 0)).padStart(7) + (good.includes(r) ? "" : "   (descartado)"));
console.log(`\nSugestão (ordem de prioridade; use a URL completa, com chave, dos seus provedores privados):\nNEXT_PUBLIC_RPC_URLS=${good.map((r) => r.url).join(",")}`.replace(/(https?:\/\/[^,\s]*\/(?:v2|v3)\/)[^,\s]+/g, "$1<chave>"));
