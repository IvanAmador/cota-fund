export function onboardMessage(status: number, body: { error?: string }): string {
  if (status >= 200 && status < 300) return "";
  if (status === 409) return "Este endereço já foi cadastrado.";
  if (status === 503) return "Onboarding indisponível no momento.";
  if (status === 429) return "Limite de tentativas atingido. Tente novamente em alguns instantes.";
  if (status === 400) return body.error || "Os dados informados são inválidos.";
  if (status === 0) return "Não foi possível conectar ao serviço de onboarding. A conta pode já existir; tente novamente mais tarde.";
  if (status === 502) return "O onboarding não foi concluído. A conta pode já existir; tente novamente mais tarde.";
  return body.error || "Não foi possível concluir o onboarding. Tente novamente.";
}
