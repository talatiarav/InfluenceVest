// Demo creators so the app is usable (and testable by strangers) without a Meta app or Anthropic key.
// They are flagged is_demo=true and are clearly labelled in the UI; real analysed accounts are never overwritten.
import type { InfluencerRecord } from "./brand-analyzer/types";

type Seed = Pick<InfluencerRecord, "instagram" | "reach" | "brand">;
const ig = (username: string, name: string, biography: string, followers: number) => ({
  id: `demo_${username}`, username, name, biography, followers_count: followers, follows_count: 500, media_count: 300,
});

export const DEMO_CREATORS: Seed[] = [
  {
    instagram: ig("ava.wellness", "Ava Chen", "Sustainable wellness | Clean living | Planet-first", 47200),
    reach: { follower_count: 47200, tier: "Micro (10K-100K)", engagement_rate_pct: 6.2, engagement_quality: "High", monthly_reach: null, monthly_impressions: null },
    brand: { primary_category: "Health & Fitness", secondary_category: "Sustainability & Eco", aesthetic: "Natural & Earthy", likely_audience: "Millennials (25-34)", tone: "Inspirational", content_style: "Lifestyle", production_quality: "High-Quality Candid", top_signals: ["outdoor natural settings", "earthy neutral palette", "sustainable brands", "morning routines"], posts_analyzed: 12, avg_confidence: 0.88 },
  },
  {
    instagram: ig("movewithmarco", "Marco Rivera", "Certified PT | Evidence-based training | Building strength from scratch", 83100),
    reach: { follower_count: 83100, tier: "Micro (10K-100K)", engagement_rate_pct: 4.8, engagement_quality: "Average", monthly_reach: null, monthly_impressions: null },
    brand: { primary_category: "Health & Fitness", secondary_category: "Education & Self-Development", aesthetic: "Professional & Corporate", likely_audience: "Millennials (25-34)", tone: "Educational", content_style: "People-Focused", production_quality: "Professional Studio", top_signals: ["gym training content", "clean lighting", "progress documentation", "motivational captions"], posts_analyzed: 12, avg_confidence: 0.84 },
  },
  {
    instagram: ig("lunaforest", "Luna Park", "Zero-waste living | Hiking | Plant-based", 9400),
    reach: { follower_count: 9400, tier: "Nano (< 10K)", engagement_rate_pct: 3.1, engagement_quality: "Average", monthly_reach: null, monthly_impressions: null },
    brand: { primary_category: "Sustainability & Eco", secondary_category: "Food & Cooking", aesthetic: "Natural & Earthy", likely_audience: "Gen Z (18-24)", tone: "Authentic & Raw", content_style: "Lifestyle", production_quality: "Casual / UGC-style", top_signals: ["forest hiking", "plant-based recipes", "zero-waste lifestyle", "muted greens palette"], posts_analyzed: 10, avg_confidence: 0.79 },
  },
  {
    instagram: ig("dr.fitscience", "Dr. Sarah Kim", "Exercise physiology PhD | Debunking fitness myths | Science over hype", 142000),
    reach: { follower_count: 142000, tier: "Mid-tier (100K-500K)", engagement_rate_pct: 2.4, engagement_quality: "Average", monthly_reach: null, monthly_impressions: null },
    brand: { primary_category: "Education & Self-Development", secondary_category: "Health & Fitness", aesthetic: "Professional & Corporate", likely_audience: "Professionals (25-45)", tone: "Educational", content_style: "Educational", production_quality: "Professional Studio", top_signals: ["research citations", "whiteboard explainers", "studio lighting", "evidence-based approach"], posts_analyzed: 12, avg_confidence: 0.82 },
  },
  {
    instagram: ig("camper.kai", "Kai Sato", "Van life + backcountry adventures | PNW based", 6800),
    reach: { follower_count: 6800, tier: "Nano (< 10K)", engagement_rate_pct: 2.9, engagement_quality: "Average", monthly_reach: null, monthly_impressions: null },
    brand: { primary_category: "Travel & Adventure", secondary_category: "Sports & Outdoors", aesthetic: "Casual & Authentic", likely_audience: "Gen Z (18-24)", tone: "Authentic & Raw", content_style: "Lifestyle", production_quality: "High-Quality Candid", top_signals: ["van life", "remote camping", "outdoor cooking", "golden hour photography"], posts_analyzed: 11, avg_confidence: 0.74 },
  },
  {
    instagram: ig("styleby.nora", "Nora Blanc", "Editorial fashion | Luxury lifestyle | Paris and NYC", 31500),
    reach: { follower_count: 31500, tier: "Micro (10K-100K)", engagement_rate_pct: 1.2, engagement_quality: "Below Average", monthly_reach: null, monthly_impressions: null },
    brand: { primary_category: "Fashion & Style", secondary_category: "Beauty & Skincare", aesthetic: "Luxury & High-End", likely_audience: "Millennials (25-34)", tone: "Aspirational", content_style: "People-Focused", production_quality: "Professional Studio", top_signals: ["luxury fashion", "neutral palette", "brand collaborations", "studio editorial shots"], posts_analyzed: 12, avg_confidence: 0.86 },
  },
];

