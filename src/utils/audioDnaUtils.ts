import type { CreatorProfile } from './onboardingUtils';

export interface CreatorDnaAudioContext {
  niche: string;
  subNiche?: string;
  targetAudience?: string;
  tone?: string;
  contentPillars?: string[];
  editingStyle?: string;
  instagramHandle?: string;
}

export interface DnaMusicQueryPlan {
  query: string;
  fitTag: string;
  reason?: string;
}

function cleanText(val: unknown, maxLen = 120): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Safely maps a frontend `CreatorProfile` into the compact `CreatorDnaAudioContext`
 * payload expected by `POST /api/sounds/dna-mix`.
 */
export function extractCreatorDnaFromProfile(
  profile: CreatorProfile | Partial<CreatorDnaAudioContext> | Record<string, unknown> | null | undefined
): CreatorDnaAudioContext {
  if (!profile || typeof profile !== 'object') {
    return {
      niche: 'Short-form Creator',
      tone: 'Clean editorial talking-head',
      editingStyle: 'Rhythmic fast cuts with clear voiceover',
    };
  }

  const raw = profile as Record<string, unknown>;
  const radarProfile =
    raw.radarProfile && typeof raw.radarProfile === 'object'
      ? (raw.radarProfile as Record<string, unknown>)
      : null;
  const aiContext =
    raw.aiContext && typeof raw.aiContext === 'object'
      ? (raw.aiContext as Record<string, unknown>)
      : null;
  const brandIdentity =
    raw.brandIdentity && typeof raw.brandIdentity === 'object'
      ? (raw.brandIdentity as Record<string, unknown>)
      : null;
  const voiceDna =
    raw.voiceDna && typeof raw.voiceDna === 'object'
      ? (raw.voiceDna as Record<string, unknown>)
      : null;

  const niche =
    cleanText(radarProfile?.nicheLabel) ||
    cleanText(aiContext?.nicheLabel) ||
    cleanText(raw.niche) ||
    'Short-form Creator';

  const subNiches = [
    cleanText(raw.subNiche, 60),
    cleanText(raw.sub_niche, 60),
    ...(Array.isArray(raw.niches) ? raw.niches.map((s) => cleanText(s, 60)) : []),
    ...(Array.isArray(raw.customNiches) ? raw.customNiches.map((s) => cleanText(s, 60)) : []),
  ].filter(Boolean);

  const subNiche = subNiches.find((s) => s.toLowerCase() !== niche.toLowerCase()) || '';

  const targetAudience =
    cleanText(raw.targetAudience, 140) ||
    cleanText(raw.target_audience, 140) ||
    cleanText(brandIdentity?.targetAudience, 140) ||
    cleanText(aiContext?.targetAudience, 140) ||
    '';

  const toneParts = [
    cleanText(raw.tone, 80),
    cleanText(raw.brandVoiceStyle, 60),
    ...(Array.isArray(raw.brandVoices) ? raw.brandVoices.map((v) => cleanText(v, 40)) : []),
    cleanText(radarProfile?.voiceSummary, 100),
  ].filter(Boolean);

  const tone = Array.from(new Set(toneParts)).slice(0, 3).join(' · ') || 'Crisp modern creator';

  const pillarsRaw = [
    ...(Array.isArray(raw.contentPillars) ? raw.contentPillars : []),
    ...(Array.isArray(raw.content_pillars) ? raw.content_pillars : []),
    ...(Array.isArray(radarProfile?.interestTags) ? radarProfile.interestTags : []),
    ...(Array.isArray(raw.occupationsSkills) ? raw.occupationsSkills : []),
    ...(Array.isArray(aiContext?.corePillars) ? aiContext.corePillars : []),
  ]
    .map((s) => cleanText(s, 48))
    .filter(Boolean);

  const contentPillars = Array.from(new Set(pillarsRaw)).slice(0, 6);

  const editingStyle =
    cleanText(raw.editingStyle, 120) ||
    cleanText(raw.editing_style, 120) ||
    cleanText(aiContext?.visualFraming, 120) ||
    cleanText(voiceDna?.pacingStyle, 100) ||
    'Crisp talking-head & B-roll edits';

  const instagramHandle = cleanText(raw.instagramHandle ?? raw.instagram_handle, 64);

  return {
    niche,
    ...(subNiche ? { subNiche } : {}),
    ...(targetAudience ? { targetAudience } : {}),
    tone,
    ...(contentPillars.length > 0 ? { contentPillars } : {}),
    editingStyle,
    ...(instagramHandle ? { instagramHandle } : {}),
  };
}

/**
 * Produces a stable cache signature for a user's Creator DNA audio context.
 */
export function buildCreatorDnaSignature(ctx: CreatorDnaAudioContext): string {
  const parts = [
    cleanText(ctx.niche, 80).toLowerCase(),
    cleanText(ctx.subNiche, 60).toLowerCase(),
    cleanText(ctx.targetAudience, 80).toLowerCase(),
    cleanText(ctx.tone, 80).toLowerCase(),
    cleanText(ctx.editingStyle, 80).toLowerCase(),
    ...(Array.isArray(ctx.contentPillars)
      ? ctx.contentPillars.map((p) => cleanText(p, 40).toLowerCase()).sort()
      : []),
  ].filter(Boolean);

  const raw = parts.join('|') || 'default-creator-dna';
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `dna_${(hash >>> 0).toString(36)}`;
}

/**
 * Deterministic niche-matched fallback queries when AI query generation is unavailable or times out.
 * Always returns 6 clean music-focused queries (never generic voiceover terms) with concise `DNA Fit` tags.
 */
export function buildDeterministicDnaMusicQueries(
  ctx: CreatorDnaAudioContext
): DnaMusicQueryPlan[] {
  const blob = [
    ctx.niche,
    ctx.subNiche,
    ctx.targetAudience,
    ctx.tone,
    ctx.editingStyle,
    ...(ctx.contentPillars || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const shortNiche = cleanText(ctx.niche, 22) || 'Creator';

  if (/(market|business|agency|finance|entrepreneur|educat|coach|saas|startup|sales|copywrit)/i.test(blob)) {
    return [
      { query: 'motivational instrumental beat', fitTag: `Voiceover bed · ${shortNiche}` },
      { query: 'minimal corporate electronic instrumental', fitTag: 'Clean talking-head bed' },
      { query: 'lo-fi focus beat instrumental', fitTag: 'Retention groove · No lyrics' },
      { query: 'cinematic piano build instrumental', fitTag: 'Storytelling hook riser' },
      { query: 'modern house instrumental edit', fitTag: 'Fast-cut B-roll energy' },
      { query: 'deep synth ambient pulse', fitTag: 'Authority explainer tone' },
    ];
  }

  if (/(fitness|gym|workout|athlete|run|sport|bodybuild|crossfit)/i.test(blob)) {
    return [
      { query: 'phonk gym workout edit', fitTag: `High-BPM drop · ${shortNiche}` },
      { query: 'hard trap instrumental beat', fitTag: 'PR lift climax' },
      { query: 'electronic bass house workout', fitTag: 'Fast training montage' },
      { query: 'cinematic epic drums riser', fitTag: 'Transformation hook' },
      { query: 'dark synthwave drive instrumental', fitTag: 'Focused hustle vibe' },
      { query: 'brazilian phonk remix instrumental', fitTag: 'High-energy reel cuts' },
    ];
  }

  if (/(film|video|photo|cinema|travel|vlog|aesthetic|lifestyle|fashion|beauty)/i.test(blob)) {
    return [
      { query: 'cinematic ambient indie instrumental', fitTag: `B-roll mood · ${shortNiche}` },
      { query: 'dreamy synth pop instrumental', fitTag: 'Aesthetic transition bed' },
      { query: 'warm acoustic chill beat', fitTag: 'Story vlog groove' },
      { query: 'french house groovy instrumental', fitTag: 'Editorial pacing' },
      { query: 'orchestral piano swell cinematic', fitTag: 'Emotional hook build' },
      { query: 'chill lo-fi jazzhop instrumental', fitTag: 'Voiceover friendly' },
    ];
  }

  if (/(tech|ai|coding|software|dev|design|product|camera|gear)/i.test(blob)) {
    return [
      { query: 'minimal tech house instrumental', fitTag: `Product demo · ${shortNiche}` },
      { query: 'clean electronic synth pulse', fitTag: 'Voiceover bed · Crisp' },
      { query: 'cyberpunk ambient beat instrumental', fitTag: 'Tech breakdown vibe' },
      { query: 'chill glitch hop instrumental', fitTag: 'Fast screen-recording cuts' },
      { query: 'modern future garage instrumental', fitTag: 'Sleek editorial mood' },
      { query: 'lo-fi synth study beat', fitTag: 'Deep-dive narration' },
    ];
  }

  return [
    { query: `${shortNiche} instrumental beat`, fitTag: `Niche match · ${shortNiche}` },
    { query: 'minimal electronic voiceover beat', fitTag: 'Clean talking-head bed' },
    { query: 'cinematic build up instrumental', fitTag: 'Hook tension riser' },
    { query: 'modern lo-fi hip hop instrumental', fitTag: 'Smooth retention groove' },
    { query: 'upbeat house edit instrumental', fitTag: 'Dynamic B-roll cuts' },
    { query: 'ambient piano synth instrumental', fitTag: 'Storytelling mood' },
  ];
}

export function sanitizeDnaQueryPlans(
  raw: unknown,
  fallbackCtx: CreatorDnaAudioContext
): DnaMusicQueryPlan[] {
  const out: DnaMusicQueryPlan[] = [];
  const seen = new Set<string>();

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const query = cleanText(obj.query, 80);
      const fitTag = cleanText(obj.fitTag ?? obj.fit_tag ?? obj.tag, 42);
      const reason = cleanText(obj.reason, 120);
      if (!query || query.length < 3) continue;
      const key = query.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        query,
        fitTag: fitTag || `DNA Fit · ${cleanText(fallbackCtx.niche, 20) || 'Mix'}`,
        ...(reason ? { reason } : {}),
      });
      if (out.length >= 8) break;
    }
  }

  if (out.length < 4) {
    for (const fb of buildDeterministicDnaMusicQueries(fallbackCtx)) {
      const key = fb.query.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(fb);
      if (out.length >= 6) break;
    }
  }

  return out;
}
