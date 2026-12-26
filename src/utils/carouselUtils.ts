import type { ProductionStage } from '../types/script.ts';
import {
  type CarouselAspectRatio,
  type CarouselSlideDesign,
  type CarouselSlideTransition,
  isValidCarouselTransition,
  sanitizeSlideDesign,
} from './carouselPhotoUtils.ts';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';

export type CarouselFormatId =
  | 'life-to-lesson'
  | 'moody-bts'
  | 'contrarian-myth'
  | 'photo-dump-lessons'
  | 'custom-blueprint';

export interface CarouselFramework {
  id: Exclude<CarouselFormatId, 'custom-blueprint'>;
  label: string;
  tagline: string;
  guide: string;
  recommendedSlides: number;
  slideMap: string[];
}

export interface CarouselIdea {
  id: string;
  title: string;
  coverHook: string;
  storyToLessonArc: string;
  visualConcept: string;
  saveTrigger: string;
  slideCount: number;
}

export interface CarouselSlide {
  id: string;
  slideNumber: number;
  role: string;
  headline: string;
  bodyCopy: string;
  visualDirection: string;
  layoutCue: string;
  transition?: CarouselSlideTransition;
  design?: CarouselSlideDesign;
}

export interface CarouselDeckSnapshot {
  id: string;
  label: string;
  createdAt: string;
  aspectRatio?: CarouselAspectRatio;
  slideTransition?: CarouselSlideTransition;
  slides: CarouselSlide[];
  caption: string;
}

export interface CarouselDeck {
  id: string;
  title: string;
  subtitle: string;
  formatLabel: string;
  slides: CarouselSlide[];
  slideOrder?: string[];
  caption: string;
  aspectRatio?: CarouselAspectRatio;
  slideTransition?: CarouselSlideTransition;
  productionStage?: ProductionStage;
  isFavorite?: boolean;
  favoritedAt?: string;
  snapshots?: CarouselDeckSnapshot[];
  createdAt: string;
  updatedAt: string;
}

export interface CarouselReferenceBlueprint {
  id: string;
  name: string;
  creatorHandle: string;
  hookFormula: string;
  slidePacing: string;
  lifeTeachingBalance: string;
  visualRules: string;
  ctaPattern: string;
  slideTemplate: Array<{ role: string; purpose: string }>;
  starterIdeas: string[];
  createdAt: string;
}

export const MIN_CAROUSEL_SLIDES = 1;
export const MAX_CAROUSEL_SLIDES = 15;
export const CAROUSEL_SLIDE_PRESETS = [1, 3, 5, 7, 10, 15] as const;

export function clampCarouselSlideCount(value: number, fallback = 7): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(MIN_CAROUSEL_SLIDES, Math.min(MAX_CAROUSEL_SLIDES, Math.round(num)));
}

export const CAROUSEL_FRAMEWORKS: readonly CarouselFramework[] = [
  {
    id: 'life-to-lesson',
    label: 'Personal Story → Practical Lesson',
    tagline: 'Real-life moment, milestone, or turning point turned into 3–5 practical takeaways',
    guide:
      'Open with a candid personal moment or shift from your work or daily life, then bridge naturally into concrete niche principles that viewers bookmark.',
    recommendedSlides: 7,
    slideMap: [
      '01 Cover Hook',
      '02 The Real-Life Moment',
      '03 The Turning Point',
      '04 Lesson 01 (Actionable)',
      '05 Lesson 02 (Visual Proof)',
      '06 Lesson 03 (Mindset / Craft)',
      '07 Save & Follow CTA',
    ],
  },
  {
    id: 'moody-bts',
    label: 'Step-by-Step Mini Guide',
    tagline: 'Hero result → raw vs polished → exact steps, tools & repeatable workflow',
    guide:
      'Lead with a finished result or proof frame that makes viewers ask how it was achieved, reveal the behind-the-scenes process, break down exact steps or variables, and finish with a repeatable checklist.',
    recommendedSlides: 8,
    slideMap: [
      '01 Result / Proof Cover Hook',
      '02 Before vs After Comparison',
      '03 Raw Behind-the-Scenes Process',
      '04 Core Step #1',
      '05 Core Step #2',
      '06 Tools & Setup Stack',
      '07 Step-by-Step Workflow Order',
      '08 Save This Playbook CTA',
    ],
  },
  {
    id: 'contrarian-myth',
    label: 'Common Mistake → Fix',
    tagline: 'Call out one common mistake in your niche and lay out the exact fix slide-by-slide',
    guide:
      'Hit a painful mistake people in your niche keep making, show clear visual or real-world proof of why it fails, then deliver 3–4 sharp fixes in punchy scannable slides.',
    recommendedSlides: 7,
    slideMap: [
      '01 Mistake Hook Cover',
      '02 Why Most Attempts Fail',
      '03 Fix 01',
      '04 Fix 02',
      '05 Fix 03',
      '06 Before / After Checklist',
      '07 Bookmark & Share CTA',
    ],
  },
  {
    id: 'photo-dump-lessons',
    label: 'Visual Story Dump + Micro-Lessons',
    tagline: 'Candid 4:5 real-life frames paired with one sharp craft or mindset line per slide',
    guide:
      'Curate 5–8 authentic everyday frames from your work and routine where every slide carries one short, quotable insight people swipe all the way through.',
    recommendedSlides: 7,
    slideMap: [
      '01 Story Cover Title',
      '02 Frame + Lesson 01',
      '03 Frame + Lesson 02',
      '04 Frame + Lesson 03',
      '05 Frame + Lesson 04',
      '06 Frame + Lesson 05',
      '07 Quiet Closing Reflection',
    ],
  },
];

export type CarouselTopicId =
  | 'lifestyle'
  | 'teaching'
  | 'showing'
  | 'month-recap'
  | 'journey';

export interface CarouselTopicCategory {
  id: CarouselTopicId;
  label: string;
  shortLabel: string;
  tagline: string;
  defaultFormat: Exclude<CarouselFormatId, 'custom-blueprint'>;
  promptHint: string;
}

export const CAROUSEL_TOPICS: readonly CarouselTopicCategory[] = [
  {
    id: 'lifestyle',
    label: 'Lifestyle & Daily Rhythm',
    shortLabel: 'Lifestyle',
    tagline: 'Daily habits, routines, mindset shifts, and real-life creator discipline',
    defaultFormat: 'life-to-lesson',
    promptHint:
      'Focus on real everyday creator life—daily discipline, morning routines, focus systems, work-life balance, or quiet personal reflections tied to your niche.',
  },
  {
    id: 'teaching',
    label: 'Teaching Something',
    shortLabel: 'Teaching',
    tagline: 'Step-by-step frameworks, mistake-to-fix tutorials, checklists, and core domain lessons',
    defaultFormat: 'contrarian-myth',
    promptHint:
      'Teach one crystal-clear, bookmarkable skill in the creator’s niche with concrete steps, rules, and common mistakes to avoid.',
  },
  {
    id: 'showing',
    label: 'Showing Something',
    shortLabel: 'Showing',
    tagline: 'Behind-the-scenes workflows, before/after teardowns, tool stacks, and visual proof',
    defaultFormat: 'moody-bts',
    promptHint:
      'Show something visually compelling—a before/after transformation, messy process vs. polished result, exact workflow stack, or real-world proof native to the creator’s niche.',
  },
  {
    id: 'month-recap',
    label: 'From a Specific Month',
    shortLabel: 'Month Recap',
    tagline: 'Monthly photo dump, key moments, honest wins/misses, and lessons learned',
    defaultFormat: 'photo-dump-lessons',
    promptHint:
      'Frame the carousel around a specific month recap (e.g., "This Month in 7 Frames", "What Last Month Taught Me") blending authentic life moments with concise niche takeaways.',
  },
  {
    id: 'journey',
    label: 'A Specific Journey',
    shortLabel: 'Journey',
    tagline: '30-day sprints, skill/client milestones, transformations, or building from zero',
    defaultFormat: 'life-to-lesson',
    promptHint:
      'Tell the arc of a specific journey—day 1 vs day 30, a career or business chapter, going from zero to mastery, or overcoming a personal plateau.',
  },
];

export const TOPIC_CAROUSEL_SPARKS: Record<CarouselTopicId, readonly string[]> = {
  lifestyle: [
    'How protecting 90 quiet minutes every morning taught me more about mastery than any course',
    'A calm Sunday reset: 7 real snapshots from my week + 1 operating principle I live by on every slide',
    'What changed the month I started documenting real work instead of waiting for perfection',
    '5 small daily habits that keep me shipping consistently even on low-motivation weeks',
    'The simple weekly scorecard I use to balance deep work, content creation, and energy',
  ],
  teaching: [
    'Why most beginners stall at the exact same plateau—the 4-step diagnostic & fix in 7 slides',
    'Stop buying complex tools before you master the fundamentals: proof in 6 slides',
    'The 5-minute pre-publish checklist that immediately upgrades clarity, pacing, and saves',
    '3 common myths in our industry—and the real-world evidence that flips every one of them',
    'The simplest 3-step framework I teach every client or student on day one',
  ],
  showing: [
    'Before & after: breaking down my exact workflow step-by-step so you can steal the template',
    'Inside my minimalist weekly tool stack: what actually moves results vs what is just noise',
    'Messy rough draft vs finished result: exact edits, structure, and reasoning revealed',
    'My 15-minute system for turning one raw insight into a Reel, a Carousel, and a newsletter',
    'One core framework, three real-world applications: showing how it works in practice',
  ],
  'month-recap': [
    'This month in 7 frames: quiet mornings, real milestones, and 3 lessons I am taking forward',
    '5 honest things I learned publishing every week this month (wins + misses)',
    'My top 6 moments from this month—and the exact strategy or mindset behind each one',
    'A slow monthly camera-roll dump: work sessions, small wins, and one sharp note per slide',
    'What actually worked vs what flopped on my page this month (transparent creator breakdown)',
  ],
  journey: [
    '6 honest lessons from showing up consistently for 30 days—how my clarity and reach transformed',
    'Day 1 vs Day 90: how I stopped overthinking and built a repeatable weekly content system',
    'Why my first 20 posts got ignored—and the 4 structural shifts that changed everything',
    'From scattered notes to a focused brand: the 5 milestones that unlocked real momentum',
    'What happened the year I stopped chasing trends and doubled down on one clear point of view',
  ],
};

export const FREE_LOCAL_CAROUSEL_SPARKS: readonly string[] = [
  ...TOPIC_CAROUSEL_SPARKS.lifestyle,
  ...TOPIC_CAROUSEL_SPARKS.teaching,
  ...TOPIC_CAROUSEL_SPARKS.showing,
  ...TOPIC_CAROUSEL_SPARKS['month-recap'],
  ...TOPIC_CAROUSEL_SPARKS.journey,
];

export function pickFreeCarouselSparks(
  offset = 0,
  count = 4,
  topicId?: CarouselTopicId | 'all'
): string[] {
  const pool =
    topicId && topicId !== 'all' && TOPIC_CAROUSEL_SPARKS[topicId]
      ? TOPIC_CAROUSEL_SPARKS[topicId]
      : FREE_LOCAL_CAROUSEL_SPARKS;
  const len = pool.length;
  const start = ((offset % len) + len) % len;
  const out: string[] = [];
  for (let i = 0; i < Math.min(count, len); i++) {
    out.push(pool[(start + i) % len]);
  }
  return out;
}

export function pickNicheCarouselSparks(
  offset = 0,
  count = 4,
  topicId?: CarouselTopicId | 'all',
  profile?: {
    niche?: string;
    selectedNichePresetIds?: readonly string[];
    aiContext?: {
      nicheLabel?: string;
      primaryGoalLabel?: string;
      bottleneckLabel?: string;
      viralHookAngles?: Array<{ hookLine?: string; title?: string }>;
    };
  } | null
): string[] {
  const nicheText = profile?.aiContext?.nicheLabel || profile?.niche || '';
  const hasFilmmaking =
    !nicheText ||
    (Array.isArray(profile?.selectedNichePresetIds) &&
      profile!.selectedNichePresetIds.includes('filmmaking')) ||
    /\b(film|filmmak|cinema|camera|video production|videograph|davinci|lighting|director)\b/i.test(
      nicheText
    );
  if (hasFilmmaking) {
    return pickFreeCarouselSparks(offset, count, topicId);
  }

  const label = nicheText.trim();
  const goal = profile?.aiContext?.primaryGoalLabel || 'consistent growth';
  const hookPool = (profile?.aiContext?.viralHookAngles || [])
    .map((h) => (h.hookLine ? `7-slide breakdown: ${h.hookLine}` : ''))
    .filter(Boolean);

  const byTopic: Record<CarouselTopicId, string[]> = {
    lifestyle: [
      `5 quiet daily habits that actually compound results in ${label} (without burnout)`,
      `My weekly reset ritual: 7 honest frames + 1 rule I follow in ${label}`,
      `What changed the month I stopped overcomplicating ${label} and focused on daily reps`,
      `How I structure deep focus blocks every morning to stay consistent in ${label}`,
    ],
    teaching: [
      ...hookPool,
      `The 4-step ${label} checklist I wish I had on Day 1 (save before you forget)`,
      `Stop making this common ${label} mistake—here is the visual before/after fix in 7 slides`,
      `The simplest framework in ${label} that drives 80% of real-world results`,
      `3 counterintuitive rules in ${label} that outperform generic textbook advice`,
    ],
    showing: [
      `Before & after teardown: how one structural fix transformed a real ${label} example`,
      `Inside my exact ${label} toolkit: every resource I actually use vs. what I dropped`,
      `Step-by-step walkthrough: turning a messy starting point into a clean ${label} win`,
      `Side-by-side proof: why small details separate beginners from pros in ${label}`,
    ],
    'month-recap': [
      `This month in 7 slides: biggest wins, honest misses, and 3 lessons in ${label}`,
      `What actually worked vs. what flopped in my ${label} work this month (transparent breakdown)`,
      `5 moments from this month that reshaped how I approach ${label} and ${goal}`,
      `Monthly swipe log: real behind-the-scenes snapshots + 1 sharp takeaway per slide`,
    ],
    journey: [
      `Day 1 vs. Today in ${label}: the 5 mindset shifts that actually moved the needle`,
      `6 honest lessons from showing up consistently in ${label} for 30 days straight`,
      `What happened the year I stopped chasing shortcuts and mastered the fundamentals of ${label}`,
      `From overwhelmed beginner to repeatable system in ${label}—my exact roadmap in 7 slides`,
    ],
  };

  const pool =
    topicId && topicId !== 'all' && byTopic[topicId]
      ? byTopic[topicId]
      : [
          ...byTopic.teaching,
          ...byTopic.showing,
          ...byTopic.lifestyle,
          ...byTopic.journey,
          ...byTopic['month-recap'],
        ];
  const uniquePool = Array.from(new Set(pool));
  const len = uniquePool.length;
  const start = ((offset % len) + len) % len;
  const out: string[] = [];
  for (let i = 0; i < Math.min(count, len); i++) {
    out.push(uniquePool[(start + i) % len]);
  }
  return out;
}

export function createBlankCarouselDeck(
  slideCount = 7,
  formatLabel = 'Story → Niche Lesson',
  options?: {
    aspectRatio?: CarouselAspectRatio;
    watermarkHandle?: string;
    defaultCta?: string;
  }
): CarouselDeck {
  const safeCount = clampCarouselSlideCount(slideCount, 7);
  const now = new Date().toISOString();
  const handle = options?.watermarkHandle?.trim() || '@yourhandle';
  const defaultAspectRatio: CarouselAspectRatio =
    options?.aspectRatio === '3:4' || options?.aspectRatio === '16:9'
      ? options.aspectRatio
      : '4:5';
  const ctaLine =
    options?.defaultCta?.trim() ||
    translateFromActiveLanguage(
      'visual:carouselDefaults.ctaLine',
      { handle },
      `Bookmark this deck and follow ${handle} for daily high-impact breakdowns.`
    );

  const slides: CarouselSlide[] = Array.from({ length: safeCount }, (_, idx) => {
    const num = idx + 1;
    const isSingle = safeCount === 1;
    const isCover = num === 1;
    const isLast = num === safeCount && safeCount > 1;
    const takeawayNum = String(num - 1).padStart(2, '0');
    return {
      id: `cslide-${Date.now()}-${num}`,
      slideNumber: num,
      role: isSingle
        ? translateFromActiveLanguage('visual:carouselDefaults.singleHeroRole', undefined, 'Single Hero Slide')
        : isCover
          ? translateFromActiveLanguage('visual:carouselDefaults.coverHookRole', undefined, 'Cover Hook')
          : isLast
            ? translateFromActiveLanguage('visual:carouselDefaults.saveFollowCtaRole', undefined, 'Save & Follow CTA')
            : translateFromActiveLanguage('visual:carouselDefaults.slideRole', { num }, `Slide ${num}`),
      headline: isSingle
        ? translateFromActiveLanguage('visual:carouselDefaults.singleHeadline', undefined, 'Your Scroll-Stopping Visual Post')
        : isCover
          ? translateFromActiveLanguage('visual:carouselDefaults.coverHeadline', undefined, 'Your Scroll-Stopping Cover Headline')
          : isLast
            ? translateFromActiveLanguage('visual:carouselDefaults.saveForLaterHeadline', undefined, 'Save This For Later')
            : translateFromActiveLanguage('visual:carouselDefaults.keyTakeawayHeadline', { num: takeawayNum }, `Key Takeaway ${takeawayNum}`),
      bodyCopy: isSingle
        ? translateFromActiveLanguage(
            'visual:carouselDefaults.singleBody',
            undefined,
            'Write 1–2 punchy lines on the frame and pair with the full story + takeaway list in your caption.'
          )
        : isCover
          ? translateFromActiveLanguage(
              'visual:carouselDefaults.coverBody',
              undefined,
              'Short 1-line teaser that makes them swipe to Slide 2.'
            )
          : isLast
            ? ctaLine
            : translateFromActiveLanguage(
                'visual:carouselDefaults.defaultBody',
                undefined,
                'Write 1–2 clear, actionable sentences that deliver one practical takeaway.'
              ),
      visualDirection: isCover
        ? translateFromActiveLanguage(
            'visual:carouselDefaults.coverVisual',
            { ratio: defaultAspectRatio },
            `${defaultAspectRatio} clean hero photo or visual still with uncluttered space for headline.`
          )
        : isLast
          ? translateFromActiveLanguage(
              'visual:carouselDefaults.lastVisual',
              undefined,
              'Clean closing visual frame with high text contrast for your CTA.'
            )
          : translateFromActiveLanguage(
              'visual:carouselDefaults.defaultVisual',
              undefined,
              'Candid behind-the-scenes photo, before/after comparison, or clear process visual.'
            ),
      layoutCue: isSingle
        ? translateFromActiveLanguage(
            'visual:carouselDefaults.singleLayout',
            { ratio: defaultAspectRatio },
            `${defaultAspectRatio} full-bleed hero still · bold focal headline + clean CTA line`
          )
        : isCover
          ? translateFromActiveLanguage(
              'visual:carouselDefaults.coverLayout',
              { ratio: defaultAspectRatio },
              `${defaultAspectRatio} full-bleed cover still · clear focal headline`
            )
          : translateFromActiveLanguage(
              'visual:carouselDefaults.defaultLayout',
              { ratio: defaultAspectRatio },
              `${defaultAspectRatio} clean slide · top tag + readable lower-third copy`
            ),
    };
  });

  return {
    id: `cdeck-${Date.now()}`,
    title: translateFromActiveLanguage('visual:carouselDefaults.untitledDeck', undefined, 'Untitled Carousel Deck'),
    subtitle: translateFromActiveLanguage(
      'visual:carouselDefaults.defaultSubtitle',
      undefined,
      'Personal Story + Practical Breakdown'
    ),
    formatLabel,
    aspectRatio: defaultAspectRatio,
    slides,
    slideOrder: slides.map((s) => s.id),
    caption:
      safeCount === 1
        ? translateFromActiveLanguage(
            'visual:carouselDefaults.singleCaption',
            { cta: ctaLine },
            `Read the full breakdown below.\n\n${ctaLine}`
          )
        : translateFromActiveLanguage(
            'visual:carouselDefaults.multiCaption',
            { cta: ctaLine },
            `Swipe through this breakdown.\n\n${ctaLine}`
          ),
    createdAt: now,
    updatedAt: now,
  };
}

export function sanitizeCarouselSlides(
  rawSlides: unknown,
  fallbackCount = 7
): CarouselSlide[] {
  if (!Array.isArray(rawSlides) || rawSlides.length === 0) {
    return createBlankCarouselDeck(fallbackCount).slides;
  }

  const capped = rawSlides.slice(0, MAX_CAROUSEL_SLIDES);
  return capped.map((item, idx) => {
    const s = (item && typeof item === 'object' ? item : {}) as Partial<CarouselSlide>;
    const normalizedBase: CarouselSlide = {
      id: typeof s.id === 'string' && s.id ? s.id : `cslide-${Date.now()}-${idx + 1}`,
      slideNumber: idx + 1,
      role: typeof s.role === 'string' && s.role.trim() ? s.role.trim() : `Slide ${idx + 1}`,
      headline: typeof s.headline === 'string' ? s.headline.trim() : '',
      bodyCopy: typeof s.bodyCopy === 'string' ? s.bodyCopy.trim() : '',
      visualDirection: typeof s.visualDirection === 'string' ? s.visualDirection.trim() : '',
      layoutCue:
        typeof s.layoutCue === 'string' && s.layoutCue.trim()
          ? s.layoutCue.trim()
          : '4:5 darkroom still · clean lower-third copy',
      ...(isValidCarouselTransition(s.transition) ? { transition: s.transition } : {}),
    };
    return s.design
      ? {
          ...normalizedBase,
          design: sanitizeSlideDesign(s.design, normalizedBase, idx, capped.length),
        }
      : normalizedBase;
  });
}

export function sanitizeDeckSnapshots(raw: unknown): CarouselDeckSnapshot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 6)
    .filter((item): item is Partial<CarouselDeckSnapshot> => Boolean(item && typeof item === 'object'))
    .map((snap, idx) => {
      const compactSlides = sanitizeCarouselSlides(snap.slides, 7).map((slide) => {
        if (!slide.design) return slide;
        const { aiSnapshot: _omit, ...lean } = slide.design;
        return { ...slide, design: lean };
      });
      const validRatio: CarouselAspectRatio | undefined =
        snap.aspectRatio === '4:5' || snap.aspectRatio === '3:4' || snap.aspectRatio === '16:9'
          ? snap.aspectRatio
          : undefined;
      return {
        id:
          typeof snap.id === 'string' && snap.id.trim()
            ? snap.id.trim().slice(0, 64)
            : `snap-${Date.now()}-${idx + 1}`,
        label:
          typeof snap.label === 'string' && snap.label.trim()
            ? snap.label.trim().slice(0, 80)
            : `Version ${idx + 1}`,
        createdAt:
          typeof snap.createdAt === 'string' && snap.createdAt.trim()
            ? snap.createdAt.trim().slice(0, 60)
            : new Date().toISOString(),
        ...(validRatio ? { aspectRatio: validRatio } : {}),
        ...(isValidCarouselTransition(snap.slideTransition)
          ? { slideTransition: snap.slideTransition }
          : {}),
        slides: compactSlides,
        caption: typeof snap.caption === 'string' ? snap.caption.slice(0, 4000) : '',
      };
    });
}

export function carouselDeckToPlainText(deck: CarouselDeck): string {
  const header = [
    `CAROUSEL DECK: ${deck.title || 'Untitled Carousel'}`,
    deck.subtitle ? `Subtitle: ${deck.subtitle}` : '',
    `Format: ${deck.formatLabel} · ${deck.slides.length} slides`,
    '============================================================',
  ]
    .filter(Boolean)
    .join('\n');

  const slidesText = deck.slides
    .map((s) =>
      [
        `SLIDE ${String(s.slideNumber).padStart(2, '0')} — ${s.role.toUpperCase()}`,
        `Headline: ${s.headline}`,
        `Copy: ${s.bodyCopy}`,
        `Visual / Photo: ${s.visualDirection}`,
        `Layout: ${s.layoutCue}`,
      ].join('\n')
    )
    .join('\n\n------------------------------------------------------------\n\n');

  const captionBlock = [
    '============================================================',
    'INSTAGRAM CAPTION:',
    deck.caption || '',
  ].join('\n');

  return `${header}\n\n${slidesText}\n\n${captionBlock}\n`;
}
