import { buildProfileStorageKey, getActiveStorageScope } from './scopedStorage.ts';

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
  const lower = text.toLowerCase();

  // Explicitly exclude Reel-only storytelling requests unless they also say "instagram story / ig story / story frames"
  const explicitIgStory =
    /(?<![\p{L}\p{N}])(ig|instagram)\s+(?:stor(?:y|ies)|storie|historias?|сторис|истори\p{L}*)(?![\p{L}\p{N}])/iu.test(lower) ||
    /(?<![\p{L}\p{N}])(?:historias?|storie|stories|сторис|истори\p{L}*)\s+(?:de|di|pour|pentru|für|в|для)\s+(?:ig|instagram|инстаграм\p{L}*)(?![\p{L}\p{N}])/iu.test(lower) ||
    /(?<![\p{L}\p{N}])(?:stor(?:y|ies)|storie|сторис)(?:-|\s+)(?:ideas?|ideen|idei|sequences?|sequenz\p{L}*|secvenț\p{L}*|séquence\p{L}*|sequenza|sequência|frames?|slides?|prompts?|polls?|stickers?|bts|launch|сери\p{L}*|иде\p{L}*|кадр\p{L}*)(?![\p{L}\p{N}])/iu.test(lower) ||
    /(?<![\p{L}\p{N}])(give|write|make|create|suggest|draft|turn\s+(this|it)\s+into|entwirf|schreib|mach|schițează|creează|redacta|escribe|haz|rédige|crée|bozza|scrivi|crea|crie|escreva|сделай|напиши|создай\p{L}*)(?![\p{L}\p{N}])[^.?!]{0,55}(?<![\p{L}\p{N}])(stor(?:y|ies)|storie|сторис)(?![\p{L}\p{N}])/iu.test(lower) ||
    /(?<![\p{L}\p{N}])(daily|raw|casual|today'?s|tägliche|zilnice|diarias|quotidiennes|giornaliere|diárias|ежедневн\p{L}*)\s+(?:stor(?:y|ies)|storie|historias?|сторис)(?![\p{L}\p{N}])/iu.test(lower);

  if (explicitIgStory) return true;

  // Avoid false-positives on "storytelling Reel" or "backstory"
  if (/(?<![\p{L}\p{N}])(storytelling|backstory|story\s+arc|story\s+driven\s+reel|сторителлинг\p{L}*)(?![\p{L}\p{N}])/iu.test(lower)) {
    return false;
  }

  return /(?<![\p{L}\p{N}])(story\s+idea|story-ideen|idei\s+de\s+stor(?:y|ies)|ideas?\s+de\s+historias?|idées?\s+de\s+stor(?:y|ies)|idee\s+per\s+storie|ideias?\s+de\s+stories|иде\p{L}*\s+для\s+сторис)(?![\p{L}\p{N}])/iu.test(lower);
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

/**
 * Deterministic fallback analyzer when a user submits pasted unedited spoken text
 * and upstream AI is temporarily rate-limited or unavailable.
 */
export function buildLocalVoiceDnaFallbackFromText(
  rawText: string,
  durationSec?: number
): VoiceDnaProfile {
  const cleaned = (rawText || '').replace(/\s+/g, ' ').trim();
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
  ];
  const lower = cleaned.toLowerCase();
  const detectedConnectors = connectorCandidates.filter((c) => lower.includes(c)).slice(0, 6);

  const shortSentenceStyle = avgWordsPerSentence <= 11;
  const nowIso = new Date().toISOString();

  return sanitizeVoiceDnaProfile({
    enabled: true,
    measuredWpm: estimatedWpm,
    wpmSource: hasTimedAudio ? 'measured' : 'estimated',
    pacingAndRhythm: shortSentenceStyle
      ? `Crisp, direct spoken rhythm averaging ~${avgWordsPerSentence} words per thought with punchy pauses and short fragments.`
      : `Conversational flowing rhythm averaging ~${avgWordsPerSentence} words per thought, linking ideas naturally before landing a point.`,
    toneAndEnergy: shortSentenceStyle
      ? 'Direct, conversational, grounded, zero fluff.'
      : 'Calm, conversational, thoughtful, unscripted.',
    signaturePhrases:
      detectedConnectors.length > 0
        ? detectedConnectors
        : ['Honestly', 'The thing is', 'So basically'],
    wordsToAvoid: [...PERMANENT_ANTI_SLOP_BAN_LIST],
    cadenceSnippets: sentences.slice(0, 3).map((s) => s.split(/\s+/).slice(0, 12).join(' ')),
    summaryRules: [
      shortSentenceStyle
        ? 'Keep most sentences under 12 words and let fragments breathe.'
        : 'Use natural conversational sentences that flow like a voice note, then punch short on key points.',
      'Skip formal intros and jump straight into the real point.',
      'Never use corporate hype, guru phrasing, or forced exclamation marks.',
      'Sound like you are explaining something to one smart friend, not presenting on stage.',
      hasTimedAudio
        ? `Target ~${estimatedWpm} WPM spoken pacing so lines are effortless to say in one breath.`
        : 'Pace not measured from audio — record a quick voice clip for exact WPM or set your preferred pace manually.',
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
  rawTopic?: string
): VoiceDnaPreviewResult {
  const safe = sanitizeVoiceDnaProfile(voiceDna) || voiceDna;
  const topic = (rawTopic || '').trim() || 'scrapping a half-finished draft and starting over';
  const rulesText = (safe.summaryRules || []).join(' ').toLowerCase();
  const avoidText = (safe.wordsToAvoid || []).join(' ').toLowerCase();
  const noExclamation =
    rulesText.includes('exclamation') || avoidText.includes('exclamation');
  const connector = (safe.signaturePhrases || []).find((p) => p.trim().length >= 3) || 'Honestly';
  const cleanConnector = connector.charAt(0).toUpperCase() + connector.slice(1);
  const wpm = clampVoiceDnaWpm(safe.measuredWpm);
  const shortStyle = wpm >= 150 || /short|blunt|crisp|under \d+ words/i.test(rulesText + ' ' + safe.pacingAndRhythm);

  const punct = noExclamation ? '.' : '.';

  return {
    storyTitle: `Real-time take: ${topic.slice(0, 42)}`,
    storySequence: [
      {
        frameNumber: 1,
        frameType: 'Raw BTS photo',
        visualOrClip: 'Quick phone snap of your desk, screen, or setup mid-process—no polish.',
        onScreenOrSpoken: shortStyle
          ? `${cleanConnector}, almost didn't post about ${topic}${punct}`
          : `${cleanConnector}, I wasn't even planning to share this part of ${topic}, so here is the unfiltered version${punct}`,
        optionalSticker: '',
      },
      {
        frameNumber: 2,
        frameType: '8-sec casual selfie clip',
        visualOrClip: 'Handheld camera, natural room light, talking like a quick voice note.',
        onScreenOrSpoken: shortStyle
          ? `Talking bullet: explain in one breath what felt off and why you changed direction instead of forcing it.`
          : `Talking bullet: walk through the exact moment you realized the first version wasn't working and what you swapped in.`,
        optionalSticker: '',
      },
      {
        frameNumber: 3,
        frameType: 'POV / screen clip',
        visualOrClip: 'Quick 4-second screen tilt or side-by-side clip showing the new direction.',
        onScreenOrSpoken: shortStyle
          ? `Way simpler now. Sometimes cutting half the noise is the whole fix.`
          : `This version already feels ten times cleaner. Half the work is just cutting what feels forced.`,
        optionalSticker: '2-option poll: Scrap & restart / Push through',
      },
      {
        frameNumber: 4,
        frameType: 'Text-on-dark-photo',
        visualOrClip: 'Dimmed candid frame with clean centered text.',
        onScreenOrSpoken: `Curious how you handle this—do you restart from scratch or salvage the first draft?`,
        optionalSticker: 'Question box: What would you do?',
      },
    ],
    copilotReply: shortStyle
      ? `${cleanConnector}, for "${topic}", skip the polished setup and start on the real friction. At your ~${wpm} WPM pace, keep the opening line under 10 words and show the messy proof frame first. People trust the raw mid-process cut way more than a rehearsed pitch.`
      : `${cleanConnector}, the cleanest angle on "${topic}" is showing the real decision right as it happened instead of packaging it like a big lesson. Aim for ~${wpm} WPM so every line stays easy to say in one breath, and let the proof carry the weight without over-explaining it.`,
  };
}

