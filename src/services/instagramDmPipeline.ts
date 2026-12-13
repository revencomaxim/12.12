import crypto from 'node:crypto';
import { Type } from '@google/genai';
import {
  checkAndConsumeInstagramDmDailyQuota,
  getInstagramBotConfig,
  getUserCreatorMemorySnapshot,
  incrementUserAnalyzedDmCount,
  listInstagramDmInboxItems,
  recordUsageLedgerEntry,
  resolveInstagramGraphApiTarget,
  saveUserCreatorMemorySnapshot,
  updateInstagramDmInboxItemSystem,
  type InstagramDmConceptBeat,
  type InstagramDmInboxRecord,
  type InstagramDmMediaType,
  type InstagramDmTailoredConcept,
  type InstagramDmVisualBreakdown,
  type UsageLedgerWorkflowType,
} from '../db/index.ts';
import { getUserProfile } from '../db/userProfilesRepo.ts';
import {
  buildGlobalCreatorContextBlock,
  type CreatorProfile,
} from '../utils/onboardingUtils.ts';
import {
  buildVoiceDnaPrompt,
  type VoiceDnaProfile,
} from '../utils/voiceDnaUtils.ts';
import {
  formatCreatorMemoryPrefixBlock,
  mergeCreatorMemoryDeterministic,
  type CreatorMemoryRule,
  type CreatorMemorySignalInput,
  type CreatorMemoryStore,
} from '../utils/creatorMemoryUtils.ts';
import {
  VAULT_HOOK_CATEGORIES,
  loadCustomVaultHooks,
  loadSavedVaultHookIds,
  saveCustomVaultHooks,
  saveSavedVaultHookIds,
  type VaultHookCategory,
  type VaultHookItem,
} from '../data/vaultHookBank.ts';
import {
  createAuto3ZoneStrategyBoardFromDm,
  parseInstagramDmCommand,
  type InstagramDmCommandMode,
  type InstagramDmExtractedHookTemplate,
  type InstagramDmLightingBreakdown,
} from './instagramDmCommands.ts';
import {
  stageEphemeralDmClip,
  storeDmKeyframeThumbnail,
  type EphemeralClipHandle,
} from './instagramMediaStorage.ts';
import {
  safeStructuredCall,
  validateVertexInlineMediaBytes,
} from './aiRouter.ts';
import {
  SsrfGuardError,
  isSafePublicUrl,
  readResponseBufferWithLimit,
  safeFetchPublicUrl,
  type DnsLookupFn,
} from '../utils/ssrfGuard.ts';
import type { ProductionFormat } from '../types/script.ts';
import type { AiBoard } from '../types/aiBoard.ts';

export const MAX_INSTAGRAM_DM_MEDIA_BYTES = 12 * 1024 * 1024; // 12 MB binary cap (safely under 14 MB Vertex inline ceiling)
export const MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES = 950; // Strictly <= 950 UTF-8 bytes (Meta hard limit is 1,000 bytes)

const ALLOWED_PRODUCTION_FORMATS: readonly ProductionFormat[] = [
  'cinematic_visual',
  'voiceover_broll',
  'talking_head',
  'text_over_broll',
];

/**
 * Strict hostname allowlist for Instagram/Meta CDN media downloads.
 * Only permits `*.cdninstagram.com`, `*.fbcdn.net`, and `*.instagram.com`.
 */
export function isAllowedMetaMediaHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!clean) return false;
  return (
    clean === 'instagram.com' ||
    clean.endsWith('.instagram.com') ||
    clean === 'cdninstagram.com' ||
    clean.endsWith('.cdninstagram.com') ||
    clean === 'fbcdn.net' ||
    clean.endsWith('.fbcdn.net')
  );
}

export interface SafeMediaDownloadResult {
  ok: boolean;
  buffer?: Buffer;
  mimeType?: string;
  unavailableReason?: string;
  isPrivateOrExpired?: boolean;
}

/**
 * SSRF-safe media downloader for Instagram DM attachment URLs.
 * Enforces:
 * 1) Strict Meta/Instagram CDN domain allowlist (`*.cdninstagram.com`, `*.fbcdn.net`, `*.instagram.com`)
 * 2) DNS resolution check blocking private, loopback, link-local, and metadata IPs
 * 3) Hard 12 MB byte ceiling + Vertex AI inline payload validation
 * 4) Graceful fallback on expired CDN tokens or private account URLs (never throws unhandled errors)
 */
export async function downloadInstagramDmMediaSafe(
  rawUrl: string | null | undefined,
  options?: {
    maxBytes?: number;
    timeoutMs?: number;
    dnsLookup?: DnsLookupFn;
    fetchImpl?: typeof fetch;
  }
): Promise<SafeMediaDownloadResult> {
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!url) {
    return {
      ok: false,
      unavailableReason: 'No media URL provided.',
    };
  }

  const maxBytes = options?.maxBytes ?? MAX_INSTAGRAM_DM_MEDIA_BYTES;

  // Validate URL safety and Meta CDN allowlist before opening any socket
  const validatedUrl = await isSafePublicUrl(url, {
    dnsLookup: options?.dnsLookup,
    allowedHostCheck: isAllowedMetaMediaHost,
  });

  if (!validatedUrl) {
    throw new SsrfGuardError(
      'BLOCKED_HOST',
      'Media URL is not from an allowed Instagram/Meta CDN host or resolves to a blocked IP.',
      403
    );
  }

  try {
    const { response } = await safeFetchPublicUrl(url, {
      method: 'GET',
      headers: {
        Accept: 'video/*,image/*,*/*;q=0.8',
        'User-Agent': 'YouTuMaxStudioBot/1.0',
      },
      maxRedirects: 3,
      timeoutMs: options?.timeoutMs ?? 12_000,
      dnsLookup: options?.dnsLookup,
      fetchImpl: options?.fetchImpl,
      allowedHostCheck: isAllowedMetaMediaHost,
    });

    if (!response.ok) {
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 404 ||
        response.status === 410
      ) {
        return {
          ok: false,
          isPrivateOrExpired: true,
          unavailableReason:
            'Private or expired Reel—only public Reels can be auto-analyzed.',
        };
      }
      return {
        ok: false,
        unavailableReason: `Instagram media CDN returned HTTP ${response.status}.`,
      };
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    // If Meta returns an HTML login wall instead of media binary, treat as private/expired Reel
    if (contentType.includes('text/html')) {
      return {
        ok: false,
        isPrivateOrExpired: true,
        unavailableReason:
          'Private or expired Reel—only public Reels can be auto-analyzed.',
      };
    }

    const buffer = await readResponseBufferWithLimit(response, maxBytes);
    validateVertexInlineMediaBytes(buffer.byteLength);

    const resolvedMime =
      contentType.split(';')[0]?.trim() ||
      (url.toLowerCase().includes('.png')
        ? 'image/png'
        : url.toLowerCase().includes('.jpg') || url.toLowerCase().includes('.jpeg')
          ? 'image/jpeg'
          : 'video/mp4');

    return {
      ok: true,
      buffer,
      mimeType: resolvedMime,
    };
  } catch (err) {
    if (err instanceof SsrfGuardError) {
      if (err.status === 403 || err.status === 400 || err.status === 413) {
        throw err;
      }
      return {
        ok: false,
        unavailableReason: err.message,
      };
    }
    return {
      ok: false,
      isPrivateOrExpired: true,
      unavailableReason:
        'Private or expired Reel—only public Reels can be auto-analyzed.',
    };
  }
}

/**
 * Truncates a string cleanly so its UTF-8 byte length is strictly <= `maxUtf8Bytes`.
 */
export function clampUtf8Bytes(
  text: string,
  maxUtf8Bytes = MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES
): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (Buffer.byteLength(normalized, 'utf8') <= maxUtf8Bytes) {
    return normalized;
  }

  const suffix = '…';
  const suffixBytes = Buffer.byteLength(suffix, 'utf8');
  const targetBytes = Math.max(0, maxUtf8Bytes - suffixBytes);

  let acc = '';
  let usedBytes = 0;
  for (const char of normalized) {
    const charBytes = Buffer.byteLength(char, 'utf8');
    if (usedBytes + charBytes > targetBytes) {
      break;
    }
    acc += char;
    usedBytes += charBytes;
  }
  return `${acc.trimEnd()}${suffix}`;
}

const FORMAT_LABELS: Record<ProductionFormat, string> = {
  cinematic_visual: 'Cinematic Visual (B-Roll + Foley)',
  voiceover_broll: 'Voiceover + B-Roll',
  talking_head: 'Talking Head',
  hybrid: 'Hybrid (Talking Head + B-Roll)',
  text_over_broll: 'Text Over B-Roll',
  custom_plan: 'Custom Plan',
};

/**
 * Formats a concise, Luxury Monochrome plain-text Instagram DM reply
 * tailored to the active micro-command mode (`default`, `hook`, `lighting`, `board`).
 * Guaranteed `<= 950` bytes UTF-8 (well under Meta's 1,000-byte DM ceiling).
 */
export function formatOutboundInstagramDmReply(params: {
  commandMode?: InstagramDmCommandMode;
  visualBreakdown: InstagramDmVisualBreakdown;
  tailoredConcepts: InstagramDmTailoredConcept[];
  extractedHookTemplate?: InstagramDmExtractedHookTemplate | null;
  adaptedHooks?: string[];
  lightingBreakdown?: InstagramDmLightingBreakdown | null;
  senderNote?: string | null;
}): string {
  const mode = params.commandMode || 'default';

  if (mode === 'hook') {
    const hooks = (params.adaptedHooks || []).slice(0, 3);
    const templateLine =
      params.extractedHookTemplate?.template ||
      '[VISUAL: 1.5s pattern interrupt] -> [AUDIO: foley accent] -> [PAYOFF_FRAME]';
    const lines: string[] = [
      'Mode: Hook · 5 brand-adapted hooks saved to your YouTuMax DM Inbox.',
      '',
      `0–3s MECHANIC: ${params.visualBreakdown.hookMechanic}`,
      `TEMPLATE: ${templateLine}`,
      '',
      'TOP 3 ADAPTED HOOKS:',
      ...hooks.map((h, i) => `${i + 1}) ${h}`),
      '',
      'Open Vault & Docs -> DM Inbox to view all 5 hooks or save to Hook Bank.',
    ];
    return clampUtf8Bytes(lines.join('\n'), MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES);
  }

  if (mode === 'lighting' && params.lightingBreakdown) {
    const lb = params.lightingBreakdown;
    const topConcept = params.tailoredConcepts[0];
    const lines: string[] = [
      'Mode: Lighting & Look · Saved to your YouTuMax DM Inbox.',
      '',
      `KEY & PRACTICALS: ${lb.lightDirectionAndPracticals}`,
      `CONTRAST & DEPTH: ${lb.contrastRatio} · ${lb.focalLengthAndDepth}`,
      `PALETTE: ${lb.colorPalette}`,
      `SOLO GEAR SETUP: ${lb.soloReplicationGearCues}`,
      ...(topConcept ? ['', `#1 LOOK CONCEPT: ${topConcept.title}`] : []),
    ];
    return clampUtf8Bytes(lines.join('\n'), MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES);
  }

  const topConcept = params.tailoredConcepts[0];
  if (!topConcept) {
    return clampUtf8Bytes(
      mode === 'board'
        ? 'Strategy Board ready in YouTuMax. Saved to your Vault -> DM Inbox.'
        : 'Saved to your YouTuMax Vault -> DM Inbox. Open YouTuMax to review your 3 tailored concepts.'
    );
  }

  const formatLabel = FORMAT_LABELS[topConcept.productionFormat] || 'Tailored Concept';
  const headerLine =
    mode === 'board'
      ? 'Strategy Board ready · 3-Zone Board & 3 tailored concepts saved in YouTuMax.'
      : 'Saved to your YouTuMax DM Inbox (3 tailored concepts ready).';

  const lines: string[] = [
    headerLine,
    '',
    `WHY IT WORKED: ${params.visualBreakdown.whyItWorked}`,
    '',
    `#1 CONCEPT: ${topConcept.title}`,
    `FORMAT: ${formatLabel}`,
    `HOOK: ${topConcept.hook}`,
    `ANGLE: ${topConcept.angleSummary}`,
    '',
    mode === 'board'
      ? 'Open Strategy Board or Vault -> DM Inbox in YouTuMax to start refining.'
      : 'Open Vault & Docs -> DM Inbox in YouTuMax to send to Board or Production Studio.',
  ];

  return clampUtf8Bytes(lines.join('\n'), MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES);
}

const DM_SYNTHESIS_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  required: ['visualBreakdown', 'tailoredConcepts', 'extractedHookTemplate'],
  properties: {
    visualBreakdown: {
      type: Type.OBJECT,
      required: [
        'formatDetected',
        'hookMechanic',
        'pacingNotes',
        'lightingAndFraming',
        'whyItWorked',
      ],
      properties: {
        formatDetected: {
          type: Type.STRING,
          enum: ALLOWED_PRODUCTION_FORMATS,
        },
        hookMechanic: { type: Type.STRING },
        pacingNotes: { type: Type.STRING },
        lightingAndFraming: { type: Type.STRING },
        whyItWorked: { type: Type.STRING },
      },
    },
    extractedHookTemplate: {
      type: Type.OBJECT,
      required: ['template', 'category', 'formats', 'psychologyTag'],
      properties: {
        template: { type: Type.STRING },
        category: {
          type: Type.STRING,
          enum: VAULT_HOOK_CATEGORIES,
        },
        formats: {
          type: Type.ARRAY,
          items: {
            type: Type.STRING,
            enum: ALLOWED_PRODUCTION_FORMATS,
          },
        },
        psychologyTag: { type: Type.STRING },
      },
    },
    adaptedHooks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    lightingBreakdown: {
      type: Type.OBJECT,
      required: [
        'lightDirectionAndPracticals',
        'contrastRatio',
        'focalLengthAndDepth',
        'colorPalette',
        'soloReplicationGearCues',
      ],
      properties: {
        lightDirectionAndPracticals: { type: Type.STRING },
        contrastRatio: { type: Type.STRING },
        focalLengthAndDepth: { type: Type.STRING },
        colorPalette: { type: Type.STRING },
        soloReplicationGearCues: { type: Type.STRING },
      },
    },
    tailoredConcepts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['title', 'productionFormat', 'hook', 'angleSummary', 'beats'],
        properties: {
          title: { type: Type.STRING },
          productionFormat: {
            type: Type.STRING,
            enum: ALLOWED_PRODUCTION_FORMATS,
          },
          hook: { type: Type.STRING },
          angleSummary: { type: Type.STRING },
          beats: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['label', 'timing', 'visualDirection', 'audioOrDialogue'],
              properties: {
                label: { type: Type.STRING },
                timing: { type: Type.STRING },
                visualDirection: { type: Type.STRING },
                audioOrDialogue: { type: Type.STRING },
                onScreenText: { type: Type.STRING },
              },
            },
          },
        },
      },
    },
  },
};

function normalizeFormat(
  raw: unknown,
  fallback: ProductionFormat = 'cinematic_visual'
): ProductionFormat {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if ((ALLOWED_PRODUCTION_FORMATS as readonly string[]).includes(str)) {
    return str as ProductionFormat;
  }
  return fallback;
}

function normalizeHookCategory(
  raw: unknown,
  fallbackFormat: ProductionFormat
): VaultHookCategory {
  const str = typeof raw === 'string' ? raw.trim() : '';
  if ((VAULT_HOOK_CATEGORIES as readonly string[]).includes(str)) {
    return str as VaultHookCategory;
  }
  return fallbackFormat === 'cinematic_visual'
    ? 'Cinematic, Visual & Silent Pattern Interrupts'
    : 'Proof-First & Instant Visual Payoff';
}

function ensureBracketedHookTemplate(rawTemplate: string, fallbackFormat: ProductionFormat): string {
  const trimmed = rawTemplate.trim();
  if (trimmed && /\[[A-Z0-9_:\s-]{2,}\]/i.test(trimmed)) {
    return trimmed;
  }
  if (fallbackFormat === 'cinematic_visual') {
    return '[VISUAL: 1.5s high-contrast macro action] -> [AUDIO: crisp tactile foley transient] -> [VISUAL: wide hero reveal of [FINAL_SUBJECT]]';
  }
  return 'Left is [BEFORE_SETUP]. Right is [AFTER_SETUP]—the only difference is [ONE_KEY_ADJUSTMENT].';
}

export function buildFallbackDmSynthesis(params: {
  commandMode?: InstagramDmCommandMode;
  senderNote?: string | null;
  captionOrUrl?: string | null;
  nicheLabel?: string | null;
  cameraGearLabel?: string | null;
}): {
  visualBreakdown: InstagramDmVisualBreakdown;
  tailoredConcepts: InstagramDmTailoredConcept[];
  extractedHookTemplate: InstagramDmExtractedHookTemplate;
  adaptedHooks: string[];
  lightingBreakdown: InstagramDmLightingBreakdown;
} {
  const niche = params.nicheLabel?.trim() || 'Solo Filmmaking & Visual Storytelling';
  const gear = params.cameraGearLabel?.trim() || 'Sony FX3 + 24-70mm f/2.8 + single bi-color tube light';
  const noteContext = params.senderNote?.trim()
    ? ` (incorporating your note: "${params.senderNote.trim()}")`
    : '';

  const visualBreakdown: InstagramDmVisualBreakdown = {
    formatDetected: 'cinematic_visual',
    hookMechanic:
      'Immediate kinetic contrast in the first 1.5s paired with tactile camera motion and zero throat-clearing.',
    pacingNotes:
      'Fast 1.2s–1.8s micro-cuts across the setup, breathing into a 3.5s payoff hero frame.',
    lightingAndFraming:
      'High-contrast directional key light at 45° with negative fill, alternating tight macro textures and low-angle wide frames.',
    whyItWorked:
      'Combines an instant visual pattern interrupt with a clear before/after progression that rewards re-watches.',
  };

  const extractedHookTemplate: InstagramDmExtractedHookTemplate = {
    template:
      '[VISUAL: 1.2s dark room or raw setup] -> [AUDIO: tactile switch click] -> [VISUAL: 45° directional key light hits [HERO_SUBJECT]]',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    formats: ['cinematic_visual', 'text_over_broll', 'voiceover_broll'],
    psychologyTag: 'Kinetic Contrast Reveal',
  };

  const adaptedHooks: string[] = [
    `[VISUAL: 1.0s silhouette in dark space] -> [AUDIO: crisp tube-light switch] -> [VISUAL: 45° key light carves out ${niche} hero frame]`,
    `Left is flat overhead room spill. Right is one 45° directional key with negative fill—here is the exact 60-second setup.`,
    `[MACRO FOLEY OPEN] Hands locking ${gear.split('+')[0]?.trim() || 'camera'} onto rig in 0.8s -> immediate cut to finished lit composition.`,
    `Stop lighting the whole room on solo shoots—light only the shadow edge of your subject.`,
    `3 micro-cuts in 4 seconds that turn a cramped corner into a cinematic set.`,
  ];

  const lightingBreakdown: InstagramDmLightingBreakdown = {
    lightDirectionAndPracticals:
      'Single directional key light placed 45° off-axis and slightly above eye level; practical warm tube accent in the background for separation.',
    contrastRatio:
      'High-contrast 4:1 key-to-fill ratio with black fabric or wall negative fill on the camera-near shadow side.',
    focalLengthAndDepth:
      'Alternating 24mm low-angle environmental wide and 50mm/70mm f/2.8 tight macro detail shots for shallow background falloff.',
    colorPalette:
      'Matte tungsten-amber practical highlights (3200K) against cool slate-charcoal shadows (5200K ambient).',
    soloReplicationGearCues: `Using your ${gear}: kill overhead room lights, mount your key 45° camera-left, expose for highlights (-0.7 EV), and shoot into the shadow side.`,
  };

  const tailoredConcepts: InstagramDmTailoredConcept[] = [
    {
      id: `concept_${crypto.randomUUID().slice(0, 8)}`,
      title: `Silent Tactile Progression · ${niche}`,
      productionFormat: 'cinematic_visual',
      hook: '[VISUAL PATTERN INTERRUPT] Macro close-up of hands locking gear into place with crisp metallic foley snap in 0.8s.',
      angleSummary: `Rebuilds the reference reel's kinetic pacing into a silent, foley-driven visual showcase tailored for ${niche}${noteContext}.`,
      beats: [
        {
          id: 'beat-1',
          label: 'Pattern Interrupt Open',
          timing: '0:00–0:02',
          visualDirection:
            'Tight macro frame of the primary action starting mid-motion; quick whip-pan transition.',
          audioOrDialogue:
            '[FOLEY + SFX] Crisp mechanical click + low sub-bass swell (no spoken dialogue).',
          onScreenText: '01 · SETUP',
        },
        {
          id: 'beat-2',
          label: 'Process & Texture Montage',
          timing: '0:02–0:06',
          visualDirection:
            '3 rapid low-angle tracking shots showing lighting contrast and physical movement.',
          audioOrDialogue:
            '[FOLEY + AMBIENCE] Textural room tone, footsteps, and rhythmic shutter/movement accents.',
        },
        {
          id: 'beat-3',
          label: 'Hero Frame Payoff',
          timing: '0:06–0:11',
          visualDirection:
            'Locked-off wide composition revealing the final lit result in full detail.',
          audioOrDialogue:
            '[MUSIC + FOLEY] Clean atmospheric resolve with a subtle riser cut on the final frame.',
          onScreenText: 'FINAL FRAME',
        },
      ],
    },
    {
      id: `concept_${crypto.randomUUID().slice(0, 8)}`,
      title: `15-Second Breakdown · Voiceover + B-Roll`,
      productionFormat: 'voiceover_broll',
      hook: 'Most creators overcomplicate this exact setup—here is the 3-step change that fixed our look.',
      angleSummary: `Pairs the reference reel's visual rhythm with a punchy, zero-fluff voiceover breakdown adapted to ${niche}${noteContext}.`,
      beats: [
        {
          id: 'beat-1',
          label: 'Hook & Visual Proof',
          timing: '0:00–0:03',
          visualDirection:
            'Split-frame or immediate final-result hero shot before cutting back to step 1.',
          audioOrDialogue:
            'Most creators overcomplicate this exact setup—here is the 3-step change that fixed our look.',
          onScreenText: 'THE 3-STEP FIX',
        },
        {
          id: 'beat-2',
          label: 'Core Adjustment',
          timing: '0:03–0:09',
          visualDirection:
            'Over-the-shoulder B-roll demonstrating the key angle and lighting shift.',
          audioOrDialogue:
            'First, kill the overhead spill and angle your key 45 degrees off-axis for instant depth.',
        },
        {
          id: 'beat-3',
          label: 'Side-by-Side Payoff',
          timing: '0:09–0:14',
          visualDirection:
            'Clean before-and-after wipe showing the exact texture and shadow difference.',
          audioOrDialogue: 'Save this setup for your next solo shoot.',
          onScreenText: 'BEFORE vs AFTER',
        },
      ],
    },
    {
      id: `concept_${crypto.randomUUID().slice(0, 8)}`,
      title: `Minimal On-Screen Story · Text Over B-Roll`,
      productionFormat: 'text_over_broll',
      hook: '3 rules I stopped breaking on solo shoots.',
      angleSummary: `Distills the reference mechanic into a high-save, silent-scroll-friendly text-over-B-roll sequence for ${niche}${noteContext}.`,
      beats: [
        {
          id: 'beat-1',
          label: 'Scroll-Stopping Claim',
          timing: '0:00–0:03',
          visualDirection:
            'High-contrast silhouette frame with clean negative space in the upper third for typography.',
          audioOrDialogue: '[INSTRUMENTAL TRACK] Minimal moody beat drop at 0:01.',
          onScreenText: '3 rules I stopped breaking on solo shoots.',
        },
        {
          id: 'beat-2',
          label: 'Rule Stack',
          timing: '0:03–0:08',
          visualDirection:
            'Two crisp 2.5s B-roll clips demonstrating camera placement and shadow control.',
          audioOrDialogue:
            '[INSTRUMENTAL + SUBTLE FOLEY] Sync cuts directly to snare/percussion transients.',
          onScreenText: '1. Shoot into the shadow side\n2. Lock exposure before moving',
        },
        {
          id: 'beat-3',
          label: 'Save Trigger Close',
          timing: '0:08–0:12',
          visualDirection: 'Slow push-in on the finished composition.',
          audioOrDialogue: '[AUDIO TAIL] Clean reverb tail for seamless loop.',
          onScreenText: '3. Let the frame breathe for 3 full seconds.',
        },
      ],
    },
  ];

  return {
    visualBreakdown,
    tailoredConcepts,
    extractedHookTemplate,
    adaptedHooks,
    lightingBreakdown,
  };
}

function sanitizeSynthesizedPayload(
  raw: Record<string, unknown>,
  fallbackParams: {
    commandMode?: InstagramDmCommandMode;
    senderNote?: string | null;
    captionOrUrl?: string | null;
    nicheLabel?: string | null;
    cameraGearLabel?: string | null;
  }
): {
  visualBreakdown: InstagramDmVisualBreakdown;
  tailoredConcepts: InstagramDmTailoredConcept[];
  extractedHookTemplate: InstagramDmExtractedHookTemplate;
  adaptedHooks: string[];
  lightingBreakdown: InstagramDmLightingBreakdown;
} {
  const fallback = buildFallbackDmSynthesis(fallbackParams);
  const rawVb =
    raw.visualBreakdown && typeof raw.visualBreakdown === 'object'
      ? (raw.visualBreakdown as Record<string, unknown>)
      : {};

  const formatDetected = normalizeFormat(
    rawVb.formatDetected,
    fallback.visualBreakdown.formatDetected
  );
  const visualBreakdown: InstagramDmVisualBreakdown = {
    formatDetected,
    hookMechanic:
      typeof rawVb.hookMechanic === 'string' && rawVb.hookMechanic.trim()
        ? rawVb.hookMechanic.trim()
        : fallback.visualBreakdown.hookMechanic,
    pacingNotes:
      typeof rawVb.pacingNotes === 'string' && rawVb.pacingNotes.trim()
        ? rawVb.pacingNotes.trim()
        : fallback.visualBreakdown.pacingNotes,
    lightingAndFraming:
      typeof rawVb.lightingAndFraming === 'string' && rawVb.lightingAndFraming.trim()
        ? rawVb.lightingAndFraming.trim()
        : fallback.visualBreakdown.lightingAndFraming,
    whyItWorked:
      typeof rawVb.whyItWorked === 'string' && rawVb.whyItWorked.trim()
        ? rawVb.whyItWorked.trim()
        : fallback.visualBreakdown.whyItWorked,
  };

  // Sanitize extractedHookTemplate
  const rawHookObj =
    raw.extractedHookTemplate && typeof raw.extractedHookTemplate === 'object'
      ? (raw.extractedHookTemplate as Record<string, unknown>)
      : {};
  const rawFormats = Array.isArray(rawHookObj.formats) ? rawHookObj.formats : [];
  const validFormats = rawFormats
    .map((f) => normalizeFormat(f, formatDetected))
    .filter((f, idx, arr) => arr.indexOf(f) === idx);

  const extractedHookTemplate: InstagramDmExtractedHookTemplate = {
    template: ensureBracketedHookTemplate(
      typeof rawHookObj.template === 'string'
        ? rawHookObj.template
        : fallback.extractedHookTemplate.template,
      formatDetected
    ),
    category: normalizeHookCategory(rawHookObj.category, formatDetected),
    formats:
      validFormats.length > 0 ? validFormats : fallback.extractedHookTemplate.formats,
    psychologyTag:
      typeof rawHookObj.psychologyTag === 'string' && rawHookObj.psychologyTag.trim()
        ? rawHookObj.psychologyTag.trim().slice(0, 40)
        : fallback.extractedHookTemplate.psychologyTag,
  };

  // Sanitize 5 adapted hooks
  const rawAdapted = Array.isArray(raw.adaptedHooks) ? raw.adaptedHooks : [];
  const cleanedAdapted = rawAdapted
    .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
    .map((h) => h.trim());
  const adaptedHooks: string[] = [];
  for (let i = 0; i < 5; i++) {
    adaptedHooks.push(cleanedAdapted[i] || fallback.adaptedHooks[i] || fallback.adaptedHooks[0]);
  }

  // Sanitize lightingBreakdown
  const rawLb =
    raw.lightingBreakdown && typeof raw.lightingBreakdown === 'object'
      ? (raw.lightingBreakdown as Record<string, unknown>)
      : {};
  const lightingBreakdown: InstagramDmLightingBreakdown = {
    lightDirectionAndPracticals:
      typeof rawLb.lightDirectionAndPracticals === 'string' &&
      rawLb.lightDirectionAndPracticals.trim()
        ? rawLb.lightDirectionAndPracticals.trim()
        : fallback.lightingBreakdown.lightDirectionAndPracticals,
    contrastRatio:
      typeof rawLb.contrastRatio === 'string' && rawLb.contrastRatio.trim()
        ? rawLb.contrastRatio.trim()
        : fallback.lightingBreakdown.contrastRatio,
    focalLengthAndDepth:
      typeof rawLb.focalLengthAndDepth === 'string' && rawLb.focalLengthAndDepth.trim()
        ? rawLb.focalLengthAndDepth.trim()
        : fallback.lightingBreakdown.focalLengthAndDepth,
    colorPalette:
      typeof rawLb.colorPalette === 'string' && rawLb.colorPalette.trim()
        ? rawLb.colorPalette.trim()
        : fallback.lightingBreakdown.colorPalette,
    soloReplicationGearCues:
      typeof rawLb.soloReplicationGearCues === 'string' && rawLb.soloReplicationGearCues.trim()
        ? rawLb.soloReplicationGearCues.trim()
        : fallback.lightingBreakdown.soloReplicationGearCues,
  };

  const rawConcepts = Array.isArray(raw.tailoredConcepts) ? raw.tailoredConcepts : [];
  const tailoredConcepts: InstagramDmTailoredConcept[] = [];

  for (let i = 0; i < 3; i++) {
    const item =
      rawConcepts[i] && typeof rawConcepts[i] === 'object'
        ? (rawConcepts[i] as Record<string, unknown>)
        : null;
    const fbConcept = fallback.tailoredConcepts[i] || fallback.tailoredConcepts[0];
    if (!item) {
      tailoredConcepts.push({
        ...fbConcept,
        id: `concept_${crypto.randomUUID().slice(0, 8)}`,
      });
      continue;
    }

    const prodFormat = normalizeFormat(item.productionFormat, fbConcept.productionFormat);
    const rawBeats = Array.isArray(item.beats) ? item.beats : [];
    const beats: InstagramDmConceptBeat[] = rawBeats.slice(0, 6).map((b, bIdx) => {
      const bObj = b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
      return {
        id: `beat-${bIdx + 1}`,
        label:
          typeof bObj.label === 'string' && bObj.label.trim()
            ? bObj.label.trim()
            : `Beat ${bIdx + 1}`,
        timing:
          typeof bObj.timing === 'string' && bObj.timing.trim()
            ? bObj.timing.trim()
            : `0:0${bIdx * 3}–0:0${(bIdx + 1) * 3}`,
        visualDirection:
          typeof bObj.visualDirection === 'string' && bObj.visualDirection.trim()
            ? bObj.visualDirection.trim()
            : 'Tight intentional framing with high-contrast lighting.',
        audioOrDialogue:
          typeof bObj.audioOrDialogue === 'string' && bObj.audioOrDialogue.trim()
            ? bObj.audioOrDialogue.trim()
            : prodFormat === 'cinematic_visual'
              ? '[FOLEY + AMBIENCE] Crisp tactile sound design, no spoken dialogue.'
              : 'Deliver one concise takeaway line.',
        ...(typeof bObj.onScreenText === 'string' && bObj.onScreenText.trim()
          ? { onScreenText: bObj.onScreenText.trim() }
          : {}),
      };
    });

    tailoredConcepts.push({
      id: `concept_${crypto.randomUUID().slice(0, 8)}`,
      title:
        typeof item.title === 'string' && item.title.trim()
          ? item.title.trim()
          : fbConcept.title,
      productionFormat: prodFormat,
      hook:
        typeof item.hook === 'string' && item.hook.trim()
          ? item.hook.trim()
          : fbConcept.hook,
      angleSummary:
        typeof item.angleSummary === 'string' && item.angleSummary.trim()
          ? item.angleSummary.trim()
          : fbConcept.angleSummary,
      beats: beats.length >= 2 ? beats : fbConcept.beats,
    });
  }

  return {
    visualBreakdown,
    tailoredConcepts,
    extractedHookTemplate,
    adaptedHooks,
    lightingBreakdown,
  };
}

function estimatePromptTokens(text: string, mediaBytes = 0): number {
  const textTokens = Math.max(120, Math.ceil(Buffer.byteLength(text || '', 'utf8') / 4));
  const mediaTokens = mediaBytes > 0 ? Math.min(4000, Math.ceil(mediaBytes / 2048)) : 0;
  return textTokens + mediaTokens;
}

/**
 * Synthesizes the reference Reel's visual breakdown, extracted `[BRACKETED]` hook template,
 * micro-command outputs (`hook` / `lighting` / `board` / `default`), and 3 brand-tailored concepts
 * strictly routed through `aiRouter.safeStructuredCall`.
 */
export async function synthesizeBrandTailoredReelConcepts(params: {
  userId: string;
  mediaType: InstagramDmMediaType;
  commandMode?: InstagramDmCommandMode;
  sourceUrl?: string | null;
  caption?: string | null;
  senderNote?: string | null;
  mediaBuffer?: Buffer | null;
  mediaMimeType?: string | null;
  creatorProfileOverride?: CreatorProfile | null;
  voiceDnaOverride?: VoiceDnaProfile | null;
  creatorMemoryOverride?: CreatorMemoryStore | null;
  invokeModelFn?: Parameters<typeof safeStructuredCall>[0]['invokeModelFn'];
}): Promise<{
  commandMode: InstagramDmCommandMode;
  visualBreakdown: InstagramDmVisualBreakdown;
  tailoredConcepts: InstagramDmTailoredConcept[];
  extractedHookTemplate: InstagramDmExtractedHookTemplate;
  adaptedHooks: string[];
  lightingBreakdown: InstagramDmLightingBreakdown | null;
  modelUsed: string;
  usedFallback: boolean;
}> {
  const parsedCmd = parseInstagramDmCommand(params.senderNote);

  const dbProfile =
    params.creatorProfileOverride ?? (await getUserProfile(params.userId).catch(() => null));
  const aiContext = dbProfile?.aiContext ?? null;
  const dmPref = aiContext?.dmPersonalization ?? null;
  const commandMode: InstagramDmCommandMode =
    params.commandMode ||
    (parsedCmd.matchedKeyword
      ? parsedCmd.mode
      : dmPref?.dmAutopilotMode && dmPref.dmAutopilotMode !== 'default'
        ? dmPref.dmAutopilotMode
        : parsedCmd.mode);
  const voiceDna =
    params.voiceDnaOverride ?? (dbProfile?.voiceDna as VoiceDnaProfile | undefined) ?? null;
  const storedSnapshot = getUserCreatorMemorySnapshot(params.userId);
  const creatorMemory =
    params.creatorMemoryOverride ??
    (dbProfile?.creatorMemory as CreatorMemoryStore | undefined) ??
    storedSnapshot;

  const creatorContextBlock = aiContext ? buildGlobalCreatorContextBlock(aiContext, dbProfile) : '';
  const voiceDnaBlock = buildVoiceDnaPrompt(voiceDna);
  // Workspace mode enriches with Creator Memory & Visual Taste DNA
  const creatorMemoryBlock = formatCreatorMemoryPrefixBlock(creatorMemory, { mode: 'workspace' });
  const nicheLabel =
    aiContext?.nicheLabel || dbProfile?.niche || 'Cinematic Solo Filmmaking & Visual Storytelling';
  const cameraGearLabel =
    creatorMemory?.activeContext
      ?.find((r) => /camera gear:/i.test(r.text))
      ?.text.replace(/^camera gear:\s*/i, '') || 'Sony FX3 + 24-70mm f/2.8 + single tube key light';

  const dmPersonalizationLines: string[] = [];
  if (dmPref?.contentOutputLanguage && dmPref.contentOutputLanguage.toLowerCase() !== 'english') {
    dmPersonalizationLines.push(
      `- Content Output Language: Write all concept hooks, dialogue/VO lines, beats, and adapted hooks in ${dmPref.contentOutputLanguage}.`
    );
  } else if (dmPref?.contentOutputLanguage) {
    dmPersonalizationLines.push(`- Content Output Language: ${dmPref.contentOutputLanguage}.`);
  }
  if (Array.isArray(dmPref?.dmPreferredFormats) && dmPref.dmPreferredFormats.length > 0) {
    dmPersonalizationLines.push(
      `- Preferred Production Formats: Prioritize these formats across \`tailoredConcepts\`: ${dmPref.dmPreferredFormats.join(', ')}.`
    );
  }
  if (Array.isArray(dmPref?.tabooWords) && dmPref.tabooWords.length > 0) {
    dmPersonalizationLines.push(
      `- Taboo Words (NEVER include these words anywhere in hooks, beats, or scripts): ${dmPref.tabooWords.slice(0, 20).join(', ')}.`
    );
  }
  if (dmPref?.defaultCta && dmPref.defaultCta.trim()) {
    dmPersonalizationLines.push(
      `- Default Closing CTA (weave naturally when a CTA fits the concept): "${dmPref.defaultCta.trim()}".`
    );
  }
  const dmPersonalizationBlock =
    dmPersonalizationLines.length > 0
      ? ['PER-PROFILE DM AUTO-PILOT PREFERENCES:', ...dmPersonalizationLines].join('\n')
      : '';

  const modeDirective =
    commandMode === 'hook'
      ? [
          'ACTIVE MICRO-COMMAND: `hook` (HOOK-ONLY FAST DISSECTION)',
          '- Focus strictly on the opening 0–3s hook mechanic.',
          '- Extract its anonymized `[BRACKETED]` fill-in-the-blank template in `extractedHookTemplate`.',
          '- Populate `adaptedHooks` with EXACTLY 5 high-converting hooks adapted to this creator’s brand, Voice DNA, and niche.',
        ].join('\n')
      : commandMode === 'lighting'
        ? [
            'ACTIVE MICRO-COMMAND: `lighting` (LIGHTING, LOOK & GRADE BREAKDOWN)',
            '- Populate `lightingBreakdown` with surgical cinematography detail: `lightDirectionAndPracticals`, `contrastRatio`, `focalLengthAndDepth`, `colorPalette`, and `soloReplicationGearCues` tailored to the creator’s saved camera/lighting gear.',
            '- Make all 3 `tailoredConcepts` look-driven concepts that replicate this exact lighting & grading mood.',
          ].join('\n')
        : commandMode === 'board'
          ? [
              'ACTIVE MICRO-COMMAND: `board` (FULL BREAKDOWN + AUTO 3-ZONE STRATEGY BOARD)',
              '- Deliver a complete visual breakdown, extracted `[BRACKETED]` hook template, and 3 shoot-ready concepts so the #1 concept can be wired into a 3-Zone Strategy Board.',
            ].join('\n')
          : [
              'ACTIVE MICRO-COMMAND: `default` (STANDARD FULL BREAKDOWN + 3 CONCEPTS)',
              '- Deliver `visualBreakdown`, `extractedHookTemplate` (with `[BRACKETED]` placeholders), and 3 distinct `tailoredConcepts`.',
            ].join('\n');

  const systemInstruction = [
    'You are the YouTuMax "Send to @YouTuMax" Instagram DM Reel Intake & Concept Adaptation Engine.',
    modeDirective,
    '',
    'CRITICAL STRUCTURAL HOOK EXTRACTION RULE (`extractedHookTemplate`):',
    '- Every analyzed Reel MUST output `extractedHookTemplate.template` as a reusable fill-in-the-blank pattern using uppercase `[BRACKETED]` placeholders (e.g., "[VISUAL: 1.5s pitch-black room] -> [AUDIO: switch click] -> [VISUAL: warm key light hits [SUBJECT]]" or "Left is [BEFORE]. Right is [AFTER]—the only difference is [ONE_CHANGE].").',
    '- Map `extractedHookTemplate.category` to one of the 10 official Vault Hook Bank categories.',
    '',
    'CRITICAL FORMAT-ADAPTIVE RULES:',
    '- If a concept uses `productionFormat: "cinematic_visual"`, its `hook` MUST be a silent visual/kinetic/foley pattern interrupt (NO spoken "Hey guys" monologue), and every beat’s `audioOrDialogue` MUST describe foley, SFX, music transients, or ambient sound rather than spoken lines.',
    '- If a concept uses `voiceover_broll` or `talking_head`, match the creator’s Voice DNA cadence and vocabulary.',
    dmPersonalizationBlock,
    creatorContextBlock,
    voiceDnaBlock,
    creatorMemoryBlock,
  ]
    .filter(Boolean)
    .join('\n\n');

  const promptLines: string[] = [
    `Shared Media Type: ${params.mediaType}`,
    `Command Mode: ${commandMode}`,
    params.sourceUrl ? `Reference URL: ${params.sourceUrl}` : '',
    params.caption ? `Original Reel Caption / Context: ${params.caption}` : '',
    parsedCmd.cleanedNote
      ? `Creator Sender Note (HIGH PRIORITY): "${parsedCmd.cleanedNote}"`
      : params.senderNote
        ? `Creator Sender Note: "${params.senderNote}"`
        : 'Creator Sender Note: None provided (adapt directly to creator niche, Voice DNA, and signature style).',
    '',
    'Return strict JSON matching the schema.',
  ].filter(Boolean);

  const hasInlineMedia = Boolean(params.mediaBuffer && params.mediaBuffer.byteLength > 0);
  if (hasInlineMedia && params.mediaBuffer) {
    validateVertexInlineMediaBytes(params.mediaBuffer.byteLength);
  }

  const promptText = promptLines.join('\n');
  const contents =
    hasInlineMedia && params.mediaBuffer
      ? [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: params.mediaMimeType || 'video/mp4',
                  data: params.mediaBuffer.toString('base64'),
                },
              },
              {
                text: promptText,
              },
            ],
          },
        ]
      : promptText;

  const safeResult = await safeStructuredCall<Record<string, unknown>>({
    task:
      commandMode === 'hook' && !hasInlineMedia
        ? 'text-hooks'
        : hasInlineMedia
          ? 'video-analyze'
          : 'board-synthesis',
    systemInstruction,
    contents,
    responseSchema: DM_SYNTHESIS_SCHEMA,
    invokeModelFn: params.invokeModelFn,
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, errors: ['Expected root JSON object'] };
      }
      const obj = parsed as Record<string, unknown>;
      if (!obj.visualBreakdown || typeof obj.visualBreakdown !== 'object') {
        return { ok: false, errors: ['Missing visualBreakdown object'] };
      }
      if (!Array.isArray(obj.tailoredConcepts) || obj.tailoredConcepts.length < 3) {
        return { ok: false, errors: ['tailoredConcepts must contain 3 concepts'] };
      }
      return { ok: true };
    },
    buildFallback: () =>
      buildFallbackDmSynthesis({
        commandMode,
        senderNote: parsedCmd.cleanedNote || params.senderNote,
        captionOrUrl: params.caption || params.sourceUrl,
        nicheLabel,
        cameraGearLabel,
      }) as unknown as Record<string, unknown>,
  });

  const sanitized = sanitizeSynthesizedPayload(safeResult.data, {
    commandMode,
    senderNote: parsedCmd.cleanedNote || params.senderNote,
    captionOrUrl: params.caption || params.sourceUrl,
    nicheLabel,
    cameraGearLabel,
  });

  // Record silent usage_ledger entry
  const workflowType: UsageLedgerWorkflowType =
    commandMode === 'hook'
      ? 'dm_hook_command'
      : commandMode === 'lighting'
        ? 'dm_lighting_command'
        : commandMode === 'board'
          ? 'dm_board_command'
          : 'dm_reel_analysis';

  const inputTok = estimatePromptTokens(
    `${systemInstruction}\n${promptText}`,
    params.mediaBuffer?.byteLength || 0
  );
  const outputTok = estimatePromptTokens(JSON.stringify(sanitized));
  await recordUsageLedgerEntry({
    user_id: params.userId,
    workflow_type: workflowType,
    model_id: safeResult.modelUsed,
    input_tokens: inputTok,
    output_tokens: outputTok,
  });

  return {
    commandMode,
    visualBreakdown: sanitized.visualBreakdown,
    tailoredConcepts: sanitized.tailoredConcepts,
    extractedHookTemplate: sanitized.extractedHookTemplate,
    adaptedHooks: sanitized.adaptedHooks,
    lightingBreakdown: commandMode === 'lighting' ? sanitized.lightingBreakdown : null,
    modelUsed: safeResult.modelUsed,
    usedFallback: safeResult.usedFallback,
  };
}

// ============================================================================
// Part 2 — Passive "Visual Taste DNA" Distiller (Integrated with Creator Memory)
// ============================================================================

const VISUAL_TASTE_DNA_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  required: ['visualTasteRules'],
  properties: {
    visualTasteRules: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
};

export function buildFallbackVisualTasteRules(
  breakdowns: InstagramDmVisualBreakdown[]
): string[] {
  const sampleHooks = breakdowns
    .map((b) => b.hookMechanic)
    .filter(Boolean)
    .slice(0, 2);
  const sampleLighting = breakdowns
    .map((b) => b.lightingAndFraming)
    .filter(Boolean)
    .slice(0, 2);
  const samplePacing = breakdowns
    .map((b) => b.pacingNotes)
    .filter(Boolean)
    .slice(0, 2);

  return [
    sampleLighting[0]
      ? `Visual Taste (Lighting & Framing): ${sampleLighting[0].slice(0, 130)}`
      : 'Visual Taste (Lighting & Framing): High-contrast 45° directional key lighting with negative fill and warm practical accents.',
    samplePacing[0]
      ? `Visual Taste (Cut Rhythm): ${samplePacing[0].slice(0, 130)}`
      : 'Visual Taste (Cut Rhythm): Fast 1.2s–1.8s setup micro-cuts resolving into a 3s locked-off hero payoff frame.',
    sampleHooks[0]
      ? `Visual Taste (0–3s Hook Instinct): ${sampleHooks[0].slice(0, 130)}`
      : 'Visual Taste (0–3s Hook Instinct): Immediate tactile foley + kinetic motion open in the first 1.5s with zero spoken intro fluff.',
    'Visual Taste (Audio & Texture): Tactile room tone, crisp mechanical foley transients, and restrained minimal beat drops.',
  ];
}

/**
 * Compresses the user's recent 5–15 DM Inbox breakdowns into 4–6 crisp, high-signal
 * `Visual Taste DNA` rules using fast Tier 3 (`'creator-memory-merge'`) via `services/aiRouter`,
 * merges and deduplicates them into `CreatorMemoryStore` under `memoryGroup: 'visual_taste_dna'`,
 * and logs to `usage_ledger`.
 */
export async function distillVisualTasteDna(params: {
  userId: string;
  currentMemory?: CreatorMemoryStore | null;
  invokeModelFn?: Parameters<typeof safeStructuredCall>[0]['invokeModelFn'];
}): Promise<{
  distilledRules: string[];
  updatedMemory: CreatorMemoryStore;
  analyzedItemCount: number;
  modelUsed: string;
}> {
  const readyItems = await listInstagramDmInboxItems(params.userId, { filter: 'ready' });
  const recentBreakdowns = readyItems
    .slice(0, 15)
    .map((item) => item.blueprint_summary_json)
    .filter((vb): vb is InstagramDmVisualBreakdown => Boolean(vb));

  const baseMemory =
    params.currentMemory ?? getUserCreatorMemorySnapshot(params.userId);

  const systemInstruction = [
    'You are the YouTuMax Visual Taste DNA Distiller.',
    'Compress the creator’s recent shared Instagram DM Reel breakdowns into 4 to 6 crisp, reusable Visual Taste DNA rules.',
    'Focus strictly on recurring visual patterns: lighting setups, contrast ratios, cut rhythm, 0–3s hook mechanics, camera framing, and audio texture.',
    'NEVER include raw URLs, clip timestamps, or one-off noise. Keep each rule concise (12–24 words).',
  ].join('\n');

  const breakdownDigest =
    recentBreakdowns.length > 0
      ? recentBreakdowns
          .map(
            (vb, idx) =>
              `Reel #${idx + 1} [${vb.formatDetected}]: Hook=${vb.hookMechanic} | Pacing=${vb.pacingNotes} | Look=${vb.lightingAndFraming} | Why=${vb.whyItWorked}`
          )
          .join('\n')
      : 'Default solo cinematic aesthetic: 45-degree key light, negative fill, 1.4s micro-cuts, tactile foley pattern interrupts.';

  const safeResult = await safeStructuredCall<{ visualTasteRules?: unknown }>({
    task: 'creator-memory-merge',
    systemInstruction,
    contents: `Distill 4–6 Visual Taste DNA rules from these ${recentBreakdowns.length || 1} recent DM Reel breakdowns:\n\n${breakdownDigest}`,
    responseSchema: VISUAL_TASTE_DNA_SCHEMA,
    invokeModelFn: params.invokeModelFn,
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, errors: ['Expected JSON object'] };
      }
      const rules = (parsed as { visualTasteRules?: unknown }).visualTasteRules;
      if (!Array.isArray(rules) || rules.length < 4) {
        return { ok: false, errors: ['Expected at least 4 visualTasteRules'] };
      }
      return { ok: true };
    },
    buildFallback: () => ({
      visualTasteRules: buildFallbackVisualTasteRules(recentBreakdowns),
    }),
  });

  const rawRules = Array.isArray(safeResult.data.visualTasteRules)
    ? safeResult.data.visualTasteRules
    : buildFallbackVisualTasteRules(recentBreakdowns);

  const distilledRules = rawRules
    .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
    .map((r) => r.trim().slice(0, 160))
    .slice(0, 6);

  const signals: CreatorMemorySignalInput[] = distilledRules.map((ruleText) => ({
    category: 'provenPatterns',
    memoryGroup: 'visual_taste_dna',
    source: 'dm_taste_dna',
    priority: 78,
    text: ruleText,
  }));

  // Replace older unpinned visual_taste_dna rules so the 4–6 distilled rules stay fresh and deduplicated
  const cleanBase: CreatorMemoryStore = {
    ...baseMemory,
    provenPatterns: (baseMemory.provenPatterns || []).filter(
      (r: CreatorMemoryRule) =>
        r.pinned || (r.memoryGroup !== 'visual_taste_dna' && r.source !== 'dm_taste_dna')
    ),
  };

  const updatedMemory = mergeCreatorMemoryDeterministic({
    currentMemory: cleanBase,
    newSignals: signals,
  });

  saveUserCreatorMemorySnapshot(params.userId, updatedMemory);

  await recordUsageLedgerEntry({
    user_id: params.userId,
    workflow_type: 'visual_taste_dna',
    model_id: safeResult.modelUsed,
    input_tokens: estimatePromptTokens(`${systemInstruction}\n${breakdownDigest}`),
    output_tokens: estimatePromptTokens(JSON.stringify(distilledRules)),
  });

  return {
    distilledRules,
    updatedMemory,
    analyzedItemCount: recentBreakdowns.length,
    modelUsed: safeResult.modelUsed,
  };
}

// ============================================================================
// Part 3 — Cross-Reel Synthesis ("Synthesize Recent DMs" -> Original Shoot Brief)
// ============================================================================

const CROSS_REEL_SYNTHESIS_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  required: ['flagshipConcepts'],
  properties: {
    flagshipConcepts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: [
          'title',
          'productionFormat',
          'combinedIngredients',
          'hook',
          'angleSummary',
          'beats',
        ],
        properties: {
          title: { type: Type.STRING },
          productionFormat: {
            type: Type.STRING,
            enum: ALLOWED_PRODUCTION_FORMATS,
          },
          combinedIngredients: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          hook: { type: Type.STRING },
          angleSummary: { type: Type.STRING },
          beats: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              required: ['label', 'timing', 'visualDirection', 'audioOrDialogue'],
              properties: {
                label: { type: Type.STRING },
                timing: { type: Type.STRING },
                visualDirection: { type: Type.STRING },
                audioOrDialogue: { type: Type.STRING },
                onScreenText: { type: Type.STRING },
              },
            },
          },
        },
      },
    },
  },
};

export function buildFallbackCrossReelSynthesis(
  selectedItems: InstagramDmInboxRecord[]
): InstagramDmTailoredConcept[] {
  const refA = selectedItems[0];
  const refB = selectedItems[1] || selectedItems[0];
  const refC = selectedItems[2] || refB;

  const labelA = refA?.tailored_concepts_json?.[0]?.title || 'Reel #1';
  const labelB = refB?.tailored_concepts_json?.[0]?.title || 'Reel #2';
  const labelC = refC?.tailored_concepts_json?.[0]?.title || 'Reel #3';

  return [
    {
      id: `synth_${crypto.randomUUID().slice(0, 8)}`,
      title: 'Flagship Shoot Brief 01 · Kinetic Hook + High-Contrast Look',
      productionFormat: 'cinematic_visual',
      combinedIngredients: [
        `0–3s Hook Mechanic · from ${labelA} (${refA.id})`,
        `45° Directional Lighting & Look · from ${labelB} (${refB.id})`,
        `Micro-Cut Pacing Rhythm · from ${labelC} (${refC.id})`,
      ],
      hook: '[VISUAL PATTERN INTERRUPT] 1.2s tactile foley cold-open fused with 45° directional key reveal and rapid 1.5s setup cuts.',
      angleSummary: `Synthesizes the opening pattern interrupt from ${labelA} with the directional shadow palette of ${labelB} into a single original flagship shoot.`,
      beats: [
        {
          id: 'beat-1',
          label: 'Fused Pattern-Interrupt Open',
          timing: '0:00–0:02',
          visualDirection:
            'Tight macro foley action in near-silhouette before snapping the 45° key light on.',
          audioOrDialogue: '[FOLEY + SFX] Crisp mechanical switch transient + sub-bass drop.',
          onScreenText: '01 · THE SETUP',
        },
        {
          id: 'beat-2',
          label: 'Rhythmic Process Montage',
          timing: '0:02–0:07',
          visualDirection:
            '3 rapid 1.5s tracking angles combining tight texture shots with low-angle movement.',
          audioOrDialogue: '[FOLEY + AMBIENCE] Synced camera movement and room-tone percussion.',
        },
        {
          id: 'beat-3',
          label: 'Hero Composition Payoff',
          timing: '0:07–0:12',
          visualDirection:
            'Locked-off 3.5s wide hero frame showcasing the full contrast ratio and color separation.',
          audioOrDialogue: '[AUDIO RESOLVE] Clean atmospheric tail for seamless replay loop.',
          onScreenText: 'FINAL FRAME',
        },
      ],
    },
    {
      id: `synth_${crypto.randomUUID().slice(0, 8)}`,
      title: 'Flagship Shoot Brief 02 · Proof-First Voiceover Breakdown',
      productionFormat: 'voiceover_broll',
      combinedIngredients: [
        `Visual Proof Cold-Open · from ${labelB} (${refB.id})`,
        `Pacing & Cut Cadence · from ${labelA} (${refA.id})`,
        `Save-Trigger Payoff · from ${labelC} (${refC.id})`,
      ],
      hook: 'We combined two tiny lighting and pacing adjustments from this week’s tests—watch what happens to the final frame.',
      angleSummary: `Fuses the visual proof structure of ${labelB} with the fast pacing cadence of ${labelA} into a high-save voiceover breakdown.`,
      beats: [
        {
          id: 'beat-1',
          label: 'Side-by-Side Proof Hook',
          timing: '0:00–0:03',
          visualDirection:
            'Immediate finished hero frame on screen before cutting to the raw unlit setup.',
          audioOrDialogue:
            'We combined two tiny lighting and pacing adjustments from this week’s tests—watch what happens to the final frame.',
          onScreenText: '2 CHANGES · 1 LOOK',
        },
        {
          id: 'beat-2',
          label: 'Step-by-Step Demonstration',
          timing: '0:03–0:09',
          visualDirection:
            'Over-the-shoulder B-roll showing the exact 45° key placement and negative fill.',
          audioOrDialogue:
            'First, angle your key 45 degrees off-axis; second, cut every setup beat on the movement peak.',
        },
        {
          id: 'beat-3',
          label: 'Before / After Payoff',
          timing: '0:09–0:14',
          visualDirection: 'Clean split-screen wipe comparing raw spill vs sculpted contrast.',
          audioOrDialogue: 'Save this brief for your next shoot day.',
          onScreenText: 'RAW vs SCULPTED',
        },
      ],
    },
  ];
}

/**
 * Synthesizes 2 original flagship shoot concepts across 2–10 ready DM Inbox items
 * (defaulting to the last 5 ready items), explicitly attributing which mechanic came
 * from which reference DM card (`combinedIngredients`).
 */
export async function synthesizeCrossReelShootBrief(params: {
  userId: string;
  inboxItemIds?: string[];
  maxItems?: number;
  creatorProfileOverride?: CreatorProfile | null;
  voiceDnaOverride?: VoiceDnaProfile | null;
  creatorMemoryOverride?: CreatorMemoryStore | null;
  invokeModelFn?: Parameters<typeof safeStructuredCall>[0]['invokeModelFn'];
}): Promise<{
  flagshipConcepts: InstagramDmTailoredConcept[];
  sourceItemIds: string[];
  modelUsed: string;
  usedFallback: boolean;
}> {
  const allReady = await listInstagramDmInboxItems(params.userId, { filter: 'ready' });
  let selected: InstagramDmInboxRecord[];

  if (Array.isArray(params.inboxItemIds) && params.inboxItemIds.length > 0) {
    const idSet = new Set(params.inboxItemIds.map((id) => id.trim()));
    selected = allReady.filter((item) => idSet.has(item.id)).slice(0, 10);
  } else {
    const cap = Math.max(2, Math.min(10, params.maxItems ?? 5));
    selected = allReady.slice(0, cap);
  }

  if (selected.length < 2) {
    throw new Error(
      'Cross-Reel Synthesis requires at least 2 ready DM Inbox items. Share or simulate at least 2 Reels first.'
    );
  }

  const dbProfile =
    params.creatorProfileOverride ?? (await getUserProfile(params.userId).catch(() => null));
  const aiContext = dbProfile?.aiContext ?? null;
  const voiceDna =
    params.voiceDnaOverride ?? (dbProfile?.voiceDna as VoiceDnaProfile | undefined) ?? null;
  const creatorMemory =
    params.creatorMemoryOverride ??
    (dbProfile?.creatorMemory as CreatorMemoryStore | undefined) ??
    getUserCreatorMemorySnapshot(params.userId);

  const creatorContextBlock = aiContext ? buildGlobalCreatorContextBlock(aiContext, dbProfile) : '';
  const voiceDnaBlock = buildVoiceDnaPrompt(voiceDna);
  const creatorMemoryBlock = formatCreatorMemoryPrefixBlock(creatorMemory, { mode: 'workspace' });

  const refsDigest = selected
    .map((item, idx) => {
      const vb = item.blueprint_summary_json;
      const topTitle = item.tailored_concepts_json?.[0]?.title || `Reference Reel #${idx + 1}`;
      return [
        `Reference #${idx + 1} (ID: ${item.id} · "${topTitle}"):`,
        `  - Format: ${vb?.formatDetected || 'cinematic_visual'}`,
        `  - Hook Mechanic: ${vb?.hookMechanic || 'Immediate pattern interrupt'}`,
        `  - Pacing: ${vb?.pacingNotes || 'Fast micro-cuts'}`,
        `  - Lighting & Look: ${vb?.lightingAndFraming || '45° directional key'}`,
        `  - Why It Worked: ${vb?.whyItWorked || 'Strong visual contrast'}`,
        item.sender_note ? `  - Creator DM Note: "${item.sender_note}"` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');

  const systemInstruction = [
    'You are the YouTuMax Cross-Reel Shoot Brief Synthesizer.',
    'Fuse distinct strengths across the selected DM Reel breakdowns into EXACTLY 2 original flagship shoot concepts.',
    'CRITICAL ANTI-CLONE & ATTRIBUTION RULES:',
    '- NEVER clone a single Reel. Each flagship concept MUST combine mechanics from at least 2 different references (e.g., Hook mechanic from Reference #1 + Lighting/Look from Reference #2 + Cut pacing from Reference #3).',
    '- Populate `combinedIngredients` with 2–4 compact attribution tags explicitly naming which element came from which Reference (e.g., "0–3s Hook Mechanic · from Reference #1", "45° Key Lighting · from Reference #2").',
    '- Respect format-adaptive rules (`cinematic_visual` uses silent visual/foley hooks & cues; `voiceover_broll` / `talking_head` matches Voice DNA).',
    creatorContextBlock,
    voiceDnaBlock,
    creatorMemoryBlock,
  ]
    .filter(Boolean)
    .join('\n\n');

  const promptText = `Synthesize 2 original flagship shoot concepts across these ${selected.length} reference DM Reels:\n\n${refsDigest}`;

  const safeResult = await safeStructuredCall<{ flagshipConcepts?: unknown }>({
    task: 'board-synthesis',
    systemInstruction,
    contents: promptText,
    responseSchema: CROSS_REEL_SYNTHESIS_SCHEMA,
    invokeModelFn: params.invokeModelFn,
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object') {
        return { ok: false, errors: ['Expected root object'] };
      }
      const list = (parsed as { flagshipConcepts?: unknown }).flagshipConcepts;
      if (!Array.isArray(list) || list.length < 2) {
        return { ok: false, errors: ['flagshipConcepts must contain 2 concepts'] };
      }
      return { ok: true };
    },
    buildFallback: () => ({
      flagshipConcepts: buildFallbackCrossReelSynthesis(selected),
    }),
  });

  const fallbackConcepts = buildFallbackCrossReelSynthesis(selected);
  const rawList = Array.isArray(safeResult.data.flagshipConcepts)
    ? safeResult.data.flagshipConcepts
    : fallbackConcepts;

  const flagshipConcepts: InstagramDmTailoredConcept[] = [0, 1].map((idx) => {
    const item =
      rawList[idx] && typeof rawList[idx] === 'object'
        ? (rawList[idx] as Record<string, unknown>)
        : null;
    const fb = fallbackConcepts[idx] || fallbackConcepts[0];
    if (!item) return fb;

    const prodFormat = normalizeFormat(item.productionFormat, fb.productionFormat);
    const rawIngredients = Array.isArray(item.combinedIngredients)
      ? item.combinedIngredients
      : [];
    const combinedIngredients = rawIngredients
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((x) => x.trim())
      .slice(0, 4);

    const rawBeats = Array.isArray(item.beats) ? item.beats : [];
    const beats: InstagramDmConceptBeat[] = rawBeats.slice(0, 6).map((b, bIdx) => {
      const bObj = b && typeof b === 'object' ? (b as Record<string, unknown>) : {};
      return {
        id: `beat-${bIdx + 1}`,
        label:
          typeof bObj.label === 'string' && bObj.label.trim()
            ? bObj.label.trim()
            : `Beat ${bIdx + 1}`,
        timing:
          typeof bObj.timing === 'string' && bObj.timing.trim()
            ? bObj.timing.trim()
            : `0:0${bIdx * 3}–0:0${(bIdx + 1) * 3}`,
        visualDirection:
          typeof bObj.visualDirection === 'string' && bObj.visualDirection.trim()
            ? bObj.visualDirection.trim()
            : 'High-contrast framing.',
        audioOrDialogue:
          typeof bObj.audioOrDialogue === 'string' && bObj.audioOrDialogue.trim()
            ? bObj.audioOrDialogue.trim()
            : prodFormat === 'cinematic_visual'
              ? '[FOLEY + AMBIENCE] Tactile sound design.'
              : 'Concise spoken takeaway.',
        ...(typeof bObj.onScreenText === 'string' && bObj.onScreenText.trim()
          ? { onScreenText: bObj.onScreenText.trim() }
          : {}),
      };
    });

    return {
      id: `synth_${crypto.randomUUID().slice(0, 8)}`,
      title:
        typeof item.title === 'string' && item.title.trim() ? item.title.trim() : fb.title,
      productionFormat: prodFormat,
      combinedIngredients:
        combinedIngredients.length >= 2 ? combinedIngredients : fb.combinedIngredients,
      hook: typeof item.hook === 'string' && item.hook.trim() ? item.hook.trim() : fb.hook,
      angleSummary:
        typeof item.angleSummary === 'string' && item.angleSummary.trim()
          ? item.angleSummary.trim()
          : fb.angleSummary,
      beats: beats.length >= 2 ? beats : fb.beats,
    };
  });

  await recordUsageLedgerEntry({
    user_id: params.userId,
    workflow_type: 'cross_reel_synthesis',
    model_id: safeResult.modelUsed,
    input_tokens: estimatePromptTokens(`${systemInstruction}\n${promptText}`),
    output_tokens: estimatePromptTokens(JSON.stringify(flagshipConcepts)),
  });

  return {
    flagshipConcepts,
    sourceItemIds: selected.map((s) => s.id),
    modelUsed: safeResult.modelUsed,
    usedFallback: safeResult.usedFallback,
  };
}

// ============================================================================
// Part 4 — Save Extracted `[BRACKETED]` Hook Pattern to 210+ Vault Hook Bank
// ============================================================================

export function saveExtractedPatternToHookBank(params: {
  userId: string;
  inboxItemId: string;
  extractedHookTemplate: InstagramDmExtractedHookTemplate;
}): {
  saved: boolean;
  alreadyExisted: boolean;
  hookItem: VaultHookItem;
  totalCustomHooks: number;
} {
  const cleanUserId = params.userId.trim();
  const customHooks = loadCustomVaultHooks(cleanUserId);
  const savedIds = loadSavedVaultHookIds(cleanUserId);

  const normalizedTemplate = params.extractedHookTemplate.template.trim();
  const deterministicId = `custom-igdm-pattern-${params.inboxItemId.trim()}`;

  const existing = customHooks.find(
    (h) =>
      h.id === deterministicId ||
      h.template.trim().toLowerCase() === normalizedTemplate.toLowerCase()
  );

  if (existing) {
    if (!savedIds.includes(existing.id)) {
      saveSavedVaultHookIds(cleanUserId, [existing.id, ...savedIds]);
    }
    return {
      saved: true,
      alreadyExisted: true,
      hookItem: existing,
      totalCustomHooks: customHooks.length,
    };
  }

  const newHook: VaultHookItem = {
    id: deterministicId,
    category: normalizeHookCategory(
      params.extractedHookTemplate.category,
      params.extractedHookTemplate.formats[0] || 'cinematic_visual'
    ),
    template: ensureBracketedHookTemplate(
      normalizedTemplate,
      params.extractedHookTemplate.formats[0] || 'cinematic_visual'
    ),
    formats:
      params.extractedHookTemplate.formats.length > 0
        ? params.extractedHookTemplate.formats
        : ['cinematic_visual'],
    psychologyTag: params.extractedHookTemplate.psychologyTag || 'Instagram DM Pattern',
    isCustom: true,
    createdAt: new Date().toISOString(),
  };

  const updatedCustom = [newHook, ...customHooks];
  saveCustomVaultHooks(cleanUserId, updatedCustom);
  if (!savedIds.includes(newHook.id)) {
    saveSavedVaultHookIds(cleanUserId, [newHook.id, ...savedIds]);
  }

  return {
    saved: true,
    alreadyExisted: false,
    hookItem: newHook,
    totalCustomHooks: updatedCustom.length,
  };
}

/**
 * Sends a plain-text Instagram DM via the official Meta Messaging API:
 * - `EAA...` (Unified Login): `POST https://graph.facebook.com/v27.0/{numericIgAccountId}/messages` (never `/me`)
 * - `IGAA...` (Legacy Instagram Login): `POST https://graph.instagram.com/v21.0/{ig-id-or-me}/messages`
 */
export async function sendInstagramBotTextReply(params: {
  recipientIgsid: string;
  text: string;
  isSimulated?: boolean;
  sendLiveInSimulation?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{
  sentLive: boolean;
  clampedText: string;
  byteLength: number;
  endpoint?: string;
  apiMode?: 'unified_login' | 'instagram_login' | 'unconfigured';
  error?: string;
}> {
  const clampedText = clampUtf8Bytes(params.text, MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES);
  const byteLength = Buffer.byteLength(clampedText, 'utf8');

  if (params.isSimulated && !params.sendLiveInSimulation) {
    return {
      sentLive: false,
      clampedText,
      byteLength,
    };
  }

  const config = await getInstagramBotConfig();
  if (!config.access_token) {
    return {
      sentLive: false,
      clampedText,
      byteLength,
    };
  }

  const target = resolveInstagramGraphApiTarget({
    accessToken: config.access_token,
    igAccountId: config.ig_account_id,
  });
  const endpoint = target.messagesEndpoint;
  const fetchFn = params.fetchImpl ?? fetch;

  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipient: { id: params.recipientIgsid },
        message: { text: clampedText },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[Instagram DM Bot] Outbound Graph API reply failed:', {
        status: res.status,
        endpoint,
        apiMode: target.apiMode,
        recipientIgsid: params.recipientIgsid,
        responseBody: errBody,
      });
      return {
        sentLive: false,
        clampedText,
        byteLength,
        endpoint,
        apiMode: target.apiMode,
        error: `Meta Messaging API returned HTTP ${res.status}: ${errBody.slice(0, 500)}`,
      };
    }

    return {
      sentLive: true,
      clampedText,
      byteLength,
      endpoint,
      apiMode: target.apiMode,
    };
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : String(err);
    console.error('[Instagram DM Bot] Outbound Graph API reply threw:', {
      endpoint,
      apiMode: target.apiMode,
      recipientIgsid: params.recipientIgsid,
      error: errMessage,
    });
    return {
      sentLive: false,
      clampedText,
      byteLength,
      endpoint,
      apiMode: target.apiMode,
      error: errMessage,
    };
  }
}

/**
 * Full end-to-end processor for an incoming Instagram DM containing a shared Reel, Post, or video clip.
 * Enforces:
 * - Per-user daily quota (`INSTAGRAM_DM_DAILY_QUOTA`, default 15/day, bypassed for admins unless `enforceQuotaForAdmin: true`)
 * - 3-Tier ephemeral `.mp4` buffer staging and guaranteed `finally` purge
 * - Compact `<= 50 KB` keyframe thumbnail persistence
 * - Micro-command routing (`default`, `hook`, `lighting`, `board`)
 * - Automatic background `Visual Taste DNA` distillation every 5th analyzed DM Reel
 */
export async function processIncomingInstagramDm(params: {
  inboxItem: InstagramDmInboxRecord;
  caption?: string | null;
  inlineVideoBase64?: string | null;
  inlineMimeType?: string | null;
  isAdmin?: boolean;
  enforceQuotaForAdmin?: boolean;
  quotaLimitOverride?: number;
  awaitTasteDnaDistillation?: boolean;
  creatorProfileOverride?: CreatorProfile | null;
  voiceDnaOverride?: VoiceDnaProfile | null;
  creatorMemoryOverride?: CreatorMemoryStore | null;
  dnsLookup?: DnsLookupFn;
  fetchImpl?: typeof fetch;
  invokeModelFn?: Parameters<typeof safeStructuredCall>[0]['invokeModelFn'];
}): Promise<InstagramDmInboxRecord> {
  const { inboxItem } = params;
  const parsedCommand = parseInstagramDmCommand(inboxItem.sender_note);
  let ephemeralClip: EphemeralClipHandle | null = null;
  let mediaMimeType: string | null = params.inlineMimeType || 'video/mp4';
  let downloadNotice: string | null = null;

  try {
    // 1. Stage any inline or downloaded raw clip in Tier 1 Ephemeral Scratchpad
    if (params.inlineVideoBase64 && params.inlineVideoBase64.trim()) {
      const cleanedBase64 = params.inlineVideoBase64
        .trim()
        .replace(/^data:[^;]+;base64,/i, '');
      const buf = Buffer.from(cleanedBase64, 'base64');
      validateVertexInlineMediaBytes(buf.byteLength);
      if (buf.byteLength > MAX_INSTAGRAM_DM_MEDIA_BYTES) {
        throw new SsrfGuardError(
          'PAYLOAD_TOO_LARGE',
          `Video clip exceeds the 12 MB Instagram DM analyzer cap (${(buf.byteLength / (1024 * 1024)).toFixed(1)} MB).`,
          413
        );
      }
      ephemeralClip = await stageEphemeralDmClip({
        userId: inboxItem.user_id,
        mid: inboxItem.mid,
        buffer: buf,
        mimeType: mediaMimeType,
      });
    } else if (inboxItem.source_url) {
      const isDirectCdnUrl =
        inboxItem.source_url.includes('cdninstagram.com') ||
        inboxItem.source_url.includes('fbcdn.net');
      if (isDirectCdnUrl) {
        const dl = await downloadInstagramDmMediaSafe(inboxItem.source_url, {
          dnsLookup: params.dnsLookup,
          fetchImpl: params.fetchImpl,
        });
        if (dl.ok && dl.buffer) {
          mediaMimeType = dl.mimeType || 'video/mp4';
          ephemeralClip = await stageEphemeralDmClip({
            userId: inboxItem.user_id,
            mid: inboxItem.mid,
            buffer: dl.buffer,
            mimeType: mediaMimeType,
          });
        } else if (dl.unavailableReason) {
          downloadNotice = dl.unavailableReason;
        }
      }
    }

    const activeBuffer = ephemeralClip?.getBuffer() || null;

    // 2. If CDN fetch reported private/expired reel AND no fallback context is present:
    if (
      downloadNotice &&
      !activeBuffer &&
      !params.caption?.trim() &&
      !inboxItem.sender_note?.trim() &&
      !inboxItem.source_url?.includes('instagram.com/reel/') &&
      !inboxItem.source_url?.includes('instagram.com/p/')
    ) {
      const politeFailureReply = clampUtf8Bytes(
        'Private or expired Reel—only public Reels can be auto-analyzed. Try sharing a public Reel or add a quick note describing the hook/style you want to adapt.'
      );
      await sendInstagramBotTextReply({
        recipientIgsid: inboxItem.igsid,
        text: politeFailureReply,
        isSimulated: inboxItem.is_simulated,
        fetchImpl: params.fetchImpl,
      });

      const failedRecord = await updateInstagramDmInboxItemSystem(inboxItem.id, {
        status: 'failed',
        command_mode: parsedCommand.mode,
        error_message: downloadNotice,
        bot_reply_preview: politeFailureReply,
      });
      return failedRecord || inboxItem;
    }

    // 3. Enforce Per-User Daily Quota BEFORE calling Vertex AI / AI Studio
    const quota = checkAndConsumeInstagramDmDailyQuota(inboxItem.user_id, {
      isAdmin: params.isAdmin,
      enforceForAdmin: params.enforceQuotaForAdmin,
      limitOverride: params.quotaLimitOverride,
    });

    if (!quota.allowed) {
      const quotaReply = clampUtf8Bytes(
        `You've reached today's ${quota.limit} Reel analysis limit—fresh quota unlocks tomorrow.`
      );
      await sendInstagramBotTextReply({
        recipientIgsid: inboxItem.igsid,
        text: quotaReply,
        isSimulated: inboxItem.is_simulated,
        fetchImpl: params.fetchImpl,
      });

      const quotaRecord = await updateInstagramDmInboxItemSystem(inboxItem.id, {
        status: 'failed',
        command_mode: parsedCommand.mode,
        error_message: quotaReply,
        bot_reply_preview: quotaReply,
      });
      return quotaRecord || inboxItem;
    }

    // 4. Run AI synthesis & micro-command routing via services/aiRouter
    const synthesis = await synthesizeBrandTailoredReelConcepts({
      userId: inboxItem.user_id,
      mediaType: inboxItem.media_type,
      commandMode: parsedCommand.matchedKeyword ? parsedCommand.mode : undefined,
      sourceUrl: inboxItem.source_url,
      caption: params.caption,
      senderNote: inboxItem.sender_note,
      mediaBuffer: activeBuffer,
      mediaMimeType,
      creatorProfileOverride: params.creatorProfileOverride,
      voiceDnaOverride: params.voiceDnaOverride,
      creatorMemoryOverride: params.creatorMemoryOverride,
      invokeModelFn: params.invokeModelFn,
    });

    // 5. If `board` micro-command was triggered, auto-build a brand-new 3-Zone Strategy Board
    let autoBoard: AiBoard | null = null;
    if (synthesis.commandMode === 'board' && synthesis.tailoredConcepts[0]) {
      autoBoard = createAuto3ZoneStrategyBoardFromDm({
        sourceUrl: inboxItem.source_url,
        senderNote: parsedCommand.cleanedNote || inboxItem.sender_note,
        visualBreakdown: synthesis.visualBreakdown,
        topConcept: synthesis.tailoredConcepts[0],
        extractedHookTemplate: synthesis.extractedHookTemplate,
      });
    }

    // 6. Resolve & mirror real Instagram Reel cover thumbnail to Cloudflare R2
    const thumbnail = await storeDmKeyframeThumbnail({
      userId: inboxItem.user_id,
      inboxItemId: inboxItem.id,
      mediaType: inboxItem.media_type,
      sourceUrl: inboxItem.source_url,
      mid: inboxItem.mid,
      isSimulated: inboxItem.is_simulated,
      formatDetected: synthesis.visualBreakdown.formatDetected,
      hookMechanic: synthesis.visualBreakdown.hookMechanic,
      lightingNotes: synthesis.visualBreakdown.lightingAndFraming,
      fetchImpl: params.fetchImpl,
      dnsLookup: params.dnsLookup,
    });

    // 7. Format and send <= 950-byte DM reply
    const replyPreview = formatOutboundInstagramDmReply({
      commandMode: synthesis.commandMode,
      visualBreakdown: synthesis.visualBreakdown,
      tailoredConcepts: synthesis.tailoredConcepts,
      extractedHookTemplate: synthesis.extractedHookTemplate,
      adaptedHooks: synthesis.adaptedHooks,
      lightingBreakdown: synthesis.lightingBreakdown,
      senderNote: inboxItem.sender_note,
    });

    await sendInstagramBotTextReply({
      recipientIgsid: inboxItem.igsid,
      text: replyPreview,
      isSimulated: inboxItem.is_simulated,
      fetchImpl: params.fetchImpl,
    });

    const updated = await updateInstagramDmInboxItemSystem(inboxItem.id, {
      status: 'ready',
      error_message: null,
      command_mode: synthesis.commandMode,
      blueprint_summary_json: synthesis.visualBreakdown,
      tailored_concepts_json: synthesis.tailoredConcepts,
      extracted_hook_template_json: synthesis.extractedHookTemplate,
      adapted_hooks_json: synthesis.adaptedHooks,
      lighting_breakdown_json: synthesis.lightingBreakdown,
      auto_board_json: autoBoard,
      thumbnail_url: thumbnail.thumbnailUrl,
      bot_reply_preview: replyPreview,
    });

    // 8. Check if this is the user's 5th, 10th, 15th... newly analyzed DM Reel -> trigger Visual Taste DNA distillation
    const analyzedCount = incrementUserAnalyzedDmCount(inboxItem.user_id);
    if (analyzedCount > 0 && analyzedCount % 5 === 0) {
      const runDistill = () =>
        distillVisualTasteDna({
          userId: inboxItem.user_id,
          currentMemory: params.creatorMemoryOverride,
          invokeModelFn: params.invokeModelFn,
        });
      if (params.awaitTasteDnaDistillation) {
        await runDistill();
      } else {
        void runDistill().catch((err) => {
          console.warn('Background distillVisualTasteDna warning:', err);
        });
      }
    }

    return updated || inboxItem;
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Unable to analyze shared Reel right now.';
    const fallbackReply = clampUtf8Bytes(
      `We received your Reel in YouTuMax DM Inbox, but analysis hit an issue: ${errMsg}`
    );
    const failed = await updateInstagramDmInboxItemSystem(inboxItem.id, {
      status: 'failed',
      command_mode: parsedCommand.mode,
      error_message: errMsg,
      bot_reply_preview: fallbackReply,
    });
    return failed || inboxItem;
  } finally {
    // CRITICAL TIER 1 STORAGE HYGIENE: Always purge ephemeral .mp4 clip in `finally` on both success and error
    if (ephemeralClip) {
      await ephemeralClip.purge();
    }
  }
}
