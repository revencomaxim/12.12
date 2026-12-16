export type VideoRadarFormatId =
  | 'talking_head'
  | 'cinematic_broll'
  | 'voiceover_broll'
  | 'storytelling_minidoc'
  | 'tutorial_breakdown'
  | 'pov_day_in_life'
  | 'split_screen_comparison'
  | 'street_interview'
  | 'listicle_tips'
  | 'skit_character'
  | 'before_after';

export type VideoRadarFormatFilter = 'all' | VideoRadarFormatId;

export interface VideoRadarFormatMeta {
  id: VideoRadarFormatId;
  label: string;
  shortLabel: string;
  description: string;
  queryModifiers: readonly string[];
  badgeClass: string;
}

export const VIDEO_RADAR_FORMATS: readonly VideoRadarFormatMeta[] = [
  {
    id: 'talking_head',
    label: 'Talking Head',
    shortLabel: 'Talking Head',
    description: 'Direct-to-camera commentary, hot takes, and spoken hooks',
    queryModifiers: ['heres why', 'nobody talks about', 'unpopular opinion', 'stop doing this', 'the truth about'],
    badgeClass: 'border-sky-400/35 bg-sky-500/12 text-sky-200',
  },
  {
    id: 'cinematic_broll',
    label: 'Cinematic B-Roll / Visual Montage',
    shortLabel: 'Cinematic B-Roll',
    description: 'Visual-first sequences, moody shots, transitions, and aesthetic montages',
    queryModifiers: ['color grading', 'speed ramp', 'shot on iphone', 'behind the lens', 'moody edit'],
    badgeClass: 'border-amber-400/35 bg-amber-500/12 text-amber-200',
  },
  {
    id: 'voiceover_broll',
    label: 'Voiceover + B-Roll',
    shortLabel: 'Voiceover + B-Roll',
    description: 'Narrated voiceover layered over dynamic lifestyle or process footage',
    queryModifiers: ['behind the scenes', 'things nobody tells you', 'note to self', 'creative process', 'quiet mornings'],
    badgeClass: 'border-violet-400/35 bg-violet-500/12 text-violet-200',
  },
  {
    id: 'storytelling_minidoc',
    label: 'Storytelling / Mini-Doc',
    shortLabel: 'Storytelling',
    description: 'Narrative arcs, case studies, origin stories, and mini-documentaries',
    queryModifiers: ['storytime', 'how it started', 'true story', 'how they built', 'wild story'],
    badgeClass: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200',
  },
  {
    id: 'tutorial_breakdown',
    label: 'Tutorial / Breakdown',
    shortLabel: 'Tutorial / Breakdown',
    description: 'Step-by-step walkthroughs, workflow breakdowns, and how-to demos',
    queryModifiers: ['how to', 'step by step', 'tutorial', 'workflow', 'secret trick'],
    badgeClass: 'border-cyan-400/35 bg-cyan-500/12 text-cyan-200',
  },
  {
    id: 'pov_day_in_life',
    label: 'POV / Day-in-the-Life',
    shortLabel: 'POV / Day-in-Life',
    description: 'First-person POV moments, routines, vlogs, and realistic day-in-the-life reels',
    queryModifiers: ['day in my life', 'morning routine', 'spend the day', 'get ready with me', 'realistic routine'],
    badgeClass: 'border-pink-400/35 bg-pink-500/12 text-pink-200',
  },
  {
    id: 'split_screen_comparison',
    label: 'Split-Screen / Reaction / Comparison',
    shortLabel: 'Split-Screen / Vs',
    description: 'Side-by-side comparisons, green-screen reactions, and X vs Y breakdowns',
    queryModifiers: ['expectation vs reality', 'beginner vs pro', 'cheap vs expensive', 'before vs now', 'you vs them'],
    badgeClass: 'border-orange-400/35 bg-orange-500/12 text-orange-200',
  },
  {
    id: 'street_interview',
    label: 'Street Interview / Conversation',
    shortLabel: 'Street Interview',
    description: 'Public mic interviews, podcast clips, and candid 2-person conversations',
    queryModifiers: ['asking strangers', 'what do you do for a living', 'asking locals', 'honest advice', 'strangers answer'],
    badgeClass: 'border-teal-400/35 bg-teal-500/12 text-teal-200',
  },
  {
    id: 'listicle_tips',
    label: 'Listicle / Rapid Tips',
    shortLabel: 'Listicle / Tips',
    description: 'Numbered tips, rapid mistakes to avoid, and punchy checklists',
    queryModifiers: ['5 mistakes', '3 things i wish', '3 tips', 'daily habits', 'rules i live by'],
    badgeClass: 'border-lime-400/35 bg-lime-500/12 text-lime-200',
  },
  {
    id: 'skit_character',
    label: 'Skit / Character Hook',
    shortLabel: 'Skit / Character',
    description: 'Relatable comedy skits, roleplay dialogues, and acted character hooks',
    queryModifiers: ['when your client', 'pov you are', 'every creator knows', 'me explaining', 'nobody else thinks'],
    badgeClass: 'border-fuchsia-400/35 bg-fuchsia-500/12 text-fuchsia-200',
  },
  {
    id: 'before_after',
    label: 'Before & After / Transformation',
    shortLabel: 'Before & After',
    description: 'Dramatic makeovers, raw-to-final edits, and measurable transformations',
    queryModifiers: ['before and after', 'raw vs edited', 'transformation', 'glow up', 'room makeover'],
    badgeClass: 'border-yellow-400/35 bg-yellow-500/12 text-yellow-200',
  },
] as const;

export const VIDEO_RADAR_FORMAT_BY_ID: Record<VideoRadarFormatId, VideoRadarFormatMeta> =
  VIDEO_RADAR_FORMATS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<VideoRadarFormatId, VideoRadarFormatMeta>
  );

const FORMAT_ID_SET = new Set<string>(VIDEO_RADAR_FORMATS.map((f) => f.id));

const FORMAT_ALIAS_MAP: Record<string, VideoRadarFormatId> = {
  talking_head: 'talking_head',
  'talking-head': 'talking_head',
  talkinghead: 'talking_head',
  cinematic_broll: 'cinematic_broll',
  'cinematic-broll': 'cinematic_broll',
  cinematic: 'cinematic_broll',
  broll: 'cinematic_broll',
  voiceover_broll: 'voiceover_broll',
  'voiceover-broll': 'voiceover_broll',
  voiceover: 'voiceover_broll',
  storytelling_minidoc: 'storytelling_minidoc',
  'storytelling-minidoc': 'storytelling_minidoc',
  storytelling: 'storytelling_minidoc',
  minidoc: 'storytelling_minidoc',
  tutorial_breakdown: 'tutorial_breakdown',
  'tutorial-breakdown': 'tutorial_breakdown',
  tutorial: 'tutorial_breakdown',
  breakdown: 'tutorial_breakdown',
  pov_day_in_life: 'pov_day_in_life',
  'pov-day-in-life': 'pov_day_in_life',
  pov: 'pov_day_in_life',
  day_in_life: 'pov_day_in_life',
  split_screen_comparison: 'split_screen_comparison',
  'split-screen-comparison': 'split_screen_comparison',
  split_screen: 'split_screen_comparison',
  comparison: 'split_screen_comparison',
  reaction: 'split_screen_comparison',
  street_interview: 'street_interview',
  'street-interview': 'street_interview',
  interview: 'street_interview',
  listicle_tips: 'listicle_tips',
  'listicle-tips': 'listicle_tips',
  listicle: 'listicle_tips',
  tips: 'listicle_tips',
  skit_character: 'skit_character',
  'skit-character': 'skit_character',
  skit: 'skit_character',
  comedy: 'skit_character',
  before_after: 'before_after',
  'before-after': 'before_after',
  transformation: 'before_after',
};

export function normalizeVideoRadarFormat(raw: unknown): VideoRadarFormatFilter {
  if (typeof raw !== 'string') return 'all';
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '_');
  if (!cleaned || cleaned === 'all' || cleaned === 'all_formats') return 'all';
  if (FORMAT_ID_SET.has(cleaned)) return cleaned as VideoRadarFormatId;
  return FORMAT_ALIAS_MAP[cleaned] || 'all';
}

export function getVideoRadarFormatMeta(id: VideoRadarFormatId | string | null | undefined): VideoRadarFormatMeta | null {
  const normalized = normalizeVideoRadarFormat(id);
  if (normalized === 'all') return null;
  return VIDEO_RADAR_FORMAT_BY_ID[normalized] || null;
}

export interface VideoFormatClassification {
  primaryFormat: VideoRadarFormatId;
  secondaryFormat?: VideoRadarFormatId;
  confidence: 'cached' | 'high' | 'medium' | 'fallback';
}

export interface ClassifiableReelLike {
  video_format?: string | null;
  video_format_secondary?: string | null;
  title?: string | null;
  caption?: string | null;
  transcript?: string | null;
  search_tags?: string[] | null;
  trend_keywords?: string[] | null;
  niche_key?: string | null;
  ai_breakdown?: unknown;
}

const CACHED_PRIMARY_PREFIX = 'fmt:';
const CACHED_SECONDARY_PREFIX = 'fmt2:';

export function extractCachedFormatsFromTags(
  tags?: string[] | null
): { primaryFormat?: VideoRadarFormatId; secondaryFormat?: VideoRadarFormatId } {
  if (!Array.isArray(tags) || tags.length === 0) return {};
  let primaryFormat: VideoRadarFormatId | undefined;
  let secondaryFormat: VideoRadarFormatId | undefined;
  for (const raw of tags) {
    const t = String(raw || '').trim().toLowerCase();
    if (t.startsWith(CACHED_PRIMARY_PREFIX)) {
      const f = normalizeVideoRadarFormat(t.slice(CACHED_PRIMARY_PREFIX.length));
      if (f !== 'all') primaryFormat = f;
    } else if (t.startsWith(CACHED_SECONDARY_PREFIX)) {
      const f = normalizeVideoRadarFormat(t.slice(CACHED_SECONDARY_PREFIX.length));
      if (f !== 'all') secondaryFormat = f;
    }
  }
  return { primaryFormat, secondaryFormat };
}

/**
 * Persists classified format tags inside `search_tags` (`fmt:<primary>`, `fmt2:<secondary>`)
 * so Supabase caches video format classifications automatically with zero SQL schema changes.
 */
export function attachCachedFormatsToSearchTags(
  existingTags: string[] | null | undefined,
  classification: Pick<VideoFormatClassification, 'primaryFormat' | 'secondaryFormat'>
): string[] {
  const cleaned = (Array.isArray(existingTags) ? existingTags : []).filter((tag) => {
    const lower = String(tag || '').trim().toLowerCase();
    return lower.length > 0 && !lower.startsWith(CACHED_PRIMARY_PREFIX) && !lower.startsWith(CACHED_SECONDARY_PREFIX);
  });
  cleaned.push(`${CACHED_PRIMARY_PREFIX}${classification.primaryFormat}`);
  if (
    classification.secondaryFormat &&
    classification.secondaryFormat !== classification.primaryFormat
  ) {
    cleaned.push(`${CACHED_SECONDARY_PREFIX}${classification.secondaryFormat}`);
  }
  return Array.from(new Set(cleaned));
}

interface FormatPatternRule {
  format: VideoRadarFormatId;
  strong: RegExp[];
  medium: RegExp[];
}

const FORMAT_RULES: readonly FormatPatternRule[] = [
  {
    format: 'before_after',
    strong: [
      /\bbefore\s*(?:&|and|vs\.?|to)\s*after\b/i,
      /\braw\s*(?:vs\.?|to|->)\s*(?:final|edited|graded)\b/i,
      /\btransformation\b|\bglow[\s-]?up\b|\bmakeover\b|\bday\s*1\s*(?:vs\.?|to)\s*day\s*\d+/i,
      /\bwait\s+for\s+the\s+(?:result|after|end|final)\b/i,
    ],
    medium: [/\bafter\s+vs\b|\bunedited\b|\bcolor\s+grade\s+reveal\b|\bturned\s+this\s+into\b/i],
  },
  {
    format: 'street_interview',
    strong: [
      /\bstreet\s+interview\b|\basking\s+(?:strangers|people|millionaires|locals|girls|guys)\b/i,
      /\bpodcast\s+clip\b|\binterview(?:ing)?\s+(?:a|an|the|strangers|founders|people)\b/i,
      /\bmic(?:'d)?\s+up\b|\bpublic\s+interview\b|\bwhat\s+do\s+you\s+do\s+for\s+a\s+living\b|\bstrangers\s+answer\b/i,
    ],
    medium: [/\bconversation\s+with\b|\basked\s+\d+\s+people\b|\bq\s*&\s*a\b|\bpodcast\b|\bhonest\s+advice\b/i],
  },
  {
    format: 'split_screen_comparison',
    strong: [
      /\bsplit[\s-]?screen\b|\bside[\s-]?by[\s-]?side\b|\bgreen[\s-]?screen\b/i,
      /\bexpectation\s+vs\.?\s+reality\b|\bbeginner\s+vs\.?\s+(?:pro|expert)\b|\bamateur\s+vs\.?\s+pro\b/i,
      /\b\$\d+\s+vs\.?\s+\$\d+\b|\bcheap\s+vs\.?\s+expensive\b|\breact(?:ing|ion)\s+to\b|\bbefore\s+vs\.?\s+now\b/i,
    ],
    medium: [/\bvs\.?\b|\bcompared\s+to\b|\bcomparison\b|\bduet\b|\bstitch\b|\byou\s+vs\.?\s+them\b/i],
  },
  {
    format: 'pov_day_in_life',
    strong: [
      /\bpov\s*[:\-–—]|\bpoint\s+of\s+view\b/i,
      /\bday\s+in\s+(?:my|the)\s+life\b|\bspend\s+(?:the|a)\s+(?:day|morning|evening)\s+with\s+me\b/i,
      /\bmini\s+vlog\b|\bmorning\s+routine\b|\bnight\s+routine\b|\ba\s+realistic\s+(?:day|routine)\b/i,
    ],
    medium: [/\bvlog\b|\broutine\b|\bcome\s+with\s+me\b|\bget\s+ready\s+with\s+me\b|\bgrwm\b|\bspend\s+the\s+day\b/i],
  },
  {
    format: 'skit_character',
    strong: [
      /\bskit\b|\broleplay\b|\bcomedy\s+(?:reel|sketch)\b|\bparody\b/i,
      /\bwhen\s+your\s+(?:client|boss|friend|mom|dad|boyfriend|girlfriend|editor)\b/i,
      /\bme\s*:\s*.*(?:client|boss|friend|brain|therapist)\s*:/i,
      /\bact(?:ing|ed)\s+out\b|\bcharacter\s+hook\b|\bevery\s+creator\s+knows\b/i,
    ],
    medium: [/\bfunny\b|\bcomedy\b|\brelatable\b|\bmeme\b|\bme\s+(?:trying\s+to|explaining)\b|\blol\b|\bnobody\s+else\s+thinks\b/i],
  },
  {
    format: 'listicle_tips',
    strong: [
      /\b(?:[2-9]|1[0-5])\s+(?:tips|tricks|mistakes|rules|habits|secrets|signs|things|ways|steps|lessons|reasons|tools|apps|hacks)\b/i,
      /\btop\s+(?:[3-9]|10)\b|\bstop\s+doing\s+these\s+\d+\b|\bthings\s+i\s+wish\b|\brules\s+i\s+live\s+by\b/i,
      /\brapid\s+tips\b|\bchecklist\b/i,
    ],
    medium: [/\bnumber\s+one\b|\bnumber\s+1\b|\bfirst(?:ly)?,.*second(?:ly)?\b|\bmistakes\s+to\s+avoid\b|\bdaily\s+habits\b/i],
  },
  {
    format: 'tutorial_breakdown',
    strong: [
      /\btutorial\b|\bhow\s+to\s+[a-z]+\b|\bstep[\s-]?by[\s-]?step\b|\bwalkthrough\b/i,
      /\bbreakdown\b|\bworkflow\b|\bsettings?\s+(?:i\s+use|for)\b|\bhere'?s\s+how\s+(?:i|to)\b|\bsecret\s+trick\b/i,
      /\bdavinci\s+resolve\b|\bpremiere\s+pro\b|\bcapcut\b|\bafter\s+effects\b|\bblender\b|\bfigma\b/i,
    ],
    medium: [/\bguide\b|\bsetup\b|\btips?\s+for\b|\bmasterclass\b|\blearn\s+how\b|\btechnique\b|\bmethod\b/i],
  },
  {
    format: 'storytelling_minidoc',
    strong: [
      /\bstorytime\b|\bmini[\s-]?doc(?:umentary)?\b|\bcase\s+study\b|\btrue\s+story\b|\bwild\s+story\b/i,
      /\bhow\s+[a-z0-9\s]{2,28}\s+(?:went\s+from|built|made|lost|destroyed|changed|became)\b|\bhow\s+it\s+started\b|\bhow\s+they\s+built\b/i,
      /\bthe\s+(?:untold|real|crazy|wild|dark)\s+story\b|\bonce\s+upon\b|\bback\s+in\s+20\d\d\b/i,
      /\bdocumentary\b|\bstory\s+arc\b|\bplot\s+twist\b/i,
    ],
    medium: [/\bstory\b|\bjourney\b|\bhow\s+i\s+(?:went|built|quit|started)\b|\bhistory\s+of\b|\bchapter\b/i],
  },
  {
    format: 'voiceover_broll',
    strong: [
      /\bvoice[\s-]?over\b|\bnarrat(?:ed|ion)\b|\bvisual\s+essay\b|\bvo\s*\+\s*b[\s-]?roll\b/i,
      /\bbehind\s+the\s+scenes\b|\bbts\b|\bprocess\s+video\b|\bmaking\s+of\b|\bnote\s+to\s+self\b|\bthings\s+nobody\s+tells\s+you\b/i,
    ],
    medium: [/\bwhile\s+i\s+(?:film|edit|cook|work|build|paint|shoot)\b|\bcommentary\s+over\b|\bsilent\s+film\b|\bcreative\s+process\b|\bquiet\s+mornings\b/i],
  },
  {
    format: 'cinematic_broll',
    strong: [
      /\bcinematic\s+(?:b[\s-]?roll|montage|reel|shots?|sequence|footage|transitions?)\b/i,
      /\bvisual\s+montage\b|\baesthetic\s+(?:reel|shots?|edits?|vibes?)\b|\bcolor\s+grad(?:e|ing)\b/i,
      /\bspeed\s+ramp\b|\bmatch\s+cut\b|\bfpv\b|\bdrone\s+shots?\b|\bshot\s+on\s+(?:sony|fx3|red|arri|iphone|canon|fuji)\b|\bbehind\s+the\s+lens\b|\bmoody\s+edit\b/i,
    ],
    medium: [/\bcinematic\b|\bb[\s-]?roll\b|\bfilmmak(?:er|ing)\b|\bvideograph(?:y|er)\b|\blut\b|\bcinematography\b|\bvisuals?\b/i],
  },
  {
    format: 'talking_head',
    strong: [
      /\btalking[\s-]?head\b|\bdirect[\s-]?to[\s-]?camera\b|\bunpopular\s+opinion\b|\bhot\s+take\b/i,
      /\bhere'?s\s+why\b|\bheres\s+why\b|\bnobody\s+talks\s+about\b|\bthe\s+truth\s+about\b|\bstop\s+(?:believing|doing\s+this)\b/i,
      /\blet'?s\s+talk\s+about\b|\bhard\s+truth\b|\bexplained\b|\bmy\s+honest\s+take\b/i,
    ],
    medium: [/\badvice\b|\bopinion\b|\bpsychology\b|\bmindset\b|\bwhy\s+most\s+people\b|\bsecret\s+to\b/i],
  },
];

/**
 * Fast, deterministic video format classifier over caption, transcript, title,
 * AI breakdown, and search/trend tags. Uses cached `video_format` or `fmt:` tags
 * immediately if already present.
 */
export function classifyReelVideoFormat(reel: ClassifiableReelLike): VideoFormatClassification {
  const explicitPrimary = normalizeVideoRadarFormat(reel.video_format);
  const explicitSecondary = normalizeVideoRadarFormat(reel.video_format_secondary);
  if (explicitPrimary !== 'all') {
    return {
      primaryFormat: explicitPrimary,
      ...(explicitSecondary !== 'all' && explicitSecondary !== explicitPrimary
        ? { secondaryFormat: explicitSecondary }
        : {}),
      confidence: 'cached',
    };
  }

  const cachedFromTags = extractCachedFormatsFromTags(reel.search_tags);
  if (cachedFromTags.primaryFormat) {
    return {
      primaryFormat: cachedFromTags.primaryFormat,
      ...(cachedFromTags.secondaryFormat &&
      cachedFromTags.secondaryFormat !== cachedFromTags.primaryFormat
        ? { secondaryFormat: cachedFromTags.secondaryFormat }
        : {}),
      confidence: 'cached',
    };
  }

  const titleText = String(reel.title || '').trim();
  const captionText = String(reel.caption || '').trim();
  const transcriptText = String(reel.transcript || '').trim();
  const tagsText = [
    ...(Array.isArray(reel.search_tags) ? reel.search_tags : []),
    ...(Array.isArray(reel.trend_keywords) ? reel.trend_keywords : []),
  ].join(' ');
  let breakdownText = '';
  if (typeof reel.ai_breakdown === 'string') {
    breakdownText = reel.ai_breakdown;
  } else if (reel.ai_breakdown && typeof reel.ai_breakdown === 'object') {
    const bd = reel.ai_breakdown as Record<string, unknown>;
    breakdownText = [
      bd.hookMechanics,
      Array.isArray(bd.pacingAndRetentionBeats)
        ? bd.pacingAndRetentionBeats.join(' ')
        : bd.pacingAndRetentionBeats,
      bd.visualLightingEditingStyle,
      bd.storyStructure,
      bd.whyItOutperformed,
      bd.reusableTakeaway,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join(' ');
  }

  const combined = `${titleText}\n${captionText}\n${transcriptText}\n${tagsText}\n${breakdownText}`;
  const scores = new Map<VideoRadarFormatId, number>();

  for (const rule of FORMAT_RULES) {
    let score = 0;
    for (const re of rule.strong) {
      if (re.test(titleText)) score += 5;
      if (re.test(captionText)) score += 4;
      if (re.test(transcriptText)) score += 4;
      if (re.test(breakdownText)) score += 4;
      if (re.test(tagsText)) score += 3;
    }
    for (const re of rule.medium) {
      if (re.test(combined)) score += 2;
    }
    if (score > 0) {
      scores.set(rule.format, score);
    }
  }

  // Structural speech/visual heuristics when text keywords are subtle:
  const transcriptWords = transcriptText.split(/\s+/).filter(Boolean).length;
  const hasVisualBrollSignals =
    /\b(b-?roll|cinematic|shot|lighting|montage|color\s*grad|aesthetic|camera|lens|visual)\b/i.test(
      combined
    );
  if (transcriptWords >= 28) {
    if (hasVisualBrollSignals) {
      scores.set('voiceover_broll', (scores.get('voiceover_broll') || 0) + 3);
    } else {
      scores.set('talking_head', (scores.get('talking_head') || 0) + 3);
    }
  } else if (transcriptWords === 0 && hasVisualBrollSignals) {
    scores.set('cinematic_broll', (scores.get('cinematic_broll') || 0) + 3);
  }

  const ranked = Array.from(scores.entries()).sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0) {
    // Clean default fallback: spoken transcript -> talking_head; short visual -> cinematic_broll
    return {
      primaryFormat: transcriptWords >= 12 ? 'talking_head' : 'cinematic_broll',
      confidence: 'fallback',
    };
  }

  const [topFormat, topScore] = ranked[0];
  const secondEntry = ranked[1];
  const secondaryFormat =
    secondEntry && secondEntry[1] >= 3 && secondEntry[1] >= Math.floor(topScore * 0.45)
      ? secondEntry[0]
      : undefined;

  return {
    primaryFormat: topFormat,
    ...(secondaryFormat ? { secondaryFormat } : {}),
    confidence: topScore >= 5 ? 'high' : 'medium',
  };
}

export function reelMatchesVideoFormat(
  reel: ClassifiableReelLike,
  selectedFormat: VideoRadarFormatFilter
): boolean {
  if (selectedFormat === 'all') return true;
  const cls = classifyReelVideoFormat(reel);
  return cls.primaryFormat === selectedFormat || cls.secondaryFormat === selectedFormat;
}
