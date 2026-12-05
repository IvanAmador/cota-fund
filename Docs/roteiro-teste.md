# Roteiro de teste — demo pública (Base Sepolia)

Demo: **https://cotafund.onrender.com** · rede Base Sepolia (84532) · contratos verificados no Basescan (lista em `/evidencias`).

O roteiro tem duas partes:

1. **Teste automático** (cerca de 8 minutos, sem intervenção): um navegador faz todos os fluxos principais e gera um relatório.
2. **Checklist manual** (cerca de 15 minutos): só o que precisa de olho humano.

---

## 1. Teste automático

```bash
cd web
npm run smoke                 # demo pública, com o assistente
npm run smoke -- --sem-ia     # sem o assistente (não gasta OpenAI)
npm run smoke -- --headed     # mostra o navegador enquanto roda
npm run smoke -- --url http://localhost:3000   # outra instância
npm run smoke -- --so-roteiro --sem-ia         # só o roteiro guiado (~1 min)
```

Resultado: `web/.smoke/<data-hora>/relatorio.md`, com OK/FALHA por item, links de cada transação no Basescan, erros de console e screenshots (`01-entrar.png`, …). O comando sai com código 1 se algo falhar.

O que ele faz, em ordem:

| Área | Verificação |
|---|---|
| Preparação | Acorda o Render (cold start de até ~1 min) e confere as personas A–E com leitura do contrato |
| Roteiro guiado | Clica em "Começar o roteiro" na página inicial e percorre os 10 passos: Helena → Rafael (válida); Rafael subscreve 1 BTCC; Rafael tenta transferir a cota nova (carência bloqueia); Helena → Carlos (jurisdição); Helena passa do limite de Inês (concentração); mercado (cria e aceita a oferta); revogação; Helena → Beatriz (destinatária revogada); evidências; encerramento |
| Cadastro | Cria dois convidados novos (`Smoke V <hora>` em BR e `Smoke C <hora>` em PT); cada um com 2 transações confirmadas (gás + identidade aprovada) |
| Carteira | Depósito pelo faucet (10.000 tUSD) e mensagem de limite no segundo depósito |
| Subscrição | NAV vindo do Chainlink; 200 cotas de BTCC bloqueadas pelo limite de 10%; 10 cotas subscritas em 2 transações (autorizar tUSD + subscrever) |
| Transferência | Valor estimado na prévia; com bloqueio por carência, o único botão muda de "Enviar" para "Enviar mesmo assim", que registra `TransferBlocked` com link; endereço não aprovado bloqueado por identidade; depois de 180 s, 5 cotas transferidas |
| Mercado | Nas abas "Abertas" e "Histórico", as ordens aparecem em cartões; o formulário também oferece "Proposta de compra". Vendedor cria oferta de venda de 3 BTCC ao NAV (com autorização extra de cotas); comprador abre o cálculo e aceita; carteira do comprador fica com 8 cotas |
| Evidências | Página abre com os links dos contratos |
| Exclusão | Os dois convidados da rodada são excluídos em `/entrar` e somem do `/emissor` (rodada completa) |
| Assistente | Carência, jurisdições, pergunta fora do escopo (deve se abster), cartão "Sua carteira", oferta de venda de 1 BTCC proposta e confirmada passo a passo pelo botão "Confirmar", e cancelamento dela |
| Mobile | 9 páginas e o roteiro em 390 px sem rolagem horizontal |

Efeitos na demo: cada rodada completa cria 2 convidados e os exclui no fim, deixa 11 cotas de BTCC subscritas (10 paradas nas carteiras excluídas e 1 do Rafael; o BTCC tem 1.000), move 1 cota de CBC de Helena para Rafael e gasta cerca de 0,001 ETH do gas tank. Fora o roteiro guiado, as personas A–E não são tocadas.

Para a validação do dia a dia use `npm run smoke -- --so-roteiro --sem-ia`, que não cria convidados. Rode a completa quando mudar cadastro, mercado, exclusão ou assistente.

Se falhar, abra a screenshot da linha com ❌. Causas comuns que não são bug:
- `503 Carteira de gás sem saldo`: recarregar o gas tank (ver `Docs/deploy.md`).
- `FeedNotFresh` / NAV indisponível: esperar o próximo heartbeat do Chainlink e rodar de novo.
- Assistente desligado: `AGENT_ENABLED=0` no Render (os itens do assistente falham com "assistente desligado").

---

## 2. Checklist manual

Marque OK / FALHA. Use uma **aba anônima**.

### Leitura humana (para o vídeo)
- [ ] `/` e `/entrar`: o texto explica o produto em uma leitura? Em `/entrar`, "Escolher X" abre diretamente a carteira; o seletor de usuário no cabeçalho permite trocar de pessoa.
- [ ] Abra 2 ou 3 links de transação do relatório no Basescan: o evento aparece (`Approved`, `Subscribed`, `TransferBlocked`, `Settled`).
- [ ] Respostas do assistente no relatório: estão corretas, em português e com fonte quando cabe? A abstenção fora do escopo é educada?
- [ ] No celular de verdade (não só emulado): `/entrar`, `/carteira`, `/mercado` e o assistente abrem e funcionam.

### Emissor (`/emissor`, aberto na demo)
- [ ] A lista mostra os convidados cadastrados; os `Smoke …` excluídos pelo teste não aparecem.
- [ ] Excluir um convidado criado por você: pede confirmação, mostra o link da transação (evento `Removed`) e ele some da lista. Com o convidado congelado, o botão "Excluir" fica desabilitado.
- [ ] Congelar e descongelar um convidado: cada ação gera uma linha com link (eventos `Frozen`/`Unfrozen`).
- [ ] BTCC mostra PL, caixa e pesos 60/25/15.

### Burlar (`/burlar`)
- [ ] Cada ataque mostra a resposta do contrato. A chamada direta recusada na simulação não gera transação nem link no explorador; os passos enviados à rede exibem seus links.
- [ ] Fluxo de revogação entre oferta e aceite: as etapas aparecem em linhas separadas e o aceite termina em `SettlementRefused`, com a oferta ainda aberta e os saldos sem mudança.
- [ ] No fim do fluxo, a aprovação do comprador volta e a oferta de Helena é cancelada sozinhas (linhas "Emissor restaura a aprovação" e "Helena cancela a oferta"). A restauração é automática, com novas tentativas; se ainda assim falhar, a mensagem manda usar "Aprovar de novo" no console do Emissor.

### Oráculo (só observar)
- [ ] Subscrição exige NAV do Chainlink fresco; o mercado aceita o fallback assinado se ele estiver fresco. A tela mostra a fonte ("NAV Chainlink" ou "fallback assinado").

---

## Como o roteiro guiado se mantém de pé
O Seed passou da carência há dias e os saldos mudam com o uso, então cada passo cria a própria situação: a carência aparece logo depois de uma subscrição (a carência acompanha o lote: transferências preservam a data de aquisição); a quantidade do passo de concentração é calculada na hora (limite − saldo da Inês + 1). Se passarem mais de 3 minutos entre os passos 2 e 3, repita o passo 2. Recarregar a página no meio do roteiro mantém o preenchimento. O teste exige exatamente 1 regra bloqueando em cada cena: se aparecerem 2, o estado da demo está sujo (por exemplo, Inês revogada) e o relatório aponta. O painel fica no topo à direita (faixa no topo em telas menores que 1280 px); o botão "−" o minimiza. Cada rodada completa gasta cotas de Helena (passos 1 e 6) e tUSD de Rafael.

## Restaurar a demo (sem botão na tela)

Só quando as regras ou as personas A–E ficarem alteradas: envia dezenas de transações e não desfaz subscrições.

```bash
curl -X POST https://cotafund.onrender.com/api/reset -H "Origin: https://cotafund.onrender.com" -H "Sec-Fetch-Site: same-origin"
# no Windows, acrescentar --ssl-no-revoke; com OPERATOR_STRICT=1, o header x-operator-token
```

## Notas da testnet
- Rede de ~2 s por bloco: cada transação leva alguns segundos.
- Carência de 180 s: logo após subscrever ou receber cotas aparece o bloqueio por carência até o prazo passar.
- Convidados recebem 0,0005 ETH de gás no cadastro (`GUEST_GAS_WEI`).
- Personas A–E têm chave pública de demonstração: qualquer pessoa pode movimentá-las (risco aceito). Por isso o teste automático usa convidados novos.
- Para testar localmente com Anvil, veja a seção de desenvolvimento do `README.md`.

Alterne o seletor do cabeçalho entre tUSD e R$: confira os equivalentes simulados com prefixo `= R$`; passe o mouse ou foque o seletor para conferir o aviso e a fonte AwesomeAPI. Os valores de transação continuam em tUSD. A premissa é 1 tUSD = 1 USD.
