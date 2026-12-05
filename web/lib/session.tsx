"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { isGuestId, type PersonaId } from "@/lib/personas";
import { guestKey } from "@/lib/guests";
import { jurisdictionOf } from "@/lib/contracts/identity";

type Session = { persona: PersonaId; setPersona: (persona: PersonaId) => void };
const Context = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [persona, setPersona] = useState<PersonaId>("A");
  const pathname = usePathname();
  const personaRef = useRef(persona);
  personaRef.current = persona;
  const initialPath = useRef(true);
  useEffect(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem("d9-session") || "{}");
      if (typeof stored.persona === "string") {
        const saved = stored.persona as PersonaId;
        if (["A", "B", "C", "D", "E"].includes(saved)) setPersona(saved);
        else if (isGuestId(saved) && guestKey(saved.slice("guest-".length) as `0x${string}`)) {
          setPersona(saved);
          // Convidado excluído (inclusive por outra pessoa) volta para Helena; se a leitura falhar, a sessão fica.
          jurisdictionOf(saved.slice("guest-".length) as `0x${string}`)
            .then((jurisdiction) => { if (jurisdiction === 0) setPersona((current) => (current === saved ? "A" : current)); })
            .catch(() => {});
        }
        else setPersona("A");
      }
    } catch { /* sessão inválida */ }
  }, []);
  useEffect(() => {
    if (initialPath.current) { initialPath.current = false; return; }
    const current = personaRef.current;
    if (!isGuestId(current)) return;
    let active = true;
    jurisdictionOf(current.slice("guest-".length) as `0x${string}`)
      .then((jurisdiction) => { if (active && jurisdiction === 0) setPersona((saved) => (saved === current ? "A" : saved)); })
      .catch(() => {});
    return () => { active = false; };
  }, [pathname]);
  useEffect(() => { sessionStorage.setItem("d9-session", JSON.stringify({ persona })); }, [persona]);
  const value = useMemo(() => ({ persona, setPersona }), [persona]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(): Session {
  const value = useContext(Context);
  if (!value) throw new Error("SessionProvider ausente");
  return value;
}
