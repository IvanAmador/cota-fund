import type { IssuerAction } from "./issuer-request";

export function issuerDoneMessage(action: IssuerAction, target: string): string {
  const messages: Record<IssuerAction, string> = {
    createFund: `Fundo ${target} criado e registrado.`,
    revoke: `Aprovação de ${target} revogada. A carteira não envia nem recebe até nova aprovação.`,
    approve: `Aprovação de ${target} registrada.`,
    freeze: `Carteira de ${target} congelada.`,
    unfreeze: `Carteira de ${target} descongelada.`,
    remove: `Cadastro de ${target} excluído.`,
    attest: `Atestação de ${target} renovada.`,
    setMaxBps: `Limite de concentração de ${target} atualizado.`,
    setLockup: `Carência de ${target} atualizada.`,
    setJurisdictionAllowed: `Jurisdição de ${target} atualizada.`,
  };
  return messages[action];
}
