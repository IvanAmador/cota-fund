# Contratos da demo D-9

## Contrato Registro de identidades
Contrato IdentityRegistry em 0x7AC314F7E02F022f9df567b3120FadeCD669a70E (Base Sepolia). Guarda quais carteiras estão aprovadas e a jurisdição de cada uma. É compartilhado por todos os fundos. O emissor pode aprovar, revogar (mantém o cadastro), congelar e excluir (`remove`, que recusa quem está congelado). Aprovar uma carteira não é KYC.

## Contrato Mercado secundário
Contrato SecondaryMarket em 0x88357cd372C7E3FB6996B1a9F83C5cb3577B35A4 (Base Sepolia). Um único mercado atende todos os fundos: ofertas de compra e venda de cotas, pagas em tUSD, sem custódia. No aceite confere de novo as regras, o preço dentro da banda sobre o NAV e o NAV atualizado, e troca cotas e pagamento na mesma transação. O dono pode pausar um fundo e alterar as taxas.

## Contrato Factory
Contrato FundFactory em 0x642A3cb542b38039Be5c5C1950fb530AE66A3979 (Base Sepolia). Cria um fundo completo em uma transação: token de cotas, compliance e módulos, cálculo do NAV, oráculo de reserva, roteador, atestação e subscrição. Entrega a propriedade a quem criou e registra o fundo no mercado. Só o dono da factory edita a lista de feeds de preço permitidos.

## Contrato tUSD
Contrato MockUSD em 0x5D8d69Bc6D9289E7b17ebDE0C983f53A86d0c3FE (Base Sepolia). Moeda de teste sem valor, com seis decimais, usada para subscrever e negociar cotas. Use “Depositar tUSD” para receber até 10.000 tUSD por hora por carteira e “Queimar tUSD” para queimar o próprio saldo. Não passa pelas regras de compliance: a restrição está nas cotas.

## Contrato Fundo CBC
Contrato FundToken do fundo CBC (Cripto Blue-chip) em 0xE0BB82C9e263c6e7eFf9e79b4DD805b774645E92 (Base Sepolia). É o token das cotas, sem casas decimais; cada transferência é conferida pelo compliance. Cesta de referência: ETH 50%, BTC 30% e LINK 20%, com preços Chainlink. A exposição é simulada e não há resgate. O dono do fundo pode pausar, alterar regras e usar `forcedTransfer`.

## Contrato Fundo ETHS
Contrato FundToken do fundo ETHS (ETH Staking) em 0x6EB5E91669b4984436092572f8e3Aba55dFF62f5 (Base Sepolia). É o token das cotas, sem casas decimais; cada transferência é conferida pelo compliance. Cesta de referência: ETH 40%, wstETH 30% e cbETH 30%, com preços Chainlink. A exposição é simulada, sem staking real, e não há resgate. O dono do fundo pode pausar, alterar regras e usar `forcedTransfer`.

## Contrato Fundo BTCC
Contrato FundToken do fundo BTCC (Bitcoin Core) em 0xC6F0Fa9347926AAf02ce679A6aEeCB5b08094783 (Base Sepolia). É o token das cotas, sem casas decimais; cada transferência é conferida pelo compliance. Cesta de referência: BTC 60%, ETH 25% e LINK 15%, com preços Chainlink. A exposição é simulada e não há resgate. O dono do fundo pode pausar, alterar regras e usar `forcedTransfer`.
