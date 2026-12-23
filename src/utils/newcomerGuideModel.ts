import type { WorkspaceSection } from '../components/layout/workspaceNavigation';

export type TourStepTargetId =
  | 'discover'
  | 'vault'
  | 'studio'
  | 'video-editor'
  | 'pipeline'
  | 'ai-and-tools';

export interface CoreTourStep {
  id: TourStepTargetId;
  stepNumber: number;
  section: WorkspaceSection;
  label: string;
  headline: string;
  description: string;
  highlights: [string, string];
  desktopSelector: string;
  mobileSelector: string;
  fallbackSelector?: string;
}

export interface ContextualQuickTip {
  label: string;
  detail: string;
}

export interface ContextualPageGuide {
  surfaceKey: string;
  title: string;
  summary: string;
  quickTips: ContextualQuickTip[];
  proTip: string;
}

export interface TourRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ResponsiveTourCardPlacement {
  top: number;
  left: number;
  width: number;
  placement: 'bottom-sheet' | 'below' | 'above' | 'right' | 'center';
}

export const TOUR_STORAGE_KEY = 'youtumax_newcomer_tour_v2_status';
export const TOOL_HINTS_STORAGE_KEY = 'youtumax_tool_hints_enabled_v1';

export type TourCompletionStatus = 'pending' | 'completed' | 'dismissed';

export function buildCoreToolTourSteps(language: 'en' | 'ro' = 'en'): CoreTourStep[] {
  if (language === 'ro') {
    return [
      {
        id: 'discover',
        stepNumber: 1,
        section: 'discover',
        label: '1 · Descoperă',
        headline: 'Găsește videoclipuri virale din nișa ta',
        description:
          'VideoRadar îți arată videoclipuri care deja prind în nișa ta. Filtrează după format sau subiect și salvează ce te inspiră.',
        highlights: [
          'Folosește „My Niche” pentru nișa ta sau „Creative Inspo” pentru idei vizuale.',
          'Apasă pe orice video pentru a-l salva în Library sau a-l adapta direct.',
        ],
        desktopSelector: '[data-testid="floating-dock-discover"]',
        mobileSelector: '[data-testid="mobile-nav-discover"]',
        fallbackSelector: '[data-testid="workspace-floating-dock"]',
      },
      {
        id: 'vault',
        stepNumber: 2,
        section: 'vault',
        label: '2 · Library',
        headline: 'Salvează videoclipuri, sunete și notițe rapide',
        description:
          'Toate ideile tale salvate, hook-urile și sunetele preferate stau organizate aici — gata de folosit când începi să scrii.',
        highlights: [
          'Păstrează clipurile câștigătoare ca referințe pentru următoarele postări.',
          'Capturează idei rapide sau poze cu „+ New” din bara de sus.',
        ],
        desktopSelector: '[data-testid="floating-dock-vault"]',
        mobileSelector: '[data-testid="mobile-nav-vault"]',
        fallbackSelector: '[data-testid="workspace-floating-dock"]',
      },
      {
        id: 'studio',
        stepNumber: 3,
        section: 'studio',
        label: '3 · Create',
        headline: 'Scrie scenarii, rulează Pre-Flight (0 cr) și filmează',
        description:
          'Transformă orice idee sau Video Core într-un proiect structurat propoziție cu propoziție. Verifică retenția cu Pre-Flight Check (0 cr) și filmează direct din Teleprompter.',
        highlights: [
          'Folosește Pre-Flight Check (0 cr) pentru feedback sincer înainte să apeși Record.',
          'Găsești oricând istoricul proiectelor salvate în Library → Projects.',
        ],
        desktopSelector: '[data-testid="floating-dock-studio"]',
        mobileSelector: '[data-testid="mobile-nav-studio"]',
        fallbackSelector: '[data-testid="workspace-floating-dock"]',
      },
      {
        id: 'video-editor',
        stepNumber: 4,
        section: 'video-editor',
        label: '4 · Video Editor',
        headline: 'Taie pauzele, adaugă subtitrări și exportă',
        description:
          'Încarcă filmarea brută în Video Editor pentru a elimina automat pauzele, a adăuga subtitrări și a exporta MP4 gata de postat.',
        highlights: [
          'Rulează direct în browser fără să instalezi alte aplicații.',
          'Accesibil oricând din bara laterală, „+ New” sau „All Tools”.',
        ],
        desktopSelector: '[data-testid="floating-dock-video-editor"]',
        mobileSelector: '[data-testid="mobile-quick-create-btn"]',
        fallbackSelector: '[data-testid="desktop-quick-create-btn"]',
      },
      {
        id: 'pipeline',
        stepNumber: 5,
        section: 'pipeline',
        label: '5 · Plan',
        headline: 'Urmărește fiecare video de la Idee la Postat',
        description:
          'Production Board și Content Calendar îți arată exact ce ai de filmat, editat și publicat săptămâna aceasta.',
        highlights: [
          'Mută proiectele între Idea, Ready to Film, Shot, Edited și Posted.',
          'Comută sus între Production Board și Content Calendar.',
        ],
        desktopSelector: '[data-testid="floating-dock-pipeline"]',
        mobileSelector: '[data-testid="mobile-nav-pipeline"]',
        fallbackSelector: '[data-testid="workspace-floating-dock"]',
      },
      {
        id: 'ai-and-tools',
        stepNumber: 6,
        section: 'discover',
        label: '6 · Ask AI & All Tools',
        headline: 'Asistentul AI și toate cele 22 de unelte la un tap',
        description:
          'Apasă „Ask AI” pe orice ecran pentru hook-uri, rescrieri sau idei. Deschide „All Tools” oricând vrei acces la Carousels, Visual Studio, Sound Lab și restul uneltelor.',
        highlights: [
          'Ask AI îți cunoaște deja nișa, vocea și scenariile salvate.',
          'Apasă oricând butonul „?” din bara de sus pentru ghidul rapid al paginii.',
        ],
        desktopSelector: '[data-testid="global-ai-agent-btn"]',
        mobileSelector: '[data-testid="mobile-ai-agent-btn"]',
        fallbackSelector: '[data-testid="floating-dock-more-btn"]',
      },
    ];
  }

  return [
    {
      id: 'discover',
      stepNumber: 1,
      section: 'discover',
      label: '1 · Discover',
      headline: 'Find viral videos working in your niche',
      description:
        'VideoRadar shows standout videos performing right now. Filter by format or topic, then save winners to build your inspiration library.',
      highlights: [
        'Use My Niche for strict niche matches or Creative Inspo for fresh visual angles.',
        'Tap any video to study its hook, save it to Library, or adapt it into a script.',
      ],
      desktopSelector: '[data-testid="floating-dock-discover"]',
      mobileSelector: '[data-testid="mobile-nav-discover"]',
      fallbackSelector: '[data-testid="workspace-floating-dock"]',
    },
    {
      id: 'vault',
      stepNumber: 2,
      section: 'vault',
      label: '2 · Library',
      headline: 'Keep saved videos, hooks, and quick notes together',
      description:
        'Everything you bookmark—winning Reels, trending sounds, and quick voice or photo notes—lives in Library so great ideas never get lost.',
      highlights: [
        'Reuse proven video structures whenever you sit down to create.',
        'Capture a quick idea or image note anytime from the + New button.',
      ],
      desktopSelector: '[data-testid="floating-dock-vault"]',
      mobileSelector: '[data-testid="mobile-nav-vault"]',
      fallbackSelector: '[data-testid="workspace-floating-dock"]',
    },
    {
      id: 'studio',
      stepNumber: 3,
      section: 'studio',
      label: '3 · Create',
      headline: 'Write shoot-ready projects, run Pre-Flight (0 cr), and film',
      description:
        'Turn a saved video or Video Core points into a sentence-by-sentence script or shot list. Run Pre-Flight Check (0 cr) before filming, then switch straight to Teleprompter.',
      highlights: [
        'Use Pre-Flight Check (0 cr) to catch weak hooks and pacing overflow before you shoot.',
        'Reopen any past script, shot list, or storyboard anytime in Library → Projects.',
      ],
      desktopSelector: '[data-testid="floating-dock-studio"]',
      mobileSelector: '[data-testid="mobile-nav-studio"]',
      fallbackSelector: '[data-testid="workspace-floating-dock"]',
    },
    {
      id: 'video-editor',
      stepNumber: 4,
      section: 'video-editor',
      label: '4 · Video Editor',
      headline: 'Cut pauses, add captions, and export MP4',
      description:
        'Drop your raw clip into Video Editor to remove dead air automatically, add crisp captions, and export a ready-to-post video.',
      highlights: [
        'Works right inside YouTuMax with zero external editing apps required.',
        'Open it anytime from the sidebar, the + New menu, or All Tools.',
      ],
      desktopSelector: '[data-testid="floating-dock-video-editor"]',
      mobileSelector: '[data-testid="mobile-quick-create-btn"]',
      fallbackSelector: '[data-testid="desktop-quick-create-btn"]',
    },
    {
      id: 'pipeline',
      stepNumber: 5,
      section: 'pipeline',
      label: '5 · Plan',
      headline: 'Track every video from Idea to Posted',
      description:
        'Use Production Board to see what needs filming next, and flip to Content Calendar to lock in shoot and posting dates.',
      highlights: [
        'Move drafts cleanly across Idea, Ready to Film, Shot, Edited, and Posted.',
        'Switch between Production Board and Content Calendar at the top of Plan.',
      ],
      desktopSelector: '[data-testid="floating-dock-pipeline"]',
      mobileSelector: '[data-testid="mobile-nav-pipeline"]',
      fallbackSelector: '[data-testid="workspace-floating-dock"]',
    },
    {
      id: 'ai-and-tools',
      stepNumber: 6,
      section: 'discover',
      label: '6 · Ask AI & All Tools',
      headline: 'Your AI partner and all 22 tools, one tap away',
      description:
        'Open Ask AI on any screen for instant hooks, rewrites, or scheduling. Open All Tools anytime to reach Carousels, Visual Studio, Sound Lab, and more.',
      highlights: [
        'Ask AI already knows your niche, voice, saved references, and current page.',
        'Tap the ? Guide button in the top bar anytime for instant tips on any screen.',
      ],
      desktopSelector: '[data-testid="global-ai-agent-btn"]',
      mobileSelector: '[data-testid="mobile-ai-agent-btn"]',
      fallbackSelector: '[data-testid="floating-dock-more-btn"]',
    },
  ];
}

const CONTEXTUAL_PAGE_GUIDES: Record<string, ContextualPageGuide> = {
  videoradar: {
    surfaceKey: 'videoradar',
    title: 'VideoRadar · Discover',
    summary: 'Spot proven short-form videos in your niche and turn winners into your own scripts.',
    quickTips: [
      {
        label: 'Filter by Format',
        detail: 'Pick Talking Head, Cinematic B-Roll, or Storytelling to match how you film.',
      },
      {
        label: 'My Niche vs. Creative Inspo',
        detail: 'Stay strictly inside your niche, or switch to Creative Inspo for fresh pacing ideas.',
      },
      {
        label: 'Save or Adapt',
        detail: 'Open any video card to save it to Library or adapt its hook straight into a new Project.',
      },
    ],
    proTip: 'Press Load Fresh whenever you want a brand-new batch of niche videos.',
  },
  sounds: {
    surfaceKey: 'sounds',
    title: 'Sounds Library',
    summary: 'Find trending background tracks, sound effects, and AI-generated audio for your videos.',
    quickTips: [
      {
        label: 'Preview & Save',
        detail: 'Listen to tracks right in place and bookmark favorites into your Library.',
      },
      {
        label: 'Explore SFX & AI Sound Lab',
        detail: 'Use All Tools to jump to SFX Vault risers or generate custom background music.',
      },
      {
        label: 'Pair with Your Script',
        detail: 'Link a saved sound to your video so editing stays fast and consistent.',
      },
    ],
    proTip: 'Check Saved Sounds in Library when you are ready to edit.',
  },
  vault: {
    surfaceKey: 'vault',
    title: 'Library · Saved Inspiration',
    summary: 'Your personal vault of saved videos, reusable hooks, audio tracks, and quick notes.',
    quickTips: [
      {
        label: 'Reuse Proven Winners',
        detail: 'Open any saved video to clone its pacing and structure into a new script.',
      },
      {
        label: 'Switch Library Tabs',
        detail: 'Move between Saved Reels, Saved Sounds, and Quick Notes at the top.',
      },
      {
        label: 'Capture Fast',
        detail: 'Tap + New anytime to drop a quick idea or image note into your Library.',
      },
    ],
    proTip: 'Saving 3–5 favorite Reels gives Ask AI much sharper examples of your style.',
  },
  notes: {
    surfaceKey: 'notes',
    title: 'Quick Notes',
    summary: 'Capture half-formed hooks, reminders, and visual references before you forget them.',
    quickTips: [
      {
        label: 'Drop Ideas Fast',
        detail: 'Write a quick line or snap a photo reference in seconds.',
      },
      {
        label: 'Turn Notes Into Projects',
        detail: 'Promote any promising note straight into Projects when you are ready to script or film.',
      },
      {
        label: 'Ask AI to Expand',
        detail: 'Open Ask AI to turn rough bullet notes into 3 strong opening hooks.',
      },
    ],
    proTip: 'Use + New → Quick Note from any screen without leaving what you are working on.',
  },
  scripts: {
    surfaceKey: 'scripts',
    title: 'Projects · Create',
    summary:
      'Build sentence-by-sentence scripts or Music + SFX shot lists, verify retention with Pre-Flight Check (0 cr), and film in Teleprompter.',
    quickTips: [
      {
        label: 'Video Core & AI Co-Pilot (0 cr)',
        detail: 'Brainstorm key points with Co-Pilot and sync them straight into Video Core before generating.',
      },
      {
        label: 'Pre-Flight Check (0 cr) & Teleprompter',
        detail: 'Audit hook, 3–7s bridge, and pacing live, then switch to breath-line Teleprompter to shoot.',
      },
      {
        label: 'Find Saved History in Library → Projects',
        detail: 'Create starts clean every time; all past scripts and shot lists stay organized in Library → Projects.',
      },
    ],
    proTip: 'Every project automatically syncs with your Production Board and Today’s Plan Director Center.',
  },
  'video-editor': {
    surfaceKey: 'video-editor',
    title: 'Video Editor · Rough Cut',
    summary: 'Trim dead air, style captions, and export a polished vertical video in your browser.',
    quickTips: [
      {
        label: 'Import Raw Footage',
        detail: 'Drop a recorded clip to inspect the timeline and audio waveform.',
      },
      {
        label: 'Remove Silence & Add Captions',
        detail: 'Tighten pacing automatically and generate readable on-screen captions.',
      },
      {
        label: 'Export Ready MP4',
        detail: 'Download a clean social-ready video when your cut feels tight.',
      },
    ],
    proTip: 'Link a project from Library → Projects so your spoken lines guide the cut.',
  },
  pipeline: {
    surfaceKey: 'pipeline',
    title: 'Plan · Production Board',
    summary: 'See every video and carousel moving cleanly from Idea to Posted.',
    quickTips: [
      {
        label: 'Track Your Stages',
        detail: 'Review what sits in Idea, Ready to Film, Shot, Edited, and Posted.',
      },
      {
        label: 'Switch to Content Calendar',
        detail: 'Tap Content Calendar right above the board to schedule exact filming and post dates.',
      },
      {
        label: 'Check Today’s Plan Director Center',
        detail: 'Tap Today’s Plan in the top bar for your #1 Move Today, secondary signals, and 1-tap deep links.',
      },
    ],
    proTip: 'Batch-filming 2–3 Ready to Film scripts in one session keeps your week stress-free.',
  },
  calendar: {
    surfaceKey: 'calendar',
    title: 'Plan · Content Calendar',
    summary: 'Map out filming sessions, editing slots, and posting dates across your week.',
    quickTips: [
      {
        label: 'Schedule Your Week',
        detail: 'Assign realistic shoot and post days so drafts actually ship.',
      },
      {
        label: 'Flip Back to Board',
        detail: 'Switch to Production Board anytime to view projects grouped by status.',
      },
      {
        label: 'Ask AI to Reschedule',
        detail: 'Tell Ask AI if your week changes and it can help adjust your plan.',
      },
    ],
    proTip: 'Open Today’s Plan in the top bar each morning to see only what matters today.',
  },
  dna: {
    surfaceKey: 'dna',
    title: 'Creator Profile · Voice & Niche',
    summary: 'Tune your niche, audience, tone of voice, and visual preferences so AI sounds like you.',
    quickTips: [
      {
        label: 'Keep Your Niche Sharp',
        detail: 'VideoRadar uses your Creator Profile to filter viral videos specifically for you.',
      },
      {
        label: 'Dial In Your Voice',
        detail: 'Update your speaking style and goals anytime your content direction evolves.',
      },
      {
        label: 'Replay Tour Anytime',
        detail: 'Use this guide or Profile settings whenever you want a quick refresher.',
      },
    ],
    proTip: 'Updating your niche immediately refreshes your VideoRadar recommendations.',
  },
};

const DEFAULT_PAGE_GUIDE: ContextualPageGuide = {
  surfaceKey: 'workspace',
  title: 'YouTuMax Studio',
  summary: 'Follow the 4-step creator flow: Discover viral ideas, save to Library, Create, and Plan.',
  quickTips: [
    {
      label: 'Find & Save Ideas',
      detail: 'Start in Discover to spot winning niche videos and bookmark favorites.',
    },
    {
      label: 'Create Faster',
      detail: 'Use Create to write scripts, design carousels, or cut raw footage in Video Editor.',
    },
    {
      label: 'Explore All 22 Tools',
      detail: 'Open All Tools anytime to search every studio organized by workflow step.',
    },
  ],
  proTip: 'Ask AI is available on every screen whenever you want a hook, rewrite, or idea.',
};

export function getContextualPageTooltipGuide(surfaceKey: string): ContextualPageGuide {
  const normalized = (surfaceKey || '').trim().toLowerCase();
  if (CONTEXTUAL_PAGE_GUIDES[normalized]) {
    return CONTEXTUAL_PAGE_GUIDES[normalized];
  }
  if (normalized.includes('sound') || normalized.includes('sfx')) {
    return CONTEXTUAL_PAGE_GUIDES.sounds;
  }
  if (normalized.includes('note')) {
    return CONTEXTUAL_PAGE_GUIDES.notes;
  }
  if (normalized.includes('vault') || normalized.includes('library')) {
    return CONTEXTUAL_PAGE_GUIDES.vault;
  }
  if (normalized.includes('script') || normalized.includes('studio') || normalized.includes('carousel')) {
    return CONTEXTUAL_PAGE_GUIDES.scripts;
  }
  if (normalized.includes('editor')) {
    return CONTEXTUAL_PAGE_GUIDES['video-editor'];
  }
  if (normalized.includes('calendar') || normalized.includes('timeline')) {
    return CONTEXTUAL_PAGE_GUIDES.calendar;
  }
  if (normalized.includes('pipeline') || normalized.includes('board')) {
    return CONTEXTUAL_PAGE_GUIDES.pipeline;
  }
  if (normalized.includes('dna') || normalized.includes('profile')) {
    return CONTEXTUAL_PAGE_GUIDES.dna;
  }
  return DEFAULT_PAGE_GUIDE;
}

/**
 * Computes clamped, non-overlapping card coordinates for the Interactive Tour
 * across small mobile (360x740), standard phones (390x844), tablets (768x1024),
 * and desktop viewports (1440x900).
 */
export function computeResponsiveTourCardPosition(
  targetRect: TourRect | null,
  viewport: { width: number; height: number },
  cardWidth = 360,
  cardHeight = 290
): ResponsiveTourCardPlacement {
  const margin = viewport.width < 640 ? 12 : 20;
  const clampedWidth = Math.min(cardWidth, Math.max(260, viewport.width - margin * 2));
  const clampLeft = (left: number) =>
    Math.max(margin, Math.min(left, viewport.width - clampedWidth - margin));
  const clampTop = (top: number) =>
    Math.max(margin, Math.min(top, viewport.height - cardHeight - margin));

  // Mobile (< 768px): dock cleanly above bottom nav or below top header, never clipping
  if (viewport.width < 768) {
    const left = Math.round((viewport.width - clampedWidth) / 2);
    if (!targetRect) {
      return {
        top: Math.round(clampTop((viewport.height - cardHeight) / 2)),
        left,
        width: clampedWidth,
        placement: 'center',
      };
    }

    const targetCenterY = targetRect.top + targetRect.height / 2;
    // If target is in lower half (mobile bottom nav), place card safely above it
    if (targetCenterY > viewport.height * 0.55) {
      const aboveTop = Math.max(64, targetRect.top - cardHeight - 16);
      return {
        top: Math.round(clampTop(aboveTop)),
        left,
        width: clampedWidth,
        placement: 'above',
      };
    }

    // If target is in upper half (mobile top bar), place card safely below it
    const belowTop = targetRect.top + targetRect.height + 16;
    return {
      top: Math.round(clampTop(belowTop)),
      left,
      width: clampedWidth,
      placement: 'below',
    };
  }

  // Desktop / Tablet (>= 768px)
  if (!targetRect) {
    return {
      top: Math.round(clampTop((viewport.height - cardHeight) / 2)),
      left: Math.round((viewport.width - clampedWidth) / 2),
      width: clampedWidth,
      placement: 'center',
    };
  }

  // Target in left navigation rail -> place card neatly to the right of the rail
  if (targetRect.left < 220 && targetRect.top > 56) {
    const rightLeft = targetRect.left + targetRect.width + 18;
    if (rightLeft + clampedWidth + margin <= viewport.width) {
      return {
        top: Math.round(clampTop(targetRect.top - 12)),
        left: Math.round(rightLeft),
        width: clampedWidth,
        placement: 'right',
      };
    }
  }

  // Target in top bar -> place card cleanly underneath aligned to target right/center
  const belowTop = targetRect.top + targetRect.height + 16;
  if (belowTop + cardHeight + margin <= viewport.height) {
    const idealLeft = targetRect.left + targetRect.width / 2 - clampedWidth / 2;
    return {
      top: Math.round(belowTop),
      left: Math.round(clampLeft(idealLeft)),
      width: clampedWidth,
      placement: 'below',
    };
  }

  // Fallback: place above target
  return {
    top: Math.round(clampTop(targetRect.top - cardHeight - 16)),
    left: Math.round(clampLeft(targetRect.left + targetRect.width / 2 - clampedWidth / 2)),
    width: clampedWidth,
    placement: 'above',
  };
}

export function readTourCompletionStatus(storage?: Pick<Storage, 'getItem'> | null): TourCompletionStatus {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return 'pending';
  try {
    const raw = store.getItem(TOUR_STORAGE_KEY);
    if (raw === 'completed' || raw === 'dismissed') return raw;
  } catch {
    // ignore storage errors
  }
  return 'pending';
}

export function writeTourCompletionStatus(
  status: TourCompletionStatus,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(TOUR_STORAGE_KEY, status);
  } catch {
    // ignore storage errors
  }
}

export function readToolHintsEnabled(storage?: Pick<Storage, 'getItem'> | null): boolean {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return true;
  try {
    const raw = store.getItem(TOOL_HINTS_STORAGE_KEY);
    if (raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return true;
}

export function writeToolHintsEnabled(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(TOOL_HINTS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}
