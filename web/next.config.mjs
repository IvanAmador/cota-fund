/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'none'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
    ] }];
  },
  reactStrictMode: true,
  // Imagem Docker enxuta (.next/standalone). Não afeta `next dev`.
  output: "standalone",
  // O SDK da Coinbase (faucet) importa dependências opcionais (x402) que não usamos; o Node o carrega
  // direto no servidor, sem passar pelo webpack.
  serverExternalPackages: ["@coinbase/cdp-sdk"],
};
export default nextConfig;
