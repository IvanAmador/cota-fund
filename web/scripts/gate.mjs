// Gate: typecheck -> test -> build -> screenshots. Sai com código != 0 na primeira falha.
// Uso: node scripts/gate.mjs <label-dos-screenshots> [--skip-shots]
import { spawnSync } from "node:child_process";
import { cleanEnv } from "./env.mjs";

const label = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : "gate";
const skipShots = process.argv.includes("--skip-shots");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

const steps = [
  ["typecheck", [npm, ["run", "typecheck"]]],
  ["test", [npm, ["test"]]],
  ["build", [npm, ["run", "build"]]],
];
if (!skipShots) steps.push(["shots", [process.execPath, ["scripts/shots.mjs", label]]]);

for (const [name, [cmd, args]] of steps) {
  console.log(`\n=== gate: ${name} ===`);
  const r = spawnSync(cmd, args, { stdio: "inherit", env: cleanEnv(), shell: process.platform === "win32" && cmd.endsWith(".cmd") });
  if (r.status !== 0) {
    console.log(`\nGATE FAIL ${name}`);
    process.exit(r.status ?? 1);
  }
}
console.log("\nGATE OK");
