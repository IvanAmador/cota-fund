# Deploy do CotaFund (Render grátis, HTTPS automático)

O app é um único processo Node (Next.js). Ele precisa ficar **ligado e em uma instância só**: a fila do deployer e os limites de taxa vivem em memória.

Arquivos: [`Dockerfile`](../Dockerfile), [`render.yaml`](../render.yaml), [`.dockerignore`](../.dockerignore).

## 1. Criar o serviço

1. Em https://render.com, entre com o GitHub e autorize o repositório privado `IvanAmador/cota-fund`.
2. **New → Blueprint** e escolha o repositório. O Render lê o `render.yaml` e cria o serviço `cotafund` (plano free, Docker).
3. Ele pede os valores marcados como segredo (`sync: false`). Preencha como abaixo.

## 2. Variáveis

Assistente: configure `OPENAI_API_KEY` somente no servidor e `AGENT_MODEL` com o modelo configurado: `gpt-6.1-sol`. Sem chave ou modelo, o assistente retorna `503 AGENT_OFF` e a demo continua funcionando. Mantenha `AGENT_ENABLED=0` no Render até verificar o proxy; não fixe `AGENT_ENABLED` no `render.yaml`, pois o sync do Blueprint sobrescreveria o kill switch. Alterar uma variável no Render reinicia/redeploya o serviço. Configure um hard limit baixo na OpenAI antes de habilitar.

`AGENT_MARKET_ACTIONS` habilita propostas de venda, compra, cancelamento e aceite com `1`, `true` ou `on`; o padrão é desligado. É independente de `AGENT_ENABLED`: desligado, o agente só lê ofertas e orienta para `/mercado`. Para usar as ações, também é necessário habilitar `AGENT_ENABLED`, configurar `OPENAI_API_KEY` e `AGENT_MODEL`, verificar `TRUSTED_PROXY_HOPS` e definir um limite de gasto na OpenAI. Cada passo exige confirmação do usuário; o agente não assina nem envia transações.

Para verificar `TRUSTED_PROXY_HOPS=1` antes de ligar o agente em produção, habilite-o apenas durante a verificação controlada. O checador de origem roda antes do limitador: envie os cabeçalhos `Origin: https://cotafund.onrender.com` e `Sec-Fetch-Site: same-origin`; sem a origem correta, a resposta é 403 e a requisição não conta no limite. Use corpo inválido, por exemplo `{`, para que o limitador conte a requisição e a validação retorne 400 antes de reservar orçamento ou chamar o modelo. Faça 9 requisições seguidas da rede A a `/api/agent`: a nona deve retornar 429 `RATE_LIMITED`. Em seguida, faça uma requisição da rede B, que deve retornar 400, não 429. Se a rede B receber 429, o número de proxies está errado; ajuste `TRUSTED_PROXY_HOPS` e repita. Até verificar, deixe `AGENT_ENABLED=0` no Render.

Os padrões configuráveis são `AGENT_MAX_BODY_BYTES=16384`, `AGENT_MAX_MESSAGES=12`, `AGENT_MAX_INPUT_CHARS=1500`, `AGENT_MAX_STEPS=4`, `AGENT_MAX_OUTPUT_TOKENS=600`, `AGENT_TIMEOUT_MS=30000`, `AGENT_PER_IP_PER_MINUTE=8`, `AGENT_DAILY_CALL_BUDGET=400` e `AGENT_MAX_CONCURRENT=3`. Contadores de IP e orçamento vivem em memória e zeram ao reiniciar; mantenha uma instância.

| Variável | Valor | Observação |
|---|---|---|
| `NEXT_PUBLIC_RPC_URLS` | lista separada por vírgula, ex.: `https://base-sepolia-rpc.publicnode.com,https://sepolia.base.org` | **Pública** (vai para o navegador). Não coloque chave de provedor aqui (Alchemy, Tenderly). |
| `DEPLOYER_PRIVATE_KEY` | chave do deployer | Segredo. Dona dos contratos. |
| `ORACLE_PRIVATE_KEY` | chave do signer do oráculo | Segredo. Só assina, não precisa de ETH. |
| `GAS_TANK_PRIVATE_KEY` | chave do gas tank | Segredo. Paga o gás dos convidados. |
| `CDP_API_KEY_ID` / `CDP_API_KEY_SECRET` | chaves do faucet CDP | Segredo. Opcional: sem elas não há recarga automática. |
| `OPERATOR_TOKEN` | `openssl rand -hex 32` | Segredo. Libera automação via header `x-operator-token`. |

Já vêm preenchidas no `render.yaml`: chain id 84532, bloco do deploy (66617218), explorer, signer público, `GUEST_GAS_WEI` e o teto de cadastros por hora.

As variáveis `NEXT_PUBLIC_*` são gravadas no bundle **durante o build**. Mudou uma delas, faça novo deploy (Manual Deploy → Clear build cache & deploy).

## 3. Depois do primeiro deploy

1. Abra a URL `https://cotafund.onrender.com` (ou a que o Render mostrar) e confira o selo da rede (Base Sepolia).
2. Confirme os saldos: deployer e gas tank precisam de ETH de teste (o faucet CDP reabastece sozinho se as chaves estiverem configuradas).
3. Para o app não dormir (o plano free hiberna após 15 min sem tráfego), crie um monitor HTTP em https://uptimerobot.com apontando para a URL, a cada 5 minutos. Ao hibernar, a fila e os contadores em memória são zerados.
4. Antes de gravar o vídeo, rode o roteiro `Docs/roteiro-teste.md` na URL pública.

## 4. Segurança e limites conhecidos

- Os segredos entram só em runtime; a imagem não contém `.env` (ver `.dockerignore`).
- `OPERATOR_STRICT=1` exige o token em todas as rotas de operador. Para gravação e demo com navegador, deixe desligado (requisições do próprio site são aceitas por mesma origem); para deixar o app aberto por muito tempo, ligue e use `NEXT_PUBLIC_REQUIRE_OPERATOR_TOKEN=1`.
- Plano free: 512 MB e 0,1 CPU. Suficiente para a demo; cold start leva dezenas de segundos.
- Chaves de testnet de baixo valor. Nunca reutilize essas chaves em mainnet.

## 5. Alternativas

O mesmo `Dockerfile` serve em Fly.io (`fly launch`, 1 máquina de 256 MB sempre ligada) ou numa VPS com Docker + Caddy para HTTPS:

```bash
docker build -t cotafund \
  --build-arg NEXT_PUBLIC_CHAIN_ID=84532 \
  --build-arg NEXT_PUBLIC_DEPLOY_BLOCK=66617218 \
  --build-arg NEXT_PUBLIC_RPC_URLS=https://base-sepolia-rpc.publicnode.com,https://sepolia.base.org .
docker run -d --restart=always -p 3000:3000 --env-file .env.prod cotafund
```

Câmbio: configure opcionalmente `AWESOMEAPI_KEY` no painel do Render, somente no servidor (`sync: false`). A AwesomeAPI fornece a cotação USD-BRL de compra; sem chave o serviço tenta acesso anônimo. A demo considera 1 tUSD = 1 USD apenas para equivalentes simulados.
