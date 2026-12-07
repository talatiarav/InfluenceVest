import { useEffect, useState } from "react";
import type { BusinessProfile, MatchResult, ChainConfig } from "./types";
import { api, getAccessCode, setAccessCode } from "./api";
import { useWallet } from "./wallet";
import { ProfilePage, BrowsePage } from "./pages";
import { DealPage } from "./DealPage";
import { DealsPage } from "./DealsPage";

type Page = "profile" | "browse" | "deal" | "deals";

function Nav({ page, hasProfile, onNav, walletAddress, onConnect, networkName, wrongNetwork }: {
  page: Page; hasProfile: boolean; onNav: (p: Page) => void;
  walletAddress: string | null; onConnect: () => void; networkName: string; wrongNetwork: boolean;
}) {
  const tabs: { key: Page; label: string; disabled?: boolean }[] = [
    { key: "profile", label: "My brand" },
    { key: "browse", label: "Browse creators", disabled: !hasProfile },
    { key: "deals", label: "My deals" },
  ];
  return (
    <nav style={{ display: "flex", alignItems: "center", padding: "0 40px", height: 60, borderBottom: "1px solid #1A2240", background: "#0A0F1E", position: "sticky", top: 0, zIndex: 10 }}>
      <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 20, color: "#F0F4FF", marginRight: 40 }}>InfluenceVest</div>
      <div style={{ display: "flex", gap: 4, flex: 1 }}>
        {tabs.map((t) => (
          <button key={t.key} disabled={t.disabled} onClick={() => onNav(t.key)}
            style={{ background: page === t.key ? "#1A2240" : "none", border: "none", color: page === t.key ? "#F0F4FF" : "#6B7FA3", fontSize: 14, cursor: t.disabled ? "not-allowed" : "pointer", padding: "6px 14px", borderRadius: 6 }}>
            {t.label}
          </button>
        ))}
      </div>
      <span style={{ fontSize: 11, color: wrongNetwork ? "#facc15" : "#6B7FA3", marginRight: 12 }}>
        {wrongNetwork ? "Wrong network" : networkName}
      </span>
      <button onClick={onConnect}
        style={{ background: walletAddress ? "#1A2240" : "#4F6BFF", border: "1px solid", borderColor: walletAddress ? "#2A3560" : "#4F6BFF", color: "#F0F4FF", borderRadius: 8, padding: "7px 16px", fontSize: 13, cursor: "pointer" }}>
        {walletAddress ? `${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}` : "Connect wallet"}
      </button>
    </nav>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div style={{ maxWidth: 560, color: "#8BA3D4", lineHeight: 1.6 }}>{children}</div>;
}

export default function App() {
  const [page, setPage] = useState<Page>("profile");
  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [matches, setMatches] = useState<MatchResult[] | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<MatchResult | null>(null);
  const [cfg, setCfg] = useState<ChainConfig | null>(null);
  const [cfgError, setCfgError] = useState<string | null>(null);
  const [code, setCode] = useState(getAccessCode());
  const wallet = useWallet(cfg);

  useEffect(() => {
    api.config().then(setCfg).catch((e: Error) => setCfgError(e.message));
  }, []);

  async function handleSaveProfile(p: BusinessProfile): Promise<void> {
    setProfile(p);
    setMatches(null);
    setMatchError(null);
    setPage("browse");
    try { setMatches(await api.match(p)); }
    catch (e) { setMatchError(e instanceof Error ? e.message : "Could not load matches"); }
  }

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Inter:wght@400;500;600&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: #0A0F1E; color: #F0F4FF; font-family: 'Inter', sans-serif; }
        ::-webkit-scrollbar { width: 6px; }
        ::-webkit-scrollbar-track { background: #0A0F1E; }
        ::-webkit-scrollbar-thumb { background: #2A3560; border-radius: 3px; }
        select option { background: #1A2240; }
        button:disabled { opacity: 0.6; }
      `}</style>

      <Nav page={page} hasProfile={profile !== null}
        onNav={(p) => { if (p !== "deal") setSelected(null); setPage(p); }}
        walletAddress={wallet.address} onConnect={wallet.connect}
        networkName={cfg?.chainName ?? "..."} wrongNetwork={wallet.wrongNetwork} />

      {cfg?.accessCodeRequired && !code && (
        <div style={{ background: "#1A2240", padding: "10px 40px", fontSize: 13, color: "#8BA3D4" }}>
          This test instance needs an access code to create deals:{" "}
          <input placeholder="access code" onKeyDown={(e) => {
            if (e.key === "Enter") { const v = (e.target as HTMLInputElement).value.trim(); setAccessCode(v); setCode(v); }
          }} style={{ background: "#0D1B38", border: "1px solid #2A3560", borderRadius: 6, padding: "4px 8px", color: "#F0F4FF" }} />
          {" "}(press Enter)
        </div>
      )}

      <main style={{ padding: "48px 40px", minHeight: "calc(100vh - 60px)" }}>
        {page === "profile" && <ProfilePage profile={profile} onSave={(p) => { void handleSaveProfile(p); }} />}
        {page === "browse" && profile && (
          matchError ? <Notice><span style={{ color: "#f87171" }}>{matchError}</span></Notice>
          : matches === null ? <Notice>Matching creators...</Notice>
          : <BrowsePage matches={matches} onSelect={(m) => { setSelected(m); setPage("deal"); }} />
        )}
        {page === "deal" && selected && (
          cfg ? <DealPage match={selected} wallet={wallet} cfg={cfg} onBack={() => { setSelected(null); setPage("browse"); }} onViewDeals={() => { setSelected(null); setPage("deals"); }} />
              : <Notice>{cfgError ?? "Loading chain configuration..."}</Notice>
        )}
        {page === "deals" && (
          cfg ? <DealsPage wallet={wallet} cfg={cfg} /> : <Notice>{cfgError ?? "Loading chain configuration..."}</Notice>
        )}
      </main>
    </>
  );
}
