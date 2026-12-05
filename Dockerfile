# CotaFund (web). Contexto de build = raiz do repositório.
# Variáveis NEXT_PUBLIC_* são gravadas no bundle: precisam existir como build args/ENV NO BUILD.
FROM node:22-alpine AS deps
WORKDIR /app
COPY web/package.json web/package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY web/ ./
# /evidencias lê ../Docs/test-results.md (contagem de testes do Foundry).
COPY Docs/test-results.md /Docs/test-results.md
ARG NEXT_PUBLIC_CHAIN_ID
ARG NEXT_PUBLIC_RPC_URLS
ARG NEXT_PUBLIC_DEPLOY_BLOCK
ARG NEXT_PUBLIC_EXPLORER_URL
ARG NEXT_PUBLIC_ORACLE_SIGNER
ARG NEXT_PUBLIC_REQUIRE_OPERATOR_TOKEN
ENV NEXT_PUBLIC_CHAIN_ID=$NEXT_PUBLIC_CHAIN_ID \
    NEXT_PUBLIC_RPC_URLS=$NEXT_PUBLIC_RPC_URLS \
    NEXT_PUBLIC_DEPLOY_BLOCK=$NEXT_PUBLIC_DEPLOY_BLOCK \
    NEXT_PUBLIC_EXPLORER_URL=$NEXT_PUBLIC_EXPLORER_URL \
    NEXT_PUBLIC_ORACLE_SIGNER=$NEXT_PUBLIC_ORACLE_SIGNER \
    NEXT_PUBLIC_REQUIRE_OPERATOR_TOKEN=$NEXT_PUBLIC_REQUIRE_OPERATOR_TOKEN \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /Docs/test-results.md /Docs/test-results.md
# Segredos (DEPLOYER/ORACLE/GAS_TANK/CDP/OPERATOR_TOKEN) entram só em runtime, nunca na imagem.
USER node
EXPOSE 3000
# Instância ÚNICA: fila do deployer e limites de taxa vivem em memória.
CMD ["node", "server.js"]
