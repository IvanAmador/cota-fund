# CotaFund

> **As regras ficam na própria cota.** A transferência só passa se puder, venha ela do site, de um script ou de um agente de IA.

Plataforma de fundos tokenizados na Base Sepolia, com um assistente de IA que opera junto com o investidor. Projeto do Hacklab Glina 2026, desafio D-9. Fundos, investidores e valores são fictícios.

- **Demo:** https://cotafund.onrender.com (sem cadastro nem carteira para instalar; o primeiro acesso pode levar até 1 minuto)
- **Vídeo pitch:** [português](https://youtu.be/l8e6taIydpg) e [inglês](https://youtu.be/v_b0CavypSw)

## Teste em 5 minutos

1. Na página inicial, clique em **Começar o roteiro guiado**: 10 passos com operações aceitas e recusadas.
2. Entre como Helena e converse com o assistente:
   - "Quanto tenho hoje, em dólar e em reais?"
   - "Tem alguma oferta de CBC que vale a pena?"
   - "Coloque 1 cota de CBC à venda com 1% de ágio" (confira o cartão e confirme cada passo)
3. Em **Tente burlar**, chame o contrato direto, aceite a mesma oferta duas vezes e revogue a aprovação entre a oferta e o aceite.
4. Em **Evidências**, abra os contratos no explorador.

Checklist completo: [roteiro de teste](Docs/roteiro-teste.md).

## O problema e a resposta

| Dor (enunciado do D-9) | Resposta do CotaFund | Onde ver na demo |
|---|---|---|
| A regra fica fora do ativo | aprovação, jurisdição, carência e concentração são verificadas no contrato, em `transfer` e `transferFrom` | chamada direta em `/burlar` é recusada |
| Ninguém entende por que foi bloqueado | prévia com motivo e próximo passo para cada regra | `/transferir` |
| Não dá para negociar com segurança | o mercado revalida no aceite; cota e pagamento trocam na mesma transação, sem custódia | `/mercado` e `/burlar` |

## Assistente de IA

Está em todas as telas. Avalia a carteira, analisa ofertas, explica regras citando fontes e monta transferências, vendas, compras, aceites e cancelamentos passo a passo. Ele não assina nem envia transações: cada passo é um cartão que a pessoa confirma, e o contrato aplica ao agente as mesmas regras.

| Grupo | Ferramentas |
|---|---|
| Conhecimento, com fontes | `searchKnowledge`, `getSnippet`, `getDeployedContracts` |
| Leitura da rede | `listFunds`, `getFundOverview`, `getWalletSummary`, `getWalletPosition`, `previewTransfer` |
| Mercado | `listOffers`, `analyzeOffer` |
| Propostas | `proposeTransfer`, `proposeSell`, `proposeBuy`, `proposeCancel`, `proposeAccept` |

- Preço, NAV, taxas, limites e valor da autorização vêm das leituras do servidor, nunca do modelo. A autorização é de valor exato, nunca ilimitada.
- Cada passo é revalidado, vale 60 segundos e é de uso único. Um aceite recusado sem reversão (`SettlementRefused`) aparece como falha e a oferta continua aberta.
- Limites padrão: 4 passos, 600 tokens de saída, 30 segundos, 8 requisições por minuto por IP, 400 por dia e 3 simultâneas, em memória e em uma única instância.
- Modelo definido por `AGENT_MODEL` (configurado: `gpt-6.1-sol`). `AGENT_ENABLED` liga o assistente e `AGENT_MARKET_ACTIONS` habilita as ações de mercado (desligado por padrão).
- Avaliação: [resultados, método e falhas](Docs/agent-eval.md). A validação de citação confere que a fonte foi recuperada, não que ela sustenta a conclusão, e a abstenção depende do prompt.
- A conversa fica no `sessionStorage`, separada por persona, e é enviada à OpenAI, como a interface informa.

## Arquitetura

16 contratos próprios em Solidity, no estilo ERC-3643, escritos do zero (sem código T-REX/GPL).

| Contratos | Papel |
|---|---|
| `IdentityRegistry` | investidores: aprovação, jurisdição, congelamento, revogação e remoção |
| `FundToken`, `ModularCompliance` | a cota e a política aplicada a cada movimentação |
| `JurisdictionModule`, `LockupModule`, `MaxBalanceModule` | jurisdição, carência por lote e concentração |
| `FundFactory`, `FundCoreFactory`, `FundPricingFactory` | criação atômica de um fundo |
| `FundNav`, `NavOracle`, `NavRouter` | valor da cota com preços Chainlink e fallback assinado |
| `Attestation`, `Subscription` | teto de emissão declarado e compra de cotas novas |
| `SecondaryMarket` | mercado único, com liquidação na mesma transação |
| `MockUSD` | tUSD de teste |

NAV por cota = (caixa contábil + posições marcadas a mercado) / cotas emitidas. As posições são exposição simulada. Fundos de demonstração: CBC (ETH 50%, BTC 30%, LINK 20%), ETHS (ETH 40%, wstETH 30%, cbETH 30%) e BTCC (BTC 60%, ETH 25%, LINK 15%).

### Preço no mercado secundário

O preço fica na banda de ±10% do NAV, e NAV desatualizado bloqueia a negociação. O comprador paga spread de 1%; o vendedor paga penalidade de 2% sobre cotas com menos de 10 minutos. Exemplo em tUSD: NAV 20,00; 20 cotas a 20,40; bruto 408,00; spread 4,08; penalidade 8,16. O comprador paga 412,08, o vendedor recebe 399,84 e a tesouraria, 12,24. O dono do mercado pode alterar a banda e as taxas.

## Contratos na Base Sepolia

Chain ID 84532, todos verificados no Basescan:

- [Registro de identidades](https://sepolia.basescan.org/address/0x7AC314F7E02F022f9df567b3120FadeCD669a70E#code)
- [tUSD](https://sepolia.basescan.org/address/0x5D8d69Bc6D9289E7b17ebDE0C983f53A86d0c3FE#code)
- [Mercado secundário](https://sepolia.basescan.org/address/0x88357cd372C7E3FB6996B1a9F83C5cb3577B35A4#code)
- [Factory](https://sepolia.basescan.org/address/0x642A3cb542b38039Be5c5C1950fb530AE66A3979#code)
- Fundos: [CBC](https://sepolia.basescan.org/address/0xE0BB82C9e263c6e7eFf9e79b4DD805b774645E92#code), [ETHS](https://sepolia.basescan.org/address/0x6EB5E91669b4984436092572f8e3Aba55dFF62f5#code) e [BTCC](https://sepolia.basescan.org/address/0xC6F0Fa9347926AAf02ce679A6aEeCB5b08094783#code)

## Operações no explorador

| Operação | Hash da transação |
|---|---|
| Transferência aprovada (5 cotas) | [0x9b8fa7a7…324f5e62](https://sepolia.basescan.org/tx/0x9b8fa7a72e0d71ab0eb0da70bf804d9e41c22e23b5621682d9830cba324f5e62) |
| Tentativa registrada com `TransferBlocked` (código 4, carência) | [0x4513476d…5f13ace8](https://sepolia.basescan.org/tx/0x4513476d24804cbfd541bd2eda04dc17817becd8bd12ace4e5e367545f13ace8) |
| Liquidação `Settled` com penalidade (3 cotas a 18,23: bruto 54,69, spread 0,5469, penalidade 1,0938, tesouraria 1,6407) | [0x65b2c4c4…9b110b40](https://sepolia.basescan.org/tx/0x65b2c4c4dcfe4c578a6efaca6d97437ebae11c838b913f3e76674c479b110b40) |
| Aceite recusado com `SettlementRefused` (código 2, comprador revogado) | [0xadb4cdd7…13335631](https://sepolia.basescan.org/tx/0xadb4cdd7f1516e872e7ca8b2cf6bfa2562d9388355e1331db1d5be5013335631) |

A chamada direta recusada em `/burlar` é barrada na simulação e não gera transação no explorador. Para registrar uma tentativa bloqueada, use **Enviar mesmo assim** em `/transferir`.

## Rodar e testar

    git submodule update --init --recursive
    cd contracts && forge test
    forge test --profile fork        # feeds Chainlink reais, precisa de rede
    cd ../web && npm ci
    npm test && npm run typecheck
    npm run dev                      # variáveis em web/.env.example

Resultados registrados em [testes](Docs/test-results.md). Implantação em [deploy](Docs/deploy.md).

## Limites

- O dono do fundo pode usar `forcedTransfer`, que exige destinatário aprovado e não congelado e fundo sem pausa, mas ignora as demais regras. Ele também pode pausar o fundo e alterar as regras.
- Rede de teste e dados fictícios; a aprovação de carteira não é KYC.
- A demo é aberta: as ações de emissor não exigem autenticação, e qualquer visitante pode excluir um investidor convidado.
- Sem resgate de cotas; as posições do fundo são exposição simulada; a atestação não prova lastro.
- O NAV pode vir de um fallback assinado por um único signer.
- Sem auditoria independente. O potencial de uso por gestoras, corretoras e bancos é uma hipótese, sem adoção nem economia medidas.

### Poderes administrativos do emissor

Estes poderes existem e sao parte do desenho:

- `forcedTransfer` e `pause` do token.
- `remove` no registro de identidades: exclui o cadastro (diferente de `revoke`, que o mantem). Recusa quem esta congelado. Cotas que a carteira tenha ficam paradas, e ofertas abertas dela passam a ser recusadas no aceite. O onboarding nao recadastra um endereco ja aprovado alguma vez.
- Os modulos de regras (jurisdicao, carencia, concentracao) tem setters do dono; a politica nao e imutavel.
- O dono do mercado pode pausar um fundo (`pauseFund`); ordens abertas ficam bloqueadas para aceite e podem ser canceladas pelo criador.
- O dono da fabrica escolhe quais feeds entram na lista; um proxy de feed e atualizavel pelo fornecedor.

### Riscos aceitos

- Um preco Chainlink fresco porem errado passa; nao ha verificacao cruzada entre fontes.
- O signer do fallback e unico e centralizado.
- A atestacao e confianca no emissor, nao prova de reservas.
- O tUSD e uma moeda de teste sem valor, com faucet limitado (10.000 tUSD por hora por carteira); nao passa pelo compliance, a restricao esta nas cotas.
- Nao ha resgate: o tUSD pago fica no `FundNav` e o PL e simulado (pode superar o caixa fisico). A saida de liquidez e o mercado secundario.
- As taxas do mercado (`setFees`) sao poder do dono e valem no momento do aceite; o fluxo real usa `acceptWithLimits`, que protege o comprador. A pagina `/burlar` e demonstracao e usa `accept` simples.
- `assetDecimals` do fundo e informado na criacao e nao e verificado on-chain; o formulario o preenche pelo ativo escolhido.
- Os numeros mudam com o mercado: os feeds sao reais, entao NAV e precos variam; os testes usam NAV fixo.

## Declaração de uso de IA

- **No produto:** o assistente usa um modelo da OpenAI para responder, consultar ferramentas e propor operações que a pessoa confirma.
- **Desenvolvimento:** Claude Code (Claude Sonnet 5.5) para design, plano, orquestração, revisões e documentação, com subagentes Claude revisando tarefas; Codex CLI (gpt-6.1-terra) para implementação de código, revisão do design e do plano e organização do repositório.
- **Vídeo pitch:** roteiro e tradução com Claude Code, revisados com Codex; narração sintética (OpenAI `gpt-4o-mini-tts`, voz `cedar`, sem clonagem de pessoa real); slides, gravação da demo, legendas e montagem por scripts escritos com Claude Code.

## Componentes de terceiros

| Componente | Licença |
|---|---|
| OpenZeppelin Contracts 5.1.0, Next.js, React, viem, Tailwind CSS, Radix UI, zod, clsx, tailwind-merge, tw-animate-css, @coinbase/cdp-sdk, Vitest, web3icons | MIT |
| forge-std | MIT ou Apache-2.0 |
| class-variance-authority, ai, @ai-sdk/openai, @ai-sdk/react, Playwright, TypeScript | Apache-2.0 |
| lucide-react | ISC |
| IBM Plex Sans e Mono | OFL-1.1 |

Marcas e logos pertencem aos respectivos donos. A mascote Lina, usada no vídeo, vem do kit do Hacklab Glina. Serviços: Chainlink, AwesomeAPI, OpenAI, Render e Basescan.

## Licença

Código próprio com todos os direitos reservados; ver [LICENSE](LICENSE). Componentes de terceiros mantêm as respectivas licenças.
