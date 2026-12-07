import { useState } from "react";
import { ethers } from "ethers";
import type { MatchResult, DealTerms, TxStep, ChainConfig, Deal } from "./types";
import { api } from "./api";
import { fundDeal, friendlyError } from "./chainTx";
import type { Wallet } from "./wallet";
import { formatFollowers, ScoreRing, Tag, NumberInput, TxStepper } from "./ui";

const input: React.CSSProperties = {
  width: "100%", background: "#0D1B38", border: "1px solid #2A3560", borderRadius: 8,
  padding: "10px 12px", color: "#F0F4FF", fontSize: 13, outline: "none",
};
const label: React.CSSProperties = { fontSize: 12, color: "#6B7FA3", marginBottom: 6, display: "block" };

function newDealId(): string {
  return `d_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function DealPage({
  match, wallet, cfg, onBack, onViewDeals,
}: {
  match: MatchResult; wallet: Wallet; cfg: ChainConfig; onBack: () => void; onViewDeals: () => void;
}) {
  const [terms, setTerms] = useState<DealTerms>({ principalUSDC: 500, returnAmountUSDC: 550, lockDays: 30, acceptanceDays: 7 });
  const [investorName, setInvestorName] = useState("");
  const [investorEmail, setInvestorEmail] = useState("");
  const [creatorEmail, setCreatorEmail] = useState("");
  const [creatorWallet, setCreatorWallet] = useState("");
  const [txStep, setTxStep] = useState<TxStep>("idle");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Deal | null>(null);

  const returnRate = terms.principalUSDC > 0
    ? (((terms.returnAmountUSDC - terms.principalUSDC) / terms.principalUSDC) * 100).toFixed(1) : "0";
  const walletOk = ethers.isAddress(creatorWallet)
    && creatorWallet.toLowerCase() !== (wallet.address ?? "").toLowerCase();
  const emailOk = (v: string): boolean => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
  const valid = terms.returnAmountUSDC >= terms.principalUSDC && terms.principalUSDC > 0 && terms.lockDays >= 1
    && walletOk && emailOk(investorEmail) && emailOk(creatorEmail) && investorName.trim().length > 0;
  const busy = txStep !== "idle" && txStep !== "error" && txStep !== "funded";

  async function handleFund(): Promise<void> {
    if (!wallet.address) { await wallet.connect(); return; }
    if (!valid) return;
    setError(null);
    let deal = created;
    try {
      setTxStep("approving");
      if (!deal) {
        deal = await api.createDeal({
          dealId: newDealId(),
          investorAddress: wallet.address,
          investeeAddress: ethers.getAddress(creatorWallet),
          principalUSDC: terms.principalUSDC,
          returnAmountUSDC: terms.returnAmountUSDC,
          lockDays: terms.lockDays,
          acceptanceDays: terms.acceptanceDays,
          investorEmail, influencerEmail: creatorEmail,
          influencerUsername: match.influencer_username,
          investorName: investorName.trim(),
        });
        setCreated(deal);
      }
      const signer = await wallet.getSigner();
      await fundDeal(signer, cfg, deal, (s) => {
        setTxStep(s === "approving" ? "approving" : s === "approved" ? "approved" : s === "sending" ? "funding" : "funded");
      });
      setTxStep("funded");
    } catch (err) {
      setError(friendlyError(err) + (deal ? " The contract exists: retry here, or fund it from the Deals page." : ""));
      setTxStep("error");
    }
  }

  if (txStep === "funded" && created) {
    return (
      <div style={{ maxWidth: 560 }}>
        <div style={{ background: "#0D2A1A", border: "1px solid #4ade80", borderRadius: 16, padding: 32, textAlign: "center" }}>
          <h2 style={{ fontFamily: "'DM Serif Display', serif", color: "#4ade80", margin: "0 0 12px" }}>Deal funded</h2>
          <p style={{ color: "#8BA3D4", lineHeight: 1.6, margin: "0 0 20px" }}>
            ${terms.principalUSDC.toLocaleString()} USDC is in escrow. The creator wallet has {terms.acceptanceDays} days to
            accept. If they don't, you can reclaim the funds from the Deals page.
          </p>
          <div style={{ fontSize: 12, color: "#6B7FA3", wordBreak: "break-all" }}>Contract: {created.contractAddress}</div>
          {cfg.explorerBaseUrl && (
            <a href={`${cfg.explorerBaseUrl}/address/${created.contractAddress}`} target="_blank" rel="noopener noreferrer"
               style={{ fontSize: 12, color: "#4F6BFF" }}>View on explorer →</a>
          )}
        </div>
        <button onClick={onViewDeals} style={{ marginTop: 24, background: "#4F6BFF", border: "none", color: "#F0F4FF", borderRadius: 10, padding: "12px 24px", fontSize: 14, cursor: "pointer" }}>
          Go to my deals
        </button>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 720 }}>
      <button onClick={onBack} style={{ background: "none", border: "none", color: "#6B7FA3", fontSize: 14, cursor: "pointer", padding: 0, marginBottom: 32 }}>
        ← Back to results
      </button>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 32 }}>
        <div>
          <h2 style={{ fontFamily: "'DM Serif Display', serif", fontSize: 28, color: "#F0F4FF", margin: "0 0 8px" }}>{match.record.instagram.name}</h2>
          <div style={{ color: "#6B7FA3", fontSize: 14, marginBottom: 6 }}>@{match.influencer_username}</div>
          {match.is_demo && <div style={{ fontSize: 11, color: "#facc15", marginBottom: 16 }}>Demo creator (sample data)</div>}
          <div style={{ display: "flex", alignItems: "center", gap: 16, margin: "12px 0 24px" }}>
            <ScoreRing score={match.fit_score} />
            <div>
              <div style={{ fontSize: 13, color: "#F0F4FF", fontWeight: 500 }}>Brand fit</div>
              <div style={{ fontSize: 12, color: "#6B7FA3" }}>{match.record.brand.primary_category} · {match.record.brand.aesthetic}</div>
            </div>
          </div>
          <div style={{ background: "#1A2240", border: "1px solid #2A3560", borderRadius: 12, padding: 20, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
            <div><div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 22, color: "#F0F4FF" }}>{formatFollowers(match.followers)}</div><div style={{ fontSize: 11, color: "#6B7FA3" }}>followers</div></div>
            <div><div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 22, color: "#F0F4FF" }}>{match.engagement_rate}%</div><div style={{ fontSize: 11, color: "#6B7FA3" }}>engagement</div></div>
          </div>
          <p style={{ fontSize: 13, color: "#8BA3D4", lineHeight: 1.6, margin: 0 }}>{match.record.instagram.biography}</p>
          <div style={{ marginTop: 16, display: "flex", flexWrap: "wrap", gap: 6 }}>{match.top_signals.map((s) => <Tag key={s}>{s}</Tag>)}</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <h3 style={{ color: "#F0F4FF", margin: 0, fontSize: 16 }}>Investment terms</h3>
          <NumberInput label="You invest (USDC)" value={terms.principalUSDC} min={1} onChange={(v) => setTerms((t) => ({ ...t, principalUSDC: v }))} />
          <NumberInput label="Creator repays (USDC)" value={terms.returnAmountUSDC} min={terms.principalUSDC} hint={`${returnRate}% return on investment`} onChange={(v) => setTerms((t) => ({ ...t, returnAmountUSDC: v }))} />
          <NumberInput label="Repayment period (days)" value={terms.lockDays} min={1} onChange={(v) => setTerms((t) => ({ ...t, lockDays: v }))} />
          <NumberInput label="Acceptance window (days)" value={terms.acceptanceDays} min={1} hint="If the creator does not accept in time, you can reclaim your funds" onChange={(v) => setTerms((t) => ({ ...t, acceptanceDays: v }))} />

          <div>
            <label style={label}>Creator wallet address</label>
            <input style={input} placeholder="0x..." value={creatorWallet} onChange={(e) => setCreatorWallet(e.target.value.trim())} />
            <div style={{ fontSize: 11, color: "#6B7FA3", marginTop: 6 }}>
              Only this wallet can accept and repay. Testing alone? Use a second wallet account of your own.
            </div>
            {creatorWallet && !walletOk && <div style={{ fontSize: 11, color: "#f87171", marginTop: 4 }}>Enter a valid address that is not your own.</div>}
          </div>
          <div><label style={label}>Your name</label><input style={input} value={investorName} onChange={(e) => setInvestorName(e.target.value)} /></div>
          <div><label style={label}>Your email (notifications)</label><input style={input} type="email" value={investorEmail} onChange={(e) => setInvestorEmail(e.target.value)} /></div>
          <div><label style={label}>Creator email (notifications)</label><input style={input} type="email" value={creatorEmail} onChange={(e) => setCreatorEmail(e.target.value)} /></div>

          {!wallet.address ? (
            <button onClick={wallet.connect} disabled={wallet.connecting} style={{ background: "#4F6BFF", color: "#F0F4FF", border: "none", borderRadius: 10, padding: 14, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
              {wallet.connecting ? "Connecting..." : "Connect wallet to fund"}
            </button>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {txStep !== "idle" && txStep !== "error" && <TxStepper step={txStep} />}
              {error && <div style={{ padding: 12, borderRadius: 8, background: "#2A0D0D", border: "1px solid #f87171", fontSize: 12, color: "#f87171" }}>{error}</div>}
              <button onClick={handleFund} disabled={!valid || busy || wallet.wrongNetwork}
                style={{ background: valid ? "#4F6BFF" : "#1A2240", color: valid ? "#F0F4FF" : "#6B7FA3", border: "none", borderRadius: 10, padding: 14, fontSize: 14, fontWeight: 600, cursor: valid && !busy ? "pointer" : "not-allowed" }}>
                {busy ? "Working..." : created ? "Retry funding" : `Deploy contract and fund $${terms.principalUSDC.toLocaleString()} USDC`}
              </button>
              <p style={{ fontSize: 11, color: "#6B7FA3", margin: 0, lineHeight: 1.5 }}>
                This deploys an escrow contract, then asks your wallet for two transactions: approve USDC, then fund.
                On {cfg.chainName}. Funds are only released to the creator when they accept.
              </p>
              {wallet.wrongNetwork && <div style={{ fontSize: 12, color: "#facc15" }}>Switch your wallet to {cfg.chainName}.</div>}
            </div>
          )}
          {wallet.error && <div style={{ fontSize: 12, color: "#f87171" }}>{wallet.error}</div>}
        </div>
      </div>
    </div>
  );
}
