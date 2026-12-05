export interface TestResults {
  standard: string;
  fork: string;
}

export function parseTestResults(markdown: string): TestResults {
  const standard = markdown.match(/Perfil padr[aã]o:\s*\*{0,2}([\d,]+)\s+testes passam/i)?.[1]?.replaceAll(",", "") ?? "indisponível";
  const fork = markdown.match(/Perfil fork:\s*\*{0,2}([\d,]+)\s+testes passam/i)?.[1]?.replaceAll(",", "") ?? "indisponível";
  return { standard, fork };
}
