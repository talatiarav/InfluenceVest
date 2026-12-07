// config.ts — all environment-driven settings in one place (read lazily so tests can set env first).

const AMOY_USDC = "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582";

export interface AppConfig {
  chainId: number;
  chainName: string;
  nativeSymbol: string;
  rpcUrl: string;          // what the server talks to
  publicRpcUrl: string;    // what a browser wallet should use (may differ inside Docker)
  explorerBaseUrl: string; // "" when there is no explorer (local chain)
  usdcAddress: string | null;
  devFaucet: boolean;
  accessCode: string | null;
  frontendUrl: string;
  pollIntervalMs: number;
}

export function getConfig(): AppConfig {
  const env = process.env;
  const chainId = parseInt(env.CHAIN_ID ?? "80002", 10);
  const isAmoy = chainId === 80002;
  const isLocal = chainId === 31337;
  const rpcUrl = env.RPC_URL ?? "https://rpc-amoy.polygon.technology";

  return {
    chainId,
    chainName: env.CHAIN_NAME ?? (isLocal ? "InfluenceVest Local" : isAmoy ? "Polygon Amoy" : `Chain ${chainId}`),
    nativeSymbol: env.NATIVE_SYMBOL ?? (isLocal ? "ETH" : "POL"),
    rpcUrl,
    publicRpcUrl: env.PUBLIC_RPC_URL ?? rpcUrl,
    explorerBaseUrl: (env.EXPLORER_URL ?? (isAmoy ? "https://amoy.polygonscan.com" : "")).replace(/\/$/, ""),
    usdcAddress: env.USDC_ADDRESS ?? (isAmoy ? AMOY_USDC : null),
    devFaucet: env.DEV_FAUCET === "true",
    accessCode: env.ACCESS_CODE ? env.ACCESS_CODE : null,
    frontendUrl: (env.FRONTEND_URL ?? "http://localhost:8080").replace(/\/$/, ""),
    pollIntervalMs: parseInt(env.POLL_INTERVAL_MS ?? String(2 * 60 * 1000), 10),
  };
}

export function explorerAddressUrl(address: string): string | null {
  const base = getConfig().explorerBaseUrl;
  return base ? `${base}/address/${address}` : null;
}

export function explorerTxUrl(hash: string): string | null {
  const base = getConfig().explorerBaseUrl;
  return base ? `${base}/tx/${hash}` : null;
}
