# Regras de transferência D-9

## Remetente aprovado
Ordem 1: SENDER_NOT_APPROVED (1). O remetente não está aprovado para este fundo; peça ao emissor a aprovação ou use outra conta. O dado identifica o endereço.

## Destinatário aprovado
Ordem 2: RECIPIENT_NOT_APPROVED (2). O destinatário não está aprovado ou foi revogado; escolha um destinatário aprovado ou peça aprovação. O dado identifica o endereço.

## Jurisdição permitida
Ordem 3: JURISDICTION_NOT_ALLOWED (3). A jurisdição não é permitida; envie para um destinatário em jurisdição permitida (BR ou PT). O dado é o código da jurisdição.

## Carência cumprida
Ordem 4: GRACE_PERIOD (4). As cotas precisam estar liberadas; aguarde ou transfira só as liberadas. O dado é o tempo em segundos até o próximo lote; zero indica que não há lote a liberar. Lotes FIFO preservam a data de aquisição; no máximo oito lotes por carteira, com fusão pela data mais recente. Padrão do design: 30 dias, três minutos na demo.

## Limite de concentração
Ordem 5: CONCENTRATION_LIMIT (5). O destinatário ultrapassaria o limite; reduza a quantidade ao máximo recebível, dado em cotas. O percentual é configurável; a interface o descreve como percentual das cotas autorizadas. O design prevê saldo projetado e igualdade permitida.

## Conta congelada
FROZEN (6). A conta está congelada pelo emissor; peça o descongelamento. O dado identifica o endereço.

## Fundo pausado
PAUSED (7). O fundo está pausado e nenhuma transferência é aceita; aguarde o emissor retomar o fundo.

Cotas têm zero decimais; tUSD tem seis decimais. A prévia pode listar múltiplas falhas; a transferência reverte na primeira falha.

## Banda de preço
O preço por cota deve ficar na banda de ±`bandBps` sobre o NAV, tanto na criação quanto na liquidação. Fora dela, ocorre `PRICE_OUT_OF_BAND` (8); o NAV também precisa estar atualizado, ou ocorre `ORACLE_STALE` (9). Os limites são calculados com divisão inteira e são inclusivos.

## Spread do comprador
O comprador paga o valor bruto da oferta mais o spread, calculado sobre o bruto com `spreadBps` e arredondado para cima.

## Penalidade de cotas recentes
O vendedor sofre uma penalidade sobre as cotas mais recentes que `penaltyAgeSecs`, calculada com `penaltyBps` e arredondada para cima. Ela é descontada do valor bruto recebido pelo vendedor, cujo recebimento mínimo é zero.

## Liquidação sem custódia
O mercado não mantém as cotas ou o pagamento em custódia ao criar a ordem. Na liquidação, verifica a autorização de cotas do vendedor e a autorização de USD do comprador e transfere os ativos com `transferFrom`.

## Recusa mantém ordem aberta
Uma recusa de liquidação emite `SettlementRefused` e não altera o estado armazenado da ordem. Uma ordem aberta recusada continua aberta, embora possa expirar com o tempo.

## Criador não aceita oferta própria
O criador não pode aceitar a própria oferta: a chamada reverte com `MakerCannotAccept`.

## Autorização soma ofertas abertas
O planejamento considera a nova obrigação e as ofertas abertas ainda válidas: vendas do mesmo fundo somam cotas; compras somam tUSD entre fundos, incluindo o spread. Se a autorização existente cobrir o total, não é necessária outra aprovação.

## Aprovação de valor exato
Quando necessária, a aprovação é do valor total calculado para as obrigações, nunca ilimitada. O usuário confirma cada passo separadamente; o assistente não assina nem envia transações.

## NAV velho bloqueia ações
NAV desatualizado bloqueia vender, comprar e aceitar; cancelar não depende do NAV. Cada passo é revalidado antes do envio, sem enviar transação, e o preço fixado na proposta deve continuar dentro da banda.

## Validade da oferta
As opções de validade são 1 hora, 24 horas e 7 dias; o padrão é 24 horas. O vencimento é calculado no envio da criação. A oferta expira quando o horário do bloco ultrapassa seu vencimento.
