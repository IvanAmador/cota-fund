export interface CreateFundAsset {
  feed: string;
  /** Percentual-alvo do ativo no fundo, digitado ("25", "12,5"). */
  weightPercent: string;
  assetDecimals?: number;
}

export interface CreateFundForm {
  symbol: string;
  name: string;
  /** Cotas autorizadas (teto de emissão), inteiro digitado. */
  authorizedShares: string;
  /** Valor inicial da cota em tUSD, digitado ("20", "20,50"). */
  initialNavUsd: string;
  /** Limite de concentração por carteira, em pontos-base das cotas autorizadas. */
  maxBps: number;
  assets: readonly CreateFundAsset[];
}

/** Limites iguais aos de `FundFactory`/`FundNav`. */
export const MIN_WEIGHT_BPS = 100;
export const MAX_TOTAL_WEIGHT_BPS = 10_000;
export const MIN_INITIAL_NAV_USD6 = 10_000n;
export const MAX_AUTHORIZED_SHARES = 1_000_000_000_000n;
export const MIN_MAX_BPS = 100;
export const MAX_MAX_BPS = 10_000;
export const MAX_ASSETS = 5;


/** "25" → 2500, "12,5" → 1250; null se inválido ou com mais de 2 casas. */
export function percentToBps(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(bps) ? bps : null;
}

/** "20" → 20_000_000n, "20,5" → 20_500_000n; null se inválido ou com mais de 6 casas. */
export function usdToUsd6(text: string): bigint | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d{1,18}(\.\d{1,6})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return BigInt(whole + fraction.padEnd(6, "0"));
}

/** Cotas autorizadas: inteiro de 1 até MAX_AUTHORIZED_SHARES; null se inválido. */
export function parseShares(text: string): bigint | null {
  if (!/^\d{1,13}$/.test(text.trim())) return null;
  const value = BigInt(text.trim());
  return value >= 1n && value <= MAX_AUTHORIZED_SHARES ? value : null;
}

export interface AllocationPreview {
  /** PL de lançamento = cotas × valor inicial (só existe depois que todas forem subscritas). */
  initialPlUsd6: bigint | null;
  /** Soma dos percentuais dos ativos, em pontos-base; null se algum percentual for inválido. */
  totalWeightBps: number | null;
  /** Caixa-alvo = 100% − soma dos ativos, em pontos-base; null se a soma for inválida. */
  cashWeightBps: number | null;
  /** Exposição de lançamento por ativo, em tUSD (6 casas); null se não der para calcular. */
  exposureUsd6: (bigint | null)[];
}

export function allocationPreview(form: CreateFundForm): AllocationPreview {
  const shares = parseShares(form.authorizedShares);
  const nav = usdToUsd6(form.initialNavUsd);
  const initialPlUsd6 = shares !== null && nav !== null ? shares * nav : null;
  const weights = form.assets.map((asset) => percentToBps(asset.weightPercent));
  const valid = weights.every((weight): weight is number => weight !== null);
  const totalWeightBps = valid ? weights.reduce<number>((sum, weight) => sum + (weight as number), 0) : null;
  const cashWeightBps = totalWeightBps !== null && totalWeightBps <= MAX_TOTAL_WEIGHT_BPS ? MAX_TOTAL_WEIGHT_BPS - totalWeightBps : null;
  return {
    initialPlUsd6,
    totalWeightBps,
    cashWeightBps,
    exposureUsd6: weights.map((weight) => (initialPlUsd6 !== null && weight !== null ? (initialPlUsd6 * BigInt(weight)) / 10_000n : null)),
  };
}

export function validateCreateFund(form: CreateFundForm): string[] {
  const reasons: string[] = [];
  if (!form.symbol.trim()) reasons.push("Informe o símbolo.");
  else if (!/^[A-Z0-9]{2,8}$/.test(form.symbol)) reasons.push("Use de 2 a 8 caracteres A–Z ou 0–9 no símbolo.");
  if (!form.name.trim()) reasons.push("Informe o nome.");
  else if (form.name.length > 40) reasons.push("O nome pode ter até 40 caracteres.");

  if (parseShares(form.authorizedShares) === null) reasons.push("Informe as cotas autorizadas: um inteiro de 1 a 1.000.000.000.000.");
  const nav = usdToUsd6(form.initialNavUsd);
  if (nav === null) reasons.push("Informe o valor inicial da cota em tUSD, com até 6 casas.");
  else if (nav < MIN_INITIAL_NAV_USD6) reasons.push("O valor inicial da cota deve ser de pelo menos US$ 0,01.");
  if (!Number.isInteger(form.maxBps) || form.maxBps < MIN_MAX_BPS || form.maxBps > MAX_MAX_BPS) {
    reasons.push("O limite de concentração deve ficar entre 1% e 100% das cotas autorizadas.");
  }

  if (form.assets.length === 0 || form.assets.every((asset) => !asset.feed)) reasons.push("Adicione ao menos um ativo ao fundo.");
  if (form.assets.length > MAX_ASSETS) reasons.push("O fundo aceita no máximo 5 ativos.");
  if (form.assets.some((asset) => !asset.feed) && form.assets.some((asset) => asset.feed)) reasons.push("Escolha um ativo para cada linha.");
  const invalidAssetDecimals = form.assets.some((asset) => asset.assetDecimals !== undefined
    && (!Number.isInteger(asset.assetDecimals) || asset.assetDecimals < 0 || asset.assetDecimals > 30));
  if (invalidAssetDecimals) reasons.push("As casas decimais do ativo devem ser um inteiro entre 0 e 30.");

  const weights = form.assets.filter((asset) => asset.feed).map((asset) => percentToBps(asset.weightPercent));
  if (weights.some((weight) => weight === null)) {
    reasons.push("Cada percentual deve ser um número com até 2 casas decimais.");
  } else {
    if (weights.some((weight) => (weight as number) < MIN_WEIGHT_BPS)) reasons.push("Cada ativo precisa de pelo menos 1% do fundo.");
    const total = (weights as number[]).reduce((sum, weight) => sum + weight, 0);
    if (total > MAX_TOTAL_WEIGHT_BPS) reasons.push("A soma dos percentuais não pode passar de 100%; o que sobra fica em caixa.");
  }

  const feeds = form.assets.map((asset) => asset.feed.toLowerCase()).filter(Boolean);
  if (new Set(feeds).size !== feeds.length) reasons.push("Cada ativo pode aparecer uma única vez.");
  return reasons;
}

export function canCreateFund(form: CreateFundForm): boolean {
  return validateCreateFund(form).length === 0;
}

/** Corpo enviado à rota /api/issuer; só deve ser chamado depois de `validateCreateFund` devolver []. */
export function toCreateFundPayload(form: CreateFundForm) {
  return {
    action: "createFund" as const,
    symbol: form.symbol,
    name: form.name,
    maxBps: form.maxBps,
    authorizedShares: parseShares(form.authorizedShares)!.toString(),
    initialNavUsd6: usdToUsd6(form.initialNavUsd)!.toString(),
    basket: form.assets.map((asset) => ({
      feed: asset.feed,
      weightBps: percentToBps(asset.weightPercent)!,
      assetDecimals: asset.assetDecimals ?? 18,
    })),
  };
}
