// The fixed label sets the vision model classifies into. Kept in one place so the API,
// validation and the frontend dropdowns (via GET /taxonomy) can never drift apart.
import type {
  ContentCategory, AestheticStyle, AudienceType, ContentTone,
} from "./brand-analyzer/types";

export const CATEGORIES = [
  "Fashion & Style", "Beauty & Skincare", "Health & Fitness", "Food & Cooking",
  "Travel & Adventure", "Home & Interior Design", "Technology & Gaming", "Parenting & Family",
  "Finance & Business", "Art & Creativity", "Sustainability & Eco", "Entertainment & Pop Culture",
  "Sports & Outdoors", "Pets & Animals", "Education & Self-Development",
] as const satisfies readonly ContentCategory[];

export const AESTHETICS = [
  "Minimalist & Clean", "Vibrant & Colourful", "Dark & Moody", "Natural & Earthy",
  "Luxury & High-End", "Casual & Authentic", "Professional & Corporate", "Artistic & Creative",
  "Playful & Fun", "Vintage & Retro",
] as const satisfies readonly AestheticStyle[];

export const AUDIENCES = [
  "Gen Z (18-24)", "Millennials (25-34)", "Parents (30-45)",
  "Professionals (25-45)", "Seniors (50+)", "Broad / Mixed",
] as const satisfies readonly AudienceType[];

export const TONES = [
  "Inspirational", "Educational", "Humorous", "Aspirational",
  "Authentic & Raw", "Promotional", "Community-Focused",
] as const satisfies readonly ContentTone[];
