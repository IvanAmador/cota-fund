// Ambiente por lista de permissões para build, start e screenshots.
// Nunca repassa o ambiente do processo pai (pode conter segredos) e nunca lê .env*.
const KEEP = ["PATH", "Path", "PATHEXT", "SystemRoot", "SYSTEMROOT", "COMSPEC", "ComSpec", "TEMP", "TMP", "USERPROFILE", "HOME", "APPDATA", "LOCALAPPDATA", "ProgramFiles", "ProgramData", "OS", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE"];

export const publicEnv = {
  NEXT_PUBLIC_CHAIN_ID: "84532",
  NEXT_PUBLIC_DEPLOY_BLOCK: "66617218",
  NEXT_PUBLIC_RPC_URLS: "https://base-sepolia-rpc.publicnode.com,https://base-sepolia.gateway.tenderly.co,https://sepolia.base.org",
  NEXT_PUBLIC_EXPLORER_URL: "https://sepolia.basescan.org",
  NEXT_PUBLIC_REQUIRE_OPERATOR_TOKEN: "0",
  NEXT_TELEMETRY_DISABLED: "1",
};

export function cleanEnv(extra = {}) {
  const env = {};
  for (const key of KEEP) if (process.env[key] !== undefined) env[key] = process.env[key];
  return { ...env, ...publicEnv, ...extra };
}
