import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve('..');
const chainId = process.env.NEXT_PUBLIC_CHAIN_ID || '31337';
const deployment = JSON.parse(await readFile(path.join(root, 'contracts', 'deployments', `${chainId}.json`), 'utf8'));
const wanted = ['FundToken','IdentityRegistry','LockupModule','MaxBalanceModule','SecondaryMarket','FundNav'];
const abis = {};
for (const name of wanted) {
  const file = path.join(root,'contracts','out',`${name}.sol`,`${name}.json`);
  const artifact = JSON.parse(await readFile(file,'utf8'));
  abis[name] = artifact.abi;
}
const out = path.resolve('lib/generated'); await mkdir(out,{recursive:true});
await writeFile(path.join(out,'abis.ts'), `// Gerado por npm run sync. Nao editar.\n${Object.entries(abis).map(([k,v])=>`export const ${k}Abi = ${JSON.stringify(v)} as const;`).join('\n')}\n`);
await writeFile(path.join(out,'deployment.ts'), `// Gerado por npm run sync. Nao editar.\nexport const deployment = ${JSON.stringify(deployment,null,2)} as const;\nexport const deploymentChainId = ${chainId} as const;\n`);
console.log(`ABIs e deployment ${chainId} sincronizados (${wanted.join(', ')}).`);
