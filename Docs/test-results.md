# Resultados dos testes

Gerado com `cd contracts && forge test` e `forge test --profile fork` (Foundry 1.10.1, solc 0.8.28, OpenZeppelin 5.1.0).

## Execução de 04/12/2026

- **Web (`npm test`): 738 testes passam**, em 111 arquivos; `npm run typecheck` sem erros.
- **Avaliação do assistente contra a demo publicada: 51 de 51 casos** (execução final, 05/12); detalhes em [agent-eval.md](agent-eval.md).
- Os contratos não foram executados nesta data; o resultado deles é o de 03/12.

## Execução de 03/12/2026 (depois das correções de interface; contratos inalterados)

- **Perfil padrao: 263 testes passam, 0 falham**, em 20 suites (`forge test`).
- **Web (`npm test`): 630 testes passam**, em 95 arquivos; `npm run typecheck` sem erros.
- **Smoke na demo publicada (`npm run smoke`): 48 itens ok, 0 falhas**, com o assistente.
- O perfil fork não foi executado nesta data; o resultado dele é o de 02/12.

## Execução de 02/12/2026 (exclusão de identidade, antes do redeploy)

- **Perfil padrao: 263 testes passam, 0 falham**, em 20 suites (`forge test`). Inclui `remove` no `IdentityRegistry` e as recusas de subscrição e de aceite para identidade excluída.
- **Web (`npm test`): 544 testes passam**, em 86 arquivos; `npm run typecheck` sem erros.
- **Perfil fork: 5 testes passam, 0 falham**, em 1 suite (`forge test --profile fork`, feeds Chainlink reais da Base Sepolia).

## Resumo (29/11/2026, NAV Chainlink e mercado unico multi-fundo)

As seções a partir daqui registram o código daquela data; `BasketNav` foi depois substituído por `FundNav`.

- **Perfil padrao: 206 testes passam, 0 falham**, em 17 suites (`forge test`).
- **Perfil fork: 5 testes passam, 0 falham**, em 1 suite (`forge test --profile fork`, contra `https://sepolia.base.org`, feeds Chainlink reais).
- Unitarios por contrato: IdentityRegistry (6), ModularCompliance (13), LockupModule (14), MaxBalanceModule (8), FundToken (16), MockUSD (4), Attestation (5), NavOracle (15), BasketNav (20), NavRouter (12), Subscription (16), FundFactory (14), MarketOrders (12), MarketSettlement (21), MarketMultiFund (13), Deploy/Seed (15).
- Invariantes (fuzz com sequencias de acoes, 256 execucoes x 12.800 chamadas, 0 reverts no handler): 12 invariantes (contadas pelo forge como 1 teste) + 1 teste de sanidade do handler = 2 testes em `Invariants.t.sol`.
- Soma conferida: 6+13+14+8+16+4+5+15+20+12+16+14+12+21+13+15+2 = 206.

## Testes de fork (`test/fork/BasketNavFork.t.sol`, perfil `fork`)

| Teste | O que verifica |
|---|---|
| `test_FeedsHave8Decimals` | os feeds usados tem 8 casas |
| `test_ProxiesPointToReferenceAggregators` | os proxies publicos apontam para agregadores de referencia |
| `test_RealBasketNav` | `BasketNav` da cesta ETH/BTC/LINK le os feeds reais e devolve NAV fresco |
| `test_RealBasketNavEthLsts` | idem para a cesta ETH/wstETH/cbETH |
| `test_AggregatorDeniesContractReadsAndNavNeverReverts` | o agregador subjacente nega leitura por contrato ("No access"); o `BasketNav` nao reverte e devolve `fresh = false` |

## Invariantes

O handler opera **dois fundos** (cada um com compliance, jurisdicao, lockup, teto de concentracao e `MockNav` proprios; mesmo `IdentityRegistry` e mesmo tUSD) num unico `SecondaryMarket`, com estado fantasma por fundo e por ordem (`orderFund[id]`). O fundo 1 e emitido 700 s depois do fundo 0, entao o mesmo vendedor tem lotes de idades diferentes em cada fundo; os NAVs partem de bases diferentes (20 e 24 USD), ficam velhos em cadencias diferentes e podem vir de fontes diferentes.

| Invariante | O que garante |
|---|---|
| `invariant_SumBalancesEqualsSupply` | soma dos saldos == total emitido, em cada fundo |
| `invariant_NoBalanceOverConcentration` | nenhuma carteira acima de 10% do total emitido, em cada fundo |
| `invariant_OfferSettlesAtMostOnce` | uma oferta liquida no maximo uma vez |
| `invariant_ValueConservedInSettlement` | comprador paga exatamente a cotacao; vendedor e tesouraria recebem exatamente o cotado |
| `invariant_NoPathBypassesPolicy` | nenhum transfer, transferFrom, tryTransfer ou aceite sucede quando a previa on-chain do fundo recusava |
| `invariant_EveryRecipientWasEligible` | todo destinatario de operacao bem-sucedida era elegivel |
| `invariant_OrdersSettleOnlyInOwnFund` | a ordem guarda o fundo em que foi criada; a liquidacao move exatamente `qty` desse fundo e o `Settled` traz esse fundo |
| `invariant_FundSuppliesIsolated` | soma dos saldos == supply de cada fundo; liquidar em um fundo nunca altera supply nem saldos do outro |
| `invariant_NavUsedIsOrdersFundNav` | toda liquidacao ocorreu com o NAV do fundo da ordem fresco e o preco na faixa dele; fonte e `navTs` do `Settled` sao os desse NAV |
| `invariant_LockupUsedIsOrdersFundLockup` | a penalidade cotada e a recalculada de forma independente com o lockup do fundo da ordem |
| `invariant_PausedFundNeverSettles` | fundo pausado no mercado nunca liquida |
| `invariant_UnregisteredFundNeverCreatesOrder` | criar ordem em fundo nao registrado sempre reverte, e com `FundNotRegistered` |

Acoes sorteadas pelo handler: aprovar/revogar, emitir, transfer, transferFrom, tryTransfer (cada uma em um dos dois fundos), criar oferta/proposta em um fundo, aceitar, aceitar a mesma oferta duas vezes, cancelar, avancar o tempo, mudar o NAV de um fundo, mudar a fonte do NAV de um fundo, pausar/despausar um fundo no mercado, tentar criar ordem em fundo nao registrado, congelar carteira.

Fora do handler por desenho: `forcedTransfer` e `pause` do token (poderes administrativos do emissor, documentados como excecao controlada).

Cobertura: o teste de sanidade `test_HandlerActuallyExercisesSettlements` liquida uma ordem em cada fundo pelo handler (vendedor com lotes velhos no fundo 0 e jovens no fundo 1) e confere os contadores por fundo; `afterInvariant` registra criacoes e aceites por fundo.

## Teste de mutacao (invariantes nao sao vacuas)

Cada mutacao foi aplicada temporariamente em `src/` e revertida; a invariante abaixo falhou como esperado.

| Mutacao | Invariante que falhou |
|---|---|
| Hook do token ignora o compliance | `EveryRecipientWasEligible`, `NoBalanceOverConcentration` (101 > 100), `NoPathBypassesPolicy` |
| Tesouraria recebe 1 unidade a menos | `ValueConservedInSettlement` |
| Mercado nao marca a oferta como liquidada | `OfferSettlesAtMostOnce` (2 > 1) |
| `_accept` le o NAV do registro de outro fundo | `NavUsedIsOrdersFundNav` (e o teste de sanidade) |
| `quote` usa o lockup de outro fundo | `LockupUsedIsOrdersFundLockup` (e o teste de sanidade) |
| `_create` nao verifica `registered` | `UnregisteredFundNeverCreatesOrder` (e o unitario `test_UnregisteredFundReverts`) |
| `_accept` ignora `paused` do fundo | `PausedFundNeverSettles` |
| Liquidacao move o token de outro fundo | `OrdersSettleOnlyInOwnFund` (3 != 0), `FundSuppliesIsolated` (2 != 0) |

As tres primeiras foram reaplicadas sobre o mercado multi-fundo. Nas mutacoes "de outro fundo", o mercado mutado usa o primeiro fundo registrado para qualquer ordem (ordens do fundo 1 passam a usar dados do fundo 0).

Observacao sobre `_create` sem `registered`: mesmo mutado, criar ordem em fundo nao registrado ainda reverte (a leitura do NAV no endereco zero falha, sem dados). Por isso a invariante exige o motivo exato `FundNotRegistered(fund)`, e nao apenas a reversao; assim a mutacao e detectada.

Observacao: a primeira versao da invariante de valor era fraca (comparava so os saldos reais) e deixou passar a segunda mutacao; foi reforcada para comparar com o valor cotado antes do aceite. A invariante de liquidacao unica so passou a pegar a terceira mutacao depois de o handler ganhar uma acao que tenta aceitar a mesma oferta duas vezes seguidas.

## Exemplo numerico do edital (teste `test_QuoteMatchesSpecExample`)

NAV US$ 20,00; 20 cotas a US$ 20,40, todas jovens: bruto 408,00; spread 4,08; penalidade 8,16; comprador paga **412,08**; vendedor recebe **399,84**; tesouraria **12,24**.

## Revisao de seguranca (code review, nivel alto) e correcoes

| Achado | Correcao |
|---|---|
| Fusao de lotes podia devolver a carencia a cotas ja liberadas (terceiro podia forcar com "poeira") | Funde apenas lotes no mesmo estado (liberados com liberados, travados com travados); testes `test_MergeNeverRelocksReleasedShares`, `test_DustCannotRelockVictim` |
| Quem passou do teto (apos baixar o limite) nao conseguia criar oferta | Checagem do maker ignora so a regra de concentracao |
| Sem protecao de slippage no aceite (emissor pode mudar taxas) | `acceptWithLimits(id, maxBuyerPays, minSellerReceives)`, recusa com codigo 18 |
| `FROZEN` fora da ordem documentada; destinatario congelado recebia | `FROZEN` por ultimo e vale para remetente e destinatario |
| Preco zero com faixa total; lockup do mercado nao validado | `ZeroPrice` e `LockupMismatch` |
| Mudancas do emissor sem evento | Eventos de jurisdicao, pausa, modulos e token |
| `require` com texto | Erros customizados |
| Modulo de carencia adicionado depois da emissao nao tem lotes | Documentado: adicionar o modulo antes de qualquer emissao (o seed segue a ordem correta) |

## Revisao final do branch NAV multi-fundo (29/11/2026) e correcoes

| Achado | Correcao | Testes |
|---|---|---|
| Signer do fallback e tesouraria vinham de chaves de persona publicas em qualquer rede | `Deploy.resolveRoles()`: fora da chain 31337 le `ORACLE_SIGNER` e `TREASURY` do ambiente; o `Seed` assina com `ORACLE_PRIVATE_KEY` e reverte com `OracleKeyMismatch` se a chave nao for a do `signer()` do oraculo | `test_LocalRolesArePersonaDerived`, `test_NonLocalRolesComeFromEnv`, `test_NonLocalSeedSignsWithEnvKeyMatchingSigner` |
| Nonce enorme (`type(uint64).max`) travava o oraculo para sempre | `NavOracle` recusa salto de nonce acima de 1.000.000 (`NonceJumpTooLarge`) | `test_NonceJumpTooLargeRejected` |
| Fallback do Seed valia so 1 hora, sem renovacao documentada | Validade = `oracle.maxAge()` (1 dia); `Seed.refreshFallbacks()` renova todos os fundos (e os feeds locais na 31337) | `test_FallbackLastsTheOracleMaxAge`, `test_RefreshFallbacksRenewsEveryFund` |
| Cesta "poeira" (valor truncado a 0) era fresca e prendia a faixa do mercado em [0,0] | `BasketNav` devolve `fresh = false` quando `usd6 == 0`; o roteador cai para o fallback | `test_DustBasketIsNotFresh`, `test_DustPrimaryFallsBackToSignedOracle` |
| Enderecos imutaveis sem checagem de zero | `ZeroAddress()` nos construtores de `SecondaryMarket`, `Subscription` e `FundFactory` | `test_ConstructorRejectsZeroAddresses` (um por contrato) |
| `usd6`/`ts` parciais quando nao fresco | NatSpec em `BasketNav` e `NavRouter`: valores so informativos com `fresh == false` | (sem mudanca de comportamento) |

Bytecode apos as correcoes (`forge build --sizes`): `FundFactory` 22.125 B de runtime (initcode 45.437 B), `FundCoreFactory` 22.515 B; todos abaixo de 24.576 B (runtime) e 49.152 B (initcode).

## Limitacoes conhecidas

- Fusao de lotes (limite de 8 por carteira) adota a data mais recente entre lotes do mesmo estado; cotas travadas podem ter a carencia levemente estendida.
- O perfil padrao roda em EVM local; so a suite de fork toca a rede (leitura). O deploy em Base Sepolia ainda nao foi feito neste ponto.

## Ensaio em fork local da Base Sepolia (29/11/2026, FundFactory e dois fundos)

Sem nenhuma transacao na rede real: `anvil --fork-url https://sepolia.base.org` (chain id 84532, bloco ~65363164), `Deploy.s.sol` e depois `Seed.s.sol` com `--broadcast` contra `http://127.0.0.1:8545`, chave de conta padrao do anvil via `DEPLOYER_PRIVATE_KEY`. Feeds: proxies Chainlink reais (ETH, BTC, LINK, wstETH, cbETH).

| Verificacao (`cast call`) | Resultado |
|---|---|
| `factory.fundCount()` | 2 |
| Fundo 0 `CBC`: `router.navWithSource()` | 19.999811 USD, `fresh = true`, fonte 1 (`PRIMARY_CHAINLINK`) |
| Fundo 1 `ETHS`: `router.navWithSource()` | 19.999999 USD, `fresh = true`, fonte 1 (`PRIMARY_CHAINLINK`) |
| Fallback assinado de cada fundo | 20.000000 USD, `fresh = true` |
| `totalSupply()` de cada fundo apos o Seed | 1000 |
| `attestation.valid()` de cada fundo | true |

Gas estimado: Deploy ~38,2 M (dois `createFund` de ~7,5 M cada), Seed ~10,0 M. Bytecode: `FundFactory` 21.913 B de runtime (initcode 45.130 B, inclui a `FundCoreFactory`), `FundCoreFactory` 22.515 B; a versao em contrato unico tinha 42.593 B (acima do limite EIP-170).
