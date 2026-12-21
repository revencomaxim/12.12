import { Type } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  executeRoutedGenerateContent,
  TIER_2_CREATIVE_MODEL,
} from '../aiRouter.ts';
import {
  getSupabaseAdminClient,
  normalizeInstagramHandle,
} from '../reelsDatabaseService.ts';
import type { VideoRadarScope } from './dnaRadarPlanner.ts';
import {
  isDomainMismatchForClusters,
  normalizeDomainMatchText,
} from './radarDomainGuard.ts';

/**
 * Canonical verified niche taxonomy persisted in `public.global_reels.verified_niche`.
 */
export const CANONICAL_VERIFIED_NICHES = [
  'filmmaking',
  'fitness',
  'business_marketing',
  'creator_growth',
  'tech_ai',
  'cooking_food',
  'travel_vanlife',
  'fashion_style',
  'beauty_skincare',
  'interior_home',
  'automotive',
  'finance',
  'entertainment_lifestyle',
  'medical_shock',
  'other',
] as const;

export type CanonicalVerifiedNiche = (typeof CANONICAL_VERIFIED_NICHES)[number];

const CANONICAL_NICHE_SET = new Set<string>(CANONICAL_VERIFIED_NICHES);

export const NICHE_CLASSIFIER_BATCH_MAX = 50;
export const NICHE_CLASSIFIER_TIMEOUT_MS = 12_000;
export const NICHE_VERIFIED_MIN_CONFIDENCE = 0.65;
export const NICHE_OVERWRITE_CLUSTERS_MIN_CONFIDENCE = 0.7;
export const NICHE_BACKFILL_COOLDOWN_MS = 2 * 60_000;

export interface NicheClassifiableReel {
  shortcode: string;
  creator_handle?: string | null;
  title?: string | null;
  caption?: string | null;
  niche_clusters?: string[] | null;
  niche_tags?: string[] | null;
  search_tags?: string[] | null;
  trend_keywords?: string[] | null;
  verified_niche?: string | null;
  niche_confidence?: number | null;
  is_shock_or_graphic?: boolean | null;
}

export interface NicheClassificationItem {
  shortcode: string;
  verified_niche: CanonicalVerifiedNiche;
  confidence: number;
  is_shock_or_graphic: boolean;
  is_low_craft?: boolean;
  language?: string | null;
  video_format?: string | null;
  fits_clusters: string[];
  source: 'ai_batch' | 'deterministic_fallback';
}

export interface NicheBatchModelInvokeArgs {
  model: typeof TIER_2_CREATIVE_MODEL;
  provider: 'vertex_ai';
  thinkingLevel: 'low';
  prompt: string;
  signal: AbortSignal;
  timeoutMs: number;
}

export interface NicheClassifierDependencies {
  supabase?: SupabaseClient | null;
  timeoutMs?: number;
  maxItems?: number;
  persistToDb?: boolean;
  targetClusters?: string[];
  /** Override Vertex AI batch model invocation for deterministic unit tests */
  modelImpl?: (
    args: NicheBatchModelInvokeArgs
  ) => Promise<string | Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>> }>;
}

const inFlightNicheShortcodes = new Set<string>();
let inFlightNicheBackfillPromise: Promise<NicheClassificationItem[]> | null = null;
let lastNicheBackfillAtMs = 0;

export function clearNicheClassifierStateForTests(): void {
  inFlightNicheShortcodes.clear();
  inFlightNicheBackfillPromise = null;
  lastNicheBackfillAtMs = 0;
}

export function getNicheClassifierStateForTests(): {
  inFlightShortcodes: number;
  backfillRunning: boolean;
} {
  return {
    inFlightShortcodes: inFlightNicheShortcodes.size,
    backfillRunning: inFlightNicheBackfillPromise !== null,
  };
}

function clampConfidence(val: unknown, fallback = 0.7): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

function extractHashtags(text: string): string[] {
  const matches = text.match(/#[a-zA-Z0-9_]{2,40}/g) || [];
  return Array.from(new Set(matches.map((h) => h.toLowerCase()))).slice(0, 12);
}

/**
 * Normalizes any raw niche slug or Creator DNA cluster label into a CanonicalVerifiedNiche.
 */
export function normalizeCanonicalNiche(raw: unknown): CanonicalVerifiedNiche | null {
  const norm = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!norm) return null;
  if (CANONICAL_NICHE_SET.has(norm)) {
    return norm as CanonicalVerifiedNiche;
  }

  // Filmmaking / video craft / cinematography / sound design / documentary
  if (
    /(filmmak|cinemat|videograph|solo_film|video_edit|color_grad|camera|mini_doc|documentary|sound_music|audio_craft|visual_essay|short_film|storytelling)/.test(
      norm
    )
  ) {
    return 'filmmaking';
  }
  // Fitness & athletic performance
  if (
    /(fitness|gym|workout|strength|bodybuild|hypertrophy|running|marathon|athlete|athletic|nutrition|pilates|yoga|calisthenics|weightlift|powerlift)/.test(
      norm
    )
  ) {
    return 'fitness';
  }
  // Beauty / skincare / nails / makeup (checked before business_marketing so beauty brands aren't misrouted)
  if (/(beauty|skincare|skin_care|makeup|nail|hair|lash|esthetic|cosmetic|glow_up)/.test(norm)) {
    return 'beauty_skincare';
  }
  // Lifestyle / personal care / couple / relationships / social selling lifestyle (checked before B2B SaaS business_marketing!)
  if (
    /(lifestyle|personal_care|self_care|couple|relationship|marriage|parenting|mom|social_selling|network_marketing|direct_sales|daily_routine|morning_routine|wellness|entertainment|comedy|meme|prank|vlog|celebrity|tattoo)/.test(
      norm
    )
  ) {
    return 'entertainment_lifestyle';
  }
  // Business / marketing / founder / agency / SaaS
  if (
    /(business|marketing|founder|startup|entrepreneur|agency|saas|ecommerce|sales|freelanc|consulting|copywrit|brand_strateg)/.test(
      norm
    )
  ) {
    return 'business_marketing';
  }
  // Creator growth / social media strategy / YouTube / personal brand
  if (
    /(creator_growth|creator_education|content_strateg|personal_brand|youtube|social_media|audience_growth|short_form|deep_craft_productivity|productivity)/.test(
      norm
    )
  ) {
    return 'creator_growth';
  }
  // Tech / software / AI
  if (/(tech_ai|tech|software|coding|developer|engineer|ai_workflow|automation|hardware|gadget)/.test(norm)) {
    return 'tech_ai';
  }
  // Cooking / culinary / food / coffee
  if (/(cooking|culinary|food|chef|recipe|baking|coffee|barista|restaurant)/.test(norm)) {
    return 'cooking_food';
  }
  // Travel / outdoor / vanlife
  if (/(travel|vanlife|outdoor|adventure|hiking|nomad|expedition)/.test(norm)) {
    return 'travel_vanlife';
  }
  // Fashion / style
  if (/(fashion|style|menswear|streetwear|outfit|wardrobe|styling)/.test(norm)) {
    return 'fashion_style';
  }
  // Interior / home renovation / real estate / architecture
  if (/(interior|home_decor|renovat|remodel|bathroom|kitchen|real_estate|architecture|design_architecture|property)/.test(norm)) {
    return 'interior_home';
  }
  // Automotive / cars / motorcycles / aviation
  if (/(automotive|car|cars|supercar|motorsport|motorcycle|detailing|aviation|jet)/.test(norm)) {
    return 'automotive';
  }
  // Finance / investing / career
  if (/(finance|invest|wealth|money|stock|crypto|economics|career)/.test(norm)) {
    return 'finance';
  }
  // Medical shock
  if (/(medical_shock|podiatr|pimple|toenail|earwax|gore|graphic)/.test(norm)) {
    return 'medical_shock';
  }

  return null;
}

/**
 * Maps target VideoRadar cluster slugs (e.g. `['cinematic-filmmaking']`, `['solo-filmmaking']`)
 * into canonical verified niches.
 */
export function mapClustersToCanonicalNiches(
  targetClusters?: readonly string[] | null
): CanonicalVerifiedNiche[] {
  if (!Array.isArray(targetClusters) || targetClusters.length === 0) return [];
  const out: CanonicalVerifiedNiche[] = [];
  const seen = new Set<CanonicalVerifiedNiche>();
  for (const cluster of targetClusters) {
    const mapped = normalizeCanonicalNiche(cluster);
    if (mapped && mapped !== 'other' && mapped !== 'medical_shock' && !seen.has(mapped)) {
      seen.add(mapped);
      out.push(mapped);
    }
  }
  return out;
}

/**
 * Default cluster slugs stored on `global_reels.niche_clusters` when persisting a reel
 * under its REAL `verified_niche` (never stamping an unrelated user's cluster!).
 */
export function mapCanonicalNicheToDefaultClusters(niche: CanonicalVerifiedNiche): string[] {
  switch (niche) {
    case 'filmmaking':
      return ['solo-filmmaking', 'cinematic-storytelling'];
    case 'fitness':
      return ['fitness-performance'];
    case 'business_marketing':
      return ['founder-storytelling'];
    case 'creator_growth':
      return ['creator-education'];
    case 'tech_ai':
      return ['tech-ai-building'];
    case 'cooking_food':
      return ['culinary-craft'];
    case 'travel_vanlife':
      return ['travel-outdoor'];
    case 'fashion_style':
      return ['fashion-style'];
    case 'beauty_skincare':
      return ['beauty-skincare'];
    case 'interior_home':
      return ['interior-home'];
    case 'automotive':
      return ['automotive'];
    case 'finance':
      return ['finance-career'];
    case 'entertainment_lifestyle':
      return ['entertainment-lifestyle'];
    case 'medical_shock':
      return ['medical-shock'];
    default:
      return ['other'];
  }
}

/**
 * Curated adjacent canonical niches allowed when `scope === 'adjacent_craft'`.
 * Strictly excludes `medical_shock`, `interior_home` (bathroom renos), `beauty_skincare`,
 * `entertainment_lifestyle`, and `other` for filmmaking/creator craft scopes.
 */
export function getAllowedAdjacentCanonicalNiches(
  targetClusters?: readonly string[] | null
): CanonicalVerifiedNiche[] {
  const primaries = mapClustersToCanonicalNiches(targetClusters);
  const allowed = new Set<CanonicalVerifiedNiche>();

  for (const primary of primaries) {
    allowed.add(primary);
    switch (primary) {
      case 'filmmaking':
        allowed.add('creator_growth');
        allowed.add('tech_ai');
        break;
      case 'fitness':
        allowed.add('cooking_food');
        allowed.add('creator_growth');
        break;
      case 'business_marketing':
        allowed.add('creator_growth');
        allowed.add('finance');
        allowed.add('tech_ai');
        break;
      case 'creator_growth':
        allowed.add('filmmaking');
        allowed.add('business_marketing');
        allowed.add('tech_ai');
        break;
      case 'tech_ai':
        allowed.add('business_marketing');
        allowed.add('creator_growth');
        allowed.add('filmmaking');
        break;
      case 'cooking_food':
        allowed.add('filmmaking');
        allowed.add('travel_vanlife');
        break;
      case 'travel_vanlife':
        allowed.add('filmmaking');
        allowed.add('cooking_food');
        break;
      case 'finance':
        allowed.add('business_marketing');
        allowed.add('creator_growth');
        break;
      case 'fashion_style':
        allowed.add('filmmaking');
        allowed.add('creator_growth');
        break;
      case 'beauty_skincare':
        allowed.add('fashion_style');
        allowed.add('entertainment_lifestyle');
        allowed.add('creator_growth');
        break;
      case 'entertainment_lifestyle':
        allowed.add('beauty_skincare');
        allowed.add('fashion_style');
        allowed.add('cooking_food');
        allowed.add('travel_vanlife');
        allowed.add('creator_growth');
        break;
      case 'interior_home':
        allowed.add('filmmaking');
        allowed.add('business_marketing');
        break;
      case 'automotive':
        allowed.add('filmmaking');
        allowed.add('tech_ai');
        break;
      default:
        allowed.add('filmmaking');
        allowed.add('creator_growth');
        break;
    }
  }

  if (allowed.size === 0) {
    allowed.add('filmmaking');
    allowed.add('creator_growth');
    allowed.add('business_marketing');
  }

  allowed.delete('medical_shock');
  allowed.delete('other');
  return Array.from(allowed);
}

// ============================================================================
// HARD SHOCK / GROSS / MEDICAL SHOCK-BAIT FILTER (BLOCKED ACROSS ALL FEEDS)
// ============================================================================

const SHOCK_OR_GRAPHIC_RE =
  /(?:\b(?:podiatr(?:ist|y)|toenail|toenails|ingrown\s*(?:toe)?nail|nail\s+fungus|fungal\s+nail|foot\s+doctor|foot\s+callus|callus\s+removal|bunion\s+surgery|plantar\s+wart|wart\s+removal|corn\s+removal|pimple\s*pop(?:ping|per)?|blackhead\s*(?:removal|extraction|pop)|whitehead\s*pop|cyst\s*(?:removal|pop|drain|extraction)|abscess\s*(?:drain|pop)|ear\s*wax\s*(?:removal|extraction|cleaning)|cerumen|dermatolog(?:y|ist)\s+extraction|pus\s+drain|infected\s+wound|necrotic|maggot|botfly|parasite\s+removal|splinter\s+removal|dental\s+plaque\s+scraping|tartar\s+removal|calculus\s+removal|tooth\s+extraction|root\s+canal\s+surgery|gore|bloody\s+surgery|graphic\s+medical|gross\s+extraction)\b|drpimplepopper|podiatrist|toenail|ingrownnail|earwaxremoval|blackheadremoval)/i;

/**
 * Hard deterministic + DB-flag filter blocking podiatry/toenails/ingrown nails/pimple popping/
 * earwax/gore/medical shock-bait across ALL normal VideoRadar feeds and scopes.
 */
export function isShockOrGraphicReel(reel: Partial<NicheClassifiableReel>): boolean {
  if (reel.is_shock_or_graphic === true) return true;
  if (normalizeCanonicalNiche(reel.verified_niche) === 'medical_shock') return true;

  const rawHandle = String(reel.creator_handle || '').trim();
  const compactHandle = rawHandle.toLowerCase().replace(/^@+/, '');
  const hay = [
    normalizeDomainMatchText(reel.title),
    normalizeDomainMatchText(reel.caption),
    normalizeDomainMatchText(rawHandle),
    compactHandle,
  ]
    .filter(Boolean)
    .join(' ');

  if (!hay) return false;
  return SHOCK_OR_GRAPHIC_RE.test(hay);
}

// ============================================================================
// STRONG OFF-NICHE CONTRADICTION GUARDS (FOR UNVERIFIED / LEGACY ROWS)
// ============================================================================

const OFF_NICHE_INTERIOR_HOME_RE =
  /(?:\b(?:bathroom\s*(?:remodel|renovation|makeover|design|tile|vanity|shower)|shower\s+niche|tile\s+installer|tiler|marble\s+shelf|kitchen\s*(?:remodel|renovation|makeover|cabinets?)|home\s*(?:renovation|remodel|makeover)|bedroom\s+makeover|interior\s+design(?:er)?|drywall|plumbing|grout|flooring\s+install|countertop|backsplash|general\s+contractor|home\s+builder|construction\s+details?)\b|bathroomguy|thetiler|blakelyjdesigns|interiordesign|homerenovation)/i;

const OFF_NICHE_COLLEGE_GREETING_RE =
  /(?:\b(?:season'?s?\s+greetings|happy\s+holidays\s+from|merry\s+christmas\s+from|college\s+campus|admissions\s+office|student\s+life\s+at|university\s+greetings|alumni\s+association|enroll\s+now\s+for\s+fall)\b|georgiancollege|universityof|collegeofficial)/i;

const OFF_NICHE_TATTOO_RE =
  /(?:\b(?:tattoo\s*(?:artist|shop|studio|session|sleeve|ink|machine|stencil|work|design)|leg\s+tattoo|arm\s+tattoo|back\s+tattoo|blackwork\s+tattoo|fine\s+line\s+tattoo|tattooing|inked\s+up|fresh\s+ink)\b|tattooartist|tattoostudio|inkstudio)/i;

const OFF_NICHE_AVIATION_JET_PROMO_RE =
  /(?:\b(?:private\s+jet|business\s+jet|gulfstream|bombardier\s+global|cessna\s+citation|jet\s+charter|aircraft\s+delivery|cabin\s+experience\s+at\s+\d+\s*ft)\b|gulfstreamaero|privatejet|netjets|vistajet)/i;

const OFF_NICHE_MOM_LIFESTYLE_RE =
  /(?:\b(?:mom\s+of\s+\d+|mama\s+of\s+\d+|mother\s+of\s+\d+|stay\s+at\s+home\s+mom|sahm|mom\s+life|momfluencer|toddler\s+mom|boy\s+mom|girl\s+mom|pregnant\s+life|baby\s+registry|ugc\s+mom)\b)/i;

// ============================================================================
// POSITIVE CANONICAL NICHE EVIDENCE MATCHERS
// ============================================================================

const POSITIVE_NICHE_PATTERNS: Record<Exclude<CanonicalVerifiedNiche, 'medical_shock' | 'other'>, RegExp> = {
  filmmaking:
    /(?:\b(?:filmmaking|filmmaker|filmmakers|cinematography|cinematographer|cinematographers|color\s*grad(?:e|ing|ed)|colorist|davinci(?:\s*resolve)?|premiere(?:\s*pro)?|after\s*effects|final\s*cut(?:\s*pro)?|capcut\s*(?:edit|tutorial|tricks?)|sony\s*(?:fx\d+|a7\w*|zv[\s-]?e?\d+|cinema)|canon\s*(?:r\d+|c\d\d+|eos)|red\s*(?:komodo|v[\s-]?raptor|camera)|arri\s*(?:alexa|mini)?|blackmagic|bmpcc|camera\s*(?:setup|rig|gear|settings|movement|angle|tricks?|blocking|work|operator)|anamorphic|prime\s+lens|zoom\s+lens|camera\s+lens|35mm|50mm|85mm|24mm|focal\s+length|lighting\s*(?:setup|tips?|breakdown|shift|shifts?|ratio|tutorial|workshop|trick|tricks?)|key\s+light|rim\s+light|fill\s+light|backlight|softbox|aputure|amaran|nanlite|b[\s-]?roll|filming|video\s*edit(?:ing|or|s)?|editing\s*(?:tips?|tricks?|workflow|breakdown|pacing|style)|film\s*director|commercial\s*director|videograph(?:y|er|ers)|shot\s+on|aperture|f\/?1\.\d|f\/?2\.8|shutter\s*speed|nd\s*filter|iso\s*\d+|luts?|s[\s-]?log\d?|c[\s-]?log|raw\s*footage|cinematic\s*(?:shot|shots|lighting|look|frame|framing|video|film|b[\s-]?roll|storytelling|edit|color|transitions?)|visual\s*storytelling|storytelling\s*(?:pacing|structure|breakdown|arc|craft)|mini[\s-]?doc(?:umentary)?|documentary\s*(?:filmmaking|storytelling|pacing|color|scene|shoot)|gimbal|steadicam|framing|composition|24fps|60fps|120fps|frame\s*rate|sound\s*design|foley|sfx|timecode|speed\s*ramp|match\s*cut|j[\s-]?cut|l[\s-]?cut|behind\s+the\s+lens|on\s+set|solo\s+shoot|solo\s+filmmaking|short\s+film|visual\s+essay)\b|filmmaker|cinematog|videograph|colorist|davinci|solofilmmaking|camerarig|broll)/i,

  fitness:
    /(?:\b(?:fitness|gym|workout|workouts|hypertrophy|strength\s+training|weightlifting|powerlifting|bodybuilding|barbell|dumbbell|kettlebell|squat|squats|deadlift|deadlifts|bench\s*press|pull[\s-]?ups?|push[\s-]?ups?|calisthenics|crossfit|quads|glutes|hamstrings|biceps|triceps|lats|delts|mobility\s+drills?|tight\s+hips|biomechanics|macros|protein\s+intake|creatine|fat\s+loss|bulking|cutting\s+phase|personal\s+trainer|strength\s+coach|hybrid\s+athlete|marathon\s+training|running\s+form|vo2\s*max|pilates|progressive\s+overload|eccentric|reps?\s+and\s+sets?|muscle\s+growth)\b|fitcoach|hypertrophy|strengthcoach|gymrat|bodybuild|powerlift|fitnesscoach)/i,

  business_marketing:
    /(?:\b(?:startup|founder|founders|saas|b2b|ecommerce|e[\s-]?commerce|marketing\s+strategy|digital\s+marketing|ad\s+creative|meta\s+ads|facebook\s+ads|google\s+ads|conversion\s+rate|copywriting|sales\s+funnel|cold\s+email|client\s+acquisition|lead\s+generation|agency\s+(?:owner|founder|growth)|bootstrapped|mrr|arr|pricing\s+strategy|offer\s+positioning|brand\s+positioning|customer\s+acquisition|go[\s-]?to[\s-]?market|entrepreneurship|small\s+business\s+owner|closing\s+deals|b2c\s+brand|shopify\s+store)\b|saasfounder|marketingagency|startupfounder|copywriter)/i,

  creator_growth:
    /(?:\b(?:content\s+strategy|youtube\s+(?:growth|retention|algorithm|script|channel|thumbnail)|instagram\s+(?:growth|algorithm|reels\s+strategy)|retention\s+hook|hook\s+formula|scriptwriting|scripting\s+reels|viral\s+hooks?|creator\s+economy|personal\s+brand\s+strategy|audience\s+growth|short[\s-]?form\s+strategy|watch\s+time|average\s+view\s+duration|posting\s+strategy|content\s+system|content\s+pillars?|story\s+structure\s+for\s+reels|video\s+strategist|creator\s+educator|monetize\s+your\s+audience)\b|contentstrateg|videostrateg|creatoreconomy|youtubegrowth)/i,

  tech_ai:
    /(?:\b(?:software\s+engineer(?:ing)?|coding|programming|developer|typescript|javascript|python|react|nextjs|ai\s+workflow|ai\s+agent|ai\s+agents|llm|chatgpt|claude|gemini|openai|prompt\s+engineering|n8n|zapier|automation\s+workflow|indie\s+hacker|api\s+integration|full[\s-]?stack|devops|github|vscode|cursor\s+ai|machine\s+learning|saas\s+app|tech\s+stack|hardware\s+review|desk\s+setup\s+tech)\b|softwaredev|indiehacker|aiautomation|codingtips|techcreator)/i,

  cooking_food:
    /(?:\b(?:recipe|recipes|cooking|chef|culinary|homemade|sourdough|baking|pastry|espresso|specialty\s+coffee|barista|latte\s+art|knife\s+skills|saute|braise|marinate|seasoning|sauce\s+recipe|pasta\s+from\s+scratch|meal\s+prep|kitchen\s+technique|michelin|plating|ingredients?|skillet|cast\s+iron|air\s+fryer\s+recipe|high\s+protein\s+meal)\b|homechef|foodblogger|recipedev|baristalife)/i,

  travel_vanlife:
    /(?:\b(?:solo\s+travel|travel\s+(?:guide|itinerary|vlog|tips|filmmaking)|vanlife|van\s+life|campervan|backpacking|hiking\s+trail|national\s+park|road\s*trip|digital\s+nomad|flight\s+hacks?|hidden\s+gem\s+in|expedition|mountaineering|overlanding|camping\s+gear|travel\s+photography)\b|vanlife|solotravel|travelvlog|backpacker)/i,

  fashion_style:
    /(?:\b(?:menswear|streetwear|outfit\s+(?:ideas?|check|inspo|styling)|wardrobe\s+essentials?|capsule\s+wardrobe|fashion\s+(?:tips?|styling|week)|tailoring|thrift\s+flip|sneakerhead|lookbook|grwm\s+outfit|style\s+guide|color\s+blocking\s+outfit)\b|menswear|streetwear|fashionstylist|outfitinspo)/i,

  beauty_skincare:
    /(?:\b(?:skincare\s+routine|skin\s+care|retinol|niacinamide|spf|sunscreen|cleanser|moisturizer|esthetician|makeup\s+tutorial|concealer|foundation\s+shade|lip\s+combo|nail\s*art|manicure|gel\s+polish|balayage|haircare\s+routine|lash\s+extensions?|brow\s+lamination|clean\s+beauty|glow\s+up|self\s*care\s+routine|grwm)\b|skincare|makeupartist|nailart|esthetician|cleanbeauty)/i,

  interior_home:
    /(?:\b(?:interior\s+design|home\s+renovation|bathroom\s+remodel|kitchen\s+remodel|shower\s+niche|tile\s+work|home\s+makeover|floor\s+plan|architecture\s+tour|minimalist\s+apartment|decorating\s+tips?|furniture\s+restoration|diy\s+woodworking|curb\s+appeal|real\s+estate\s+tour)\b|interiordesign|homerenovation|architectural)/i,

  automotive:
    /(?:\b(?:car\s+(?:review|detailing|build|restoration)|supercar|porsche|ferrari|lamborghini|bmw\s+m\d|jdm|motorsport|track\s+day|horsepower|turbocharger|exhaust\s+sound|motorcycle\s+ride|ceramic\s+coating|paint\s+correction|automotive\s+photography)\b|cardetailing|supercars|motorsport|carbuild)/i,

  finance:
    /(?:\b(?:personal\s+finance|investing|index\s+funds?|s&p\s*500|roth\s+ira|401k|compound\s+interest|dividend\s+stocks?|stock\s+market|budgeting\s+tips?|credit\s+score|tax\s+strategy|wealth\s+building|financial\s+freedom|salary\s+negotiation|economics\s+explained|real\s+estate\s+investing|etf\s+portfolio)\b|personalfinance|investingtips|wealthbuilding|financeeducator)/i,

  entertainment_lifestyle:
    /(?:\b(?:comedy\s+skit|standup\s+comedy|movie\s+review|pop\s+culture|daily\s+vlog|day\s+in\s+my\s+life|lifestyle\s+vlog|morning\s+routine|evening\s+routine|self[\s-]*care|personal\s+care|wellness\s+routine|healthy\s+habits|slow\s+living|couple\s+(?:vlog|routine|habits|goals|life)|relationship\s+(?:tips|advice|habits|goals)|date\s+night|married\s+life|husband\s+and\s+wife|social\s+selling|network\s+marketing|work\s+from\s+home\s+(?:routine|life|mom)|celebrity\s+news|gaming\s+clip|podcast\s+clip|street\s+trivia|music\s+reaction)\b|lifestylevlog|selfcare|morningroutine|couplegoals|socialselling)/i,
};

const GENERIC_NON_TOPICAL_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'about', 'into', 'how', 'why',
  'what', 'when', 'where', 'best', 'more', 'most', 'tips', 'guide', 'daily', 'craft', 'my',
  'our', 'all', 'new', 'top', 'real', 'good', 'life', 'style', 'way', 'time', 'make', 'project',
  'bold', 'performance', 'holiday', 'holidays', 'viral', 'video', 'videos', 'reel', 'reels',
  'creator', 'creators', 'story', 'stories', 'design', 'designs', 'custom', 'niche', 'content',
  'brand', 'work', 'help', 'love', 'fun', 'day', 'year', 'today', 'ever', 'just',
]);

function hasContradictingOffNicheSignal(
  reel: Partial<NicheClassifiableReel>,
  allowedNiches: readonly CanonicalVerifiedNiche[]
): boolean {
  const allowedSet = new Set(allowedNiches);
  const rawHandle = String(reel.creator_handle || '').trim();
  const compactHandle = rawHandle.toLowerCase().replace(/^@+/, '');
  const hay = [
    normalizeDomainMatchText(reel.title),
    normalizeDomainMatchText(reel.caption),
    normalizeDomainMatchText(rawHandle),
    compactHandle,
  ]
    .filter(Boolean)
    .join(' ');

  if (!hay) return false;

  if (!allowedSet.has('interior_home') && OFF_NICHE_INTERIOR_HOME_RE.test(hay)) {
    return true;
  }
  if (OFF_NICHE_COLLEGE_GREETING_RE.test(hay)) {
    return true;
  }
  if (!allowedSet.has('entertainment_lifestyle') && OFF_NICHE_TATTOO_RE.test(hay)) {
    return true;
  }
  if (!allowedSet.has('automotive') && OFF_NICHE_AVIATION_JET_PROMO_RE.test(hay)) {
    return true;
  }
  if (
    allowedSet.has('filmmaking') &&
    !allowedSet.has('entertainment_lifestyle') &&
    OFF_NICHE_MOM_LIFESTYLE_RE.test(hay) &&
    !POSITIVE_NICHE_PATTERNS.filmmaking.test(hay)
  ) {
    return true;
  }

  return false;
}

/**
 * Deterministic positive niche evidence matcher.
 * Checks normalized caption, title, hashtags, and creator handle (`[@#_.-/]+` -> space)
 * for concrete, unambiguous topical signals belonging to `targetClusters`.
 *
 * - ALWAYS rejects shock/gross/podiatry content (`isShockOrGraphicReel`).
 * - ALWAYS rejects explicit off-domain contradictions (bathroom renovations, college greetings,
 *   tattoos, private jet promos, mom lifestyle when targeting filmmaking, etc.).
 * - NEVER approves generic words like `"project"`, `"bold"`, `"performance"`, or `"holiday"`.
 */
export function hasPositiveNicheEvidence(
  reel: Partial<NicheClassifiableReel>,
  targetClusters?: readonly string[] | null
): boolean {
  if (!Array.isArray(targetClusters) || targetClusters.length === 0) return false;
  if (isShockOrGraphicReel(reel)) return false;

  const targetList = targetClusters.map((c) => String(c || '').trim().toLowerCase()).filter(Boolean);
  if (targetList.length === 0) return false;

  if (isDomainMismatchForClusters(reel, targetList)) return false;

  const canonicalTargets = mapClustersToCanonicalNiches(targetList);
  if (hasContradictingOffNicheSignal(reel, canonicalTargets)) {
    return false;
  }

  const rawHandle = String(reel.creator_handle || '').trim();
  const compactHandle = rawHandle.toLowerCase().replace(/^@+/, '');
  const hay = [
    normalizeDomainMatchText(reel.title),
    normalizeDomainMatchText(reel.caption),
    normalizeDomainMatchText(rawHandle),
    compactHandle,
  ]
    .filter(Boolean)
    .join(' ');

  if (!hay) return false;

  if (canonicalTargets.length > 0) {
    for (const niche of canonicalTargets) {
      if (niche === 'medical_shock' || niche === 'other') continue;
      const pattern = POSITIVE_NICHE_PATTERNS[niche];
      if (pattern && pattern.test(hay)) {
        return true;
      }
    }
    return false;
  }

  // Fallback for truly custom niches not yet in the canonical map (e.g., "ceramics", "woodworking"):
  // require an exact concrete domain token (length >= 4, excluding generic stop words).
  const customTokens = new Set<string>();
  for (const slug of targetList) {
    for (const tok of normalizeDomainMatchText(slug).split(' ')) {
      if (tok.length >= 4 && !GENERIC_NON_TOPICAL_WORDS.has(tok)) {
        customTokens.add(tok);
      }
    }
  }
  if (customTokens.size === 0) return false;

  const hayWords = hay.split(' ');
  for (const w of hayWords) {
    if (w.length < 4) continue;
    if (customTokens.has(w)) return true;
    for (const tok of customTokens) {
      if (tok.length >= 5 && (w.startsWith(tok) || (w.length >= 5 && tok.startsWith(w)))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Checks whether a persisted `verified_niche` matches the user's `targetClusters`
 * (or allowed adjacent niches when `scope === 'adjacent_craft'`).
 */
export function doesVerifiedNicheMatchClusters(
  verifiedNiche: string | null | undefined,
  targetClusters?: readonly string[] | null,
  scope: VideoRadarScope = 'my_niche'
): boolean {
  const canonical = normalizeCanonicalNiche(verifiedNiche);
  if (!canonical || canonical === 'medical_shock' || canonical === 'other') return false;

  const allowed =
    scope === 'adjacent_craft'
      ? getAllowedAdjacentCanonicalNiches(targetClusters)
      : mapClustersToCanonicalNiches(targetClusters);

  if (allowed.length === 0) return false;
  return allowed.includes(canonical);
}

/**
 * Zero-leak positive eligibility gate used by `radarFeedRanker.ts`:
 * - Always rejects `is_shock_or_graphic = true` and deterministic shock/gross/podiatry content across ALL scopes.
 * - For `scope === 'my_niche'`:
 *     1) If `verified_niche` is populated -> requires matching canonical niche with `niche_confidence >= 0.65`.
 *        (Any contradicting verified niche is HARD REJECTED even if stale `niche_clusters` matched.)
 *     2) If `verified_niche` is null (legacy unverified row) -> requires `hasPositiveNicheEvidence(reel, targetClusters)`
 *        AND passing `isDomainMismatchForClusters`.
 * - For `scope === 'adjacent_craft'`:
 *     1) Blocks shock/gross, podiatry, bathroom renos, college greetings, tattoos, private jets, and off-domain promos.
 *     2) If `verified_niche` is populated -> must be in curated `getAllowedAdjacentCanonicalNiches(targetClusters)` (`confidence >= 0.65`).
 *     3) If `verified_niche` is null -> must show positive craft evidence in one of the curated adjacent niches.
 */
export function evaluateReelNicheEligibility(
  reel: Partial<NicheClassifiableReel>,
  targetClusters?: readonly string[] | null,
  scope: VideoRadarScope = 'my_niche'
): { eligible: boolean; reason?: string } {
  // 1. Hard shock/gross/medical ban across ALL scopes
  if (isShockOrGraphicReel(reel)) {
    return { eligible: false, reason: 'shock_or_graphic' };
  }

  const targetList = Array.isArray(targetClusters)
    ? targetClusters.map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
    : [];
  if (targetList.length === 0) {
    return { eligible: true };
  }

  // Always block explicit domain mismatches unless target niche explicitly allows it
  if (isDomainMismatchForClusters(reel, targetList)) {
    return { eligible: false, reason: 'off_domain_mismatch' };
  }

  const verifiedCanonical = normalizeCanonicalNiche(reel.verified_niche);
  const confidence =
    typeof reel.niche_confidence === 'number' && Number.isFinite(reel.niche_confidence)
      ? reel.niche_confidence
      : 0;

  if (scope === 'my_niche') {
    if (verifiedCanonical) {
      if (
        confidence >= NICHE_VERIFIED_MIN_CONFIDENCE &&
        doesVerifiedNicheMatchClusters(verifiedCanonical, targetList, 'my_niche')
      ) {
        // Guard against stale bad verification when explicit off-niche contradiction is obvious
        const canonicalTargets = mapClustersToCanonicalNiches(targetList);
        if (hasContradictingOffNicheSignal(reel, canonicalTargets)) {
          return { eligible: false, reason: 'off_niche_contradiction' };
        }
        return { eligible: true };
      }
      return { eligible: false, reason: `verified_niche_mismatch:${verifiedCanonical}` };
    }

    // Legacy unverified row (`verified_niche IS NULL`): MUST pass strict positive niche evidence
    if (hasPositiveNicheEvidence(reel, targetList)) {
      return { eligible: true };
    }
    return { eligible: false, reason: 'unverified_lacks_positive_niche_evidence' };
  }

  // scope === 'adjacent_craft'
  const allowedAdjacent = getAllowedAdjacentCanonicalNiches(targetList);
  if (hasContradictingOffNicheSignal(reel, allowedAdjacent)) {
    return { eligible: false, reason: 'adjacent_off_niche_contradiction' };
  }

  if (verifiedCanonical) {
    if (
      confidence >= NICHE_VERIFIED_MIN_CONFIDENCE &&
      allowedAdjacent.includes(verifiedCanonical)
    ) {
      return { eligible: true };
    }
    return { eligible: false, reason: `adjacent_verified_niche_mismatch:${verifiedCanonical}` };
  }

  // Legacy unverified row on adjacent_craft: require positive craft evidence for one of the curated adjacent niches
  const adjacentAsClusters = allowedAdjacent.flatMap((n) => mapCanonicalNicheToDefaultClusters(n));
  if (hasPositiveNicheEvidence(reel, [...targetList, ...adjacentAsClusters])) {
    return { eligible: true };
  }
  return { eligible: false, reason: 'adjacent_lacks_positive_craft_evidence' };
}

/**
 * Deterministic fallback classifier for a single reel (used when Vertex AI times out,
 * is unconfigured in local tests, or omits a shortcode from its batch response).
 */
export function classifyReelNicheDeterministic(
  reel: NicheClassifiableReel,
  targetClusters?: readonly string[] | null
): NicheClassificationItem {
  if (isShockOrGraphicReel(reel)) {
    return {
      shortcode: reel.shortcode,
      verified_niche: 'medical_shock',
      confidence: 0.98,
      is_shock_or_graphic: true,
      fits_clusters: ['medical-shock'],
      source: 'deterministic_fallback',
    };
  }

  const rawHandle = String(reel.creator_handle || '').trim();
  const compactHandle = rawHandle.toLowerCase().replace(/^@+/, '');
  const hay = [
    normalizeDomainMatchText(reel.title),
    normalizeDomainMatchText(reel.caption),
    normalizeDomainMatchText(rawHandle),
    compactHandle,
  ]
    .filter(Boolean)
    .join(' ');

  if (OFF_NICHE_INTERIOR_HOME_RE.test(hay)) {
    return {
      shortcode: reel.shortcode,
      verified_niche: 'interior_home',
      confidence: 0.9,
      is_shock_or_graphic: false,
      fits_clusters: mapCanonicalNicheToDefaultClusters('interior_home'),
      source: 'deterministic_fallback',
    };
  }
  if (OFF_NICHE_AVIATION_JET_PROMO_RE.test(hay)) {
    return {
      shortcode: reel.shortcode,
      verified_niche: 'automotive',
      confidence: 0.85,
      is_shock_or_graphic: false,
      fits_clusters: mapCanonicalNicheToDefaultClusters('automotive'),
      source: 'deterministic_fallback',
    };
  }
  if (OFF_NICHE_COLLEGE_GREETING_RE.test(hay) || OFF_NICHE_TATTOO_RE.test(hay)) {
    return {
      shortcode: reel.shortcode,
      verified_niche: 'entertainment_lifestyle',
      confidence: 0.85,
      is_shock_or_graphic: false,
      fits_clusters: mapCanonicalNicheToDefaultClusters('entertainment_lifestyle'),
      source: 'deterministic_fallback',
    };
  }

  // First check user's target canonical niches if provided (so ambiguous overlap prefers verified target craft)
  const targetCanonicals = mapClustersToCanonicalNiches(targetClusters);
  for (const niche of targetCanonicals) {
    if (niche === 'medical_shock' || niche === 'other') continue;
    if (hasPositiveNicheEvidence(reel, [niche])) {
      return {
        shortcode: reel.shortcode,
        verified_niche: niche,
        confidence: 0.78,
        is_shock_or_graphic: false,
        fits_clusters: mapCanonicalNicheToDefaultClusters(niche),
        source: 'deterministic_fallback',
      };
    }
  }

  // Otherwise scan all canonical niches in priority order
  const scanOrder: Array<Exclude<CanonicalVerifiedNiche, 'medical_shock' | 'other'>> = [
    'filmmaking',
    'fitness',
    'business_marketing',
    'creator_growth',
    'tech_ai',
    'cooking_food',
    'travel_vanlife',
    'interior_home',
    'beauty_skincare',
    'fashion_style',
    'automotive',
    'finance',
    'entertainment_lifestyle',
  ];

  for (const niche of scanOrder) {
    const pattern = POSITIVE_NICHE_PATTERNS[niche];
    if (pattern && pattern.test(hay)) {
      return {
        shortcode: reel.shortcode,
        verified_niche: niche,
        confidence: 0.76,
        is_shock_or_graphic: false,
        fits_clusters: mapCanonicalNicheToDefaultClusters(niche),
        source: 'deterministic_fallback',
      };
    }
  }

  return {
    shortcode: reel.shortcode,
    verified_niche: 'other',
    confidence: 0.65,
    is_shock_or_graphic: false,
    fits_clusters: ['other'],
    source: 'deterministic_fallback',
  };
}

function buildBatchNicheClassifierPrompt(reels: NicheClassifiableReel[]): string {
  const compactItems = reels.map((r) => {
    const rawText = [r.title, r.caption].filter(Boolean).join(' — ').replace(/\s+/g, ' ').trim();
    const hashtags = extractHashtags(rawText);
    return {
      shortcode: r.shortcode,
      handle: normalizeInstagramHandle(r.creator_handle || '') || 'unknown',
      caption: rawText.slice(0, 220),
      hashtags,
    };
  });

  return [
    'You are a strict topical niche classifier for an Instagram Reels creator research database.',
    `Allowed verified_niche values ONLY: ${CANONICAL_VERIFIED_NICHES.join(', ')}`,
    '',
    'Strict classification rules:',
    '- Assign the TRUE primary niche of each reel based ONLY on handle, caption, and hashtags. Never guess "filmmaking" unless the reel is genuinely about filmmaking, cinematography, camera gear/lighting, video editing, color grading, sound design, or documentary craft.',
    '- Bathroom renovations, home remodels, interior design, tile/shower builds -> "interior_home".',
    '- College/university holiday greetings, tattoo sessions, mom/parenting vlogs -> "entertainment_lifestyle" or "other".',
    '- Private jets/aviation/cars -> "automotive".',
    '- Podiatry, toenails, ingrown nails, pimple popping, earwax, dermatology extractions, gore, or medical shock-bait -> MUST set verified_niche="medical_shock" AND is_shock_or_graphic=true.',
    '- is_low_craft: true ONLY for repost spam, text-only meme dumps, giveaway bait, or off-topic junk with zero creator craft; otherwise false.',
    '- fits_clusters: 1-2 lowercase hyphenated cluster slugs matching the TRUE niche (e.g. ["solo-filmmaking", "cinematic-storytelling"] for filmmaking, ["fitness-performance"] for fitness, ["interior-home"] for interior_home, ["medical-shock"] for medical_shock).',
    '',
    'Return ONLY a JSON object: { "items": [{ "shortcode": string, "verified_niche": string, "confidence": number, "is_shock_or_graphic": boolean, "is_low_craft": boolean, "fits_clusters": string[] }] }.',
    '',
    `Reels to classify (${compactItems.length}):`,
    JSON.stringify(compactItems),
  ].join('\n');
}

function extractResponseText(response: unknown): string {
  if (!response || typeof response !== 'object') return '';
  const rec = response as Record<string, unknown>;
  if (typeof rec.text === 'string' && rec.text.trim()) return rec.text;
  const candidates = Array.isArray(rec.candidates) ? rec.candidates : [];
  for (const cand of candidates) {
    const content =
      cand && typeof cand === 'object' ? (cand as Record<string, unknown>).content : null;
    const parts =
      content &&
      typeof content === 'object' &&
      Array.isArray((content as Record<string, unknown>).parts)
        ? ((content as Record<string, unknown>).parts as Array<Record<string, unknown>>)
        : [];
    const joined = parts
      .map((p) => (typeof p?.text === 'string' ? p.text : ''))
      .filter(Boolean)
      .join('\n');
    if (joined.trim()) return joined;
  }
  return '';
}

function parseBatchNicheResponse(
  raw: string | Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>> }
): Map<string, Omit<NicheClassificationItem, 'source'>> {
  const out = new Map<string, Omit<NicheClassificationItem, 'source'>>();

  let rawItems: Array<Record<string, unknown>> = [];
  if (Array.isArray(raw)) {
    rawItems = raw;
  } else if (raw && typeof raw === 'object' && Array.isArray(raw.items)) {
    rawItems = raw.items;
  } else if (typeof raw === 'string') {
    const trimmed = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!trimmed) return out;
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const objMatch = trimmed.match(/\{[\s\S]*\}/);
      const arrMatch = trimmed.match(/\[[\s\S]*\]/);
      const candidate = objMatch?.[0] || arrMatch?.[0];
      if (candidate) {
        try {
          parsed = JSON.parse(candidate);
        } catch {
          return out;
        }
      }
    }
    if (Array.isArray(parsed)) {
      rawItems = parsed as Array<Record<string, unknown>>;
    } else if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      if (Array.isArray(rec.items)) {
        rawItems = rec.items as Array<Record<string, unknown>>;
      } else if (Array.isArray(rec.results)) {
        rawItems = rec.results as Array<Record<string, unknown>>;
      }
    }
  }

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const shortcode = String(entry.shortcode || '').trim();
    if (!shortcode) continue;

    const rawNiche = normalizeCanonicalNiche(entry.verified_niche) ?? 'other';
    const isShock = Boolean(entry.is_shock_or_graphic) || rawNiche === 'medical_shock';
    const verifiedNiche: CanonicalVerifiedNiche = isShock ? 'medical_shock' : rawNiche;
    const confidence = clampConfidence(entry.confidence, 0.75);
    const fitsRaw = Array.isArray(entry.fits_clusters) ? entry.fits_clusters : [];
    const cleanFits = Array.from(
      new Set(
        fitsRaw
          .map((c) =>
            String(c || '')
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9-]+/g, '-')
              .replace(/^-+|-+$/g, '')
          )
          .filter(Boolean)
      )
    ).slice(0, 4);

    const isLowCraft = typeof entry.is_low_craft === 'boolean' ? entry.is_low_craft : undefined;
    const rawLang =
      typeof entry.language === 'string' && entry.language.trim()
        ? entry.language.trim().toLowerCase().slice(0, 8)
        : undefined;
    const rawFormat =
      typeof entry.video_format === 'string' && entry.video_format.trim()
        ? entry.video_format.trim().toLowerCase().slice(0, 40)
        : undefined;

    out.set(shortcode, {
      shortcode,
      verified_niche: verifiedNiche,
      confidence,
      is_shock_or_graphic: isShock,
      ...(isLowCraft !== undefined ? { is_low_craft: isLowCraft } : {}),
      ...(rawLang ? { language: rawLang } : {}),
      ...(rawFormat ? { video_format: rawFormat } : {}),
      fits_clusters:
        cleanFits.length > 0 && !isShock
          ? cleanFits
          : mapCanonicalNicheToDefaultClusters(verifiedNiche),
    });
  }

  return out;
}

function hasVertexCredentialsConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_VERTEX_CREDENTIALS_JSON ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      process.env.GCP_SERVICE_ACCOUNT_JSON ||
      process.env.VERTEX_AI_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT
  );
}

/**
 * Persists batch niche classifications to `public.global_reels` (and removes contradicting
 * `niche_clusters` from `public.global_creators` when a creator's verified niche conflicts).
 */
export async function persistNicheClassificationsToSupabase(
  supabase: SupabaseClient | null,
  reels: NicheClassifiableReel[],
  classifications: NicheClassificationItem[]
): Promise<void> {
  if (!supabase || classifications.length === 0) return;
  const nowIso = new Date().toISOString();
  const reelByCode = new Map(reels.map((r) => [r.shortcode, r]));

  // Track creator handles whose verified niche contradicts their old clusters
  const creatorVerifiedMap = new Map<string, { niche: CanonicalVerifiedNiche; isShock: boolean }>();

  for (const item of classifications) {
    const overwriteClusters =
      item.is_shock_or_graphic || item.confidence >= NICHE_OVERWRITE_CLUSTERS_MIN_CONFIDENCE;
    const canonicalClusters =
      item.is_shock_or_graphic
        ? ['medical-shock']
        : item.fits_clusters.length > 0
          ? item.fits_clusters
          : mapCanonicalNicheToDefaultClusters(item.verified_niche);

    const updatePayload: Record<string, unknown> = {
      verified_niche: item.verified_niche,
      niche_confidence: item.confidence,
      is_shock_or_graphic: item.is_shock_or_graphic,
      updated_at: nowIso,
      ...(overwriteClusters
        ? {
            niche_clusters: canonicalClusters,
            niche_tags: canonicalClusters,
          }
        : {}),
    };

    try {
      const { error } = await supabase
        .from('global_reels')
        .update(updatePayload)
        .eq('shortcode', item.shortcode);
      if (error) {
        console.warn(
          `[NicheClassifier] Failed to update global_reels for ${item.shortcode}:`,
          error.message
        );
      }
    } catch (err) {
      console.warn(
        `[NicheClassifier] Unexpected error updating global_reels for ${item.shortcode}:`,
        err instanceof Error ? err.message : String(err)
      );
    }

    if (overwriteClusters) {
      const sourceReel = reelByCode.get(item.shortcode);
      const handle = normalizeInstagramHandle(sourceReel?.creator_handle || '');
      if (handle) {
        creatorVerifiedMap.set(handle, {
          niche: item.verified_niche,
          isShock: item.is_shock_or_graphic,
        });
      }
    }
  }

  // Clean contradicting niche_clusters from `global_creators`
  for (const [handle, info] of creatorVerifiedMap.entries()) {
    try {
      const { data: existingCreator } = await supabase
        .from('global_creators')
        .select('handle, niche_clusters, niche_tags')
        .eq('handle', handle)
        .maybeSingle();

      if (!existingCreator || typeof existingCreator !== 'object') continue;
      const rec = existingCreator as {
        niche_clusters?: string[] | null;
        niche_tags?: string[] | null;
      };
      const existingClusters = Array.isArray(rec.niche_clusters)
        ? rec.niche_clusters
        : Array.isArray(rec.niche_tags)
          ? rec.niche_tags
          : [];
      if (existingClusters.length === 0) continue;

      const keptClusters = info.isShock
        ? []
        : existingClusters.filter((cluster) => {
            const clusterCanonical = normalizeCanonicalNiche(cluster);
            // Remove any cluster whose canonical niche contradicts the creator's verified niche
            return !clusterCanonical || clusterCanonical === info.niche;
          });

      if (keptClusters.length !== existingClusters.length) {
        const nextClusters = info.isShock
          ? ['medical-shock']
          : keptClusters.length > 0
            ? keptClusters
            : mapCanonicalNicheToDefaultClusters(info.niche);
        await supabase
          .from('global_creators')
          .update({
            niche_clusters: nextClusters,
            niche_tags: nextClusters,
            updated_at: nowIso,
          })
          .eq('handle', handle);
      }
    } catch {
      // Best-effort creator cluster cleanup must never abort classification
    }
  }
}

/**
 * Single-call batch Vertex AI (`gemini-3.8-flash`, `thinkingLevel: 'low'`, strict 10s AbortController timeout)
 * niche & shock classifier for up to 25 reels.
 *
 * - Deterministically flags shock/gross/podiatry reels regardless of AI output.
 * - Falls back cleanly to deterministic `classifyReelNicheDeterministic` if Vertex AI times out,
 *   errors, or is unconfigured.
 * - Optionally persists `verified_niche`, `niche_confidence`, `is_shock_or_graphic`, and cleaned
 *   `niche_clusters` to `global_reels` & `global_creators`.
 */
export async function classifyReelsNicheBatch(
  reels: NicheClassifiableReel[],
  deps?: NicheClassifierDependencies
): Promise<NicheClassificationItem[]> {
  if (!Array.isArray(reels) || reels.length === 0) return [];

  const maxItems = Math.max(
    1,
    Math.min(NICHE_CLASSIFIER_BATCH_MAX, deps?.maxItems ?? NICHE_CLASSIFIER_BATCH_MAX)
  );
  const timeoutMs = Math.max(
    500,
    Math.min(15_000, deps?.timeoutMs ?? NICHE_CLASSIFIER_TIMEOUT_MS)
  );
  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient();
  const persistToDb = deps?.persistToDb !== false;

  // Deduplicate batch up to 25 items
  const batch: NicheClassifiableReel[] = [];
  const seen = new Set<string>();
  for (const r of reels) {
    const code = String(r.shortcode || '').trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    batch.push(r);
    if (batch.length >= maxItems) break;
  }
  if (batch.length === 0) return [];

  // Separate deterministic shock reels (always flagged immediately) from AI batch candidates
  const resultsByCode = new Map<string, NicheClassificationItem>();
  const aiQueue: NicheClassifiableReel[] = [];
  for (const r of batch) {
    if (isShockOrGraphicReel(r)) {
      resultsByCode.set(r.shortcode, {
        shortcode: r.shortcode,
        verified_niche: 'medical_shock',
        confidence: 0.98,
        is_shock_or_graphic: true,
        fits_clusters: ['medical-shock'],
        source: 'deterministic_fallback',
      });
    } else {
      aiQueue.push(r);
    }
  }

  // Single-call Vertex AI batch classification
  if (aiQueue.length > 0 && (deps?.modelImpl || hasVertexCredentialsConfigured())) {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }, timeoutMs);

    try {
      const prompt = buildBatchNicheClassifierPrompt(aiQueue);
      let rawOutput: string | Array<Record<string, unknown>> | { items?: Array<Record<string, unknown>> };

      if (deps?.modelImpl) {
        rawOutput = await deps.modelImpl({
          model: TIER_2_CREATIVE_MODEL,
          provider: 'vertex_ai',
          thinkingLevel: 'low',
          prompt,
          signal: controller.signal,
          timeoutMs,
        });
      } else {
        const routed = await executeRoutedGenerateContent({
          task: 'title-tag-extract',
          provider: 'vertex_ai',
          singleModelProbe: {
            model: TIER_2_CREATIVE_MODEL,
            thinkingLevel: 'low',
          },
          signal: controller.signal,
          timeoutMs,
          disableCrossProviderFailover: true,
          params: {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            config: {
              temperature: 0.1,
              maxOutputTokens: 4096,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  items: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        shortcode: { type: Type.STRING },
                        verified_niche: { type: Type.STRING },
                        confidence: { type: Type.NUMBER },
                        is_shock_or_graphic: { type: Type.BOOLEAN },
                        is_low_craft: { type: Type.BOOLEAN },
                        fits_clusters: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                      },
                      required: [
                        'shortcode',
                        'verified_niche',
                        'confidence',
                        'is_shock_or_graphic',
                        'fits_clusters',
                      ],
                    },
                  },
                },
                required: ['items'],
              },
            },
          },
        });
        rawOutput = extractResponseText(routed.response);
      }

      const parsedMap = parseBatchNicheResponse(rawOutput);
      for (const reel of aiQueue) {
        const aiItem = parsedMap.get(reel.shortcode);
        if (aiItem) {
          // Double-check deterministic shock guard even on AI output
          const shock = aiItem.is_shock_or_graphic || isShockOrGraphicReel(reel);
          resultsByCode.set(reel.shortcode, {
            ...aiItem,
            verified_niche: shock ? 'medical_shock' : aiItem.verified_niche,
            is_shock_or_graphic: shock,
            fits_clusters: shock ? ['medical-shock'] : aiItem.fits_clusters,
            source: 'ai_batch',
          });
        }
      }
    } catch (err) {
      console.warn(
        '[NicheClassifier] Batch Vertex AI classification failed; falling back deterministically:',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      clearTimeout(timer);
    }
  }

  // Deterministic fallback for any reel not classified by Vertex AI
  for (const reel of batch) {
    if (!resultsByCode.has(reel.shortcode)) {
      resultsByCode.set(
        reel.shortcode,
        classifyReelNicheDeterministic(reel, deps?.targetClusters)
      );
    }
  }

  const orderedResults = batch
    .map((r) => resultsByCode.get(r.shortcode))
    .filter((item): item is NicheClassificationItem => Boolean(item));

  if (persistToDb && supabase && orderedResults.length > 0) {
    await persistNicheClassificationsToSupabase(supabase, batch, orderedResults);
  }

  return orderedResults;
}

/**
 * Strictly fire-and-forget, single-flight, cooldown-throttled background niche verification backfill.
 * Processes up to 25 `verified_niche IS NULL` rows per cycle via ONE `classifyReelsNicheBatch` call
 * so legacy mis-stamped `global_reels` rows self-clean automatically with zero feed read latency.
 */
export function triggerBackgroundNicheBackfill(
  deps?: NicheClassifierDependencies & {
    priorityReels?: NicheClassifiableReel[];
    forceBypassCooldown?: boolean;
  }
): { triggered: boolean; promise: Promise<NicheClassificationItem[]> | null } {
  if (inFlightNicheBackfillPromise) {
    return { triggered: true, promise: inFlightNicheBackfillPromise };
  }
  const now = Date.now();
  if (!deps?.forceBypassCooldown && now - lastNicheBackfillAtMs < NICHE_BACKFILL_COOLDOWN_MS) {
    return { triggered: false, promise: null };
  }

  const supabase = deps?.supabase !== undefined ? deps.supabase : getSupabaseAdminClient();
  if (!supabase && (!deps?.priorityReels || deps.priorityReels.length === 0)) {
    return { triggered: false, promise: null };
  }

  lastNicheBackfillAtMs = now;
  const maxItems = Math.max(
    1,
    Math.min(NICHE_CLASSIFIER_BATCH_MAX, deps?.maxItems ?? NICHE_CLASSIFIER_BATCH_MAX)
  );

  const runPromise = (async (): Promise<NicheClassificationItem[]> => {
    const claimedCodes: string[] = [];
    try {
      const queue: NicheClassifiableReel[] = [];
      const seen = new Set<string>();

      // Prioritize unverified candidate rows just observed on the active user's cluster
      for (const row of deps?.priorityReels || []) {
        const code = String(row.shortcode || '').trim();
        if (!code || seen.has(code) || row.verified_niche || inFlightNicheShortcodes.has(code)) {
          continue;
        }
        seen.add(code);
        queue.push(row);
        if (queue.length >= maxItems) break;
      }

      // Fill remaining slots up to 25 from `global_reels WHERE verified_niche IS NULL`
      if (queue.length < maxItems && supabase) {
        try {
          const { data, error } = await supabase
            .from('global_reels')
            .select(
              'shortcode, creator_handle, title, caption, niche_clusters, niche_tags, verified_niche, niche_confidence, is_shock_or_graphic'
            )
            .is('verified_niche', null)
            .order('views', { ascending: false, nullsFirst: false })
            .limit(maxItems);

          if (!error && Array.isArray(data)) {
            for (const row of data as unknown as NicheClassifiableReel[]) {
              const code = String(row.shortcode || '').trim();
              if (!code || seen.has(code) || row.verified_niche || inFlightNicheShortcodes.has(code)) {
                continue;
              }
              seen.add(code);
              queue.push(row);
              if (queue.length >= maxItems) break;
            }
          }
        } catch {
          // Non-fatal if DB query fails in background
        }
      }

      if (queue.length === 0) return [];
      for (const item of queue) {
        inFlightNicheShortcodes.add(item.shortcode);
        claimedCodes.push(item.shortcode);
      }

      return await classifyReelsNicheBatch(queue, {
        ...deps,
        supabase,
        maxItems,
        persistToDb: true,
      });
    } catch (err) {
      console.warn(
        '[NicheClassifier] Background niche backfill warning:',
        err instanceof Error ? err.message : String(err)
      );
      return [];
    } finally {
      for (const code of claimedCodes) {
        inFlightNicheShortcodes.delete(code);
      }
      inFlightNicheBackfillPromise = null;
    }
  })();

  inFlightNicheBackfillPromise = runPromise;
  void runPromise.catch(() => undefined);
  return { triggered: true, promise: runPromise };
}
