/**
 * Pede ao faucet um de cada vez. No limite de ritmo espera e tenta de novo; desiste depois de
 * `maxRefusals` recusas seguidas ou em qualquer outro erro. Devolve quantos pedidos foram aceitos.
 */
export async function claimPaced({ count, claim, sleep, log, pauseMs = 3_000, retryMs = 60_000, maxRefusals = 10 }) {
  let claimed = 0;
  let refusals = 0;
  while (claimed < count) {
    try {
      await claim();
    } catch (error) {
      const message = error?.message ?? "sem detalhe";
      if (!/rate limit/i.test(message)) {
        log(`o faucet recusou: ${message}`);
        break;
      }
      refusals += 1;
      if (refusals >= maxRefusals) {
        log(`o faucet continua limitando depois de ${refusals} tentativas; tente mais tarde.`);
        break;
      }
      log(`limite de ritmo; nova tentativa em ${Math.round(retryMs / 1000)} s (${claimed}/${count} aceitos)`);
      await sleep(retryMs);
      continue;
    }
    claimed += 1;
    refusals = 0;
    log(`${claimed}/${count} pedidos aceitos`);
    if (claimed < count) await sleep(pauseMs);
  }
  return claimed;
}
