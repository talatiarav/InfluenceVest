import type { ethers } from "ethers";

export type ContentCategory =
  | "Fashion & Style" | "Beauty & Skincare" | "Health & Fitness"
  | "Food & Cooking" | "Travel & Adventure" | "Home & Interior Design"
  | "Technology & Gaming" | "Parenting & Family" | "Finance & Business"
  | "Art & Creativity" | "Sustainability & Eco" | "Entertainment & Pop Culture"
  | "Sports & Outdoors" | "Pets & Animals" | "Education & Self-Development";

export type AestheticStyle =
  | "Minimalist & Clean" | "Vibrant & Colourful" | "Dark & Moody"
  | "Natural & Earthy" | "Luxury & High-End" | "Casual & Authentic"
  | "Professional & Corporate" | "Artistic & Creative"
  | "Playful & Fun" | "Vintage & Retro";

export type AudienceType =
  | "Gen Z (18-24)" | "Millennials (25-34)" | "Parents (30-45)"
  | "Professionals (25-45)" | "Seniors (50+)" | "Broad / Mixed";

export type ContentTone =
  | "Inspirational" | "Educational" | "Humorous" | "Aspirational"
  | "Authentic & Raw" | "Promotional" | "Community-Focused";

export interface BusinessProfile {
  primary_category: ContentCategory;
  aesthetic: AestheticStyle;
  likely_audience: AudienceType;
  tone: ContentTone;
  secondary_category?: ContentCategory;
}

export interface InfluencerRecord {
  instagram: { username: string; name: string; biography: string; followers_count: number; profile_picture_url?: string };
  reach: { tier: string; engagement_rate_pct: number; engagement_quality: "High" | "Average" | "Below Average"; follower_count: number };
  brand: {
    primary_category: string | null; aesthetic: string | null; likely_audience: string | null; tone: string | null;
    top_signals: string[]; posts_analyzed: number; avg_confidence: number;
  };
}

export interface MatchResult {
  id: string;
  is_demo: boolean;
  influencer_username: string;
  fit_score: number;
  brand_score: number;
  engagement_quality: string;
  tier: string;
  followers: number;
  engagement_rate: number;
  top_signals: string[];
  record: InfluencerRecord;
}

export interface DealTerms {
  principalUSDC: number;
  returnAmountUSDC: number;
  lockDays: number;
  acceptanceDays: number;
}

export type TxStep = "idle" | "approving" | "approved" | "funding" | "funded" | "error";

export type DealStatus = "deployed" | "funded" | "active" | "complete" | "refunded";

export interface Deal {
  id: string;
  investorAddress: string;
  investeeAddress: string;
  principalUSDC: number;
  returnAmountUSDC: number;
  repaidUSDC: number;
  lockDays: number;
  acceptanceDays: number;
  investorName: string;
  influencerUsername: string;
  contractAddress: string;
  acceptanceDeadline: string;
  repaymentDeadline: string;
  platformStatus: DealStatus;
  deployedAt: string;
  overdueNotifiedAt?: string;
}

export interface ChainConfig {
  chainId: number;
  chainIdHex: string;
  chainName: string;
  nativeSymbol: string;
  rpcUrl: string;
  explorerBaseUrl: string;
  usdcAddress: string | null;
  devFaucet: boolean;
  accessCodeRequired: boolean;
  dealAbi: ethers.InterfaceAbi;
  erc20Abi: string[];
}
