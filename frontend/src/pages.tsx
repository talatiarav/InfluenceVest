import { useState } from "react";
import type { BusinessProfile, MatchResult } from "./types";
import {
  CATEGORIES, AESTHETICS, AUDIENCES, TONES,
  formatFollowers, engagementBadgeColor, ScoreRing, Tag, Select,
} from "./ui";

export function ProfilePage({
  profile, onSave,
}: {
  profile: BusinessProfile | null;
  onSave: (p: BusinessProfile) => void;
}) {
  const [form, setForm] = useState<BusinessProfile>(
    profile ?? {
      primary_category: "Health & Fitness",
      aesthetic: "Natural & Earthy",
      likely_audience: "Millennials (25-34)",
      tone: "Inspirational",
      secondary_category: "Sustainability & Eco",
    }
  );

  return (
    <div style={{ maxWidth: 560 }}>
      <div style={{ marginBottom: 40 }}>
        <h1 style={{ fontFamily: "'DM Serif Display', serif", fontSize: 36, color: "#F0F4FF", margin: 0, lineHeight: 1.1 }}>
          Your brand profile
        </h1>
        <p style={{ color: "#6B7FA3", marginTop: 12, lineHeight: 1.6 }}>
          Define your brand identity. We use this to rank creators by how closely
          their content matches what you represent.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 20 }}>
        <Select label="Primary category" value={form.primary_category} options={CATEGORIES}
          onChange={(v) => setForm((f) => ({ ...f, primary_category: v }))} />
        <Select label="Secondary category (optional)" value={form.secondary_category ?? CATEGORIES[0]}
          options={CATEGORIES}
          onChange={(v) => setForm((f) => ({ ...f, secondary_category: v }))} />
        <Select label="Visual aesthetic" value={form.aesthetic} options={AESTHETICS}
          onChange={(v) => setForm((f) => ({ ...f, aesthetic: v }))} />
        <Select label="Target audience" value={form.likely_audience} options={AUDIENCES}
          onChange={(v) => setForm((f) => ({ ...f, likely_audience: v }))} />
        <Select label="Brand tone" value={form.tone} options={TONES}
          onChange={(v) => setForm((f) => ({ ...f, tone: v }))} />
      </div>

      <div style={{
        background: "#1A2240", border: "1px solid #2A3560", borderRadius: 12,
        padding: 20, marginBottom: 32,
      }}>
        <p style={{ fontSize: 13, color: "#6B7FA3", margin: 0 }}>Profile preview</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          <Tag>{form.primary_category}</Tag>
          {form.secondary_category && <Tag>{form.secondary_category}</Tag>}
          <Tag>{form.aesthetic}</Tag>
          <Tag>{form.likely_audience}</Tag>
          <Tag>{form.tone}</Tag>
        </div>
      </div>

      <button
        onClick={() => onSave(form)}
        style={{
          background: "#4F6BFF", color: "#F0F4FF", border: "none",
          borderRadius: 10, padding: "14px 32px", fontSize: 15, fontWeight: 600,
          cursor: "pointer", letterSpacing: "0.01em",
        }}
      >
        Find matching creators
      </button>
    </div>
  );
}

// ─── Creator Card ─────────────────────────────────────────────────────────────

export function CreatorCard({
  match, onSelect,
}: {
  match: MatchResult; onSelect: (m: MatchResult) => void;
}) {
  const { record } = match;

  return (
    <div
      onClick={() => onSelect(match)}
      style={{
        background: "#1A2240", border: "1px solid #2A3560", borderRadius: 14,
        padding: 24, cursor: "pointer", transition: "border-color 0.15s",
        display: "flex", flexDirection: "column", gap: 16,
      }}
      onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#4F6BFF")}
      onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#2A3560")}
    >
      {/* Header row */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
        {/* Avatar placeholder */}
        <div style={{
          width: 48, height: 48, borderRadius: "50%", background: "#2A3560",
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 18, flexShrink: 0,
        }}>
          {record.instagram.name[0]}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 17, color: "#F0F4FF" }}>
            {record.instagram.name}
          </div>
          <div style={{ fontSize: 13, color: "#6B7FA3" }}>@{record.instagram.username}</div>
        </div>
        <ScoreRing score={match.fit_score} />
      </div>

      {/* Bio */}
      <p style={{
        fontSize: 13, color: "#8BA3D4", margin: 0,
        lineHeight: 1.5, overflow: "hidden", display: "-webkit-box",
        WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
      }}>
        {record.instagram.biography}
      </p>

      {/* Stats row */}
      <div style={{ display: "flex", gap: 20 }}>
        <div>
          <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 20, color: "#F0F4FF" }}>
            {formatFollowers(match.followers)}
          </div>
          <div style={{ fontSize: 11, color: "#6B7FA3" }}>followers</div>
        </div>
        <div>
          <div style={{ fontFamily: "'DM Serif Display', serif", fontSize: 20, color: "#F0F4FF" }}>
            {match.engagement_rate}%
          </div>
          <div style={{ fontSize: 11, color: "#6B7FA3" }}>engagement</div>
        </div>
        <div style={{ marginLeft: "auto" }}>
          <span style={{
            fontSize: 11, fontWeight: 600, padding: "3px 10px", borderRadius: 20,
            color: "#0A0F1E",
            background: engagementBadgeColor(match.engagement_quality),
          }}>
            {match.engagement_quality}
          </span>
        </div>
      </div>

      {/* Signals */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {match.top_signals.slice(0, 3).map((s) => (
          <Tag key={s}>{s}</Tag>
        ))}
      </div>

      {/* Tier */}
      <div style={{ fontSize: 12, color: "#4F6BFF", fontWeight: 500 }}>
        {match.tier}
      </div>
    </div>
  );
}

// ─── Page: Browse Creators ────────────────────────────────────────────────────

export function BrowsePage({
  matches, onSelect,
}: {
  matches: MatchResult[]; onSelect: (m: MatchResult) => void;
}) {
  const [minScore, setMinScore] = useState(0);
  const [filterTier, setFilterTier] = useState("All");

  const tiers = ["All", "Nano (< 10K)", "Micro (10K-100K)", "Mid-tier (100K-500K)", "Macro (500K-1M)"];

  const filtered = matches
    .filter((m) => m.fit_score >= minScore)
    .filter((m) => filterTier === "All" || m.tier === filterTier)
    .sort((a, b) => b.fit_score - a.fit_score);

  return (
    <div>
      <div style={{ marginBottom: 32 }}>
        <h1 style={{ fontFamily: "'DM Serif Display', serif", fontSize: 36, color: "#F0F4FF", margin: 0 }}>
          {filtered.length} matched creators
        </h1>
        <p style={{ color: "#6B7FA3", marginTop: 8 }}>
          Ranked by brand fit against your profile. Click a creator to initiate a deal.
        </p>
      </div>

      {/* Filters */}
      <div style={{ display: "flex", gap: 16, marginBottom: 32, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <label style={{ fontSize: 13, color: "#6B7FA3" }}>Min score</label>
          <input
            type="range" min={0} max={100} value={minScore}
            onChange={(e) => setMinScore(Number(e.target.value))}
            style={{ accentColor: "#4F6BFF" }}
          />
          <span style={{ fontSize: 13, color: "#F0F4FF", minWidth: 28 }}>{minScore}</span>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          {tiers.map((t) => (
            <button
              key={t}
              onClick={() => setFilterTier(t)}
              style={{
                padding: "6px 14px", borderRadius: 20, fontSize: 12, cursor: "pointer",
                border: "1px solid",
                borderColor: filterTier === t ? "#4F6BFF" : "#2A3560",
                background: filterTier === t ? "#4F6BFF22" : "transparent",
                color: filterTier === t ? "#4F6BFF" : "#6B7FA3",
                transition: "all 0.15s",
              }}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div style={{
          textAlign: "center", padding: "80px 0", color: "#6B7FA3",
        }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>⚡</div>
          <div style={{ fontSize: 16 }}>No creators match these filters.</div>
          <div style={{ fontSize: 13, marginTop: 8 }}>Try lowering the minimum score or removing the tier filter.</div>
        </div>
      ) : (
        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))",
          gap: 20,
        }}>
          {filtered.map((m) => (
            <CreatorCard key={m.influencer_username} match={m} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  );
}

