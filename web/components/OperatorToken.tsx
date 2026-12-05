"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OPERATOR_TOKEN_KEY, readOperatorToken } from "@/lib/operator-fetch";

/** Campo da chave de operador; só aparece fora do Anvil. */
export function OperatorToken() {
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { setSaved(readOperatorToken() !== ""); }, []);
  if (process.env.NEXT_PUBLIC_REQUIRE_OPERATOR_TOKEN !== "1") return null;

  function save() {
    try {
      if (value) sessionStorage.setItem(OPERATOR_TOKEN_KEY, value); else sessionStorage.removeItem(OPERATOR_TOKEN_KEY);
    } catch { /* sessionStorage indisponível */ }
    setSaved(value !== "");
    setValue("");
  }

  return (
    <div className="flex min-w-0 flex-wrap items-end gap-3 rounded-md border border-[var(--border-subtle)] bg-card p-4">
      <label className="flex min-w-0 flex-col gap-2 text-sm">
        Chave de operador{" "}
        <Input className="h-11" type="password" autoComplete="off" value={value} onChange={(event) => setValue(event.target.value)} placeholder={saved ? "••••••••" : ""} />
      </label>
      <Button variant="outline" size="lg" type="button" onClick={save}>Salvar</Button>
      <span className="text-sm text-muted-foreground">{saved ? "Chave definida nesta sessão." : "Chave não definida."}</span>
    </div>
  );
}
