export function personaStatus(i: { approved: boolean; frozen: boolean; jurisdiction: number; allowed: boolean; released: bigint; balance: bigint }): { estado: "permitido" | "bloqueado" | "pendente"; rotulo: string } {
  if (!i.approved) return { estado: "bloqueado", rotulo: "Não aprovada" };
  if (i.frozen) return { estado: "bloqueado", rotulo: "Congelada" };
  if (!i.allowed) return { estado: "bloqueado", rotulo: "Jurisdição não pode receber" };
  if (i.released < i.balance) return { estado: "pendente", rotulo: "Em carência" };
  return { estado: "permitido", rotulo: "Sem restrições" };
}
