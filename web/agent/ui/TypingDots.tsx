export function TypingDots() {
  return <span aria-hidden="true" className="inline-flex gap-1 align-middle">{[0, 1, 2].map(i => <span key={i} className="h-1.5 w-1.5 rounded-full bg-current motion-safe:animate-bounce" style={{ animationDelay: `${i * 120}ms` }} />)}</span>;
}
