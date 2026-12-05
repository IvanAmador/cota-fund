import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildKnowledge } from "./extract.mjs";

async function sources(dir, prefix = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  return (await Promise.all(entries.map(async entry => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return sources(join(dir, entry.name), path);
    return entry.name.endsWith(".sol") ? [{ path, content: await readFile(join(dir, entry.name), "utf8") }] : [];
  }))).flat();
}
const read = path => readFile(path, "utf8");
const chunks = buildKnowledge({ sources: await sources("../contracts/src"), deployment: JSON.parse(await read(`../contracts/deployments/${process.env.NEXT_PUBLIC_CHAIN_ID || "84532"}.json`)), readme: await read("../README.md"), rules: await read("agent/knowledge/rules.md"), contracts: await read("agent/knowledge/contracts.md") });
await mkdir("agent/knowledge/generated", { recursive: true });
await writeFile("agent/knowledge/generated/chunks.json", `${JSON.stringify(chunks, null, 1)}\n`, "utf8");
