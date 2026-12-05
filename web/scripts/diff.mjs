// Compara dois conjuntos de screenshots. Uso: node scripts/diff.mjs <labelA> <labelB> [rota1,rota2,...]
// Imprime % de pixels diferentes por imagem e grava diffs em .shots/diff-<A>-<B>/.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

const [a, b, only] = process.argv.slice(2);
const routes = (only ?? "home,entrar,carteira,transferir,mercado,subscrever,emissor,evidencias,burlar").split(",");
const widths = [1440, 390, 375];
const out = path.resolve(".shots", `diff-${a}-${b}`);
mkdirSync(out, { recursive: true });
let worst = 0;
for (const r of routes) for (const w of widths) {
  const fa = path.resolve(".shots", a, `${r}-${w}.png`), fb = path.resolve(".shots", b, `${r}-${w}.png`);
  if (!existsSync(fa) || !existsSync(fb)) { console.log(`${r}@${w}: ausente`); continue; }
  const A = PNG.sync.read(readFileSync(fa)), B = PNG.sync.read(readFileSync(fb));
  if (A.width !== B.width || A.height !== B.height) { console.log(`${r}@${w}: tamanho diferente ${A.width}x${A.height} vs ${B.width}x${B.height}`); worst = 100; continue; }
  const D = new PNG({ width: A.width, height: A.height });
  const n = pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0.1 });
  const pct = (n / (A.width * A.height)) * 100;
  worst = Math.max(worst, pct);
  writeFileSync(path.join(out, `${r}-${w}.png`), PNG.sync.write(D));
  console.log(`${r}@${w}: ${pct.toFixed(3)}%`);
}
console.log(`pior caso: ${worst.toFixed(3)}%`);
