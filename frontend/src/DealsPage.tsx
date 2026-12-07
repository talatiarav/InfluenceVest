import { useCallback, useEffect, useState } from "react";
import type { ChainConfig, Deal } from "./types";
import { api } from "./api";
import { fundDeal, acceptDeal, repayDeal, withdrawDeal, reclaimDeal, friendlyError } from "./chainTx";
import type { Wallet } from "./wallet";

const STATUS_COLOR: Record<string, string> = {
  deployed: "#facc15", funded: "#60a5fa", active: "#4ade80", complete: "#a78bfa", refunded: "#94a3b8",
};
const btn: React.CSSProperties = {
  background: "#4F6BFF", color: "#F0F4FF", border: "none", borderRadius: 8,
  padding: "9px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer",
};

const short = (a: string): string => `${a.slice(0, 6)}...${a.slice(-4)}`;
const same = (a: string, b: string | null): boolean => !!b && a.toLowerCase() === b.toLowerCase();

function DealCard({ deal, me, cfg, wallet, onChanged }: {
  deal: Deal; me: string; cfg: ChainConfig; wallet: Wallet; onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [repayAmt, setRepayAmt] = useState(deal.returnAmountUSDC - deal.repaidUSDC);
  const isInvestor = same(deal.investorAddress, me);
  const isInvestee = same(deal.investeeAddress, me);
  const acceptancePassed = new Date(deal.acceptanceDeadline).getTime() < Date.now();
  const owed = deal.returnAmountUSDC - deal.repaidUSDC;

  async function run(fn: () => Promise<unknown>): Promise<void> {
    setBusy(true); setErr(null);
    try { await fn(); onChanged(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  const actions: React.ReactNode[] = [];
  if (isInvestor && deal.platformStatus === "deployed") {
    actions.push(<button key="f" style={btn} disabled={busy} onClick={() => run(async () => fundDeal(await wallet.getSigner(), cfg, deal, () => undefined))}>Fund ${deal.principalUSDC.toLocaleString()}</button>);
  }
  if (isInvestor && deal.platformStatus === "funded" && acceptancePassed) {
    actions.push(<button key="r" style={btn} disabled={busy} onClick={() => run(async () => reclaimDeal(await wallet.getSigner(), cfg, deal))}>Reclaim funds</button>);
  }
  if (isInvestee && deal.platformStatus === "funded" && !acceptancePassed) {
    actions.push(<button key="a" style={btn} disabled={busy} onClick={() => run(async () => acceptDeal(await wallet.getSigner(), cfg, deal))}>Accept and receive ${deal.principalUSDC.toLocaleString()}</button>);
  }
  if (isInvestee && deal.platformStatus === "active") {
    actions.push(
      <span key="p" style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
        <input type="number" min={0.01} max={owed} step="any" value={repayAmt}
          onChange={(e) => setRepayAmt(Math.min(owed, Math.max(0, Number(e.target.value))))}
          style={{ width: 110, background: "#0D1B38", border: "1px solid #2A3560", borderRadius: 8, padding: "8px 10px", color: "#F0F4FF", fontSize: 13 }} />
        <button style={btn} disabled={busy || repayAmt <= 0} onClick={() => run(async () => repayDeal(await wallet.getSigner(), cfg, deal, repayAmt))}>Repay</button>
      </span>
    );
  }
  if (isInvestor && deal.platformStatus === "complete") {
    actions.push(<button key="w" style={btn} disabled={busy} onClick={() => run(async () => withdrawDeal(await wallet.getSigner(), cfg, deal))}>Withdraw ${deal.returnAmountUSDC.toLocaleString()}</button>);
  }

  const progress = deal.returnAmountUSDC > 0 ? Math.round((deal.repaidUSDC / deal.returnAmountUSDC) * 100) : 0;

  return (
    <div style={{ background: "#1A2240", border: "1px solid #2A3560", borderRadius: 12, padding: 20, marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div style={{ color: "#F0F4FF", fontWeight: 600 }}>@{deal.influencerUsername}
          <span style={{ color: "#6B7FA3", fontWeight: 400, fontSize: 12 }}> · you are the {isInvestor ? "investor" : "creator"}</span>
        </div>
        <span style={{ fontSize: 11, padding: "3px 10px", borderRadius: 99, border: `1px solid ${STATUS_COLOR[deal.platformStatus]}`, color: STATUS_COLOR[deal.platformStatus] }}>
          {deal.platformStatus.toUpperCase()}
        </span>
      </div>
      <div style={{ fontSize: 13, color: "#8BA3D4", lineHeight: 1.7 }}>
        ${deal.principalUSDC.toLocaleString()} invested, ${deal.returnAmountUSDC.toLocaleString()} owed over {deal.lockDays} days.
        {deal.platformStatus === "funded" && <> Accept by {new Date(deal.acceptanceDeadline).toLocaleDateString()}.</>}
        {deal.overdueNotifiedAt && <span style={{ color: "#f87171" }}> Overdue.</span>}
      </div>
      {(deal.platformStatus === "active" || deal.platformStatus === "complete") && (
        <div style={{ margin: "10px 0" }}>
          <div style={{ height: 6, background: "#0D1B38", borderRadius: 3 }}>
            <div style={{ width: `${progress}%`, height: 6, background: "#4ade80", borderRadius: 3 }} />
          </div>
          <div style={{ fontSize: 11, color: "#6B7FA3", marginTop: 4 }}>${deal.repaidUSDC.toLocaleString()} of ${deal.returnAmountUSDC.toLocaleString()} repaid ({progress}%)</div>
        </div>
      )}
      <div style={{ fontSize: 11, color: "#6B7FA3", margin: "8px 0", wordBreak: "break-all" }}>
        Contract {short(deal.contractAddress)}
        {cfg.explorerBaseUrl && <> · <a style={{ color: "#4F6BFF" }} href={`${cfg.explorerBaseUrl}/address/${deal.contractAddress}`} target="_blank" rel="noopener noreferrer">explorer</a></>}
      </div>
      {actions.length > 0 && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>{actions}</div>}
      {err && <div style={{ marginTop: 10, fontSize: 12, color: "#f87171" }}>{err}</div>}
    </div>
  );
}

export function DealsPage({ wallet, cfg }: { wallet: Wallet; cfg: ChainConfig }) {
  const [deals, setDeals] = useState<Deal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!wallet.address) return;
    try { setDeals(await api.listDeals(wallet.address)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load deals"); }
  }, [wallet.address]);

  useEffect(() => {
    void load();
    const t = setInterval(() => { void load(); }, 10_000);
    return () => clearInterval(t);
  }, [load]);

  if (!wallet.address) {
    return (
      <div style={{ maxWidth: 560 }}>
        <h1 style={{ fontFamily: "'DM Serif Display', serif", fontSize: 36, color: "#F0F4FF" }}>My deals</h1>
        <p style={{ color: "#6B7FA3", margin: "12px 0 24px" }}>Connect your wallet to see deals where you are the investor or the creator.</p>
        <button style={btn} onClick={wallet.connect}>Connect wallet</button>
        {wallet.error && <div style={{ fontSize: 12, color: "#f87171", marginTop: 12 }}>{wallet.error}</div>}
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 style={{ fontFamily: "'DM Serif Display', serif", fontSize: 36, color: "#F0F4FF", marginBottom: 12 }}>My deals</h1>
      {cfg.devFaucet && (
        <div style={{ background: "#0D1B38", border: "1px solid #2A3560", borderRadius: 12, padding: 16, marginBottom: 24, fontSize: 13, color: "#8BA3D4" }}>
          Test network: get free test USDC (and gas) for this wallet.{" "}
          <button style={{ ...btn, marginLeft: 8 }} onClick={async () => {
            setFaucetMsg("Sending...");
            try { await api.faucet(wallet.address as string); setFaucetMsg("Sent 10,000 test USDC."); }
            catch (e) { setFaucetMsg(e instanceof Error ? e.message : "Faucet failed"); }
          }}>Get test funds</button>
          {faucetMsg && <span style={{ marginLeft: 12 }}>{faucetMsg}</span>}
        </div>
      )}
      {error && <div style={{ color: "#f87171", fontSize: 13, marginBottom: 12 }}>{error}</div>}
      {deals === null ? <p style={{ color: "#6B7FA3" }}>Loading...</p>
        : deals.length === 0 ? <p style={{ color: "#6B7FA3" }}>No deals yet. Find a creator and start one.</p>
        : deals.map((d) => <DealCard key={d.id} deal={d} me={wallet.address as string} cfg={cfg} wallet={wallet} onChanged={load} />)}
    </div>
  );
}
