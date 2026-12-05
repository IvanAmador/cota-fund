import type { Address } from "viem";
import { deployment } from "./generated/deployment";

export interface HomeContract { name: string; role: string; address: Address }

export const HOME_CONTRACTS: readonly HomeContract[] = [
  { name: "Registro de identidades", role: "Quem está aprovado e em qual jurisdição.", address: deployment.registry },
  { name: "Mercado secundário", role: "Confere as regras no aceite e troca cota por pagamento.", address: deployment.market },
  { name: "Factory", role: "Cria um fundo completo em uma transação.", address: deployment.factory },
  { name: "tUSD", role: "Moeda de teste usada nos pagamentos, sem valor.", address: deployment.usd },
  { name: "Fundo CBC", role: "Cripto Blue-chip: ETH 50%, BTC 30%, LINK 20%.", address: deployment.fund0_token },
  { name: "Fundo ETHS", role: "ETH Staking: ETH 40%, wstETH 30%, cbETH 30%.", address: deployment.fund1_token },
  { name: "Fundo BTCC", role: "Bitcoin Core: BTC 60%, ETH 25%, LINK 15%.", address: deployment.fund2_token },
];

export const explainQuestion = (name: string) => `Explique o contrato ${name}.`;
