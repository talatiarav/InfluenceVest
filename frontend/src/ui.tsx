import React from "react";
import type { ContentCategory, AestheticStyle, AudienceType, ContentTone, TxStep } from "./types";

export const CATEGORIES: ContentCategory[] = [
  "Fashion & Style","Beauty & Skincare","Health & Fitness","Food & Cooking",
  "Travel & Adventure","Home & Interior Design","Technology & Gaming",
  "Parenting & Family","Finance & Business","Art & Creativity",
  "Sustainability & Eco","Entertainment & Pop Culture","Sports & Outdoors",
  "Pets & Animals","Education & Self-Development",
];

export const AESTHETICS: AestheticStyle[] = [
  "Minimalist & Clean","Vibrant & Colourful","Dark & Moody","Natural & Earthy",
  "Luxury & High-End","Casual & Authentic","Professional & Corporate",
  "Artistic & Creative","Playful & Fun","Vintage & Retro",
];

export const AUDIENCES: AudienceType[] = [
  "Gen Z (18-24)","Millennials (25-34)","Parents (30-45)",
  "Professionals (25-45)","Seniors (50+)","Broad / Mixed",
];

export const TONES: ContentTone[] = [
  "Inspirational","Educational","Humorous","Aspirational",
  "Authentic & Raw","Promotional","Community-Focused",
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function formatFollowers(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

export function scoreColor(score: number): string {
  if (score >= 80) return "#4ade80";
  if (score >= 60) return "#facc15";
  return "#f87171";
}

export function engagementBadgeColor(q: string): string {
  if (q === "High") return "#4ade80";
  if (q === "Average") return "#facc15";
  return "#f87171";
}


export function ScoreRing({ score }: { score: number }) {
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dash = (score / 100) * circ;

  return (
    <div style={{ position: "relative", width: 72, height: 72, flexShrink: 0 }}>
      <svg width={72} height={72} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={36} cy={36} r={r} fill="none" stroke="#1A2240" strokeWidth={5} />
        <circle
          cx={36} cy={36} r={r} fill="none"
          stroke={scoreColor(score)} strokeWidth={5}
          strokeDasharray={`${dash} ${circ}`}
          strokeLinecap="round"
          style={{ transition: "stroke-dasharray 0.6s ease" }}
        />
      </svg>
      <div style={{
        position: "absolute", inset: 0, display: "flex",
        flexDirection: "column", alignItems: "center", justifyContent: "center",
      }}>
        <span style={{ fontFamily: "'DM Serif Display', serif", fontSize: 18, color: scoreColor(score), lineHeight: 1 }}>
          {score}
        </span>
        <span style={{ fontSize: 9, color: "#6B7FA3", letterSpacing: "0.05em" }}>fit</span>
      </div>
    </div>
  );
}

export function Tag({ children }: { children: React.ReactNode }) {
  return (
    <span style={{
      padding: "2px 8px", borderRadius: 4, background: "#1A2240",
      border: "1px solid #2A3560", fontSize: 11, color: "#8BA3D4",
    }}>
      {children}
    </span>
  );
}

export function Select<T extends string>({
  label, value, options, onChange,
}: {
  label: string; value: T; options: readonly T[];
  onChange: (v: T) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label style={{ fontSize: 12, color: "#6B7FA3", fontWeight: 500 }}>{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        style={{
          background: "#1A2240", border: "1px solid #2A3560", borderRadius: 8,
          color: "#F0F4FF", padding: "10px 12px", fontSize: 14,
          appearance: "none", cursor: "pointer", outline: "none",
        }}
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
    </div>
  );
}

export function NumberInput({
  label, value, onChange, min, hint,
}: {
  label: string; value: number; onChange: (v: number) => void; min?: number; hint?: string;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label style={{ fontSize: 12, color: "#6B7FA3", fontWeight: 500 }}>{label}</label>
      <input
        type="number" min={min ?? 0} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          background: "#1A2240", border: "1px solid #2A3560", borderRadius: 8,
          color: "#F0F4FF", padding: "10px 12px", fontSize: 14, outline: "none",
        }}
      />
      {hint && <span style={{ fontSize: 11, color: "#4F6BFF" }}>{hint}</span>}
    </div>
  );
}

// ─── Page: Business Profile Setup ────────────────────────────────────────────


export function TxStepper({ step }: { step: TxStep }) {
  const steps: { key: TxStep | "approved"; label: string }[] = [
    { key: "approving", label: "Approve USDC" },
    { key: "approved", label: "Approval confirmed" },
    { key: "funding", label: "Fund contract" },
    { key: "funded", label: "Deal live" },
  ];

  const stepIndex = { idle: -1, approving: 0, approved: 1, funding: 2, funded: 3, error: -1 };
  const current = stepIndex[step];

  return (
    <div style={{ display: "flex", gap: 0, alignItems: "center" }}>
      {steps.map((s, i) => (
        <React.Fragment key={s.key}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            <div style={{
              width: 28, height: 28, borderRadius: "50%",
              border: `2px solid ${i <= current ? "#4F6BFF" : "#2A3560"}`,
              background: i < current ? "#4F6BFF" : i === current ? "#4F6BFF22" : "transparent",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 12, color: i <= current ? "#F0F4FF" : "#6B7FA3",
              transition: "all 0.3s",
            }}>
              {i < current ? "✓" : i + 1}
            </div>
            <span style={{
              fontSize: 10, color: i <= current ? "#F0F4FF" : "#6B7FA3",
              maxWidth: 70, textAlign: "center", lineHeight: 1.3,
            }}>
              {s.label}
            </span>
          </div>
          {i < steps.length - 1 && (
            <div style={{
              flex: 1, height: 2, background: i < current ? "#4F6BFF" : "#2A3560",
              margin: "0 8px", marginBottom: 20, transition: "background 0.3s",
            }} />
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

// ─── Page: Deal Initiation ────────────────────────────────────────────────────
