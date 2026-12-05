export const OPERATOR_TOKEN_KEY = "d9-operator-token";

export function readOperatorToken(): string {
  try { return typeof sessionStorage === "undefined" ? "" : sessionStorage.getItem(OPERATOR_TOKEN_KEY) ?? ""; } catch { return ""; }
}

/** fetch que anexa a chave de operador (sessionStorage) em x-operator-token. */
export function operatorFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = readOperatorToken();
  if (token) headers.set("x-operator-token", token);
  return fetch(url, { ...init, headers });
}
