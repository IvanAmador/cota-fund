export type EstadoCambio = "atual" | "desatualizado" | "indisponivel";
export type Cotacao = { estado: "atual" | "desatualizado"; taxaE6: string; fonteTs: number; obtidoEm: number } | { estado: "indisponivel" };
export type TaxaDia = { taxaE6: string; dataEfetiva: string } | null;
