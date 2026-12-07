import type { BusinessProfile, MatchResult, Deal, ChainConfig } from "./types";

const PIPELINE = "/api/pipeline";
const DEALS = "/api/deals";

const CODE_KEY = "iv_access_code";
export function getAccessCode(): string {
  try { return localStorage.getItem(CODE_KEY) ?? ""; } catch { return ""; }
}
export function setAccessCode(v: string): void {
  try { localStorage.setItem(CODE_KEY, v); } catch { /* storage unavailable */ }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", "x-access-code": getAccessCode(), ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (!res.ok) {
    const msg = (body as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return body as T;
}

export const api = {
  match: (business: BusinessProfile) =>
    request<MatchResult[]>(`${PIPELINE}/match`, { method: "POST", body: JSON.stringify({ business }) }),
  config: () => request<ChainConfig>(`${DEALS}/config`),
  health: () => request<{ status: string }>(`${DEALS}/health`),
  createDeal: (payload: Record<string, unknown>) =>
    request<Deal>(`${DEALS}/deals`, { method: "POST", body: JSON.stringify(payload) }),
  listDeals: (address: string) => request<Deal[]>(`${DEALS}/deals?address=${encodeURIComponent(address)}`),
  syncDeal: (id: string) => request<Deal>(`${DEALS}/deals/${encodeURIComponent(id)}/sync`, { method: "POST" }),
  faucet: (address: string) =>
    request<{ ok: boolean }>(`${DEALS}/dev/faucet`, { method: "POST", body: JSON.stringify({ address }) }),
};
