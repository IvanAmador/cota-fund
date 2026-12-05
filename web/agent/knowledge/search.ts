import { knowledgeChunks, type Chunk } from "./chunks";

const stopwords = new Set("a o as os de da do das dos e em um uma para por com no na nos nas que qual quais como deste desta neste nesta dessa desse funciona funcionam se é são eu você me ao aos não ser tem pode foi mais ou mas sobre isso esse este quando pelo pela pelos pelas há ter era esta está ele ela eles elas seu sua seus suas já também muito entre the a an and or but for of to in on at by with from is are was were be been am being it its this that these those what which how when where who why can could would should may will do does did has have had not no you your my i me we issuer private number as if into about over under then than".normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(" "));
const singular = (word: string) => {
  if (word.length <= 3) return word;
  if (/(?:oes|aes)$/.test(word)) return word.replace(/(?:oes|aes)$/, "ao");
  if (/ais$/.test(word)) return word.replace(/ais$/, "al");
  if (/(?:ss|us|is)$/.test(word)) return word;
  return word.replace(/s$/, "");
};
const words = (text: string) => {
  const normalized = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]s\b/gi, "");
  const tokenize = (value: string) => value.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
  return [...tokenize(normalized), ...tokenize(normalized.replace(/([a-z0-9])([A-Z])/g, "$1 $2"))]
    .filter(word => word.length >= 2 && !stopwords.has(word))
    .map(singular).filter(word => word.length >= 2 && !stopwords.has(word));
};
const synonyms = { risk: "risco riscos", rule: "regra regras", function: "funcao funcoes", error: "erro erros", event: "evento eventos", contract: "contrato contratos" };
const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Fundo é citado pelo símbolo; os demais contratos, pelo nome junto da palavra "contrato". */
function mentions(query: string, name: string): boolean {
  const asked = plain(query), subject = plain(name).replace(/^contrato /, "");
  const symbol = subject.startsWith("fundo ") ? subject.slice("fundo ".length) : null;
  if (!symbol && !/\bcontratos?\b/.test(asked)) return false;
  return new RegExp(`\\b${symbol ?? subject}\\b`).test(asked);
}
export function searchChunks(query: string, chunks: readonly Chunk[], limit = 5): Chunk[] {
  const terms = [...new Set(words(query).flatMap(word => {
    if (word === "carencia") return [word, "lockup"];
    if (["bloqueada", "bloqueado", "bloqueio", "bloquear"].includes(word)) return [word, "blocked", "restricted", "transferrestricted", "rule"];
    return [word];
  }))];
  // Descrições de contrato entram só quando a pergunta cita o contrato: fora do ranking geral, não mudam as outras buscas.
  const named = chunks.filter(chunk => chunk.kind === "contract" && mentions(query, chunk.name));
  const indexed = chunks.filter(chunk => chunk.kind !== "contract").map(chunk =>({ chunk, tokens: new Set(words(`${chunk.contract} ${chunk.name} ${chunk.text} ${chunk.kind} ${synonyms[chunk.kind]}`).flatMap(word => word === "carencia" ? [word, "lockup"] : [word])) }));
  const match = (term: string, tokens: Set<string>) => tokens.has(term) ? 1 : term.length >= 4 && [...tokens].some(token => token.startsWith(term)) ? 0.5 : 0;
  const weights = terms.map(term => {
    const df = indexed.filter(item => match(term, item.tokens) > 0).length;
    return df ? Math.log(1 + indexed.length / df) : 0;
  });
  const ranked = indexed.map(({ chunk, tokens }) => ({ chunk, score: terms.reduce((sum, term, i) => sum + weights[i] * match(term, tokens), 0) }))
    .filter(item => item.score > 0).sort((a, b) => b.score - a.score || (a.chunk.id < b.chunk.id ? -1 : a.chunk.id > b.chunk.id ? 1 : 0)).map(item => item.chunk);
  return [...named, ...ranked].slice(0, Math.max(0, limit));
}
export function getChunk(id: string): Chunk | undefined { return knowledgeChunks.find(chunk => chunk.id === id); }
