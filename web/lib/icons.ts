/** Registro dos ícones em public/icons. Origem de cada arquivo: public/icons/LEIA-ME.md. */
export type IconKey = "cotafund" | "base" | "eth" | "btc" | "link" | "wsteth" | "cbeth" | "tusd" | "brl" | "chainlink" | "awesomeapi" | "placeholder";
export interface IconDef { src: string; nome: string; placeholder?: boolean; redondo?: boolean }

export const ICONS: Record<IconKey, IconDef> = {
  cotafund: { src: "/icons/marca/cotafund.svg", nome: "CotaFund" },
  base: { src: "/icons/redes/base.svg", nome: "Base" },
  eth: { src: "/icons/ativos/eth.svg", nome: "ETH" },
  btc: { src: "/icons/ativos/btc.svg", nome: "BTC" },
  link: { src: "/icons/ativos/link.svg", nome: "LINK" },
  wsteth: { src: "/icons/ativos/wsteth.png", nome: "wstETH", redondo: true },
  cbeth: { src: "/icons/ativos/cbeth.svg", nome: "cbETH" },
  tusd: { src: "/icons/ativos/tusd.png", nome: "tUSD" },
  brl: { src: "/icons/ativos/brl.svg", nome: "Real" },
  chainlink: { src: "/icons/provedores/chainlink.svg", nome: "Chainlink" },
  awesomeapi: { src: "/icons/provedores/awesomeapi.png", nome: "AwesomeAPI" },
  placeholder: { src: "/icons/ativos/placeholder.svg", nome: "Sem ícone", placeholder: true },
};

export function cestaVisivel(chaves: readonly IconKey[], max = 4): { chaves: IconKey[]; resto: number } {
  if (!chaves.length) return { chaves: ["placeholder"], resto: 0 };
  return { chaves: chaves.slice(0, max), resto: Math.max(0, chaves.length - max) };
}

export const REDE_BASE_SEPOLIA = {
  nome: "Base Sepolia",
  chainId: 84532,
  moeda: "Sepolia Ether",
  site: "https://base.org",
  basescan: "https://sepolia.basescan.org",
  blockscout: "https://base-sepolia.blockscout.com",
} as const;
