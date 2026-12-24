import { Type } from '@google/genai';
import {
  CANONICAL_VIDEO_RADAR_FORMAT_IDS,
  attachCachedFormatsToSearchTags,
  classifyReelVideoFormat,
  isVideoRadarFormatId,
  normalizeVideoRadarFormat,
  type ClassifiableReelLike,
  type VideoRadarFormatId,
} from '../src/utils/videoRadarFormats.ts';
import {
  FAST_STRUCTURED_LITE_MODEL,
  executeRoutedGenerateContent,
} from '../src/services/aiRouter.ts';

export const TRIAGE_MODEL = FAST_STRUCTURED_LITE_MODEL; // 'gemini-3.1-flash-lite'
export const TRIAGE_MAX_BATCH_SIZE = 35;
export const TRIAGE_MIN_RELEVANCE_SCORE = 65;

export type TriageDetectedLanguage =
  | 'en'
  | 'de'
  | 'es'
  | 'fr'
  | 'ro'
  | 'it'
  | 'pt'
  | 'ru'
  | 'hi'
  | 'hinglish'
  | 'id'
  | 'ar'
  | 'other';

export const ALLOWED_TRIAGE_LANGUAGES: readonly TriageDetectedLanguage[] = [
  'en',
  'de',
  'es',
  'fr',
  'ro',
  'it',
  'pt',
  'ru',
  'hi',
  'hinglish',
  'id',
  'ar',
  'other',
] as const;

const ALLOWED_TRIAGE_LANGUAGE_SET = new Set<string>(ALLOWED_TRIAGE_LANGUAGES);

export type TriagePresenterPersona =
  | 'female'
  | 'male'
  | 'couple'
  | 'faceless'
  | 'group'
  | 'unknown';

export const ALLOWED_TRIAGE_PRESENTER_PERSONAS: readonly TriagePresenterPersona[] = [
  'female',
  'male',
  'couple',
  'faceless',
  'group',
  'unknown',
] as const;

const ALLOWED_TRIAGE_PRESENTER_PERSONA_SET = new Set<string>(ALLOWED_TRIAGE_PRESENTER_PERSONAS);

export function normalizeTriagePresenterPersona(raw: unknown): TriagePresenterPersona {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  if (ALLOWED_TRIAGE_PRESENTER_PERSONA_SET.has(s)) {
    return s as TriagePresenterPersona;
  }
  if (s === 'woman' || s === 'girl' || s === 'mom') return 'female';
  if (s === 'man' || s === 'guy' || s === 'dad') return 'male';
  if (s === 'duo' || s === 'pair' || s === 'husband_wife' || s === 'couple_duo') return 'couple';
  if (s === 'brand' || s === 'faceless_brand' || s === 'text_only') return 'faceless';
  return 'unknown';
}

export function evaluatePersonaFit(
  detectedPersona: TriagePresenterPersona | null | undefined,
  targetPersona: string | null | undefined
): 'match' | 'neutral' | 'mismatch' {
  const target = String(targetPersona || 'any').trim().toLowerCase();
  if (!target || target === 'any') return 'neutral';
  const detected = normalizeTriagePresenterPersona(detectedPersona);
  if (detected === 'unknown') return 'neutral';
  if (detected === target) return 'match';
  if (detected === 'group') return 'neutral';
  if (detected === 'couple' && (target === 'female' || target === 'male')) return 'neutral';
  return 'mismatch';
}

export interface TriageReelInput {
  shortcode: string;
  username?: string | null;
  creatorFullName?: string | null;
  creatorBio?: string | null;
  caption?: string | null;
  title?: string | null;
  transcriptSnippet?: string | null;
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  search_tags?: string[] | null;
  niche_tags?: string[] | null;
  trend_keywords?: string[] | null;
  video_format?: string | null;
  format_source?: string | null;
  audio_title?: string | null;
  audio_artist?: string | null;
  audio_is_original?: boolean | null;
  duration_sec?: number | null;
}

export interface RawTriageModelItem {
  shortcode: string;
  relevanceScore: number;
  detectedLanguage: TriageDetectedLanguage;
  isSpamOrBait: boolean;
  canonicalFormat: VideoRadarFormatId;
  presenterPersona?: TriagePresenterPersona;
}

export interface TriageReelDecision extends RawTriageModelItem {
  admitted: boolean;
  rejectReason?: 'low_relevance' | 'spam_or_bait' | 'language_mismatch';
  source: 'ai_flash_lite' | 'cached_tags' | 'deterministic_fallback';
}

export interface ParsedTriageTags {
  relevanceScore: number | null;
  detectedLanguage: TriageDetectedLanguage | null;
  isSpamOrBait: boolean | null;
  presenterPersona: TriagePresenterPersona | null;
  isTriaged: boolean;
}

export interface TriageModelCallerPayload {
  model: typeof TRIAGE_MODEL;
  targetNichePillars: string[];
  targetLanguage: string;
  candidates: Array<{
    shortcode: string;
    username: string;
    creatorBio: string;
    caption: string;
    transcriptSnippet: string;
    views: number;
    likes: number;
    comments: number;
  }>;
}

export type TriageModelCaller = (
  payload: TriageModelCallerPayload
) => Promise<RawTriageModelItem[]>;

export interface TriageReelsBatchOptions {
  targetNichePillars: string[];
  targetLanguage?: string | null;
  /** Optional custom model caller for deterministic testing or DI. */
  modelCaller?: TriageModelCaller;
  /** If true, skips LLM invocation and runs deterministic fallback only (0ms, $0). */
  deterministicOnly?: boolean;
  /** If true, re-triages even if cached `lang:`/`rel:` tags already exist. */
  forceRetriage?: boolean;
}

export interface TriageReelsBatchResult {
  decisions: Map<string, TriageReelDecision>;
  admittedShortcodes: string[];
  rejectedShortcodes: string[];
  modelCallsMade: number;
  cachedTagHits: number;
  fallbackCount: number;
}

export interface CandidateCreatorVerificationInput {
  handle: string;
  fullName?: string | null;
  bio?: string | null;
  followersCount?: number | null;
  sampleCaption?: string | null;
}

export interface CandidateCreatorVerificationDecision {
  handle: string;
  admitted: boolean;
  relevanceScore: number;
  detectedLanguage: TriageDetectedLanguage;
  isSpamOrBait: boolean;
  presenterPersona?: TriagePresenterPersona;
  personaFit?: 'match' | 'neutral' | 'mismatch';
  rejectReason?: 'low_relevance' | 'spam_or_bait' | 'language_mismatch';
  source: 'ai_flash_lite' | 'deterministic_fallback';
}

const LANG_TAG_PREFIX = 'lang:';
const REL_TAG_PREFIX = 'rel:';
const SPAM_TAG_PREFIX = 'spam:';
export const PRESENTER_TAG_PREFIX = 'presenter:';

// ============================================================================
// 1. MULTI-PILLAR SPLITTING & LANGUAGE NORMALIZATION
// ============================================================================

const PILLAR_NOISE_WORDS = new Set([
  'content',
  'creator',
  'creators',
  'general',
  'other',
  'misc',
  'viral',
  'reels',
  'videos',
]);

/**
 * Splits compound niche strings (`"Filmmaking + Fitness"`, `"Fitness | Mobility / Strength"`,
 * `"B2B SaaS, Sales & Marketing"`) into clean, distinct creator pillars so every pillar
 * gets targeted craft queries and fair relevance matching.
 */
export function splitMultiPillarNiches(
  inputs: Array<string | null | undefined> | string | null | undefined
): string[] {
  const rawList = Array.isArray(inputs) ? inputs : [inputs];
  const seen = new Set<string>();
  const pillars: string[] = [];

  for (const entry of rawList) {
    const raw = String(entry || '').trim();
    if (!raw) continue;
    const chunks = raw
      .split(/\s*(?:\+|\||\/|,|;|&|\band\b)\s*/i)
      .map((chunk) =>
        chunk
          .replace(/[_-]+/g, ' ')
          .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter((chunk) => chunk.length >= 2);

    for (const chunk of chunks) {
      const lower = chunk.toLowerCase();
      if (PILLAR_NOISE_WORDS.has(lower)) continue;
      if (!seen.has(lower)) {
        seen.add(lower);
        pillars.push(chunk);
      }
    }
  }

  return pillars.slice(0, 8);
}

/**
 * Normalizes any target language setting (`"English"`, `"en-US"`, `"German"`, `"All"`, etc.)
 * into either `'all'` (no language restriction) or a canonical `TriageDetectedLanguage`.
 */
export function normalizeTriageTargetLanguage(
  raw?: string | null
): 'all' | TriageDetectedLanguage {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase();
  if (
    !cleaned ||
    cleaned === 'all' ||
    cleaned === 'any' ||
    cleaned === 'global' ||
    cleaned === 'auto' ||
    cleaned === 'all languages'
  ) {
    return 'all';
  }
  if (
    cleaned === 'en' ||
    cleaned === 'eng' ||
    cleaned === 'english' ||
    cleaned.startsWith('en-') ||
    cleaned.startsWith('en_')
  ) {
    return 'en';
  }
  if (
    cleaned === 'de' ||
    cleaned === 'deu' ||
    cleaned === 'ger' ||
    cleaned === 'german' ||
    cleaned === 'deutsch' ||
    cleaned.startsWith('de-') ||
    cleaned.startsWith('de_')
  ) {
    return 'de';
  }
  if (
    cleaned === 'es' ||
    cleaned === 'spa' ||
    cleaned === 'spanish' ||
    cleaned === 'español' ||
    cleaned === 'espanol' ||
    cleaned.startsWith('es-')
  ) {
    return 'es';
  }
  if (
    cleaned === 'fr' ||
    cleaned === 'fra' ||
    cleaned === 'french' ||
    cleaned === 'français' ||
    cleaned === 'francais' ||
    cleaned.startsWith('fr-')
  ) {
    return 'fr';
  }
  if (
    cleaned === 'ro' ||
    cleaned === 'ron' ||
    cleaned === 'romanian' ||
    cleaned === 'română' ||
    cleaned === 'romana' ||
    cleaned.startsWith('ro-')
  ) {
    return 'ro';
  }
  if (
    cleaned === 'pt' ||
    cleaned === 'por' ||
    cleaned === 'portuguese' ||
    cleaned === 'português' ||
    cleaned === 'portugues' ||
    cleaned.startsWith('pt-')
  ) {
    return 'pt';
  }
  if (
    cleaned === 'it' ||
    cleaned === 'ita' ||
    cleaned === 'italian' ||
    cleaned === 'italiano' ||
    cleaned.startsWith('it-')
  ) {
    return 'it';
  }
  if (
    cleaned === 'ru' ||
    cleaned === 'rus' ||
    cleaned === 'russian' ||
    cleaned.includes('русск') ||
    cleaned.startsWith('ru-')
  ) {
    return 'ru';
  }
  if (cleaned === 'hi' || cleaned === 'hindi' || cleaned.startsWith('hi-')) {
    return 'hi';
  }
  if (cleaned === 'hinglish') return 'hinglish';
  if (cleaned === 'id' || cleaned === 'indonesian' || cleaned === 'bahasa') return 'id';
  if (cleaned === 'ar' || cleaned === 'arabic') return 'ar';
  return 'other';
}

export function normalizeDetectedTriageLanguage(raw: unknown): TriageDetectedLanguage {
  const s = String(raw || '')
    .trim()
    .toLowerCase();
  if (ALLOWED_TRIAGE_LANGUAGE_SET.has(s)) {
    return s as TriageDetectedLanguage;
  }
  const normalized = normalizeTriageTargetLanguage(s);
  return normalized === 'all' ? 'other' : normalized;
}

export function isSocialMediaMarketingNiche(pillars: string[]): boolean {
  const joined = pillars.join(' ').toLowerCase();
  return /\b(social\s+media|instagram\s+(?:growth|marketing|seo)|creator\s+economy|content\s+marketing|viral\s+marketing|growth\s+marketing|digital\s+marketing|tiktok\s+growth|youtube\s+growth|smma|influencer\s+marketing)\b/i.test(
    joined
  );
}

// ============================================================================
// 2. PERSISTED TAG READ / WRITE HELPERS ($0 REPEAT COST)
// ============================================================================

export function extractPresenterPersonaFromTags(
  tags?: string[] | null
): TriagePresenterPersona | null {
  if (!Array.isArray(tags) || tags.length === 0) return null;
  for (const raw of tags) {
    const t = String(raw || '').trim().toLowerCase();
    if (t.startsWith(PRESENTER_TAG_PREFIX)) {
      return normalizeTriagePresenterPersona(t.slice(PRESENTER_TAG_PREFIX.length));
    }
  }
  return null;
}

export function extractTriageMetadataFromTags(
  tags?: string[] | null
): ParsedTriageTags {
  if (!Array.isArray(tags) || tags.length === 0) {
    return {
      relevanceScore: null,
      detectedLanguage: null,
      isSpamOrBait: null,
      presenterPersona: null,
      isTriaged: false,
    };
  }
  let relevanceScore: number | null = null;
  let detectedLanguage: TriageDetectedLanguage | null = null;
  let isSpamOrBait: boolean | null = null;
  let presenterPersona: TriagePresenterPersona | null = null;

  for (const raw of tags) {
    const t = String(raw || '').trim().toLowerCase();
    if (!t) continue;
    if (t.startsWith(LANG_TAG_PREFIX)) {
      detectedLanguage = normalizeDetectedTriageLanguage(t.slice(LANG_TAG_PREFIX.length));
    } else if (t.startsWith(REL_TAG_PREFIX)) {
      const parsed = Number.parseInt(t.slice(REL_TAG_PREFIX.length), 10);
      if (Number.isFinite(parsed)) {
        relevanceScore = Math.max(0, Math.min(100, parsed));
      }
    } else if (t === 'spam:true' || t === 'spam:1') {
      isSpamOrBait = true;
    } else if (t === 'spam:false' || t === 'spam:0') {
      isSpamOrBait = false;
    } else if (t.startsWith(PRESENTER_TAG_PREFIX)) {
      presenterPersona = normalizeTriagePresenterPersona(t.slice(PRESENTER_TAG_PREFIX.length));
    }
  }

  return {
    relevanceScore,
    detectedLanguage,
    isSpamOrBait,
    presenterPersona,
    isTriaged: relevanceScore !== null && detectedLanguage !== null,
  };
}

export function isAlreadyTriagedReel(reel: {
  search_tags?: string[] | null;
}): boolean {
  return extractTriageMetadataFromTags(reel.search_tags).isTriaged;
}

export function attachTriageTagsToSearchTags(
  existingTags: string[] | null | undefined,
  decision: Pick<
    RawTriageModelItem,
    'relevanceScore' | 'detectedLanguage' | 'isSpamOrBait' | 'canonicalFormat' | 'presenterPersona'
  >
): string[] {
  const cleaned = (Array.isArray(existingTags) ? existingTags : []).filter((tag) => {
    const lower = String(tag || '').trim().toLowerCase();
    return (
      lower.length > 0 &&
      !lower.startsWith(LANG_TAG_PREFIX) &&
      !lower.startsWith(REL_TAG_PREFIX) &&
      !lower.startsWith(SPAM_TAG_PREFIX) &&
      !lower.startsWith(PRESENTER_TAG_PREFIX)
    );
  });

  const clampedRel = Math.max(0, Math.min(100, Math.round(decision.relevanceScore)));
  cleaned.push(`${LANG_TAG_PREFIX}${decision.detectedLanguage}`);
  cleaned.push(`${REL_TAG_PREFIX}${clampedRel}`);
  if (decision.isSpamOrBait) {
    cleaned.push('spam:true');
  }
  const normalizedPresenter = normalizeTriagePresenterPersona(decision.presenterPersona);
  cleaned.push(`${PRESENTER_TAG_PREFIX}${normalizedPresenter}`);

  return attachCachedFormatsToSearchTags(cleaned, {
    primaryFormat: decision.canonicalFormat,
  });
}

export function applyTriageDecisionToReel<
  T extends {
    search_tags?: string[] | null;
    video_format?: string | null;
    format_source?: string | null;
    format_confidence?: number | null;
  },
>(reel: T, decision: TriageReelDecision): T {
  const nextTags = attachTriageTagsToSearchTags(reel.search_tags, decision);
  const preserveVisionFormat = reel.format_source === 'ai_vision' && isVideoRadarFormatId(reel.video_format);
  return {
    ...reel,
    search_tags: nextTags,
    video_format: preserveVisionFormat ? reel.video_format : decision.canonicalFormat,
    format_source: preserveVisionFormat
      ? 'ai_vision'
      : decision.source === 'ai_flash_lite'
        ? 'ai_text'
        : reel.format_source || 'heuristic',
    format_confidence: preserveVisionFormat
      ? reel.format_confidence ?? 0.92
      : decision.source === 'ai_flash_lite'
        ? 0.84
        : Math.max(Number(reel.format_confidence || 0), 0.68),
  };
}

// ============================================================================
// 3. HARD ADMISSION RULES
// ============================================================================

export function evaluateTriageAdmission(
  item: Pick<RawTriageModelItem, 'relevanceScore' | 'detectedLanguage' | 'isSpamOrBait'>,
  targetLanguage?: string | null
): { admitted: boolean; rejectReason?: 'low_relevance' | 'spam_or_bait' | 'language_mismatch' } {
  if (item.isSpamOrBait) {
    return { admitted: false, rejectReason: 'spam_or_bait' };
  }
  const normalizedTarget = normalizeTriageTargetLanguage(targetLanguage);
  if (normalizedTarget !== 'all') {
    if (item.detectedLanguage !== normalizedTarget) {
      return { admitted: false, rejectReason: 'language_mismatch' };
    }
  }
  if (item.relevanceScore < TRIAGE_MIN_RELEVANCE_SCORE) {
    return { admitted: false, rejectReason: 'low_relevance' };
  }
  return { admitted: true };
}

// ============================================================================
// 4. DETERMINISTIC LANGUAGE, HINGLISH, SPAM, HOMONYM & NICHE-PILLAR GUARD
// ============================================================================

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const OTHER_INDIC_RE = /[\u0980-\u0D7F]/; // Bengali, Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam
const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const CYRILLIC_RE = /[\u0400-\u04FF]/;
const CJK_RE = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/;
const THAI_HEBREW_GREEK_RE = /[\u0E00-\u0E7F\u0590-\u05FF\u0370-\u03FF]/;

/**
 * High-precision Romanized Hindi / Hinglish token vocabulary (selected for near-zero
 * collision with standard English, German, Spanish, French, Romanian, or Portuguese prose).
 */
export const HIGH_PRECISION_HINGLISH_TOKENS = new Set<string>([
  'nahi',
  'nhi',
  'hai',
  'hain',
  'toh',
  'kya',
  'kaise',
  'karo',
  'karna',
  'karni',
  'karein',
  'karenge',
  'mein',
  'bhi',
  'yeh',
  'woh',
  'raat',
  'pta',
  'pata',
  'agr',
  'agar',
  'bhai',
  'bhaiya',
  'yaar',
  'aap',
  'aapko',
  'aapka',
  'aapke',
  'apna',
  'apne',
  'apni',
  'sirf',
  'bahut',
  'bohot',
  'bahot',
  'dekho',
  'dekhiye',
  'samjho',
  'samajh',
  'liye',
  'wala',
  'wali',
  'wale',
  'barish',
  'baarish',
  'dosto',
  'doston',
  'zindagi',
  'khud',
  'sabse',
  'chahiye',
  'hota',
  'hoti',
  'hote',
  'kyunki',
  'kyuki',
  'lekin',
  'phir',
  'abhi',
  'bilkul',
  'paisa',
  'paise',
  'duniya',
  'suno',
  'batao',
  'banao',
  'sikho',
  'pehle',
  'waqt',
  'shuru',
  'khatam',
  'kaam',
  'logon',
  'tumhe',
  'mujhe',
  'humne',
  'unka',
  'accha',
  'achha',
  'behtar',
  'zaroor',
  'zarur',
  'ekdum',
  'matlab',
  'kuch',
  'zyada',
  'jyada',
  'thoda',
  'hamesha',
  'kabhi',
  'jisse',
  'karke',
  'bina',
  'saath',
  'sath',
  'jaise',
  'wahan',
  'yahan',
  'isko',
  'usko',
  'unke',
  'humara',
  'hamara',
  'tumhara',
  'dil',
  'pyaar',
  'pyar',
  'ishq',
  'shadi',
  'shaadi',
  'rishta',
  'ghar',
  'dost',
]);

const REGIONAL_SOUTH_ASIA_HANDLE_OR_BIO_RE =
  /(?:^|[\s._@#/-])(hindi|hinglish|desi|bharat|india|indian|bollywood|tollywood|kollywood|delhi|newdelhi|mumbai|pune|jaipur|hyderabad|bengaluru|bangalore|kolkata|chennai|ahmedabad|surat|indore|lucknow|patna|noida|gurgaon|gurugram|chandigarh|bhopal|nagpur|kanpur|varanasi|gujarat|punjab|punjabi|marathi|tamil|telugu|kannada|malayalam|bengali|bhojpuri|haryanvi|pakistan|karachi|lahore|islamabad|urdu|vashikaran|jyotish|pandit|astrologer|babaji|sharma|verma|yadav|rajput|patel|tiwari|mishra|gupta|chauhan|thakur|choudhary|saini|mehta|kapoor|malhotra|bhatia|saxena|agarwal|bansal|mittal|khandelwal)(?:$|[\s._@#/-])/i;

const GENERIC_SHORT_ENGLISH_BAIT_CAPTION_RE =
  /^(?:wait\s+for\s+(?:the\s+)?(?:results?|end|it)|watch\s+(?:till|until)\s+(?:the\s+)?end|save\s+(?:now|this|it)|follow\s+for\s+more|share\s+with\s+friends?|tag\s+(?:a\s+friend|someone)|link\s+in\s+bio|dm\s+(?:for|me)\s+\w+|comment\s+["'“”]?\w{1,24}["'“”]?(?:\s+(?:below|for\s+(?:the\s+)?(?:link|guide|free|prompt|template|pdf|list|details|access|blueprint)))?|part\s*\d+|#[\w]+(?:\s+#[\w]+)*)[.!?\s\u{1F300}-\u{1FAFF}\u2600-\u27BF]*$/iu;

const OCCULT_BLACK_MAGIC_COLLISION_RE =
  /\b(black\s*magic\s*(?:removal|spell|specialist|cure|astrolog|remedy|break|curse|protection|tantra)|vashikaran|tantrik|tantra\s+mantra|kala\s+jadu|kaala\s+jaadu|evil\s+eye\s+removal|hex\s+removal|love\s+spell|occult\s+ritual|witchcraft\s+spell|psychic\s+reading|tarot\s+reading|astrology\s+prediction|horoscope\s+today|palm\s+reading|love\s+back\s+specialist|husband\s+wife\s+problem\s+solution|babaji)\b/i;

const GENERIC_IG_SEO_GROWTH_BAIT_RE =
  /\b(instagram\s+(?:algorithm|seo|growth|reach|hack|hacks|settings?|tips?)|ig\s+(?:seo|growth|reach|algorithm|hack)|grow\s+(?:on\s+instagram|your\s+(?:ig|instagram|page|account|followers?))|views?\s+stuck\s+at\s+\d+|stuck\s+at\s+\d+\s+views?|get\s+more\s+(?:views?|reach|followers?)|10x\s+your\s+(?:reach|views?|followers?)|explode\s+your\s+(?:reach|views?)|beat\s+the\s+algorithm|instagram\s+update\s+202\d|secret\s+instagram\s+setting|turn\s+on\s+this\s+setting\s+(?:for|to\s+get)\s+(?:views?|reach)|comment\s+(?:the\s+word\s+)?["'“”]?[a-z0-9_-]{2,20}["'“”]?\s+(?:and\s+(?:i['’]?ll|i\s+will)\s+(?:dm|send)|below\s+(?:and\s+(?:i['’]?ll|i\s+will)\s+(?:dm|send)|for\s+(?:the|my|free)\s+(?:link|guide|prompt|template|pdf|list|doc|blueprint|access))|for\s+(?:the|my|a\s+free|free)\s+(?:link|guide|free|seo|growth|viral|reels?|prompt|template|pdf|checklist|blueprint|access)|to\s+(?:get|receive)\s+(?:the|my|your\s+free)\s+(?:link|guide|prompt|template|pdf|checklist|blueprint|access))|save\s+this\s+before\s+(?:it\s+gets\s+deleted|you\s+lose\s+it)|viral\s+reels?\s+hack|followers?\s+fast|shadowban\s+fix)\b/i;

// Case-sensitive structural DM/comment-bait detector: catches keyword-agnostic ALL-CAPS or quoted tokens
// (e.g. "Comment CINEMA and I'll send...", "Comment \"light\" for...") without flagging normal lowercase prompts.
const STRUCTURAL_COMMENT_BAIT_RE =
  /\b[Cc]omment\s+(?:["'“”][A-Za-z0-9_-]{3,20}["'“”]|[A-Z][A-Z0-9_-]{2,19})\s+(?:and|to|for)\b/;

const LOCAL_SHOP_PROMO_SPAM_RE =
  /\b(dm\s+(?:us\s+)?for\s+(?:price|order|booking|details)|whatsapp\s+(?:to\s+order|us|on|\+?\d{6,})|cash\s+on\s+delivery|worldwide\s+shipping\s+available|visit\s+our\s+showroom|book\s+your\s+appointment\s+now|flat\s+\d+%\s+off|mega\s+sale\s+live|order\s+now\s+link\s+in\s+bio|call\s+now\s+\+?\d{7,}|wholesale\s+price|bridal\s+collection|saree\s+collection|kurti\s+collection|jewellery\s+showroom)\b/i;

const INDONESIAN_MARKERS_RE =
  /\b(tidak|yang|dengan|untuk|bisa|banget|adalah|karena|kalau|gimana|caranya|jangan|sudah|belum|semua|hanya|lebih|selalu|sekarang|langsung|terima\s+kasih|selamat|makan|minum|kerja|uang)\b/gi;

const GERMAN_MARKERS_RE =
  /\b(und|nicht|mit|für|fuer|aber|oder|wie|warum|wenn|weil|dich|deine|dein|mein|meine|immer|heute|mehr|jetzt|einfach|wirklich|schon|auch|sehr|hier|alles|etwas|kannst|macht|wird|sind|haben|dieser|diese|dieses)\b/gi;

const SPANISH_MARKERS_RE =
  /\b(para|como|cómo|pero|porque|cuando|donde|todo|todos|esta|este|estos|estas|hacer|puede|puedes|quiero|tienes|siempre|ahora|aquí|aqui|mejor|mucho|también|tambien|entonces|gracias|hola|chicos|chicas|nunca|algo|solo|sólo)\b/gi;

const FRENCH_MARKERS_RE =
  /\b(pour|avec|mais|dans|plus|tout|tous|cette|sont|faire|peux|peut|votre|notre|vous|nous|toujours|maintenant|aussi|très|tres|comment|pourquoi|quand|parce|alors|voici|voilà|voila|merci|bonjour|jamais|encore|beaucoup)\b/gi;

const PORTUGUESE_MARKERS_RE =
  /\b(para|você|voce|vocês|voces|como|mas|porque|quando|onde|tudo|todos|essa|esse|fazer|pode|quero|sempre|agora|aqui|melhor|muito|também|tambem|então|entao|obrigado|obrigada|galera|nunca|isso|aqui|assim|ainda)\b/gi;

const ROMANIAN_MARKERS_RE =
  /\b(pentru|care|este|sunt|dacă|daca|când|cand|unde|toate|toți|toti|acest|această|aceasta|face|poți|poti|vreau|mereu|acum|aici|foarte|mult|chiar|doar|despre|într|intr|fără|fara|după|dupa|atunci|mulțumesc|multumesc|salut)\b/gi;

const ENGLISH_COMMON_WORDS_RE =
  /\b(the|and|with|for|that|this|from|your|have|will|what|when|where|which|about|into|just|more|than|them|then|they|were|been|would|could|should|their|there|here|how|why|who|you|our|not|but|are|was|can|all|one|out|use|get|make|made|like|time|work|shot|shoot|camera|light|train|cook|recipe|build|client|sales|saas|founder)\b/gi;

export function countRomanizedHinglishTokens(text: string): number {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#@][\w.-]+/g, ' ')
    .match(/[a-z]{2,}/g);
  if (!tokens || tokens.length === 0) return 0;
  let hits = 0;
  const matched = new Set<string>();
  for (const tok of tokens) {
    if (HIGH_PRECISION_HINGLISH_TOKENS.has(tok) && !matched.has(tok)) {
      matched.add(tok);
      hits += 1;
    }
  }
  return hits;
}

export function detectLanguageDeterministically(input: {
  username?: string | null;
  creatorFullName?: string | null;
  creatorBio?: string | null;
  title?: string | null;
  caption?: string | null;
  transcriptSnippet?: string | null;
}): TriageDetectedLanguage {
  const caption = String(input.caption || '').trim();
  const title = String(input.title || '').trim();
  const transcript = String(input.transcriptSnippet || '').trim();
  const bio = String(input.creatorBio || '').trim();
  const handle = String(input.username || '').trim();
  const fullName = String(input.creatorFullName || '').trim();

  const bodyText = [title, caption, transcript].filter(Boolean).join(' ');
  const combined = [handle, fullName, bio, bodyText].filter(Boolean).join(' ');

  if (!combined) return 'other';

  // 1. Non-Latin script checks (hard, unmistakable)
  if (DEVANAGARI_RE.test(combined)) return 'hi';
  if (OTHER_INDIC_RE.test(combined)) return 'other';
  if (ARABIC_RE.test(combined)) return 'ar';
  if (CYRILLIC_RE.test(combined)) return 'ru';
  if (CJK_RE.test(combined) || THAI_HEBREW_GREEK_RE.test(combined)) {
    return 'other';
  }

  // 2. Romanized Hindi / Hinglish cluster check across body + bio
  const bodyHinglishHits = countRomanizedHinglishTokens(bodyText);
  const fullHinglishHits = countRomanizedHinglishTokens(`${bodyText} ${bio}`);
  const hasRegionalSouthAsiaSignal = REGIONAL_SOUTH_ASIA_HANDLE_OR_BIO_RE.test(
    `${handle} ${fullName} ${bio}`
  );

  if (bodyHinglishHits >= 2 || fullHinglishHits >= 2) {
    return 'hinglish';
  }
  if (fullHinglishHits >= 1 && hasRegionalSouthAsiaSignal) {
    return 'hinglish';
  }
  // Short generic English bait caption ("Wait for results", "Save now") on a regional South Asian handle/bio
  // with no substantive English prose is the classic Hinglish-audio-in-disguise pattern.
  const englishHits = (bodyText.match(ENGLISH_COMMON_WORDS_RE) || []).length;
  if (
    hasRegionalSouthAsiaSignal &&
    !transcript &&
    (GENERIC_SHORT_ENGLISH_BAIT_CAPTION_RE.test(caption) ||
      (caption.split(/\s+/).filter(Boolean).length <= 6 && englishHits <= 2))
  ) {
    return 'hinglish';
  }

  // 3. Indonesian check
  const idHits = (bodyText.match(INDONESIAN_MARKERS_RE) || []).length;
  if (idHits >= 3 && idHits > englishHits) return 'id';

  // 4. European language scoring (distinct function words + diacritics)
  const deHits =
    (bodyText.match(GERMAN_MARKERS_RE) || []).length +
    (/[äöüß]/i.test(bodyText) ? 2 : 0);
  const esHits =
    (bodyText.match(SPANISH_MARKERS_RE) || []).length +
    (/[ñ¿¡]/i.test(bodyText) ? 2 : 0);
  const frHits =
    (bodyText.match(FRENCH_MARKERS_RE) || []).length +
    (/\b(?:c'est|qu'on|d'un|l'on|n'est)\b/i.test(bodyText) ? 2 : 0);
  const ptHits =
    (bodyText.match(PORTUGUESE_MARKERS_RE) || []).length +
    (/[ãõç]/i.test(bodyText) ? 2 : 0);
  const roHits =
    (bodyText.match(ROMANIAN_MARKERS_RE) || []).length +
    (/[ăâîșțşţ]/i.test(bodyText) ? 2 : 0);
  const itHits =
    (bodyText.match(/\b(?:perch[ée]|cos[ìi]|pi[ùu]|questo|questa|anche|sono|come|della|degli|delle|nel|nella|con|senza|tutti|sempre|oggi|video|sceneggiatura)\b/gi) || []).length +
    (/[èéìòù]/i.test(bodyText) ? 1 : 0);

  const langScores: Array<{ lang: TriageDetectedLanguage; score: number }> = (
    [
      { lang: 'de', score: deHits },
      { lang: 'es', score: esHits },
      { lang: 'fr', score: frHits },
      { lang: 'pt', score: ptHits },
      { lang: 'ro', score: roHits },
      { lang: 'it', score: itHits },
    ] satisfies Array<{ lang: TriageDetectedLanguage; score: number }>
  ).sort((a, b) => b.score - a.score);

  if (langScores[0].score >= 3 && langScores[0].score >= englishHits + 1) {
    return langScores[0].lang;
  }

  if (englishHits >= 1 || /[a-z]{3,}/i.test(bodyText)) {
    return 'en';
  }

  return 'other';
}

// ============================================================================
// 5. UNIVERSAL PILLAR SEMANTIC EXPANSION (ZERO SINGLE-NICHE HACKS)
// ============================================================================

const PILLAR_VOCAB_HINTS: ReadonlyArray<{
  match: RegExp;
  craftTerms: readonly string[];
}> = [
  {
    match: /\b(film|cinema|video|camera|color\s*grad|edit|photo|dp|director|shoot|lens|lighting)\b/i,
    craftTerms: [
      'filmmaking', 'filmmaker', 'cinematography', 'cinematographer', 'videography', 'videographer',
      'lighting', 'key light', 'softbox', 'aputure', 'amaran', 'nanlite', 'davinci', 'resolve',
      'premiere', 'color grading', 'color grade', 'lut', 'log footage', 'slog', 'fx3', 'fx30',
      'a7siii', 'a7iv', 'red komodo', 'bmpcc', 'pocket 6k', 'pyxis', 'arri', 'alexa', 'sony',
      'anamorphic', 'gimbal', 'framing', 'composition', 'shutter', 'aperture', 'focal length',
      'b-roll', 'broll', 'speed ramp', 'sound design', 'foley', 'shot list', 'storyboard',
      'on set', 'behind the scenes', 'bts', 'rig', 'lens', 'tripod', 'commercial shoot',
    ],
  },
  {
    match: /\b(fit|gym|strength|workout|hypertrophy|calisthenics|mobility|running|marathon|crossfit|bodybuild|pilates|yoga|weight\s*loss|athlet|train)\b/i,
    craftTerms: [
      'fitness', 'workout', 'strength', 'hypertrophy', 'training', 'gym', 'exercise', 'mobility',
      'progressive overload', 'bench press', 'squat', 'deadlift', 'pullup', 'pushup', 'calisthenics',
      'running', 'marathon', 'zone 2', 'vo2', 'cardio', 'protein', 'macros', 'bulking', 'cutting',
      'fat loss', 'muscle', 'glutes', 'hamstring', 'shoulder', 'rotator', 'core', 'form check',
      'reps', 'sets', 'rpe', 'barbell', 'dumbbell', 'kettlebell', 'pilates', 'yoga', 'stretch',
      'recovery', 'coach', 'physique', 'athlete', 'lift', 'lifting', 'posture',
    ],
  },
  {
    match: /\b(cook|chef|recipe|food|bak|culinary|kitchen|meal\s*prep|nutrition|restaurant|coffee|barista)\b/i,
    craftTerms: [
      'cooking', 'cook', 'chef', 'recipe', 'recipes', 'kitchen', 'meal prep', 'baking', 'bake',
      'sourdough', 'knife skills', 'searing', 'sear', 'braise', 'saute', 'sauce', 'pasta',
      'steak', 'chicken', 'salmon', 'ingredients', 'seasoning', 'marinade', 'ferment', 'roast',
      'skillet', 'cast iron', 'plating', 'flavor', 'garlic', 'butter', 'olive oil', 'high protein meal',
      'dinner', 'breakfast', 'lunch', 'dessert', 'pastry', 'espresso', 'barista', 'latte', 'culinary',
    ],
  },
  {
    match: /\b(saas|b2b|startup|founder|software|tech|ai|coding|developer|engineer|product|sales|gtm|outbound|agency|business|finance|invest|real\s*estate|ecom)\b/i,
    craftTerms: [
      'saas', 'b2b', 'startup', 'founder', 'founders', 'arr', 'mrr', 'churn', 'retention',
      'onboarding', 'demo', 'cold email', 'cold call', 'outbound', 'pipeline', 'enterprise',
      'pricing', 'positioning', 'go to market', 'gtm', 'product led', 'plg', 'bootstrapped',
      'venture', 'vc', 'seed round', 'customers', 'discovery call', 'closing', 'objection',
      'sales', 'marketing', 'funnel', 'landing page', 'conversion', 'copywriting', 'agency',
      'client', 'retainer', 'revenue', 'profit', 'margin', 'software', 'ai workflow', 'automation',
      'engineering', 'code', 'developer', 'design system', 'ux', 'product manager', 'roadmap',
    ],
  },
  {
    match: /\b(travel|vanlife|nomad|hotel|flight|backpacking|adventure|hiking|outdoor|camping)\b/i,
    craftTerms: [
      'travel', 'itinerary', 'flights', 'packing', 'solo travel', 'backpacking', 'hidden gem',
      'destination', 'hotel', 'airbnb', 'vanlife', 'road trip', 'hiking', 'trail', 'mountain',
      'camping', 'passport', 'visa', 'points', 'miles', 'airport', 'city guide', 'trip',
    ],
  },
  {
    match: /\b(fashion|style|menswear|streetwear|beauty|skincare|makeup|hair|interior|design|architecture)\b/i,
    craftTerms: [
      'outfit', 'styling', 'menswear', 'streetwear', 'wardrobe', 'capsule', 'tailoring', 'fabric',
      'skincare', 'retinol', 'spf', 'cleanser', 'makeup', 'tutorial', 'haircare', 'interior design',
      'architecture', 'floor plan', 'furniture', 'decor', 'renovation', 'minimalist',
    ],
  },
  {
    match: /\b(music|guitar|piano|producer|beat|dj|audio|podcast|singing)\b/i,
    craftTerms: [
      'music', 'producer', 'ableton', 'fl studio', 'logic pro', 'mixing', 'mastering', 'chord',
      'guitar', 'piano', 'drums', 'synth', 'vocal', 'microphone', 'eq', 'compressor', 'songwriting',
    ],
  },
];

const GENERIC_PILLAR_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'your', 'about', 'into', 'from', 'that', 'this',
  'content', 'creator', 'creators', 'videos', 'reels', 'tips', 'guide', 'daily',
]);

function extractPillarTokensAndPhrases(pillars: string[]): {
  phrases: string[];
  tokens: string[];
} {
  const phrases = new Set<string>();
  const tokens = new Set<string>();

  for (const pillar of pillars) {
    const lower = pillar.toLowerCase().trim();
    if (!lower) continue;
    phrases.add(lower);
    for (const word of lower.split(/\s+/)) {
      const clean = word.replace(/[^\p{L}\p{N}]/gu, '');
      if (clean.length >= 3 && !GENERIC_PILLAR_STOPWORDS.has(clean)) {
        tokens.add(clean);
        if (clean.endsWith('ing') && clean.length >= 6) {
          tokens.add(clean.slice(0, -3));
        } else if (clean.endsWith('s') && clean.length >= 5) {
          tokens.add(clean.slice(0, -1));
        }
      }
    }
    for (const hint of PILLAR_VOCAB_HINTS) {
      if (hint.match.test(lower)) {
        for (const term of hint.craftTerms) {
          phrases.add(term);
        }
      }
    }
  }

  return {
    phrases: Array.from(phrases),
    tokens: Array.from(tokens),
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countPillarMatches(text: string, pillars: string[]): number {
  if (!pillars.length) return 1;
  const hay = String(text || '').toLowerCase();
  if (!hay.trim()) return 0;

  const { phrases, tokens } = extractPillarTokensAndPhrases(pillars);
  let hits = 0;
  const matchedKeys = new Set<string>();

  for (const phrase of phrases) {
    if (phrase.length < 3) continue;
    if (phrase.includes(' ')) {
      if (hay.includes(phrase) && !matchedKeys.has(phrase)) {
        matchedKeys.add(phrase);
        hits += 2;
      }
    } else {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(phrase)}[\\p{L}]{0,3}(?![\\p{L}\\p{N}])`, 'iu');
      if (re.test(hay) && !matchedKeys.has(phrase)) {
        matchedKeys.add(phrase);
        hits += 1;
      }
    }
    if (hits >= 6) break;
  }

  if (hits < 2) {
    for (const token of tokens) {
      if (matchedKeys.has(token)) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(token)}[\\p{L}]{0,4}(?![\\p{L}\\p{N}])`, 'iu');
      if (re.test(hay)) {
        matchedKeys.add(token);
        hits += 1;
      }
      if (hits >= 6) break;
    }
  }

  return hits;
}

function resolveCanonicalFormatFallback(reel: TriageReelInput): VideoRadarFormatId {
  const cls = classifyReelVideoFormat(reel as ClassifiableReelLike);
  if (cls.primaryFormat !== 'unclassified') {
    return cls.primaryFormat;
  }
  const combined = `${reel.title || ''} ${reel.caption || ''} ${reel.transcriptSnippet || ''}`;
  if (/\b(how to|step|tutorial|breakdown|setup|settings|workflow|recipe|workout)\b/i.test(combined)) {
    return 'tutorial_breakdown';
  }
  if (/\b(cinematic|b-roll|broll|color grad|lighting|shot on|montage)\b/i.test(combined)) {
    return 'cinematic_broll';
  }
  return 'talking_head';
}

/**
 * Deterministic, zero-cost triage evaluator used both as fallback when Gemini Flash-Lite
 * is unavailable AND as an instant read-time cache cleanup guard on `global_reels`.
 */
export function evaluateDeterministicReelTriage(
  reel: TriageReelInput,
  options: {
    targetNichePillars: string[];
    targetLanguage?: string | null;
  }
): TriageReelDecision {
  const pillars = splitMultiPillarNiches(options.targetNichePillars);
  const socialMediaNiche = isSocialMediaMarketingNiche(pillars);
  const detectedLanguage = detectLanguageDeterministically({
    username: reel.username,
    creatorFullName: reel.creatorFullName,
    creatorBio: reel.creatorBio,
    title: reel.title,
    caption: reel.caption,
    transcriptSnippet: reel.transcriptSnippet,
  });

  const combinedText = [
    reel.username || '',
    reel.creatorFullName || '',
    reel.creatorBio || '',
    reel.title || '',
    reel.caption || '',
    reel.transcriptSnippet || '',
  ]
    .filter(Boolean)
    .join(' ');

  const canonicalFormat = resolveCanonicalFormatFallback(reel);

  // Hard homonym / occult collision guard ("Black Magic" occult vs Blackmagic camera)
  if (OCCULT_BLACK_MAGIC_COLLISION_RE.test(combinedText)) {
    const decision: RawTriageModelItem = {
      shortcode: reel.shortcode,
      relevanceScore: 10,
      detectedLanguage,
      isSpamOrBait: true,
      canonicalFormat,
    };
    const admission = evaluateTriageAdmission(decision, options.targetLanguage);
    return { ...decision, ...admission, source: 'deterministic_fallback' };
  }

  // Generic IG-SEO / reach / algorithm bait (unless user's niche IS social media marketing)
  if (
    !socialMediaNiche &&
    (GENERIC_IG_SEO_GROWTH_BAIT_RE.test(combinedText) ||
      STRUCTURAL_COMMENT_BAIT_RE.test(combinedText))
  ) {
    const decision: RawTriageModelItem = {
      shortcode: reel.shortcode,
      relevanceScore: 18,
      detectedLanguage,
      isSpamOrBait: true,
      canonicalFormat,
    };
    const admission = evaluateTriageAdmission(decision, options.targetLanguage);
    return { ...decision, ...admission, source: 'deterministic_fallback' };
  }

  // Local shop promo / WhatsApp order / showroom spam
  if (LOCAL_SHOP_PROMO_SPAM_RE.test(combinedText)) {
    const decision: RawTriageModelItem = {
      shortcode: reel.shortcode,
      relevanceScore: 15,
      detectedLanguage,
      isSpamOrBait: true,
      canonicalFormat,
    };
    const admission = evaluateTriageAdmission(decision, options.targetLanguage);
    return { ...decision, ...admission, source: 'deterministic_fallback' };
  }

  // Pure generic short clickbait caption with zero craft substance ("Wait for results", "Save now")
  const captionTrim = String(reel.caption || '').trim();
  const transcriptTrim = String(reel.transcriptSnippet || '').trim();
  if (
    captionTrim.length > 0 &&
    !transcriptTrim &&
    GENERIC_SHORT_ENGLISH_BAIT_CAPTION_RE.test(captionTrim) &&
    countPillarMatches(`${reel.username || ''} ${reel.creatorBio || ''} ${reel.title || ''}`, pillars) === 0
  ) {
    const decision: RawTriageModelItem = {
      shortcode: reel.shortcode,
      relevanceScore: 20,
      detectedLanguage,
      isSpamOrBait: true,
      canonicalFormat,
    };
    const admission = evaluateTriageAdmission(decision, options.targetLanguage);
    return { ...decision, ...admission, source: 'deterministic_fallback' };
  }

  // Multi-pillar niche relevance evaluation
  let relevanceScore = 76;
  if (pillars.length > 0) {
    // Check each pillar independently so multi-pillar profiles ("Filmmaking + Fitness")
    // admit reels matching ANY pillar cleanly!
    const bestPillarHits = Math.max(
      ...pillars.map((pillar) => countPillarMatches(combinedText, [pillar]))
    );
    if (bestPillarHits >= 4) {
      relevanceScore = 92;
    } else if (bestPillarHits >= 2) {
      relevanceScore = 84;
    } else if (bestPillarHits === 1) {
      relevanceScore = 72;
    } else {
      // Also check existing reel niche_tags/trend_keywords if caption is sparse
      const tagText = [
        ...(Array.isArray(reel.niche_tags) ? reel.niche_tags : []),
        ...(Array.isArray(reel.trend_keywords) ? reel.trend_keywords : []),
      ].join(' ');
      const tagHits = Math.max(
        ...pillars.map((pillar) => countPillarMatches(tagText, [pillar]))
      );
      relevanceScore = tagHits >= 2 ? 68 : 28;
    }
  }

  const inferredPresenter = inferDeterministicPresenterPersona(reel, canonicalFormat);

  const decision: RawTriageModelItem = {
    shortcode: reel.shortcode,
    relevanceScore,
    detectedLanguage,
    isSpamOrBait: false,
    canonicalFormat,
    presenterPersona: inferredPresenter,
  };
  const admission = evaluateTriageAdmission(decision, options.targetLanguage);
  return {
    ...decision,
    ...admission,
    source: 'deterministic_fallback',
  };
}

export function inferDeterministicPresenterPersona(
  reel: TriageReelInput,
  canonicalFormat: VideoRadarFormatId | 'unclassified'
): TriagePresenterPersona {
  const existing = extractPresenterPersonaFromTags(reel.search_tags);
  if (existing && existing !== 'unknown') return existing;
  const hay = [reel.username, reel.creatorFullName, reel.creatorBio, reel.title, reel.caption]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (
    /\b(couple|couples|husband\s+and\s+wife|wife\s+and\s+husband|boyfriend|girlfriend|married\s+life|date\s+night\s+with\s+my|relationship\s+duo)\b/i.test(
      hay
    )
  ) {
    return 'couple';
  }
  if (
    /\b(faceless|theme\s+page|official\s+brand|official\s+store|brand\s+account)\b/i.test(hay) ||
    (canonicalFormat === 'voiceover_broll' && /\b(no\s+face|stock\s+footage|b-?roll\s+only)\b/i.test(hay))
  ) {
    return 'faceless';
  }
  if (/\b(she\/her|female\s+founder|mom\s+of|woman\s+creator|beauty\s+girl|girl\s+math|grwm|mama\s+life)\b/i.test(hay)) {
    return 'female';
  }
  if (/\b(he\/him|dad\s+of|menswear|barber\s+life|guys\s+night)\b/i.test(hay)) {
    return 'male';
  }
  return 'unknown';
}

// ============================================================================
// 6. UNIVERSAL GEMINI-3.1-FLASH-LITE BATCH TRIAGE CALL (<= 35 REELS / CALL)
// ============================================================================

const TRIAGE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          shortcode: { type: Type.STRING },
          relevanceScore: { type: Type.INTEGER },
          detectedLanguage: {
            type: Type.STRING,
            enum: [...ALLOWED_TRIAGE_LANGUAGES],
          },
          isSpamOrBait: { type: Type.BOOLEAN },
          canonicalFormat: {
            type: Type.STRING,
            enum: [...CANONICAL_VIDEO_RADAR_FORMAT_IDS],
          },
          presenterPersona: {
            type: Type.STRING,
            enum: [...ALLOWED_TRIAGE_PRESENTER_PERSONAS],
          },
        },
        required: [
          'shortcode',
          'relevanceScore',
          'detectedLanguage',
          'isSpamOrBait',
          'canonicalFormat',
          'presenterPersona',
        ],
      },
    },
  },
  required: ['items'],
};

function buildFlashLiteTriagePrompt(payload: TriageModelCallerPayload): string {
  const pillarsText =
    payload.targetNichePillars.length > 0
      ? payload.targetNichePillars.join(' | ')
      : 'General Creator Craft';
  const targetLangLabel = payload.targetLanguage || 'en';
  const isSmm = isSocialMediaMarketingNiche(payload.targetNichePillars);

  return [
    'You are a strict VideoRadar quality & relevance triage gate for short-form creator research.',
    `Target Creator Niche Pillars (a reel is relevant if it genuinely teaches, shows, or belongs to AT LEAST ONE pillar): ${pillarsText}`,
    `Target Audience Language: ${targetLangLabel}`,
    '',
    'SCORING RULES (be ruthless against spam, keyword collisions, and wrong-language accounts):',
    '1. relevanceScore (0-100):',
    '   - 75-100: Genuine practitioner craft, tutorial, breakdown, routine, showcase, or insight in at least one target pillar.',
    '   - 40-64: Tangentially adjacent or vague fluff with weak audience value.',
    '   - 0-25: Off-topic clickbait, homonym/keyword collisions (e.g. "Black Magic" occult/astrology/spells for filmmaking; random meme using a gear hashtag), local shop/showroom promos, or unrelated high-view viral reposts.',
    isSmm
      ? '   - Note: Target niche includes Social Media Marketing, so substantive IG/content growth breakdowns ARE relevant.'
      : '   - Generic Instagram growth/SEO/reach/algorithm bait ("views stuck at 200", "turn on this IG setting", "comment LINK for viral guide") MUST score <= 25 and set isSpamOrBait = true.',
    '2. detectedLanguage:',
    '   - Evaluate username + creatorBio + caption + transcriptSnippet TOGETHER.',
    '   - If caption is short generic English ("Wait for results", "Save now", "Watch till end") but handle/bio/transcript indicate Hindi/Hinglish/Indian regional creator -> return "hinglish" or "hi" (NOT "en")!',
    '   - If Romanized Hindi words appear (nahi, hai, toh, kya, kaise, karo, mein, bhai, yaar, raat, pata, agr, barish, dosto) -> return "hinglish".',
    '   - Allowed values ONLY: en, de, es, fr, ro, pt, hi, hinglish, id, ar, other.',
    '3. isSpamOrBait: true for spam, engagement bait, generic IG-SEO bait (unless SMM niche), local shop DM-for-price promos, occult/astrology spam, or meaningless repost memes.',
    `4. canonicalFormat: pick the single best match from: ${CANONICAL_VIDEO_RADAR_FORMAT_IDS.join(', ')}.`,
    '5. presenterPersona: infer from username, creatorBio, caption, and transcript who presents on camera: "female", "male", "couple", "faceless", "group", or "unknown". Return "unknown" if genuinely unclear—never guess wildly.',
    '',
    'Return ONLY valid JSON matching the schema with one item per candidate shortcode.',
    '',
    'CANDIDATES JSON:',
    JSON.stringify(payload.candidates),
  ].join('\n');
}

async function defaultFlashLiteModelCaller(
  payload: TriageModelCallerPayload
): Promise<RawTriageModelItem[]> {
  const prompt = buildFlashLiteTriagePrompt(payload);
  const { response } = await executeRoutedGenerateContent({
    task: 'title-tag-extract',
    modelOverride: FAST_STRUCTURED_LITE_MODEL,
    reasoningOverride: 'low',
    timeoutMs: 18_000,
    params: {
      model: FAST_STRUCTURED_LITE_MODEL,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: TRIAGE_RESPONSE_SCHEMA,
        temperature: 0.1,
        maxOutputTokens: Math.min(4096, Math.max(1024, payload.candidates.length * 125)),
      },
    },
  });

  const rawText =
    typeof response?.text === 'string'
      ? response.text
      : typeof (response as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
            ?.candidates?.[0]?.content?.parts?.[0]?.text === 'string'
        ? (response as { candidates: Array<{ content: { parts: Array<{ text: string }> } }> })
            .candidates[0].content.parts[0].text
        : '';

  if (!rawText.trim()) return [];
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned) as { items?: unknown[] } | unknown[];
  const rawItems = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : [];

  const results: RawTriageModelItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const shortcode = String(rec.shortcode || '').trim();
    if (!shortcode) continue;
    const rawScore = Number(rec.relevanceScore);
    const relevanceScore = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 0;
    const detectedLanguage = normalizeDetectedTriageLanguage(rec.detectedLanguage);
    const isSpamOrBait = rec.isSpamOrBait === true;
    const normFmt = normalizeVideoRadarFormat(rec.canonicalFormat);
    const canonicalFormat: VideoRadarFormatId =
      normFmt === 'all' ? 'talking_head' : normFmt;
    const presenterPersona = normalizeTriagePresenterPersona(rec.presenterPersona);
    results.push({
      shortcode,
      relevanceScore,
      detectedLanguage,
      isSpamOrBait,
      canonicalFormat,
      presenterPersona,
    });
  }
  return results;
}

function compactCandidateForModel(reel: TriageReelInput) {
  return {
    shortcode: reel.shortcode,
    username: String(reel.username || '').trim().slice(0, 60),
    creatorBio: String(reel.creatorBio || '').replace(/\s+/g, ' ').trim().slice(0, 160),
    caption: String(reel.caption || reel.title || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260),
    transcriptSnippet: String(reel.transcriptSnippet || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180),
    views: Math.max(0, Math.round(Number(reel.views || 0))),
    likes: Math.max(0, Math.round(Number(reel.likes || 0))),
    comments: Math.max(0, Math.round(Number(reel.comments || 0))),
  };
}

/**
 * Universal VideoRadar Batch Triage Gate powered by `gemini-3.1-flash-lite`.
 * - Skips reels already carrying persisted `lang:` + `rel:` tags ($0 repeat cost).
 * - Batches up to 35 un-triaged reels per single structured JSON call.
 * - Combines AI triage with hard deterministic safety checks (non-Latin scripts, Hinglish
 *   token clusters, occult homonyms, generic IG-SEO bait) and seamless deterministic fallback.
 */
export async function triageReelsBatch(
  candidates: TriageReelInput[],
  options: TriageReelsBatchOptions
): Promise<TriageReelsBatchResult> {
  const pillars = splitMultiPillarNiches(options.targetNichePillars);
  const targetLanguage = normalizeTriageTargetLanguage(options.targetLanguage);
  const decisions = new Map<string, TriageReelDecision>();
  const admittedShortcodes: string[] = [];
  const rejectedShortcodes: string[] = [];
  let modelCallsMade = 0;
  let cachedTagHits = 0;
  let fallbackCount = 0;

  const needsTriage: TriageReelInput[] = [];
  const seenShortcodes = new Set<string>();

  for (const reel of candidates) {
    const code = String(reel.shortcode || '').trim();
    if (!code || seenShortcodes.has(code)) continue;
    seenShortcodes.add(code);

    if (!options.forceRetriage) {
      const cached = extractTriageMetadataFromTags(reel.search_tags);
      if (cached.isTriaged && cached.relevanceScore !== null && cached.detectedLanguage !== null) {
        // Still run deterministic language/spam/homonym safety override so poisoned rows
        // tagged by older pipelines cannot bypass the new gate.
        const det = evaluateDeterministicReelTriage(reel, {
          targetNichePillars: pillars,
          targetLanguage,
        });
        const mergedLang: TriageDetectedLanguage =
          det.detectedLanguage === 'hi' || det.detectedLanguage === 'hinglish' || det.detectedLanguage === 'ar'
            ? det.detectedLanguage
            : cached.detectedLanguage;
        const mergedSpam = cached.isSpamOrBait === true || det.isSpamOrBait;
        const mergedScore = mergedSpam
          ? Math.min(cached.relevanceScore, det.relevanceScore)
          : cached.relevanceScore;
        const canonicalFormat = resolveCanonicalFormatFallback(reel);
        const admission = evaluateTriageAdmission(
          {
            relevanceScore: mergedScore,
            detectedLanguage: mergedLang,
            isSpamOrBait: mergedSpam,
          },
          targetLanguage
        );
        const decision: TriageReelDecision = {
          shortcode: code,
          relevanceScore: mergedScore,
          detectedLanguage: mergedLang,
          isSpamOrBait: mergedSpam,
          canonicalFormat,
          presenterPersona: cached.presenterPersona ?? det.presenterPersona ?? 'unknown',
          ...admission,
          source: 'cached_tags',
        };
        decisions.set(code, decision);
        cachedTagHits += 1;
        if (decision.admitted) admittedShortcodes.push(code);
        else rejectedShortcodes.push(code);
        continue;
      }
    }

    needsTriage.push(reel);
  }

  const caller = options.modelCaller ?? defaultFlashLiteModelCaller;
  const socialMediaNiche = isSocialMediaMarketingNiche(pillars);

  for (let i = 0; i < needsTriage.length; i += TRIAGE_MAX_BATCH_SIZE) {
    const chunk = needsTriage.slice(i, i + TRIAGE_MAX_BATCH_SIZE);
    const aiByCode = new Map<string, RawTriageModelItem>();

    if (!options.deterministicOnly && chunk.length > 0) {
      try {
        modelCallsMade += 1;
        const aiItems = await caller({
          model: TRIAGE_MODEL,
          targetNichePillars: pillars,
          targetLanguage,
          candidates: chunk.map(compactCandidateForModel),
        });
        for (const item of aiItems) {
          if (item && item.shortcode) {
            aiByCode.set(item.shortcode, item);
          }
        }
      } catch {
        // Seamless deterministic fallback when Flash-Lite is unavailable or errors
      }
    }

    for (const reel of chunk) {
      const det = evaluateDeterministicReelTriage(reel, {
        targetNichePillars: pillars,
        targetLanguage,
      });
      const ai = aiByCode.get(reel.shortcode);
      if (ai) {
        // Layer hard deterministic language & spam safety guards over AI output so
        // non-Latin scripts, Hinglish clusters, or occult/IG-SEO spam can never slip through.
        const hardNonEnglishOverride =
          det.detectedLanguage === 'hi' ||
          det.detectedLanguage === 'hinglish' ||
          det.detectedLanguage === 'ar' ||
          (targetLanguage === 'en' && det.detectedLanguage === 'other');
        const effectiveLang: TriageDetectedLanguage = hardNonEnglishOverride
          ? det.detectedLanguage
          : ai.detectedLanguage;
        const effectiveSpam =
          ai.isSpamOrBait ||
          (!socialMediaNiche && det.isSpamOrBait);
        const effectiveRelevance = effectiveSpam
          ? Math.min(ai.relevanceScore, 25)
          : ai.relevanceScore;

        const admission = evaluateTriageAdmission(
          {
            relevanceScore: effectiveRelevance,
            detectedLanguage: effectiveLang,
            isSpamOrBait: effectiveSpam,
          },
          targetLanguage
        );
        const decision: TriageReelDecision = {
          shortcode: reel.shortcode,
          relevanceScore: effectiveRelevance,
          detectedLanguage: effectiveLang,
          isSpamOrBait: effectiveSpam,
          canonicalFormat: ai.canonicalFormat,
          presenterPersona:
            ai.presenterPersona && ai.presenterPersona !== 'unknown'
              ? normalizeTriagePresenterPersona(ai.presenterPersona)
              : det.presenterPersona ?? 'unknown',
          ...admission,
          source: 'ai_flash_lite',
        };
        decisions.set(reel.shortcode, decision);
        if (decision.admitted) admittedShortcodes.push(reel.shortcode);
        else rejectedShortcodes.push(reel.shortcode);
      } else {
        fallbackCount += 1;
        decisions.set(reel.shortcode, det);
        if (det.admitted) admittedShortcodes.push(reel.shortcode);
        else rejectedShortcodes.push(reel.shortcode);
      }
    }
  }

  return {
    decisions,
    admittedShortcodes,
    rejectedShortcodes,
    modelCallsMade,
    cachedTagHits,
    fallbackCount,
  };
}

// ============================================================================
// 7. CREATOR BIO / HANDLE VERIFICATION FOR CREATOR-FIRST SCOUTING
// ============================================================================

/**
 * Verifies candidate creators' handle, full name, and bio against the user's
 * niche pillars and target language BEFORE spending ScrapeCreators credits
 * fetching their recent reels.
 */
export async function verifyCandidateCreatorsBatch(
  creators: CandidateCreatorVerificationInput[],
  options: {
    targetNichePillars: string[];
    targetLanguage?: string | null;
    creatorPersona?: string | null;
    modelCaller?: TriageModelCaller;
    deterministicOnly?: boolean;
  }
): Promise<CandidateCreatorVerificationDecision[]> {
  if (!Array.isArray(creators) || creators.length === 0) return [];
  const normalized = creators
    .map((c) => ({
      ...c,
      handle: String(c.handle || '')
        .trim()
        .replace(/^@+/, '')
        .toLowerCase(),
    }))
    .filter((c) => c.handle.length >= 2);

  const syntheticReels: TriageReelInput[] = normalized.map((c) => ({
    shortcode: `creator:${c.handle}`,
    username: c.handle,
    creatorFullName: c.fullName || null,
    creatorBio: c.bio || null,
    caption: c.sampleCaption || c.bio || c.fullName || c.handle,
    views: Math.max(0, Number(c.followersCount || 0)),
    likes: 0,
    comments: 0,
  }));

  const triageRes = await triageReelsBatch(syntheticReels, {
    targetNichePillars: options.targetNichePillars,
    targetLanguage: options.targetLanguage,
    modelCaller: options.modelCaller,
    deterministicOnly: options.deterministicOnly,
    forceRetriage: true,
  });

  return normalized.map((c) => {
    const decision = triageRes.decisions.get(`creator:${c.handle}`);
    if (!decision) {
      return {
        handle: c.handle,
        admitted: false,
        relevanceScore: 0,
        detectedLanguage: 'other',
        isSpamOrBait: false,
        presenterPersona: 'unknown',
        personaFit: evaluatePersonaFit('unknown', options.creatorPersona),
        rejectReason: 'low_relevance',
        source: 'deterministic_fallback',
      };
    }
    const presenterPersona = normalizeTriagePresenterPersona(decision.presenterPersona);
    return {
      handle: c.handle,
      admitted: decision.admitted,
      relevanceScore: decision.relevanceScore,
      detectedLanguage: decision.detectedLanguage,
      isSpamOrBait: decision.isSpamOrBait,
      presenterPersona,
      personaFit: evaluatePersonaFit(presenterPersona, options.creatorPersona),
      rejectReason: decision.rejectReason,
      source:
        decision.source === 'ai_flash_lite' ? 'ai_flash_lite' : 'deterministic_fallback',
    };
  });
}

// ============================================================================
// 8. READ-PATH CACHE CLEANUP GUARD (INSTANT ON GET/POST WITHOUT RE-SCRAPING)
// ============================================================================

/**
 * Evaluates a cached `global_reels` row on read to immediately hide previously poisoned
 * rows (Hinglish/non-Latin, generic IG-SEO/reach bait, occult homonyms, off-niche, or
 * previously stamped `spam:true` / `rel:<65`) without spending any AI or ScrapeCreators credits.
 */
export function passesReadPathTriageFilter(
  reel: TriageReelInput,
  options: {
    targetNichePillars?: string[];
    targetLanguage?: string | null;
    strictNichePillarCheck?: boolean;
  }
): {
  allowed: boolean;
  relevanceScore: number;
  detectedLanguage: TriageDetectedLanguage;
  rejectReason?: 'low_relevance' | 'spam_or_bait' | 'language_mismatch';
} {
  const pillars = splitMultiPillarNiches(options.targetNichePillars);
  const targetLang = normalizeTriageTargetLanguage(options.targetLanguage);
  const cached = extractTriageMetadataFromTags(reel.search_tags);

  // 1. Respect persisted negative triage tags immediately
  if (cached.isSpamOrBait === true) {
    return {
      allowed: false,
      relevanceScore: cached.relevanceScore ?? 0,
      detectedLanguage: cached.detectedLanguage ?? 'other',
      rejectReason: 'spam_or_bait',
    };
  }
  if (cached.relevanceScore !== null && cached.relevanceScore < TRIAGE_MIN_RELEVANCE_SCORE) {
    return {
      allowed: false,
      relevanceScore: cached.relevanceScore,
      detectedLanguage: cached.detectedLanguage ?? 'other',
      rejectReason: 'low_relevance',
    };
  }
  if (
    targetLang !== 'all' &&
    cached.detectedLanguage !== null &&
    cached.detectedLanguage !== targetLang
  ) {
    return {
      allowed: false,
      relevanceScore: cached.relevanceScore ?? 50,
      detectedLanguage: cached.detectedLanguage,
      rejectReason: 'language_mismatch',
    };
  }

  // 2. Always run deterministic language + Hinglish + spam + homonym + pillar cleanup guard
  const det = evaluateDeterministicReelTriage(reel, {
    targetNichePillars: pillars,
    targetLanguage: targetLang,
  });

  if (det.isSpamOrBait) {
    return {
      allowed: false,
      relevanceScore: det.relevanceScore,
      detectedLanguage: det.detectedLanguage,
      rejectReason: 'spam_or_bait',
    };
  }

  if (targetLang !== 'all' && det.detectedLanguage !== targetLang) {
    return {
      allowed: false,
      relevanceScore: det.relevanceScore,
      detectedLanguage: det.detectedLanguage,
      rejectReason: 'language_mismatch',
    };
  }

  if (options.strictNichePillarCheck && pillars.length > 0 && !cached.isTriaged) {
    if (det.relevanceScore < TRIAGE_MIN_RELEVANCE_SCORE) {
      return {
        allowed: false,
        relevanceScore: det.relevanceScore,
        detectedLanguage: det.detectedLanguage,
        rejectReason: 'low_relevance',
      };
    }
  }

  return {
    allowed: true,
    relevanceScore: cached.relevanceScore ?? det.relevanceScore,
    detectedLanguage: cached.detectedLanguage ?? det.detectedLanguage,
  };
}

/**
 * Interleaves reels so no `@creator_handle` appears more than once within any
 * sliding window of `windowSize` (default 4) cards whenever reels from other
 * creators exist in the remaining pool. Preserves highest-ranked order otherwise.
 */
export function interleaveCreatorsWindow<
  T extends { creator_handle?: string | null; shortcode?: string | null },
>(items: T[], windowSize = 4): T[] {
  if (!Array.isArray(items) || items.length <= 1 || windowSize <= 1) {
    return Array.isArray(items) ? [...items] : [];
  }
  const normalizeHandle = (raw?: string | null): string =>
    String(raw || '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase();

  const remaining = [...items];
  const result: T[] = [];

  while (remaining.length > 0) {
    const recentHandles = new Set<string>();
    const startIdx = Math.max(0, result.length - (windowSize - 1));
    for (let i = startIdx; i < result.length; i += 1) {
      const h = normalizeHandle(result[i]?.creator_handle);
      if (h) recentHandles.add(h);
    }

    let pickedIdx = remaining.findIndex((item) => {
      const h = normalizeHandle(item.creator_handle);
      return !h || !recentHandles.has(h);
    });

    if (pickedIdx === -1) {
      pickedIdx = 0;
    }

    const [picked] = remaining.splice(pickedIdx, 1);
    result.push(picked);
  }

  return result;
}
