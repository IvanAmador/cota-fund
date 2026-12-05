// Valor em US$ com o equivalente em R$ na linha de baixo. Nenhum dos dois quebra entre o símbolo e o número.
export function Dinheiro({ usd, brl, className = "" }: { usd: string; brl?: string | null; className?: string }) {
  return <span className={`inline-block max-w-full align-top ${className}`}><span className="block whitespace-nowrap">{usd}</span>{brl && <span className="block whitespace-nowrap text-xs font-normal text-[var(--ink-muted)]">{brl}</span>}</span>;
}

/** Texto já composto como "US$ 1,00 · R$ 5,00". */
export function DinheiroTexto({ value }: { value: string }) {
  const [usd, brl] = value.split(" · ");
  return <Dinheiro usd={usd} brl={brl} />;
}
