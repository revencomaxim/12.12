import { buildProfileStorageKey, getActiveStorageScope } from './scopedStorage.ts';
import { foldForMatch } from './textFoldUtils.ts';
import { normalizeUiLanguage, type UiLanguage } from '../i18n/supportedLanguages.ts';

export type VoiceDnaWpmSource = 'measured' | 'estimated' | 'manual';

export interface VoiceDnaProfile {
  enabled: boolean;
  measuredWpm: number;
  wpmSource?: VoiceDnaWpmSource;
  pacingAndRhythm: string;
  toneAndEnergy: string;
  signaturePhrases: string[];
  wordsToAvoid: string[];
  cadenceSnippets: string[];
  summaryRules: string[];
  sampleCount?: number;
  version?: number | string;
  analyzedAt: string;
  updatedAt: string;
}

export interface VoiceDnaStoryFrame {
  frameNumber: number;
  frameType: string;
  visualOrClip: string;
  onScreenOrSpoken: string;
  optionalSticker?: string;
}

export interface VoiceDnaPreviewResult {
  storyTitle: string;
  storySequence: VoiceDnaStoryFrame[];
  copilotReply: string;
}

export const VOICE_DNA_MIN_WPM = 110;
export const VOICE_DNA_MAX_WPM = 190;
export const VOICE_DNA_DEFAULT_WPM = 148;
export const VOICE_DNA_HEADER = 'X-Voice-Dna-Profile';
export const VOICE_DNA_DISABLED_HEADER = 'X-Voice-Dna-Disabled';
export const VOICE_DNA_STORAGE_KEY = 'youtumax_voice_dna_v1';

export const PERMANENT_ANTI_SLOP_BAN_LIST: readonly string[] = [
  'unlock',
  'elevate',
  'game-changer',
  'dive in',
  'level up',
  "in today's world",
  "here's the secret",
  "let's break it down",
  'forced exclamation marks',
  'hype clichés',
];

export const VOICE_DNA_STEP1_PROMPTS: readonly string[] = [
  'What did you do today?',
  'Walk me through the last two hours.',
  'Tell me about something random that happened this week.',
  'What is the last small thing that mildly annoyed you?',
  'Describe your morning from waking up until right now.',
];

export interface VoiceDnaBonusPrompt {
  id: 'opinion' | 'teaching';
  label: string;
  toneTag: string;
  targetSeconds: string;
  prompt: string;
}

export const VOICE_DNA_BONUS_PROMPTS: readonly VoiceDnaBonusPrompt[] = [
  {
    id: 'opinion',
    label: 'Prompt 2 (Optional)',
    toneTag: 'Opinion / Hook Tone',
    targetSeconds: '~30s',
    prompt: "What's one piece of common advice you think is totally wrong?",
  },
  {
    id: 'teaching',
    label: 'Prompt 3 (Optional)',
    toneTag: 'Teaching Tone',
    targetSeconds: '~30s',
    prompt: "Explain one simple thing you're good at like you're talking to a friend.",
  },
];

export function clampVoiceDnaWpm(rawWpm: unknown, fallback = VOICE_DNA_DEFAULT_WPM): number {
  const n = typeof rawWpm === 'number' ? rawWpm : Number(rawWpm);
  if (!Number.isFinite(n) || n <= 0) {
    return Math.max(VOICE_DNA_MIN_WPM, Math.min(VOICE_DNA_MAX_WPM, Math.round(fallback)));
  }
  return Math.max(VOICE_DNA_MIN_WPM, Math.min(VOICE_DNA_MAX_WPM, Math.round(n)));
}

function cleanStringList(raw: unknown, maxItems: number, maxChars: number): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.replace(/\s+/g, ' ').trim().slice(0, maxChars);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Ensures the permanent anti-AI-slop ban list is always merged with any creator-specific avoided words.
 */
export function mergePermanentBanList(rawWordsToAvoid: unknown): string[] {
  const custom = cleanStringList(rawWordsToAvoid, 24, 60);
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const w of [...custom, ...PERMANENT_ANTI_SLOP_BAN_LIST]) {
    const key = w.toLowerCase().trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(w.trim());
    if (merged.length >= 28) break;
  }
  return merged;
}

export function sanitizeVoiceDnaProfile(raw: unknown): VoiceDnaProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const pacingAndRhythm =
    typeof obj.pacingAndRhythm === 'string' && obj.pacingAndRhythm.trim()
      ? obj.pacingAndRhythm.replace(/\s+/g, ' ').trim().slice(0, 360)
      : '';
  const toneAndEnergy =
    typeof obj.toneAndEnergy === 'string' && obj.toneAndEnergy.trim()
      ? obj.toneAndEnergy.replace(/\s+/g, ' ').trim().slice(0, 260)
      : '';
  const signaturePhrases = cleanStringList(obj.signaturePhrases, 14, 70);
  const wordsToAvoid = mergePermanentBanList(obj.wordsToAvoid);
  const cadenceSnippets = cleanStringList(obj.cadenceSnippets, 5, 160);
  const summaryRules = cleanStringList(obj.summaryRules, 14, 150);

  const hasSubstantiveData =
    Boolean(pacingAndRhythm) ||
    Boolean(toneAndEnergy) ||
    signaturePhrases.length > 0 ||
    summaryRules.length > 0 ||
    cadenceSnippets.length > 0;

  if (!hasSubstantiveData) return null;

  const nowIso = new Date().toISOString();
  const rawWpmSource = obj.wpmSource;
  const wpmSource: VoiceDnaWpmSource | undefined =
    rawWpmSource === 'measured' || rawWpmSource === 'estimated' || rawWpmSource === 'manual'
      ? rawWpmSource
      : undefined;
  return {
    enabled: obj.enabled !== false,
    measuredWpm: clampVoiceDnaWpm(obj.measuredWpm, VOICE_DNA_DEFAULT_WPM),
    ...(wpmSource ? { wpmSource } : {}),
    pacingAndRhythm:
      pacingAndRhythm ||
      'Conversational spoken pace with natural short-to-medium sentences and brief pauses between points.',
    toneAndEnergy: toneAndEnergy || 'Direct, grounded, conversational, unscripted.',
    signaturePhrases,
    wordsToAvoid,
    cadenceSnippets,
    summaryRules:
      summaryRules.length > 0
        ? summaryRules
        : [
            'Skip generic intros and jump straight into the point.',
            'Write how a real person talks to one friend, not like a brochure or hype script.',
            'Keep sentences tight and natural with zero AI buzzwords.',
          ],
    sampleCount:
      typeof obj.sampleCount === 'number' && Number.isFinite(obj.sampleCount) && obj.sampleCount > 0
        ? Math.min(3, Math.round(obj.sampleCount))
        : 1,
    analyzedAt:
      typeof obj.analyzedAt === 'string' && obj.analyzedAt.trim()
        ? obj.analyzedAt.slice(0, 64)
        : nowIso,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.slice(0, 64)
        : nowIso,
  };
}

/**
 * Shared backend prompt builder injected across EVERY AI surface (Copilot, Board Chat,
 * Brainstorm, Sparks, Flop Rescue, Hook Battle, Script Generation, Carousels, and Instagram Stories).
 */
export function buildVoiceDnaPrompt(voiceDna: VoiceDnaProfile | null | undefined): string {
  if (!voiceDna || !voiceDna.enabled) return '';

  const safe = sanitizeVoiceDnaProfile(voiceDna);
  if (!safe) return '';

  const wpm = clampVoiceDnaWpm(safe.measuredWpm);
  const lines: string[] = [
    '=== CREATOR SPOKEN VOICE DNA (MANDATORY STYLE MATCH — ZERO ROBOTIC AI COPY) ===',
    `Apply this creator's REAL spoken cadence, word choice, and energy to every response, script, hook, story frame, brainstorm, and carousel copy.`,
    safe.wpmSource === 'estimated'
      ? `- Target Speaking Pace: ~${wpm} WPM (text-estimated — match natural conversational rhythm and sentence breath length).`
      : `- Natural Speaking Speed: ~${wpm} WPM (${(wpm / 60).toFixed(2)} words/sec) — match their real spoken rhythm and sentence breath length.`,
    `- Pacing & Rhythm: ${safe.pacingAndRhythm}`,
    `- Tone & Energy: ${safe.toneAndEnergy}`,
  ];

  if (safe.signaturePhrases.length > 0) {
    lines.push(
      `- Natural Connectors & Signature Phrasing (weave in sparingly only where natural—never force): ${safe.signaturePhrases
        .slice(0, 10)
        .map((p) => `"${p}"`)
        .join(', ')}`
    );
  }

  lines.push(
    `- STRICTLY BANNED WORDS & TONES (NEVER USE): ${safe.wordsToAvoid
      .slice(0, 20)
      .join(', ')}`
  );

  if (safe.summaryRules.length > 0) {
    lines.push('- Writing & Speaking Rules (OBEY ALL):');
    for (const rule of safe.summaryRules.slice(0, 10)) {
      lines.push(`  * ${rule}`);
    }
  }

  if (safe.cadenceSnippets.length > 0) {
    lines.push(
      '- Verbatim Rhythm Samples (CRITICAL: MIMIC CADENCE, PAUSES & SENTENCE STRUCTURE ONLY — NEVER REUSE THE SUBJECT, EVENTS, OR TOPIC OF THESE SNIPPETS):'
    );
    for (const snippet of safe.cadenceSnippets.slice(0, 5)) {
      lines.push(`  * "${snippet}"`);
    }
  }

  lines.push('=== END CREATOR SPOKEN VOICE DNA ===');
  return lines.join('\n');
}

export function buildVoiceDnaCacheSignature(voiceDna: VoiceDnaProfile | null | undefined): string {
  if (!voiceDna || !voiceDna.enabled) return 'vdna:off';
  const rulesSig = (voiceDna.summaryRules || []).join('|').slice(0, 80);
  const avoidSig = (voiceDna.wordsToAvoid || []).slice(0, 6).join(',').slice(0, 40);
  return `vdna:on:${clampVoiceDnaWpm(voiceDna.measuredWpm)}:${voiceDna.updatedAt || ''}:${rulesSig.length}:${avoidSig.length}`;
}

/**
 * Builds the multimodal Gemini audio analysis prompt with strict style-only / zero-topic-leakage guardrails.
 */
export function buildVoiceDnaMultimodalAnalysisPrompt(
  recordingsMeta: Array<{ stepLabel: string; promptText: string; durationSec?: number }>,
  fallbackTranscript?: string
): string {
  const promptContext = recordingsMeta
    .map(
      (r, idx) =>
        `Recording ${idx + 1} (${r.stepLabel}${r.durationSec ? `, ~${Math.round(r.durationSec)}s` : ''}): casual prompt was "${r.promptText}"`
    )
    .join('\n');

  const sourceBlock =
    recordingsMeta.length > 0
      ? `ATTACHED AUDIO SAMPLES:\n${promptContext}\nListen directly to the actual audio recording(s) to evaluate true speaking speed (WPM), pauses, vocal energy, hesitation habits, sentence fragments, and exact word choice.`
      : `RAW UNEDITED SPOKEN TEXT SAMPLE (microphone unavailable fallback):\n"""\n${(fallbackTranscript || '').slice(0, 6000)}\n"""`;

  return `You are a linguistics and creator voice-style analyst extracting a creator's natural SPOKEN VOICE DNA.

${sourceBlock}

CRITICAL ZERO-TOPIC-LEAKAGE GUARDRAIL (NON-NEGOTIABLE):
1. COMPLETELY IGNORE the factual content, daily activities, personal events, errands, meals, work tasks, or test-prompt topics mentioned in the sample.
2. NEVER mention what the person did today, who they met, what they ate, or any specific test topic in pacingAndRhythm, toneAndEnergy, signaturePhrases, wordsToAvoid, or summaryRules.
3. Study ONLY HOW they talk: speaking speed (WPM), pause habits, sentence length, fragments vs. flowing clauses, filler/connector habits, bluntness/dryness/warmth, and natural vocabulary.
4. For cadenceSnippets: pick 3 to 5 very short verbatim phrasing fragments (4–14 words each) that showcase their syntactic rhythm or conversational connectors—prefer topic-neutral phrasing patterns (e.g., "Honestly, I just...", "The thing is, right—", "Wait, let me think about that") rather than biographical facts.
5. For measuredWpm: estimate their REAL natural spoken words-per-minute from the audio duration & spoken words (clamped realistically between 110 and 190 WPM).
6. For toneAndEnergy: use concrete, grounded vocal descriptors (e.g., "calm, dry, unhurried, conversational" or "fast, blunt, slightly sarcastic, direct") — NEVER generic marketing fluff like "engaging, inspiring, dynamic".
7. For wordsToAvoid: list words/tones that clash with how this specific person naturally talks, PLUS include the permanent anti-AI-slop ban items ("unlock", "elevate", "game-changer", "dive in", "level up", "in today's world", "here's the secret", "let's break it down", "forced exclamation marks", "hype clichés").
8. For summaryRules: write 5 to 7 crisp, plain-English, actionable writing rules derived strictly from how they speak (e.g., "Keep sentences under 12 words", "Skip intros and jump straight into the point", "Never use rhetorical hype questions").

Return ONLY valid JSON matching the schema.`;
}

/**
 * Detects when a user is asking for Instagram Story ideas / Story sequences (as opposed to a storytelling Reel).
 */
export function detectInstagramStoryRequest(rawMessage: string): boolean {
  const text = (rawMessage || '').trim();
  if (!text) return false;
  const lower = foldForMatch(text).toLowerCase();

  // Explicitly exclude Reel-only storytelling requests unless they also say "instagram story / ig story / story frames"
  const explicitIgStory =
    /(?<![\p{L}\p{N}])(ig|instagram)\s+(?:stor(?:y|ies)|storie|historias?|сторис|истори\p{L}*)(?![\p{L}\p{N}])/iu.test(lower) ||
    /(?<![\p{L}\p{N}])(?:historias?|storie|stories|сторис|истори\p{L}*)\s+(?:de|di|pour|pentru|fur|в|для)\s+(?:ig|instagram|инстаграм\p{L}*)(?![\p{L}\p{N}])/iu.test(lower) ||
    /(?<![\p{L}\p{N}])(?:stor(?:y|ies)|storie|сторис)(?:-|\s+)(?:ideas?|ideen|idei|sequences?|sequenz\p{L}*|secvent\p{L}*|sequenza|sequencia|frames?|slides?|prompts?|polls?|stickers?|bts|launch|сери\p{L}*|иде\p{L}*|кадр\p{L}*)(?![\p{L}\p{N}])/iu.test(lower) ||
    /(?<![\p{L}\p{N}])(give|write|make|create|suggest|draft|turn\s+(this|it)\s+into|entwirf|schreib|mach|schiteaza|creeaza|redacta|escribe|haz|redige|cree|bozza|scrivi|crea|crie|escreva|сделай|напиши|создай\p{L}*)(?![\p{L}\p{N}])[^.?!]{0,55}(?<![\p{L}\p{N}])(stor(?:y|ies)|storie|сторис)(?![\p{L}\p{N}])/iu.test(lower) ||
    /(?<![\p{L}\p{N}])(daily|raw|casual|today'?s|tagliche|zilnice|diarias|quotidiennes|giornaliere|ежедневн\p{L}*)\s+(?:stor(?:y|ies)|storie|historias?|сторис)(?![\p{L}\p{N}])/iu.test(lower);

  if (explicitIgStory) return true;

  // Avoid false-positives on "storytelling Reel" or "backstory"
  if (/(?<![\p{L}\p{N}])(storytelling|backstory|story\s+arc|story\s+driven\s+reel|сторителлинг\p{L}*)(?![\p{L}\p{N}])/iu.test(lower)) {
    return false;
  }

  return /(?<![\p{L}\p{N}])(story\s+idea|story-ideen|idei\s+de\s+stor(?:y|ies)|ideas?\s+de\s+historias?|idees?\s+de\s+stor(?:y|ies)|idee\s+per\s+storie|ideias?\s+de\s+stories|иде\p{L}*\s+для\s+сторис)(?![\p{L}\p{N}])/iu.test(lower);
}

/**
 * Part 5: Enforces realistic, raw, tap-through 3-to-5-frame Instagram Story sequences
 * instead of mini Reel monologues or over-scripted marketing copy.
 */
export function buildInstagramStorySequenceRules(voiceDna?: VoiceDnaProfile | null): string {
  const voiceLine =
    voiceDna && voiceDna.enabled
      ? `Write every on-screen text and talking bullet strictly in the creator's Voice DNA (${clampVoiceDnaWpm(voiceDna.measuredWpm)} WPM, ${voiceDna.toneAndEnergy}) and NEVER use any banned AI-slop words.`
      : 'Write every on-screen text and talking bullet like a real human texting a friend—short, direct, lowercase-friendly, incomplete-thought-friendly, zero fake hype or AI clichés ("unlock", "elevate", "game-changer", "dive in", "here\'s the secret").';

  return `=== INSTAGRAM STORY GENERATION RULES (REAL HUMAN STORIES — NEVER MINI-SCRIPTS OR REEL CONCEPTS) ===
The user is asking for INSTAGRAM STORY ideas (ephemeral 24-hour tap-through frames), NOT Reel scripts, NOT "story-driven Reel concepts", and NOT polished marketing monologues!
CRITICAL FORMAT RULES:
1. Generate 2 to 3 distinct Instagram Story Sequences (or 1 deep sequence if requested). Each sequence MUST be a realistic, raw, tap-through 3-to-5-frame sequence matching how real humans actually post Stories.
2. For EVERY frame (Frame 1 through Frame 3–5), specify:
   - **Frame Type:** pick a real, low-friction format such as \`Raw BTS photo\`, \`8-sec casual selfie clip\`, \`POV / screen clip\`, \`Text-on-dark-photo\`, or \`Quick desk/gear snap\` (NEVER "cinematic 3-act B-roll montage").
   - **On-Screen Text or Unscripted Talking Bullet:** ultra-casual, short, direct, incomplete-thought-friendly (1–2 short lines max—like an actual Story caption or 1 casual bullet to riff on camera, NOT a memorized monologue).
   - **Optional Natural Sticker:** include ONLY where genuinely natural (max 1–2 stickers per sequence): a simple 2-option poll (e.g., \`Same / Never tried\`) or an honest, low-pressure question box—NEVER cringe engagement bait ("Comment FIRE below!!").
3. ${voiceLine}
4. NEVER pitch Reel concepts when asked for Story ideas. Keep the entire sequence effortless to post in under 3 minutes while living your real day.
=== END INSTAGRAM STORY GENERATION RULES ===`;
}

export function encodeVoiceDnaHeader(voiceDna: VoiceDnaProfile | null | undefined): string {
  if (!voiceDna || !voiceDna.enabled) return '';
  const safe = sanitizeVoiceDnaProfile(voiceDna);
  if (!safe) return '';
  try {
    const compact = {
      enabled: true,
      measuredWpm: safe.measuredWpm,
      ...(safe.wpmSource ? { wpmSource: safe.wpmSource } : {}),
      pacingAndRhythm: safe.pacingAndRhythm.slice(0, 260),
      toneAndEnergy: safe.toneAndEnergy.slice(0, 180),
      signaturePhrases: safe.signaturePhrases.slice(0, 8),
      wordsToAvoid: safe.wordsToAvoid.slice(0, 16),
      cadenceSnippets: safe.cadenceSnippets.slice(0, 4).map((s) => s.slice(0, 120)),
      summaryRules: safe.summaryRules.slice(0, 10).map((r) => r.slice(0, 130)),
      updatedAt: safe.updatedAt,
    };
    const json = JSON.stringify(compact);
    if (typeof btoa === 'function') {
      const bytes = new TextEncoder().encode(json);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    }
    return Buffer.from(json, 'utf8').toString('base64');
  } catch {
    return '';
  }
}

export function decodeVoiceDnaHeader(rawHeader: string | null | undefined): VoiceDnaProfile | null {
  if (!rawHeader || typeof rawHeader !== 'string' || rawHeader.length > 8192) return null;
  try {
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(rawHeader, 'base64').toString('utf8')
        : new TextDecoder().decode(Uint8Array.from(atob(rawHeader), (c) => c.charCodeAt(0)));
    const parsed = JSON.parse(json);
    return sanitizeVoiceDnaProfile(parsed);
  } catch {
    return null;
  }
}

export function getVoiceDnaStorageKey(
  userId?: string | null,
  profileId?: string | null
): string {
  const scope = getActiveStorageScope();
  const uid = userId !== undefined ? userId : scope.userId;
  const pid = profileId !== undefined ? profileId : scope.profileId;
  if (uid) {
    return buildProfileStorageKey(uid, pid, 'voice_dna');
  }
  return VOICE_DNA_STORAGE_KEY;
}

export function loadStoredVoiceDna(
  userId?: string | null,
  profileId?: string | null
): VoiceDnaProfile | null {
  try {
    if (typeof window === 'undefined') return null;
    const key = getVoiceDnaStorageKey(userId, profileId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return sanitizeVoiceDnaProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveStoredVoiceDna(
  voiceDna: VoiceDnaProfile | null,
  userId?: string | null,
  profileId?: string | null
): void {
  try {
    if (typeof window === 'undefined') return;
    const key = getVoiceDnaStorageKey(userId, profileId);
    if (!voiceDna) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(voiceDna));
  } catch {
    // ignore storage errors
  }
}

const VOICE_DNA_CONNECTORS_BY_LANG: Record<UiLanguage, readonly string[]> = {
  en: [
    'honestly',
    'basically',
    'like',
    'actually',
    'so yeah',
    'the thing is',
    'to be honest',
    'literally',
    'anyway',
    'kind of',
    'you know',
    'right',
    'I mean',
  ],
  de: [
    'ehrlich gesagt',
    'eigentlich',
    'halt',
    'quasi',
    'sozusagen',
    'also',
    'im Grunde',
    'irgendwie',
    'ganz ehrlich',
    'na ja',
    'weißt du',
    'genau',
  ],
  ro: [
    'sincer',
    'practic',
    'gen',
    'ca să zic așa',
    'oricum',
    'deci',
    'chestia e',
    'adică',
    'pe bune',
    'cumva',
    'știi',
    'uite',
  ],
  es: [
    'sinceramente',
    'básicamente',
    'o sea',
    'en plan',
    'la verdad',
    'bueno',
    'entonces',
    'a ver',
    'literalmente',
    'digamos',
    'en fin',
    'pues',
  ],
  fr: [
    'franchement',
    'en fait',
    'du coup',
    'genre',
    'bref',
    'en gros',
    'voilà',
    'tu vois',
    'honnêtement',
    'disons',
    'au final',
    'bon',
  ],
  it: [
    'onestamente',
    'praticamente',
    'cioè',
    'tipo',
    'alla fine',
    'diciamo',
    'in pratica',
    'sinceramente',
    'comunque',
    'ecco',
    'sai',
    'insomma',
  ],
  pt: [
    'sinceramente',
    'basicamente',
    'tipo assim',
    'na real',
    'então',
    'enfim',
    'tipo',
    'a questão é',
    'literalmente',
    'meio que',
    'sabe',
    'olha',
  ],
  ru: [
    'честно говоря',
    'короче',
    'в общем',
    'на самом деле',
    'ну типа',
    'как бы',
    'если честно',
    'просто',
    'по сути',
    'слушай',
    'знаешь',
    'кстати',
  ],
};

function resolveVoiceDnaFallbackLang(
  textSample: string,
  uiLanguage?: UiLanguage | string | null
): UiLanguage {
  if (typeof uiLanguage === 'string' && uiLanguage.trim()) {
    return normalizeUiLanguage(uiLanguage);
  }
  const raw = String(textSample || '');
  if (/[\u0400-\u04FF]/.test(raw)) return 'ru';
  const foldedLower = foldForMatch(raw).toLowerCase();
  if (/[ăâîșț]/i.test(raw) || /\b(?:sincer|practic|oricum|deci|chestia|pentru|despre|foarte|adica)\b/.test(foldedLower)) {
    return 'ro';
  }
  if (/[äöüß]/i.test(raw) || /\b(?:ehrlich|eigentlich|sozusagen|irgendwie|wirklich|nicht|oder|und|ich|das)\b/.test(foldedLower)) {
    return 'de';
  }
  if (/[ñ¿¡]/i.test(raw) || /\b(?:sinceramente|basicamente|o sea|en plan|entonces|porque|bueno)\b/.test(foldedLower)) {
    return 'es';
  }
  if (/[çœ]/i.test(raw) || /\b(?:franchement|en fait|du coup|voila|honnetement|c'est|avec|pour)\b/.test(foldedLower)) {
    return 'fr';
  }
  if (/[ãõ]/i.test(raw) || /\b(?:tipo assim|na real|entao|enfim|voce|questao|muito)\b/.test(foldedLower)) {
    return 'pt';
  }
  if (/\b(?:onestamente|praticamente|cioe|alla fine|diciamo|comunque|quindi|perche|questo)\b/.test(foldedLower)) {
    return 'it';
  }
  return 'en';
}

interface VoiceDnaFallbackCopy {
  pacingShort: (avgWords: number) => string;
  pacingLong: (avgWords: number) => string;
  toneShort: string;
  toneLong: string;
  defaultPhrases: [string, string, string];
  ruleShort: string;
  ruleLong: string;
  ruleSkipIntros: string;
  ruleNoHype: string;
  ruleFriendTone: string;
  ruleTimedWpm: (wpm: number) => string;
  ruleEstimatedWpm: string;
  defaultPreviewTopic: string;
  defaultConnector: string;
  storyTitle: (topic: string) => string;
  frame1Type: string;
  frame1Visual: string;
  frame1TextShort: (conn: string, topic: string, punct: string) => string;
  frame1TextLong: (conn: string, topic: string, punct: string) => string;
  frame2Type: string;
  frame2Visual: string;
  frame2TextShort: string;
  frame2TextLong: string;
  frame3Type: string;
  frame3Visual: string;
  frame3TextShort: string;
  frame3TextLong: string;
  frame3Sticker: string;
  frame4Type: string;
  frame4Visual: string;
  frame4Text: string;
  frame4Sticker: string;
  copilotReplyShort: (conn: string, topic: string, wpm: number) => string;
  copilotReplyLong: (conn: string, topic: string, wpm: number) => string;
}

const VOICE_DNA_FALLBACK_COPY: Record<UiLanguage, VoiceDnaFallbackCopy> = {
  en: {
    pacingShort: (avg) =>
      `Crisp, direct spoken rhythm averaging ~${avg} words per thought with punchy pauses and short fragments.`,
    pacingLong: (avg) =>
      `Conversational flowing rhythm averaging ~${avg} words per thought, linking ideas naturally before landing a point.`,
    toneShort: 'Direct, conversational, grounded, zero fluff.',
    toneLong: 'Calm, conversational, thoughtful, unscripted.',
    defaultPhrases: ['Honestly', 'The thing is', 'So basically'],
    ruleShort: 'Keep most sentences under 12 words and let fragments breathe.',
    ruleLong: 'Use natural conversational sentences that flow like a voice note, then punch short on key points.',
    ruleSkipIntros: 'Skip formal intros and jump straight into the real point.',
    ruleNoHype: 'Never use corporate hype, guru phrasing, or forced exclamation marks.',
    ruleFriendTone: 'Sound like you are explaining something to one smart friend, not presenting on stage.',
    ruleTimedWpm: (wpm) => `Target ~${wpm} WPM spoken pacing so lines are effortless to say in one breath.`,
    ruleEstimatedWpm: 'Pace not measured from audio — record a quick voice clip for exact WPM or set your preferred pace manually.',
    defaultPreviewTopic: 'scrapping a half-finished draft and starting over',
    defaultConnector: 'Honestly',
    storyTitle: (topic) => `Real-time take: ${topic}`,
    frame1Type: 'Raw BTS photo',
    frame1Visual: 'Quick phone snap of your desk, screen, or setup mid-process—no polish.',
    frame1TextShort: (conn, topic, p) => `${conn}, almost didn't post about ${topic}${p}`,
    frame1TextLong: (conn, topic, p) =>
      `${conn}, I wasn't even planning to share this part of ${topic}, so here is the unfiltered version${p}`,
    frame2Type: '8-sec casual selfie clip',
    frame2Visual: 'Handheld camera, natural room light, talking like a quick voice note.',
    frame2TextShort: 'Talking bullet: explain in one breath what felt off and why you changed direction instead of forcing it.',
    frame2TextLong: 'Talking bullet: walk through the exact moment you realized the first version wasn\'t working and what you swapped in.',
    frame3Type: 'POV / screen clip',
    frame3Visual: 'Quick 4-second screen tilt or side-by-side clip showing the new direction.',
    frame3TextShort: 'Way simpler now. Sometimes cutting half the noise is the whole fix.',
    frame3TextLong: 'This version already feels ten times cleaner. Half the work is just cutting what feels forced.',
    frame3Sticker: '2-option poll: Scrap & restart / Push through',
    frame4Type: 'Text-on-dark-photo',
    frame4Visual: 'Dimmed candid frame with clean centered text.',
    frame4Text: 'Curious how you handle this—do you restart from scratch or salvage the first draft?',
    frame4Sticker: 'Question box: What would you do?',
    copilotReplyShort: (conn, topic, wpm) =>
      `${conn}, for "${topic}", skip the polished setup and start on the real friction. At your ~${wpm} WPM pace, keep the opening line under 10 words and show the messy proof frame first. People trust the raw mid-process cut way more than a rehearsed pitch.`,
    copilotReplyLong: (conn, topic, wpm) =>
      `${conn}, the cleanest angle on "${topic}" is showing the real decision right as it happened instead of packaging it like a big lesson. Aim for ~${wpm} WPM so every line stays easy to say in one breath, and let the proof carry the weight without over-explaining it.`,
  },
  de: {
    pacingShort: (avg) =>
      `Knackiger, direkter Sprechrhythmus mit ~${avg} Wörtern pro Gedanke, klaren Pausen und kurzen Fragmenten.`,
    pacingLong: (avg) =>
      `Fließender Gesprächsrhythmus mit ~${avg} Wörtern pro Gedanke, der Ideen natürlich verbindet und sauber auf den Punkt kommt.`,
    toneShort: 'Direkt, locker, geerdet, ohne Füllwörter.',
    toneLong: 'Ruhig, natürlich, durchdacht, ungeskriptet.',
    defaultPhrases: ['Ehrlich gesagt', 'Die Sache ist', 'Im Grunde'],
    ruleShort: 'Halte die meisten Sätze unter 12 Wörtern und lass kurze Fragmente atmen.',
    ruleLong: 'Schreibe natürliche Sätze wie in einer Sprachnachricht und setze bei Kernpunkten kurze Akzente.',
    ruleSkipIntros: 'Überspringe formelle Einleitungen und steig direkt beim eigentlichen Punkt ein.',
    ruleNoHype: 'Vermeide Marketing-Hype, Guru-Floskeln und erzwungene Ausrufezeichen.',
    ruleFriendTone: 'Klinge so, als würdest du einem klugen Freund etwas erklären, nicht wie auf einer Bühne.',
    ruleTimedWpm: (wpm) => `Ziele auf ~${wpm} WPM Sprechtempo, damit jeder Satz mühelos in einem Atemzug klappt.`,
    ruleEstimatedWpm: 'Tempo nicht aus Audio gemessen — nimm einen kurzen Sprachclip für exakte WPM auf oder stelle dein Tempo manuell ein.',
    defaultPreviewTopic: 'einen halbfertigen Entwurf verwerfen und neu starten',
    defaultConnector: 'Ehrlich gesagt',
    storyTitle: (topic) => `Echtzeit-Take: ${topic}`,
    frame1Type: 'Rohes BTS-Foto',
    frame1Visual: 'Schneller Handy-Schnappschuss vom Schreibtisch, Bildschirm oder Setup mitten im Prozess — ungeschönt.',
    frame1TextShort: (conn, topic, p) => `${conn}, ich wollte zu ${topic} erst gar nichts posten${p}`,
    frame1TextLong: (conn, topic, p) =>
      `${conn}, ich hatte gar nicht vor, diesen Teil von ${topic} zu teilen — hier ist die ungefilterte Version${p}`,
    frame2Type: '8-Sek.-Selfie-Clip',
    frame2Visual: 'Aus der Hand gefilmt, natürliches Raumlicht, locker wie eine Sprachnachricht.',
    frame2TextShort: 'Stichpunkt: Erkläre in einem Atemzug, was sich falsch angefühlt hat und warum du umgeschwenkt bist.',
    frame2TextLong: 'Stichpunkt: Geh kurz den Moment durch, in dem die erste Version nicht funktionierte, und was du stattdessen geändert hast.',
    frame3Type: 'POV- / Bildschirm-Clip',
    frame3Visual: 'Kurzer 4-Sekunden-Schwenk auf den Bildschirm oder Vorher-Nachher-Vergleich der neuen Richtung.',
    frame3TextShort: 'Viel klarer jetzt. Manchmal löst es alles, die Hälfte wegzustreichen.',
    frame3TextLong: 'Diese Version fühlt sich sofort zehnmal sauberer an. Die halbe Arbeit ist einfach, alles Erzwungene zu streichen.',
    frame3Sticker: 'Umfrage: Neu starten / Durchziehen',
    frame4Type: 'Text auf dunklem Foto',
    frame4Visual: 'Abgedunkeltes Alltagsfoto mit sauber zentriertem Text.',
    frame4Text: 'Wie machst du das — komplett neu anfangen oder den ersten Entwurf retten?',
    frame4Sticker: 'Fragensticker: Was würdest du tun?',
    copilotReplyShort: (conn, topic, wpm) =>
      `${conn}, bei „${topic}“ lass die polierte Einleitung weg und starte direkt bei der echten Reibung. Bei deinem Tempo von ~${wpm} WPM bleib im ersten Satz unter 10 Wörtern und zeig sofort den rohen Beweis-Frame.`,
    copilotReplyLong: (conn, topic, wpm) =>
      `${conn}, der stärkste Blickwinkel für „${topic}“ ist die echte Entscheidung genau im Moment des Entstehens statt einer fertigen Lektion. Bleib bei ~${wpm} WPM, damit jeder Satz in einem Atemzug locker klingt.`,
  },
  ro: {
    pacingShort: (avg) =>
      `Ritm vorbit scurt și direct, în medie ~${avg} cuvinte per idee, cu pauze clare și fragmente concise.`,
    pacingLong: (avg) =>
      `Ritm conversațional fluid, în medie ~${avg} cuvinte per idee, legând ideile natural înainte de concluzie.`,
    toneShort: 'Direct, natural, ancorat în realitate, fără umplutură.',
    toneLong: 'Calm, conversațional, clar, nescriptat.',
    defaultPhrases: ['Sincer', 'Chestia e că', 'Practic'],
    ruleShort: 'Păstrează majoritatea propozițiilor sub 12 cuvinte și lasă pauze scurte să respire.',
    ruleLong: 'Folosește propoziții naturale ca într-un mesaj vocal, apoi lovește scurt pe ideea principală.',
    ruleSkipIntros: 'Sari peste introducerile formale și intră direct în subiect.',
    ruleNoHype: 'Nu folosi clișee de marketing, ton de guru sau semne de exclamare forțate.',
    ruleFriendTone: 'Vorbește ca și cum îi explici unui prieten inteligent, nu ca pe o scenă.',
    ruleTimedWpm: (wpm) => `Vizează ~${wpm} WPM ca replicile să curgă ușor dintr-o singură respirație.`,
    ruleEstimatedWpm: 'Ritmul nu este măsurat din audio — înregistrează un clip scurt pentru WPM exact sau setează-l manual.',
    defaultPreviewTopic: 'să arunci un draft pe jumătate gata și să o iei de la zero',
    defaultConnector: 'Sincer',
    storyTitle: (topic) => `Reacție pe loc: ${topic}`,
    frame1Type: 'Poză BTS brută',
    frame1Visual: 'Poză rapidă cu telefonul la birou, ecran sau setup în plin proces — fără filtre.',
    frame1TextShort: (conn, topic, p) => `${conn}, era cât pe ce să nu postez despre ${topic}${p}`,
    frame1TextLong: (conn, topic, p) =>
      `${conn}, nici nu aveam de gând să arăt partea asta din ${topic}, dar uite varianta fără filtru${p}`,
    frame2Type: 'Clip selfie casual 8s',
    frame2Visual: 'Din mână, lumină naturală din cameră, vorbit relaxat ca un mesaj vocal.',
    frame2TextShort: 'Idee de vorbit: explică dintr-o suflare ce nu suna bine și de ce ai schimbat direcția.',
    frame2TextLong: 'Idee de vorbit: povestește exact momentul în care ți-ai dat seama că prima variantă nu merge și ce ai înlocuit.',
    frame3Type: 'Clip POV / ecran',
    frame3Visual: 'Clip scurt de 4 secunde cu ecranul sau comparația înainte/după pentru noua direcție.',
    frame3TextShort: 'Mult mai simplu acum. Uneori să tai jumătate din zgomot rezolvă tot.',
    frame3TextLong: 'Varianta asta deja se simte de zece ori mai curată. Jumătate din muncă e să tai ce pare forțat.',
    frame3Sticker: 'Sondaj: O iau de la zero / Continui',
    frame4Type: 'Text pe poză întunecată',
    frame4Visual: 'Cadru candid ușor întunecat cu text curat pe centru.',
    frame4Text: 'Curios cum procedezi tu — o iei de la capăt sau salvezi primul draft?',
    frame4Sticker: 'Casetă întrebare: Tu ce ai face?',
    copilotReplyShort: (conn, topic, wpm) =>
      `${conn}, pentru „${topic}”, sari peste introducerea lustruită și intră direct în fricțiunea reală. La ritmul tău de ~${wpm} WPM, ține prima replică sub 10 cuvinte și arată dovada brută din proces încă din primul cadru.`,
    copilotReplyLong: (conn, topic, wpm) =>
      `${conn}, cel mai curat unghi pe „${topic}” este să arăți decizia reală chiar când se întâmplă, nu ambalată ca o lecție mare. Țintește ~${wpm} WPM ca fiecare replică să iasă natural dintr-o respirație.`,
  },
  es: {
    pacingShort: (avg) =>
      `Ritmo hablado ágil y directo con ~${avg} palabras por idea, pausas claras y frases cortas.`,
    pacingLong: (avg) =>
      `Ritmo conversacional fluido con ~${avg} palabras por idea, conectando pensamientos de forma natural antes del remate.`,
    toneShort: 'Directo, cercano, realista, sin relleno.',
    toneLong: 'Tranquilo, conversacional, reflexivo, sin guion rígido.',
    defaultPhrases: ['Sinceramente', 'La cosa es que', 'Básicamente'],
    ruleShort: 'Mantén la mayoría de frases por debajo de 12 palabras y deja respirar los fragmentos.',
    ruleLong: 'Usa frases naturales como en una nota de voz y remata con golpes cortos en las ideas clave.',
    ruleSkipIntros: 'Salta las intros formales y ve directo al punto real.',
    ruleNoHype: 'Nunca uses clichés de marketing, tono de gurú ni signos de exclamación forzados.',
    ruleFriendTone: 'Habla como si se lo explicaras a un amigo listo, no como en una presentación.',
    ruleTimedWpm: (wpm) => `Apunta a ~${wpm} WPM para que cada línea salga sin esfuerzo en una sola respiración.`,
    ruleEstimatedWpm: 'Ritmo no medido desde audio — graba un clip breve para WPM exactos o ajústalo manualmente.',
    defaultPreviewTopic: 'descartar un borrador a medias y empezar de cero',
    defaultConnector: 'Sinceramente',
    storyTitle: (topic) => `Toma en directo: ${topic}`,
    frame1Type: 'Foto BTS cruda',
    frame1Visual: 'Foto rápida con el móvil de tu escritorio, pantalla o setup a mitad del proceso — sin pulir.',
    frame1TextShort: (conn, topic, p) => `${conn}, casi no publico nada sobre ${topic}${p}`,
    frame1TextLong: (conn, topic, p) =>
      `${conn}, ni siquiera pensaba compartir esta parte de ${topic}, así que aquí va la versión sin filtro${p}`,
    frame2Type: 'Clip selfie casual de 8s',
    frame2Visual: 'Cámara en mano, luz natural, hablando como en una nota de voz rápida.',
    frame2TextShort: 'Punto clave: explica en una frase qué no encajaba y por qué cambiaste de dirección.',
    frame2TextLong: 'Punto clave: cuenta el momento exacto en que viste que la primera versión no funcionaba y qué cambiaste.',
    frame3Type: 'Clip POV / pantalla',
    frame3Visual: 'Clip rápido de 4 segundos mostrando la pantalla o el antes y después de la nueva dirección.',
    frame3TextShort: 'Mucho más simple ahora. A veces quitar la mitad del ruido es toda la solución.',
    frame3TextLong: 'Esta versión ya se siente diez veces más limpia. La mitad del trabajo es cortar lo forzado.',
    frame3Sticker: 'Encuesta: Empezar de cero / Seguir adelante',
    frame4Type: 'Texto sobre foto oscura',
    frame4Visual: 'Foto espontánea oscurecida con texto limpio centrado.',
    frame4Text: '¿Cómo lo manejas tú: empiezas desde cero o rescatas el primer borrador?',
    frame4Sticker: 'Caja de preguntas: ¿Qué harías tú?',
    copilotReplyShort: (conn, topic, wpm) =>
      `${conn}, para «${topic}», salta la intro pulida y entra directo en la fricción real. A tu ritmo de ~${wpm} WPM, mantén la primera línea por debajo de 10 palabras y muestra primero la prueba real del proceso.`,
    copilotReplyLong: (conn, topic, wpm) =>
      `${conn}, el mejor enfoque para «${topic}» es mostrar la decisión real en el momento en que ocurre en vez de empaquetarla como una gran lección. Mantén ~${wpm} WPM para que cada línea fluya en una respiración.`,
  },
  fr: {
    pacingShort: (avg) =>
      `Rythme parlé sec et direct d'environ ~${avg} mots par idée, avec des pauses nettes et des phrases courtes.`,
    pacingLong: (avg) =>
      `Rythme conversationnel fluide d'environ ~${avg} mots par idée, reliant les pensées naturellement avant de conclure.`,
    toneShort: 'Direct, naturel, concret, sans remplissage.',
    toneLong: 'Calme, conversationnel, posé, spontané.',
    defaultPhrases: ['Franchement', 'En fait', 'Du coup'],
    ruleShort: 'Garde la plupart des phrases sous 12 mots et laisse respirer les fragments.',
    ruleLong: 'Écris comme dans un message vocal naturel, puis appuie avec des phrases courtes sur les points clés.',
    ruleSkipIntros: 'Coupe les intros formelles et va droit au vrai sujet.',
    ruleNoHype: 'Évite tout jargon marketing, ton de gourou ou point d\'exclamation forcé.',
    ruleFriendTone: 'Parle comme à un ami intelligent, jamais comme sur une scène.',
    ruleTimedWpm: (wpm) => `Vise ~${wpm} MPM pour que chaque phrase passe facilement en un seul souffle.`,
    ruleEstimatedWpm: 'Débit non mesuré sur audio — enregistre un court extrait vocal pour un MPM exact ou règle-le manuellement.',
    defaultPreviewTopic: 'jeter un brouillon à moitié fini et repartir de zéro',
    defaultConnector: 'Franchement',
    storyTitle: (topic) => `Prise sur le vif : ${topic}`,
    frame1Type: 'Photo BTS brute',
    frame1Visual: 'Photo rapide au téléphone de ton bureau, écran ou setup en plein travail — sans filtre.',
    frame1TextShort: (conn, topic, p) => `${conn}, j'ai failli ne pas poster sur ${topic}${p}`,
    frame1TextLong: (conn, topic, p) =>
      `${conn}, je ne comptais même pas montrer cette partie de ${topic}, voici la version sans filtre${p}`,
    frame2Type: 'Clip selfie naturel 8s',
    frame2Visual: 'Caméra à la main, lumière naturelle, comme une note vocale rapide.',
    frame2TextShort: 'Point à dire : explique en une phrase ce qui sonnait faux et pourquoi tu as changé de cap.',
    frame2TextLong: 'Point à dire : raconte le moment exact où la première version ne marchait plus et ce que tu as remplacé.',
    frame3Type: 'Clip POV / écran',
    frame3Visual: 'Court clip de 4 secondes sur l\'écran ou avant/après montrant la nouvelle direction.',
    frame3TextShort: 'Tellement plus simple maintenant. Parfois couper la moitié suffit à tout débloquer.',
    frame3TextLong: 'Cette version est déjà dix fois plus propre. La moitié du travail consiste juste à couper ce qui force.',
    frame3Sticker: 'Sondage : Tout refaire / Continuer',
    frame4Type: 'Texte sur photo sombre',
    frame4Visual: 'Image spontanée assombrie avec texte centré épuré.',
    frame4Text: 'Tu fais comment dans ce cas — tu repars de zéro ou tu sauves le premier brouillon ?',
    frame4Sticker: 'Boîte à questions : Tu ferais quoi ?',
    copilotReplyShort: (conn, topic, wpm) =>
      `${conn}, pour « ${topic} », oublie l'intro léchée et démarre direct sur la vraie friction. À ton rythme de ~${wpm} MPM, garde la première phrase sous 10 mots et montre la preuve brute dès le début.`,
    copilotReplyLong: (conn, topic, wpm) =>
      `${conn}, l'angle le plus juste sur « ${topic} » est de montrer la vraie décision sur le moment plutôt que d'en faire une grande leçon. Vise ~${wpm} MPM pour garder un souffle naturel.`,
  },
  it: {
    pacingShort: (avg) =>
      `Ritmo parlato asciutto e diretto con ~${avg} parole per pensiero, pause nette e frasi brevi.`,
    pacingLong: (avg) =>
      `Ritmo conversazionale fluido con ~${avg} parole per pensiero, collegando le idee in modo naturale prima di chiudere.`,
    toneShort: 'Diretto, naturale, concreto, zero giri di parole.',
    toneLong: 'Calmo, conversazionale, lucido, spontaneo.',
    defaultPhrases: ['Onestamente', 'La verità è', 'In pratica'],
    ruleShort: 'Tieni la maggior parte delle frasi sotto le 12 parole e lascia respirare i frammenti.',
    ruleLong: 'Scrivi come in un vocale spontaneo e poi chiudi con battute brevi sui punti chiave.',
    ruleSkipIntros: 'Salta le intro formali ed entra subito nel punto vero.',
    ruleNoHype: 'Evita hype da marketing, frasi da guru e punti esclamativi forzati.',
    ruleFriendTone: 'Parla come se stessi spiegando qualcosa a un amico sveglio, non dal palco.',
    ruleTimedWpm: (wpm) => `Punta a ~${wpm} WPM così ogni riga scorre senza sforzo in un solo respiro.`,
    ruleEstimatedWpm: 'Ritmo non misurato da audio — registra un breve vocale per WPM esatti o impostalo manualmente.',
    defaultPreviewTopic: 'buttare una bozza a metà e ripartire da zero',
    defaultConnector: 'Onestamente',
    storyTitle: (topic) => `Presa diretta: ${topic}`,
    frame1Type: 'Foto BTS grezza',
    frame1Visual: 'Scatto veloce col telefono di scrivania, schermo o setup a metà lavoro — senza filtri.',
    frame1TextShort: (conn, topic, p) => `${conn}, stavo per non pubblicare nulla su ${topic}${p}`,
    frame1TextLong: (conn, topic, p) =>
      `${conn}, non avevo nemmeno in programma di condividere questa parte di ${topic}, eccola senza filtri${p}`,
    frame2Type: 'Clip selfie casual 8s',
    frame2Visual: 'A mano libera, luce naturale, tono da vocale veloce.',
    frame2TextShort: 'Spunto parlato: spiega in un fiato cosa non tornava e perché hai cambiato direzione.',
    frame2TextLong: 'Spunto parlato: racconta il momento esatto in cui hai capito che la prima versione non reggeva e cosa hai cambiato.',
    frame3Type: 'Clip POV / schermo',
    frame3Visual: 'Breve clip di 4 secondi sullo schermo o prima/dopo che mostra la nuova direzione.',
    frame3TextShort: 'Molto più semplice adesso. A volte tagliare metà del rumore risolve tutto.',
    frame3TextLong: 'Questa versione è già dieci volte più pulita. Metà del lavoro è tagliare ciò che sembra forzato.',
    frame3Sticker: 'Sondaggio: Riparti da zero / Vai avanti',
    frame4Type: 'Testo su foto scura',
    frame4Visual: 'Scatto spontaneo scurito con testo pulito al centro.',
    frame4Text: 'Tu come la gestisci — riparti da zero o salvi la prima bozza?',
    frame4Sticker: 'Box domande: Tu cosa faresti?',
    copilotReplyShort: (conn, topic, wpm) =>
      `${conn}, per «${topic}», salta la premessa patinata e parti subito dall'attrito reale. Al tuo passo di ~${wpm} WPM, tieni la prima riga sotto le 10 parole e mostra subito la prova grezza del processo.`,
    copilotReplyLong: (conn, topic, wpm) =>
      `${conn}, l'angolo più pulito su «${topic}» è mostrare la decisione reale mentre succede invece di impacchettarla come una lezione. Resta sui ~${wpm} WPM per dire ogni riga in un solo respiro.`,
  },
  pt: {
    pacingShort: (avg) =>
      `Ritmo falado direto e ágil com ~${avg} palavras por ideia, pausas firmes e frases curtas.`,
    pacingLong: (avg) =>
      `Ritmo conversacional fluido com ~${avg} palavras por ideia, conectando pensamentos naturalmente antes do fechamento.`,
    toneShort: 'Direto, natural, pé no chão, sem enrolação.',
    toneLong: 'Calmo, conversacional, claro, sem roteiro engessado.',
    defaultPhrases: ['Sinceramente', 'A questão é', 'Basicamente'],
    ruleShort: 'Mantenha a maioria das frases abaixo de 12 palavras e deixe pausas curtas respirarem.',
    ruleLong: 'Use frases naturais como num áudio de WhatsApp e encaixe batidas curtas nos pontos-chave.',
    ruleSkipIntros: 'Pule introduções formais e vá direto ao ponto real.',
    ruleNoHype: 'Nunca use clichês de marketing, tom de guru ou exclamações forçadas.',
    ruleFriendTone: 'Fale como quem explica algo para um amigo inteligente, não como numa palestra.',
    ruleTimedWpm: (wpm) => `Mire em ~${wpm} PPM para que cada fala saia fácil num só fôlego.`,
    ruleEstimatedWpm: 'Ritmo não medido por áudio — grave um clipe rápido para PPM exato ou ajuste manualmente.',
    defaultPreviewTopic: 'descartar um rascunho pela metade e recomeçar do zero',
    defaultConnector: 'Sinceramente',
    storyTitle: (topic) => `Take em tempo real: ${topic}`,
    frame1Type: 'Foto BTS crua',
    frame1Visual: 'Foto rápida no celular da mesa, tela ou setup no meio do processo — sem filtro.',
    frame1TextShort: (conn, topic, p) => `${conn}, quase nem postei sobre ${topic}${p}`,
    frame1TextLong: (conn, topic, p) =>
      `${conn}, nem planejava mostrar essa parte de ${topic}, então vai a versão sem filtro${p}`,
    frame2Type: 'Clipe selfie casual de 8s',
    frame2Visual: 'Câmera na mão, luz natural, falando como num áudio rápido.',
    frame2TextShort: 'Tópico falado: explique num fôlego o que parecia fora do lugar e por que mudou de rota.',
    frame2TextLong: 'Tópico falado: conte o momento exato em que percebeu que a primeira versão não funcionava e o que trocou.',
    frame3Type: 'Clipe POV / tela',
    frame3Visual: 'Clipe rápido de 4 segundos da tela ou antes e depois mostrando a nova direção.',
    frame3TextShort: 'Bem mais simples agora. Às vezes cortar metade do ruído resolve tudo.',
    frame3TextLong: 'Essa versão já parece dez vezes mais limpa. Metade do trabalho é cortar o que soa forçado.',
    frame3Sticker: 'Enquete: Recomeçar do zero / Seguir firme',
    frame4Type: 'Texto em foto escura',
    frame4Visual: 'Foto espontânea escurecida com texto limpo centralizado.',
    frame4Text: 'Curioso como você faz — recomeça do zero ou salva o primeiro rascunho?',
    frame4Sticker: 'Caixinha: O que você faria?',
    copilotReplyShort: (conn, topic, wpm) =>
      `${conn}, para "${topic}", pule a introdução polida e comece na fricção real. No seu ritmo de ~${wpm} PPM, mantenha a abertura abaixo de 10 palavras e mostre a prova crua do processo logo de cara.`,
    copilotReplyLong: (conn, topic, wpm) =>
      `${conn}, o ângulo mais limpo em "${topic}" é mostrar a decisão real na hora em que acontece em vez de embalar como uma grande lição. Mire em ~${wpm} PPM para falar cada linha num só fôlego.`,
  },
  ru: {
    pacingShort: (avg) =>
      `Чёткий, прямой ритм речи в среднем ~${avg} слов на мысль, с живыми паузами и короткими фразами.`,
    pacingLong: (avg) =>
      `Плавный разговорный ритм в среднем ~${avg} слов на мысль, естественно связывающий идеи перед выводом.`,
    toneShort: 'Прямой, живой, приземлённый, без воды.',
    toneLong: 'Спокойный, разговорный, вдумчивый, без заученности.',
    defaultPhrases: ['Честно говоря', 'Суть в том', 'Короче'],
    ruleShort: 'Держите большинство фраз короче 12 слов и оставляйте воздух между мыслями.',
    ruleLong: 'Пишите как естественное голосовое сообщение, выделяя ключевые выводы короткими фразами.',
    ruleSkipIntros: 'Убирайте формальные вступления и сразу переходите к сути.',
    ruleNoHype: 'Никакого инфобиз-хайпа, шаблонных фраз и натянутых восклицательных знаков.',
    ruleFriendTone: 'Звучите так, будто объясняете идею одному умному другу, а не выступаете со сцены.',
    ruleTimedWpm: (wpm) => `Ориентируйтесь на ~${wpm} слов/мин, чтобы реплики легко читались на одном дыхании.`,
    ruleEstimatedWpm: 'Темп не измерен по аудио — запишите короткий голос для точного темпа или задайте его вручную.',
    defaultPreviewTopic: 'выкинуть наполовину готовый черновик и начать заново',
    defaultConnector: 'Честно говоря',
    storyTitle: (topic) => `Живой взгляд: ${topic}`,
    frame1Type: 'Сырое BTS-фото',
    frame1Visual: 'Быстрый кадр на телефон стола, экрана или процесса работы — без глянца.',
    frame1TextShort: (conn, topic, p) => `${conn}, я чуть вообще не стал выкладывать про ${topic}${p}`,
    frame1TextLong: (conn, topic, p) =>
      `${conn}, даже не планировал показывать эту часть про ${topic}, так что вот версия без фильтров${p}`,
    frame2Type: '8-сек. живое селфи',
    frame2Visual: 'С руки, естественный свет, подача как короткое голосовое другу.',
    frame2TextShort: 'Тезис: объясните на одном дыхании, что пошло не так и почему вы сменили направление.',
    frame2TextLong: 'Тезис: расскажите момент, когда поняли, что первый вариант не работает, и что поставили вместо него.',
    frame3Type: 'POV / кадр экрана',
    frame3Visual: 'Быстрый 4-секундный кадр экрана или сравнение до/после с новым решением.',
    frame3TextShort: 'Теперь в разы проще. Иногда убрать половину лишнего — это и есть решение.',
    frame3TextLong: 'Этот вариант уже в десять раз чище. Половина работы — просто вырезать всё натянутое.',
    frame3Sticker: 'Опрос: Начать с нуля / Дожать',
    frame4Type: 'Текст на тёмном фото',
    frame4Visual: 'Приглушённый живой кадр с аккуратным текстом по центру.',
    frame4Text: 'Интересно, как делаете вы — начинаете с нуля или спасаете первый черновик?',
    frame4Sticker: 'Окно вопросов: А как бы вы поступили?',
    copilotReplyShort: (conn, topic, wpm) =>
      `${conn}, для «${topic}» уберите вылизанное вступление и сразу покажите реальную точку трения. При вашем темпе ~${wpm} слов/мин держите первую строку короче 10 слов и начните с живого кадра процесса.`,
    copilotReplyLong: (conn, topic, wpm) =>
      `${conn}, самый сильный угол для «${topic}» — показать само решение в момент, когда оно происходит, а не упаковывать его в громкий урок. Держите ~${wpm} слов/мин, чтобы каждая фраза шла на одном дыхании.`,
  },
};

/**
 * Deterministic fallback analyzer when a user submits pasted unedited spoken text
 * and upstream AI is temporarily rate-limited or unavailable.
 */
export function buildLocalVoiceDnaFallbackFromText(
  rawText: string,
  durationSec?: number,
  uiLanguage?: UiLanguage | string | null
): VoiceDnaProfile {
  const cleaned = (rawText || '').replace(/\s+/g, ' ').trim();
  const lang = resolveVoiceDnaFallbackLang(cleaned, uiLanguage);
  const copy = VOICE_DNA_FALLBACK_COPY[lang] || VOICE_DNA_FALLBACK_COPY.en;

  const words = cleaned ? cleaned.split(/\s+/).filter(Boolean) : [];
  const sentences = cleaned
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 2);
  const avgWordsPerSentence =
    sentences.length > 0 ? Math.round(words.length / sentences.length) : 11;

  const hasTimedAudio = Boolean(durationSec && durationSec >= 8 && words.length >= 10);
  const estimatedWpm = hasTimedAudio
    ? clampVoiceDnaWpm((words.length / durationSec!) * 60)
    : avgWordsPerSentence <= 9
      ? 156
      : avgWordsPerSentence >= 16
        ? 134
        : 146;

  const connectorCandidates = [
    ...VOICE_DNA_CONNECTORS_BY_LANG[lang],
    ...(lang === 'en' ? [] : VOICE_DNA_CONNECTORS_BY_LANG.en),
  ];
  const foldedLower = foldForMatch(cleaned).toLowerCase();
  const detectedConnectors = Array.from(
    new Set(
      connectorCandidates.filter((c) => foldedLower.includes(foldForMatch(c).toLowerCase()))
    )
  ).slice(0, 6);

  const shortSentenceStyle = avgWordsPerSentence <= 11;
  const nowIso = new Date().toISOString();

  return sanitizeVoiceDnaProfile({
    enabled: true,
    measuredWpm: estimatedWpm,
    wpmSource: hasTimedAudio ? 'measured' : 'estimated',
    pacingAndRhythm: shortSentenceStyle
      ? copy.pacingShort(avgWordsPerSentence)
      : copy.pacingLong(avgWordsPerSentence),
    toneAndEnergy: shortSentenceStyle ? copy.toneShort : copy.toneLong,
    signaturePhrases:
      detectedConnectors.length > 0 ? detectedConnectors : [...copy.defaultPhrases],
    wordsToAvoid: [...PERMANENT_ANTI_SLOP_BAN_LIST],
    cadenceSnippets: sentences.slice(0, 3).map((s) => s.split(/\s+/).slice(0, 12).join(' ')),
    summaryRules: [
      shortSentenceStyle ? copy.ruleShort : copy.ruleLong,
      copy.ruleSkipIntros,
      copy.ruleNoHype,
      copy.ruleFriendTone,
      hasTimedAudio ? copy.ruleTimedWpm(estimatedWpm) : copy.ruleEstimatedWpm,
    ],
    sampleCount: 1,
    analyzedAt: nowIso,
    updatedAt: nowIso,
  })!;
}

/**
 * Deterministic fallback for the Instant "Voice Mirror" preview when upstream AI is
 * temporarily rate-limited—generates a realistic 4-frame raw Instagram Story sequence
 * and YouTuMax AI Agent reply strictly honoring the creator's saved Voice DNA rules.
 */
export function buildLocalVoiceDnaPreviewFallback(
  voiceDna: VoiceDnaProfile,
  rawTopic?: string,
  uiLanguage?: UiLanguage | string | null
): VoiceDnaPreviewResult {
  const safe = sanitizeVoiceDnaProfile(voiceDna) || voiceDna;
  const lang = resolveVoiceDnaFallbackLang(
    `${rawTopic || ''} ${safe.pacingAndRhythm || ''} ${(safe.signaturePhrases || []).join(' ')}`,
    uiLanguage
  );
  const copy = VOICE_DNA_FALLBACK_COPY[lang] || VOICE_DNA_FALLBACK_COPY.en;

  const topic = (rawTopic || '').trim() || copy.defaultPreviewTopic;
  const rulesText = foldForMatch((safe.summaryRules || []).join(' ')).toLowerCase();
  const avoidText = foldForMatch((safe.wordsToAvoid || []).join(' ')).toLowerCase();
  const noExclamation =
    /exclamation|ausrufezeichen|exclamare|exclamacion|esclamativ|exclamacao|восклицательн/i.test(
      `${rulesText} ${avoidText}`
    );
  const connector =
    (safe.signaturePhrases || []).find((p) => p.trim().length >= 3) || copy.defaultConnector;
  const cleanConnector = connector.charAt(0).toUpperCase() + connector.slice(1);
  const wpm = clampVoiceDnaWpm(safe.measuredWpm);
  const shortStyle =
    wpm >= 150 ||
    /short|blunt|crisp|under \d+ words|knackig|kurz|scurt|concis|corto|court|breve|curto|коротк|четк/i.test(
      `${rulesText} ${foldForMatch(safe.pacingAndRhythm || '').toLowerCase()}`
    );

  const punct = noExclamation ? '.' : '.';

  return {
    storyTitle: copy.storyTitle(topic.slice(0, 42)),
    storySequence: [
      {
        frameNumber: 1,
        frameType: copy.frame1Type,
        visualOrClip: copy.frame1Visual,
        onScreenOrSpoken: shortStyle
          ? copy.frame1TextShort(cleanConnector, topic, punct)
          : copy.frame1TextLong(cleanConnector, topic, punct),
        optionalSticker: '',
      },
      {
        frameNumber: 2,
        frameType: copy.frame2Type,
        visualOrClip: copy.frame2Visual,
        onScreenOrSpoken: shortStyle ? copy.frame2TextShort : copy.frame2TextLong,
        optionalSticker: '',
      },
      {
        frameNumber: 3,
        frameType: copy.frame3Type,
        visualOrClip: copy.frame3Visual,
        onScreenOrSpoken: shortStyle ? copy.frame3TextShort : copy.frame3TextLong,
        optionalSticker: copy.frame3Sticker,
      },
      {
        frameNumber: 4,
        frameType: copy.frame4Type,
        visualOrClip: copy.frame4Visual,
        onScreenOrSpoken: copy.frame4Text,
        optionalSticker: copy.frame4Sticker,
      },
    ],
    copilotReply: shortStyle
      ? copy.copilotReplyShort(cleanConnector, topic, wpm)
      : copy.copilotReplyLong(cleanConnector, topic, wpm),
  };
}

