import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import type {
  AiBoard,
  BoardTemplate,
  BrandProfile,
  MetaAdLibraryItem,
  SlashPromptItem,
  StudioPostProject,
  TemplateCategory,
  VaultItem,
} from '../types/aiBoard.ts';
import type { CreatorProfile } from '../utils/onboardingUtils.ts';

export const DEFAULT_OTTERCREW_BRAND_ID = 'brand-ottercrew';

export function createDefaultOtterCrewBrand(nowIso = new Date().toISOString()): BrandProfile {
  return {
    id: DEFAULT_OTTERCREW_BRAND_ID,
    name: 'Creator Studio',
    handle: '@yourhandle',
    tagline: 'High-Retention Instagram Growth & Content Systems',
    niche: 'Short-Form Content Systems & Audience Growth',
    roleTitle: 'Creator & Growth Strategist',
    businessSummary:
      'Independent creator studio turning domain expertise, retention psychology, and repeatable workflows into an Instagram content engine.',
    writingStyle:
      'Tight, spoken cadence. Concrete visual proof. Zero corporate filler. Every line earns the next 3 seconds.',
    brandSummary:
      'Helps creators and founders command attention in the first 3 seconds using sharp hooks, proof-first storytelling, and high-converting CTAs.',
    contentPillars: [
      '3-Second Visual & Contrarian Hooks',
      'Proof-First Educational Breakdowns',
      'Repeatable Content Workflows',
      'Conversion & Save-Worthy CTAs',
    ],
    toneChillHype: 38,
    toneFilteredUnhinged: 34,
    customDetails: [
      {
        id: 'detail-mr-1',
        label: 'Primary Pacing & Delivery Signature',
        value: 'Pattern interrupt in 0–3s, visual shift every 3–4s, punchy mobile captions, one clear CTA.',
      },
    ],
    connectedWebsites: [],
    avatarColor: '#38bdf8',
    isDefault: true,
    socialLinks: {
      instagram: '',
      youtube: '',
      tiktok: '',
      linkedin: '',
      facebook: '',
      x: '',
      website: '',
    },
    voiceSummary:
      'Direct, practical, high-clarity creator voice. Zero corporate fluff. Opens with a visual or contrarian pattern interrupt, delivers concrete domain takeaways, and keeps every line tight and speakable.',
    toneAttributes: ['Direct', 'Practical', 'Clear', 'Relatable', 'Authoritative'],
    speakingStyle:
      'Short punchy sentences (8-14 words). Active verbs. Speaks like a sharp mentor sharing proven tactics directly with one viewer.',
    topPhrases: [
      'Most people get this backwards.',
      'Here is the 3-second fix.',
      'Watch what happens when we change one variable.',
      'Save this checklist before your next post.',
    ],
    targetAudience:
      'Ambitious creators, educators, founders, and specialists who want scroll-stopping hooks, repeatable scripts, and measurable Instagram growth.',
    coreOffer:
      'Repeatable Instagram content engine, audience-building frameworks, and niche-calibrated growth systems.',
    avoidRules: [
      'Never start with "Hey guys, welcome back" or "In today\'s video".',
      'Avoid vague buzzwords like "unlock", "elevate", "game-changer", or "delve".',
      'Do not write walls of text; every spoken beat must earn the next 3 seconds.',
    ],
    sampleScripts: [
      'Most people think growth takes posting twice a day. Watch this side-by-side—two posts on the exact same topic, one week apart. The only difference? We cut the 4-second intro and opened directly on the result.',
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function createStarterOtterCrewBoard(
  nowIso = new Date().toISOString(),
  profile?: CreatorProfile | null
): AiBoard {
  const ctx = profile?.aiContext;
  const nicheLabel = ctx?.nicheLabel || profile?.niche || '';
  const nicheShort = nicheLabel ? nicheLabel.slice(0, 44) : 'Creator';
  const handle = ctx?.creatorHandle || profile?.instagramHandle || '@yourhandle';
  const skills = profile?.occupationsSkills?.length
    ? profile.occupationsSkills
    : ctx?.occupationsSkills || [];
  const models = profile?.businessModels?.length
    ? profile.businessModels
    : ctx?.businessModels || [];
  const voices = profile?.brandVoices?.length
    ? profile.brandVoices
    : ctx?.brandVoices || [];
  const viralInsights = profile?.viralVideoInsights;
  const hasViralData = Boolean(
    viralInsights &&
      (viralInsights.provenHooks.length > 0 ||
        viralInsights.winningTopics.length > 0 ||
        viralInsights.summary)
  );
  const topAngles = ctx?.viralHookAngles || [];

  const boardTitle = nicheLabel ? `${nicheShort} Growth Board` : 'Viral Content Strategy Board';
  const boardDesc = nicheLabel
    ? `Wire ${nicheLabel} references, proven viral patterns, and strategy notes into AI Chat to generate hooks, scripts, and carousels built for ${ctx?.primaryGoalLabel || 'consistent growth'}.`
    : 'Wire Inspiration and Research groups directly into AI Chat to generate hooks, scripts, carousels, and content blueprints grounded in your Brand Voice DNA.';

  const inspCardTitle = hasViralData
    ? 'Proven Viral DNA · Repeat What Already Worked'
    : topAngles[0]?.title
      ? `Breakout Angle: ${topAngles[0].title}`
      : 'Breakout Pattern: 2-Second Payoff-First Hook';

  const inspCardContent = hasViralData
    ? [
        viralInsights?.summary || ctx?.viralPatternsSummary || '',
        viralInsights?.pacingPatterns?.length
          ? `Pacing: ${viralInsights.pacingPatterns.slice(0, 2).join(' · ')}`
          : '',
        viralInsights?.audienceTriggers?.length
          ? `Audience triggers: ${viralInsights.audienceTriggers.slice(0, 3).join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n')
    : topAngles[0]
      ? `${topAngles[0].hookLine}\n\nWhy it works: ${topAngles[0].whyItWorks}\nVisual framing: ${topAngles[0].visualIdea}`
      : 'Opens immediately on a clear before-and-after proof frame with a 4-word headline before any verbal introduction. Viewers stay past second 3 because they immediately want to see how the result was achieved.';

  const inspCardHighlights = hasViralData
    ? [
        ...(viralInsights?.provenHooks?.slice(0, 2) || []),
        ...(viralInsights?.audienceTriggers?.slice(0, 1).map((t) => `Trigger: ${t}`) || []),
      ].slice(0, 3)
    : [
        'Show the payoff or core tension in the first 2 seconds',
        ctx?.retentionRule || 'Deliver one clear proof shift every 4–5 seconds',
        ctx?.ctaPlaybook || 'Close with one save-worthy checklist or clear next step',
      ];

  const hookBankLines =
    topAngles.length > 0
      ? topAngles.slice(0, 3).map((angle, i) => `${i + 1}. "${angle.hookLine}"`)
      : [
          '1. "You do not have a consistency problem—you have a workflow friction problem."',
          '2. "Most advice in this space skips the single variable that actually moves the needle."',
          '3. "Here is the exact 3-step breakdown you can test on your very next post."',
        ];

  const researchCardTitle = nicheLabel
    ? `Strategic Brief · ${nicheShort}`
    : 'Strategy Spark: Weekly Content Breakdown';
  const researchCardContent = nicheLabel
    ? [
        ctx?.strategicBlendNarrative || ctx?.positioningStatement || '',
        skills.length > 0 ? `Skill stack: ${skills.join(' · ')}` : '',
        models.length > 0 ? `Business model: ${models.join(' · ')}` : '',
        voices.length > 0 ? `Brand voices: ${voices.join(' · ')}` : '',
        ctx?.bottleneckLabel ? `Current focus bottleneck: ${ctx.bottleneckLabel}` : '',
        ctx?.ctaPlaybook ? `CTA rule: ${ctx.ctaPlaybook}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : 'Idea for this week: record a sharp 40-second breakdown turning one real audience question and two proven reference frameworks into a full week of scripts and a 7-slide carousel. Show real proof on screen and end with one concrete takeaway viewers will save.';

  const welcomeMessage = nicheLabel
    ? `Your calibrated ${nicheLabel} profile (${handle}) and both board groups are wired in.${
        hasViralData ? ' Your past viral winner patterns are loaded too.' : ''
      }\n\nTry typing \`/\` for instant prompts, \`@\` to reference a specific card, or ask me to generate hooks, scripts, or carousels for ${ctx?.primaryGoalLabel || 'your growth goal'}.`
    : 'Your Brand Voice DNA and both Groups (Inspiration + Research & Strategy Notes) are wired in.\n\nTry typing `/` for instant creator prompts, `@` to reference a specific card, or ask me to generate hooks, scripts, or carousels from your wired notes.';

  return {
    id: 'board-ottercrew-starter',
    title: boardTitle,
    description: boardDesc,
    brandId: DEFAULT_OTTERCREW_BRAND_ID,
    starred: true,
    viewport: { x: 56, y: 104, zoom: 0.84 },
    groups: [
      {
        id: 'grp-inspiration',
        title: hasViralData ? 'Proven Winners & Inspiration' : 'Inspiration & Outliers',
        subtitle: nicheLabel
          ? `Drop breakout ${nicheShort} references, viral winners & hooks here`
          : 'Drop breakout Reels, YouTube outliers & hooks here',
        x: 40,
        y: 36,
        width: 392,
        height: 448,
        accentColor: '#38bdf8',
        createdAt: nowIso,
      },
      {
        id: 'grp-research',
        title: 'Strategy & Brand Notes',
        subtitle: nicheLabel
          ? `Positioning, ${ctx?.bottleneckLabel || 'retention'} notes & angle drafts`
          : 'Voice notes, audience pain points & angle drafts',
        x: 40,
        y: 508,
        width: 392,
        height: 292,
        accentColor: '#2BB3C0',
        createdAt: nowIso,
      },
    ],
    nodes: [
      {
        id: 'node-insp-1',
        kind: hasViralData ? 'note' : 'link',
        title: inspCardTitle,
        x: 64,
        y: 102,
        width: 344,
        height: 186,
        zIndex: 2,
        accentColor: '#38bdf8',
        platform: 'instagram',
        sourceUrl: hasViralData ? undefined : 'https://instagram.com/reels',
        content: inspCardContent,
        highlights: inspCardHighlights,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'node-insp-2',
        kind: 'note',
        title: nicheLabel ? `${nicheShort} Hook Bank` : 'Signature Hook Bank',
        x: 64,
        y: 304,
        width: 344,
        height: 162,
        zIndex: 3,
        accentColor: '#A855F7',
        content: hookBankLines.join('\n'),
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'node-res-1',
        kind: 'note',
        title: researchCardTitle,
        x: 64,
        y: 574,
        width: 344,
        height: 206,
        zIndex: 4,
        accentColor: '#2BB3C0',
        content: researchCardContent,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'node-chat-main',
        kind: 'chat',
        title: 'YouTuMax AI Agent',
        x: 540,
        y: 36,
        width: 528,
        height: 764,
        zIndex: 5,
        accentColor: '#6366F1',
        content: '',
        chatFocusPreset: 'poppy-balanced',
        chatBrandId: DEFAULT_OTTERCREW_BRAND_ID,
        chatMessages: [
          {
            id: 'msg-welcome-1',
            role: 'assistant',
            text: welcomeMessage,
            toolMode: 'chat',
            focusPreset: 'poppy-balanced',
            connectedSourceCount: 3,
            createdAt: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    edges: [
      {
        id: 'edge-insp-chat',
        sourceId: 'grp-inspiration',
        sourceType: 'group',
        targetId: 'node-chat-main',
        label: 'Inspiration',
      },
      {
        id: 'edge-res-chat',
        sourceId: 'grp-research',
        sourceType: 'group',
        targetId: 'node-chat-main',
        label: 'Strategy',
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Full 5-Step Short-Form Content System Blueprint (matches Poppy §3 starter onboarding workflow).
 */
export function createStarterFiveStepAgentBoard(
  brandName = 'My Workspace',
  brandId = DEFAULT_OTTERCREW_BRAND_ID,
  nowIso = new Date().toISOString()
): AiBoard {
  const stamp = Date.now();
  const cleanBrand = brandName.trim() || 'My Workspace';
  const isGenericBrand =
    cleanBrand.toLowerCase() === 'my workspace' || cleanBrand.toLowerCase() === 'creator studio';
  return {
    id: `board-5step-${stamp}`,
    title: isGenericBrand
      ? 'Short-Form Content System'
      : `${cleanBrand} Short-Form Content System`,
    description:
      'Complete 5-step Agent architecture: Business, Voice & Creator Profile, Model References, New Ideas, and Expert Brain wired into YouTuMax AI Agent & Content Project.',
    brandId,
    templateId: 'tpl-oc-5step-system',
    starred: true,
    notes: `# ${cleanBrand} Production Notes\n- Keep opening hooks under 3 seconds\n- Test 2 contrasting thumbnails per week\n- Move winning drafts straight into Content Studio`,
    viewport: { x: 40, y: 104, zoom: 0.72 },
    groups: [
      {
        id: 'grp-step-1',
        icon: '💼',
        title: 'Step 1 · My business',
        subtitle: 'Offer page scrape, positioning & 30-day game plan',
        x: 36,
        y: 86,
        width: 390,
        height: 410,
        accentColor: '#38bdf8',
        createdAt: nowIso,
      },
      {
        id: 'grp-step-2',
        icon: '🎙️',
        title: 'Step 2 · My voice & content',
        subtitle: 'Your live creator profile, baseline views & outlier winners',
        x: 452,
        y: 86,
        width: 390,
        height: 410,
        accentColor: '#2BB3C0',
        createdAt: nowIso,
      },
      {
        id: 'grp-step-3',
        icon: '🎬',
        title: 'Step 3 · Creators & content to model',
        subtitle: 'Proven viral Reels, TikToks & YouTube outliers',
        x: 36,
        y: 524,
        width: 390,
        height: 360,
        accentColor: '#A855F7',
        createdAt: nowIso,
      },
      {
        id: 'grp-step-4',
        icon: '🎥',
        title: 'Step 4 · New video ideas',
        subtitle: 'Drop fresh voice sparks, screenshots, or briefs here',
        x: 452,
        y: 524,
        width: 390,
        height: 360,
        accentColor: '#10B981',
        createdAt: nowIso,
      },
      {
        id: 'grp-step-5',
        icon: '🧠',
        title: 'Step 5 · Expert brain',
        subtitle: 'Script frameworks, 100 viral hooks & retention playbooks',
        x: 36,
        y: 912,
        width: 806,
        height: 290,
        accentColor: '#6366F1',
        createdAt: nowIso,
      },
    ],
    nodes: [
      {
        id: `node-5step-banner-${stamp}`,
        kind: 'annotation',
        title: 'System Banner',
        x: 36,
        y: 16,
        width: 960,
        height: 54,
        zIndex: 2,
        accentColor: '#38bdf8',
        content: isGenericBrand
          ? 'Short-Form Content System ⚡ Built with YouTuMax AI Agent'
          : `${cleanBrand}’s Short-Form Content System ⚡ Built with YouTuMax AI Agent`,
        annotationStyle: {
          fontSize: 28,
          bold: true,
          italic: false,
          align: 'left',
          textColor: '#F1F5F6',
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-web-${stamp}`,
        kind: 'website',
        title: 'Primary Brand Offer & Positioning',
        sourceUrl: 'https://yourbrand.com',
        scrapedDomain: 'yourbrand.com',
        scrapedAtLabel: 'Today',
        x: 56,
        y: 152,
        width: 350,
        height: 156,
        zIndex: 3,
        accentColor: '#38bdf8',
        content:
          'Connect your landing page or offer link during onboarding so every script and CTA aligns directly with your funnel.',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-plan-${stamp}`,
        kind: 'note',
        title: 'What I sell & 30-day game plan',
        x: 56,
        y: 322,
        width: 350,
        height: 154,
        zIndex: 3,
        accentColor: '#38bdf8',
        content:
          'Goal: 4 high-retention Reels + 2 carousels per week turning cinematic breakdowns into inbound studio & product leads.',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-creator-${stamp}`,
        kind: 'creator-profile',
        title: `@${brandName.toLowerCase()} · Live Creator Baseline`,
        sourceUrl: 'https://instagram.com/mr',
        platform: 'instagram',
        x: 472,
        y: 152,
        width: 350,
        height: 324,
        zIndex: 3,
        accentColor: '#2BB3C0',
        content: 'Tracking Latest & Outlier posts automatically to calibrate hook chemistry.',
        creatorProfileData: {
          handle: `@${brandName.toLowerCase()}`,
          displayName: brandName,
          platform: 'instagram',
          followersLabel: '48.2K followers',
          postsCountLabel: '142 posts',
          mode: 'latest-outliers',
          limit: 10,
          lastSyncedLabel: 'Updated today',
          autoRefreshDaily: true,
          posts: [
            {
              id: 'cp-1',
              title: 'Kill Overhead Lights (1-Window Flip)',
              viewsLabel: '412K views',
              likesLabel: '24.8K likes',
              outlierMultiplier: '6.4x avg',
              isOutlier: true,
              publishedLabel: '3d ago',
            },
            {
              id: 'cp-2',
              title: '3-Shot B-Roll Hierarchy (Wide -> Tight -> Macro)',
              viewsLabel: '198K views',
              likesLabel: '11.2K likes',
              outlierMultiplier: '3.1x avg',
              isOutlier: true,
              publishedLabel: '1w ago',
            },
            {
              id: 'cp-3',
              title: 'Solo 11PM Street Lighting Breakdown',
              viewsLabel: '84K views',
              likesLabel: '5.1K likes',
              outlierMultiplier: '1.3x avg',
              isOutlier: false,
              publishedLabel: '2w ago',
            },
          ],
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-reel-${stamp}`,
        kind: 'link',
        title: 'Viral Model: 2-Second Before/After Split Hook',
        platform: 'instagram',
        sourceUrl: 'https://www.youtube.com/watch?v=4DTza9t8j48',
        x: 56,
        y: 590,
        width: 350,
        height: 274,
        zIndex: 3,
        accentColor: '#A855F7',
        content:
          'Opens frame 1 on harsh flat light vs crisp 45° graded key light. Zero verbal warm-up. Drives 74% 3-second hold rate.',
        highlights: ['Show contrast on frame 1', 'Cut every 2.2s', 'End on save checklist'],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-idea-${stamp}`,
        kind: 'voice',
        title: 'Fresh Voice Spark: 15-Minute Workflow Demo',
        x: 472,
        y: 590,
        width: 350,
        height: 274,
        zIndex: 3,
        accentColor: '#10B981',
        durationSeconds: 28,
        content:
          'Let us script a 38-second Reel showing how wiring our viral references + brand voice turns 1 messy thought into a shoot-ready script and carousel.',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-hooks-${stamp}`,
        kind: 'note',
        title: '100 Viral Hooks & Short-Form Playbook',
        x: 56,
        y: 978,
        width: 376,
        height: 204,
        zIndex: 3,
        accentColor: '#6366F1',
        content:
          '• "Most people blame the camera—watch this 3-second fix."\n• "Same room. Same phone. Two minutes apart."\n• "Delete the first 4 seconds of your Reel and watch retention jump."',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-framework-${stamp}`,
        kind: 'note',
        title: 'Viral Script Retention Architecture',
        x: 448,
        y: 978,
        width: 374,
        height: 204,
        zIndex: 3,
        accentColor: '#6366F1',
        content:
          '0:00-0:03 Visual Contrast Hook -> 0:03-0:10 Agitate Common Mistake -> 0:10-0:28 3 Visual Proof Shifts -> 0:28-0:36 Save-Worthy Checklist CTA.',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-chat-${stamp}`,
        kind: 'chat',
        title: 'YouTuMax AI Agent',
        x: 912,
        y: 120,
        width: 520,
        height: 760,
        zIndex: 5,
        accentColor: '#6366F1',
        content: '',
        chatFocusPreset: 'poppy-balanced',
        chatBrandId: brandId,
        chatMessages: [
          {
            id: `msg-5step-init-${stamp}`,
            role: 'assistant',
            text: `All 5 steps are wired into YouTuMax AI Agent:\n1. My business\n2. My voice & creator profile\n3. Creators to model\n4. New video ideas\n5. Expert brain\n\nAsk me for a script, Landing Page, Presentation, 10 Hooks, or use the wire mute toggle (⏸) on any connection to tune context focus.`,
            toolMode: 'chat',
            connectedSourceCount: 7,
            estimatedTokens: 1420,
            createdAt: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `node-5step-project-${stamp}`,
        kind: 'content-project',
        title: 'Ready Post · 1-Window Lighting Flip',
        x: 1480,
        y: 180,
        width: 340,
        height: 360,
        zIndex: 4,
        accentColor: '#10B981',
        content:
          'Most creators spend thousands on cameras before fixing one free light.\n\nWatch the difference when you turn off overhead bulbs and face a window at 45°.\n\nSave this lighting cheat-sheet before your next shoot.',
        contentProjectData: {
          title: '1-Window Lighting Flip Reel',
          postText:
            'Most creators spend thousands on cameras before fixing one free light.\n\nTurn off the ceiling bulb, turn 45° toward the window, drop exposure -0.7 EV, and watch skin tones transform.',
          status: 'ready',
          targetChannels: ['instagram', 'tiktok'],
          mediaKind: 'script',
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    edges: [
      { id: `e5-1-${stamp}`, sourceId: 'grp-step-1', sourceType: 'group', targetId: `node-5step-chat-${stamp}`, label: 'Business' },
      { id: `e5-2-${stamp}`, sourceId: 'grp-step-2', sourceType: 'group', targetId: `node-5step-chat-${stamp}`, label: 'Voice' },
      { id: `e5-3-${stamp}`, sourceId: 'grp-step-3', sourceType: 'group', targetId: `node-5step-chat-${stamp}`, label: 'Models' },
      { id: `e5-4-${stamp}`, sourceId: 'grp-step-4', sourceType: 'group', targetId: `node-5step-chat-${stamp}`, label: 'Ideas' },
      { id: `e5-5-${stamp}`, sourceId: 'grp-step-5', sourceType: 'group', targetId: `node-5step-chat-${stamp}`, label: 'Expert Brain' },
      { id: `e5-6-${stamp}`, sourceId: `node-5step-chat-${stamp}`, sourceType: 'node', targetId: `node-5step-project-${stamp}`, label: 'Post Draft' },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function createStarterVaultItems(nowIso = new Date().toISOString()): VaultItem[] {
  return [
    {
      id: 'vault-otter-hook-1',
      brandId: DEFAULT_OTTERCREW_BRAND_ID,
      kind: 'hook',
      title: 'Contrarian Proof Opener ("Same Room, Two Minutes Apart")',
      platform: 'instagram',
      creatorHandle: '@mr',
      content:
        'Visual: Split-screen comparison on frame 1.\nSpoken: "Both shots were filmed on the exact same phone, two minutes apart. Here is the one lighting move nobody talks about."',
      whyItWorks:
        'Instant visual proof kills skepticism in under 1.5 seconds and opens an immediate curiosity loop.',
      tags: ['hook', 'split-screen', 'filmmaking', 'retention'],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'vault-otter-carousel-1',
      brandId: DEFAULT_OTTERCREW_BRAND_ID,
      kind: 'carousel',
      title: '7-Slide "Steal My System" Save-Magnet Architecture',
      platform: 'instagram',
      creatorHandle: '@mr',
      content:
        'Slide 1: Bold outcome + tension ("How I plan 14 posts in 30 minutes"). Slide 2: The broken old way. Slides 3-5: Visual 3-step breakdown. Slide 6: Real example/template. Slide 7: Save + share CTA.',
      whyItWorks:
        'Structured for bookmarking—each slide delivers one crisp micro-payoff that rewards swiping.',
      tags: ['carousel', 'saves', 'systems'],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'vault-otter-video-1',
      brandId: DEFAULT_OTTERCREW_BRAND_ID,
      kind: 'video',
      title: 'YouTube Retention Arc: Payoff First, Story Bridge, 3 Escalations',
      platform: 'youtube',
      creatorHandle: '@mr',
      content:
        '0:00-0:20 Confirm the title promise visually -> 0:20-0:45 Raise the stakes -> Escalate through 3 proof-backed chapters with mini open loops at every transition.',
      whyItWorks:
        'Eliminates the 30-second intro drop-off cliff and keeps average view duration above 55%.',
      tags: ['youtube', 'retention', 'story-arc'],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

export const SLASH_PROMPTS: SlashPromptItem[] = [
  {
    id: 'sp-reel-script',
    command: '/reel-script',
    label: 'Write 40s Reel / TikTok Script',
    description: 'Turn wired sources into a tight hook-to-CTA vertical video script',
    promptText:
      'Using all wired sources and my active Brand Voice DNA, write a high-retention 40-second Instagram Reel / TikTok script with visual cues, on-screen text (2-5 words), spoken lines, and a save-worthy CTA.',
    toolMode: 'short-script',
  },
  {
    id: 'sp-hooks-10',
    command: '/hooks',
    label: 'Generate 10 Viral Hook Variations',
    description: 'Contrarian, curiosity, negative, story, and visual-proof hooks',
    promptText:
      'Generate 10 scroll-stopping opening hooks based on my wired cards: 2 Contrarian, 2 Visual-Proof, 2 Curiosity Gap, 2 Mistake/Warning, and 2 Personal Story hooks. Keep each under 14 words.',
    toolMode: 'hook-pack',
  },
  {
    id: 'sp-mindmap',
    command: '/mindmap',
    label: 'Break Down into Visual Mindmap',
    description: 'Deconstruct wired videos or notes into branching canvas nodes',
    promptText:
      'Deconstruct the wired sources into a structured content mindmap: Core Thesis, Hook Mechanics, Key Proof Points, Audience Objections, and 3 Original MR Angles.',
    toolMode: 'mindmap',
  },
  {
    id: 'sp-carousel',
    command: '/carousel',
    label: 'Build 7-Slide Instagram Carousel',
    description: 'Hook slide, tension, 4 value slides, and high-save CTA slide',
    promptText:
      'Transform the wired context into a punchy 7-slide Instagram Carousel outline with bold slide headlines (max 7 words), concise body copy, visual direction, and an Instagram caption.',
    toolMode: 'carousel',
  },
  {
    id: 'sp-youtube',
    command: '/youtube-script',
    label: 'Write YouTube Retention Script',
    description: 'Thumbnail/title pack, 30s intro hook, 3 chapters, and payoff',
    promptText:
      'Draft a YouTube video blueprint from the wired sources: 5 clickable title + thumbnail concepts, a 30-second retention hook, 3 escalating chapters with visual pattern interrupts, and an outro bridge.',
    toolMode: 'youtube-script',
  },
  {
    id: 'sp-repurpose',
    command: '/repurpose',
    label: 'Multiply Into 4 Formats',
    description: '1 source -> Reels script, Carousel, Newsletter, and 5 hooks',
    promptText:
      'Repurpose my wired sources into a multi-platform content pack in my Brand Voice: (1) One 35s Reel script, (2) A 6-slide Carousel outline, (3) A punchy short newsletter, and (4) 5 fresh opening hooks.',
    toolMode: 'chat',
  },
  {
    id: 'sp-outlier-remix',
    command: '/remix-outlier',
    label: 'Remix Viral Outlier in My Voice',
    description: 'Keep the winning structure, replace 100% with original brand angle',
    promptText:
      'Reverse-engineer the retention mechanics of the wired reference post and build 3 completely original MR remixes that keep the proven psychological trigger without copying any phrasing.',
    toolMode: 'short-script',
  },
  {
    id: 'sp-visual-concept',
    command: '/visual-card',
    label: 'Create Visual Cover / Thumbnail Concept',
    description: 'Generate a studio concept visual card directly on the board',
    promptText:
      'Create a high-contrast visual cover & thumbnail concept card for this content angle with bold focal typography and visual composition cues.',
    toolMode: 'create-image',
  },
  {
    id: 'sp-newsletter',
    command: '/newsletter',
    label: 'Draft Story-Driven Newsletter',
    description: 'Hook subject lines, personal insight, tactical breakdown, CTA',
    promptText:
      'Write an engaging creator newsletter from the wired sources with 3 high-open-rate subject lines, a sharp opening story, 3 actionable takeaways, and a soft CTA.',
    toolMode: 'chat',
  },
  {
    id: 'sp-ad-angles',
    command: '/ad-angles',
    label: 'Generate 5 UGC / Offer Ad Angles',
    description: 'Problem-agitate-proof short ad scripts ready to film',
    promptText:
      'Write 5 distinct direct-response / UGC ad hooks and 25-second scripts using my Brand Offer and wired research notes.',
    toolMode: 'short-script',
  },
  {
    id: 'sp-hook-audit',
    command: '/hook-audit',
    label: 'Audit & Sharpen First 3 Seconds',
    description: 'Diagnose scroll drop-off and rewrite 5 punchier cold opens',
    promptText:
      'Critique the current opening hook across retention, curiosity, and visual proof, then rewrite 5 tighter cold opens under 10 words tailored to my audience.',
    toolMode: 'hook-pack',
  },
  {
    id: 'sp-teleprompter',
    command: '/teleprompter',
    label: 'Camera-Ready Teleprompter Cut',
    description: 'Clean natural spoken lines with pause & emphasis markers',
    promptText:
      'Rewrite the active topic into a natural, conversational teleprompter script (110–145 words) with [PAUSE] and **emphasis** cues so I can record effortlessly in one take.',
    toolMode: 'short-script',
  },
  {
    id: 'sp-broll-shotlist',
    command: '/broll-shotlist',
    label: 'Filming B-Roll & Lighting Shotlist',
    description: 'Second-by-second camera angles, lighting, and props',
    promptText:
      'Turn this concept into a practical solo-creator filming shotlist: opening visual frame, 4 fast B-roll cutaways, lighting cue, lens/framing advice, and props needed.',
    toolMode: 'chat',
  },
  {
    id: 'sp-story-arc',
    command: '/story-arc',
    label: 'Problem → Turn → Payoff Story Arc',
    description: 'Structure a sticky 45s story that earns saves & shares',
    promptText:
      'Structure my idea into a 4-beat storytelling arc: Relatable Tension (0-4s), Failed Attempt / Mistake (4-14s), Counter-Intuitive Shift (14-32s), and Actionable Payoff + CTA (32-45s).',
    toolMode: 'short-script',
  },
  {
    id: 'sp-sound-vibe',
    command: '/sound-vibe',
    label: 'Audio Pacing & Music Vibe Cue Sheet',
    description: 'Match cuts, SFX hits, and music energy to visual beats',
    promptText:
      'Design a sound & music direction sheet for this Reel: ideal BPM/vibe, exact beat-drop timestamps for cuts, subtle riser/whoosh cues, and speech-to-music volume balance.',
    toolMode: 'chat',
  },
  {
    id: 'sp-batch-week',
    command: '/batch-week',
    label: '7-Day Content Sprint Plan',
    description: 'Map 3 Reels, 2 Carousels & 1 Story sequence onto calendar',
    promptText:
      'Build a balanced 7-day publishing plan from my active board & niche pillars (3 Reels, 2 Carousels, 1 Story sequence) with clear daily themes and hooks.',
    toolMode: 'chat',
  },
  {
    id: 'sp-ro-translate',
    command: '/ro-adapt',
    label: 'Adapt Naturally Into Romanian (RO)',
    description: 'Natural creator Romanian — no stiff machine translation',
    promptText:
      'Adapt this hook, spoken script, and Instagram caption into natural, punchy conversational Romanian that preserves rhythm, punchlines, and viewer trust.',
    toolMode: 'chat',
  },
];

export function getLocalizedSlashPrompts(): SlashPromptItem[] {
  return SLASH_PROMPTS.map((item) => ({
    ...item,
    label: translateFromActiveLanguage(`board:slashPrompts.${item.id}.label`, undefined, item.label),
    description: translateFromActiveLanguage(
      `board:slashPrompts.${item.id}.description`,
      undefined,
      item.description
    ),
    promptText: translateFromActiveLanguage(
      `board:slashPrompts.${item.id}.promptText`,
      undefined,
      item.promptText
    ),
  }));
}

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  'Creator Signature',
  'IG Reels / TikTok',
  'YouTube',
  'Carousels',
  'Ads & Hooks',
  'Newsletters & VSLs',
  'Marketing',
  'Copywriting',
  'Sales',
  'Visuals',
  'Power Users',
];

type CompactTemplateSeed = [
  id: string,
  title: string,
  category: TemplateCategory,
  formatLabel: string,
  description: string,
  starterPrompt: string,
  toolMode: BoardTemplate['toolMode'],
];

const TEMPLATE_SEEDS: CompactTemplateSeed[] = [
  // Creator Signature (11)
  [
    'tpl-oc-viral-engine',
    'Viral Content Strategy Board',
    'Creator Signature',
    'Full Workflow',
    'Wire outlier Reels + voice notes to produce a week of high-retention scripts and carousels.',
    'Turn all wired inspiration and voice sparks into 3 Reel scripts in your voice with visual hooks and save-worthy takeaways.',
    'short-script',
  ],
  [
    'tpl-oc-split-screen-proof',
    'Before/After Split-Screen Breakdown',
    'Creator Signature',
    '35s Reel',
    'Open on frame-1 visual proof comparing amateur vs cinematic execution.',
    'Write a 35s split-screen Reel showing the raw vs upgraded result in the first 2 seconds.',
    'short-script',
  ],
  [
    'tpl-oc-bts-system',
    'Behind-the-Scenes Creator System',
    'Creator Signature',
    'Reel + Carousel',
    'Show the real desk, camera rig, or AI workflow behind your production.',
    'Create a transparent behind-the-scenes Reel and companion 7-slide carousel showing your exact workflow.',
    'carousel',
  ],
  [
    'tpl-oc-30-day-series',
    '30-Day Signature Series Architect',
    'Creator Signature',
    'Series Map',
    'Design a bingeable episodic format with recurring hook geometry and next-episode cliffhangers.',
    'Build a 10-episode mini-series blueprint with episode titles, visual hooks, and next-day bridges.',
    'mindmap',
  ],
  [
    'tpl-oc-voice-spark-pack',
    'Voice Note to Multi-Platform Pack',
    'Creator Signature',
    'Repurpose',
    'Drop a raw 60-second voice rant and multiply it into Reels, Carousel, and Newsletter.',
    'Turn my voice note transcript into 2 Reels scripts, 1 Instagram Carousel, and 5 viral hooks in your voice.',
    'short-script',
  ],
  [
    'tpl-oc-contrarian-craft',
    'Contrarian Filmmaking Myth-Buster',
    'Creator Signature',
    '40s Reel',
    'Challenge expensive gear myths with a 3-step solo craft demonstration.',
    'Draft a sharp myth-busting Reel script proving technique beats gear with 3 concrete steps.',
    'short-script',
  ],
  [
    'tpl-oc-brand-story',
    'Founder / Personal Brand Origin Story',
    'Creator Signature',
    'Storytelling',
    'Build deep audience trust with a vulnerable turning-point narrative and lesson.',
    'Write an authentic creator origin story script with a hook, struggle, shift, and audience takeaway.',
    'short-script',
  ],
  [
    'tpl-oc-case-study',
    'Client or Project Transformation Case Study',
    'Creator Signature',
    'Authority',
    'Turn a real creative win into a magnetic authority post that attracts inbound leads.',
    'Structure a high-converting transformation breakdown highlighting the before state, exact moves, and outcome.',
    'carousel',
  ],
  [
    'tpl-oc-visual-deconstruct',
    'Viral Video Frame-by-Frame Deconstructor',
    'Creator Signature',
    'Mindmap',
    'Paste any breakout video URL and map its hook, pacing, visuals, and custom remix.',
    'Deconstruct the wired video into a branching visual mindmap and propose 3 original adaptations in your voice.',
    'mindmap',
  ],
  [
    'tpl-oc-monthly-sprint',
    'Monthly Content Pillar Sprint Board',
    'Creator Signature',
    'Strategy',
    'Organize Growth, Trust, and Conversion pillars across 12 scheduled posts.',
    'Build a balanced 12-post content calendar across Viral Reach, Craft Authority, and Offer Conversion.',
    'mindmap',
  ],
  [
    'tpl-oc-community-challenge',
    'Interactive Audience Challenge Launch',
    'Creator Signature',
    'Community',
    'Spark comments and UGC submissions with a 7-day creative challenge format.',
    'Design a 7-day audience challenge launch Reel, pinned comment prompt, and daily check-in hooks.',
    'hook-pack',
  ],

  // IG Reels / TikTok (11)
  [
    'tpl-ig-3sec-hook-lab',
    '3-Second Hold Rate Hook Lab',
    'IG Reels / TikTok',
    'Hook Pack',
    'Engineer 12 opening lines engineered to stop thumbs and trigger instant curiosity.',
    'Generate 12 high-retention 0-3s Reels hooks across visual proof, contrarian, negative, and story categories.',
    'hook-pack',
  ],
  [
    'tpl-ig-talking-head-fast',
    'Fast-Cut Talking Head + B-Roll Script',
    'IG Reels / TikTok',
    '30-45s Reel',
    'Crisp 100-word spoken script paired with visual cut cues every 2.5 seconds.',
    'Write a 35-second fast-cut talking head Reel with exact B-roll visual cues and bold 3-word on-screen text.',
    'short-script',
  ],
  [
    'tpl-ig-pov-cinematic',
    'Cinematic POV Mini-Vlog Script',
    'IG Reels / TikTok',
    'POV Reel',
    'First-person storytelling with voiceover rhythm and atmospheric sound cues.',
    'Create a 40-second cinematic POV Reel with voiceover lines, sound design cues, and 6 shot transitions.',
    'short-script',
  ],
  [
    'tpl-ig-stop-doing-this',
    '"Stop Doing X, Do Y Instead" Script',
    'IG Reels / TikTok',
    'Loss Aversion',
    'High-save educational format calling out a painful mistake and demonstrating the fix.',
    'Write a sharp "Stop doing X, do this instead" Reel script with immediate visual contrast.',
    'short-script',
  ],
  [
    'tpl-ig-3-mistakes',
    '3 Mistakes Killing Your Results',
    'IG Reels / TikTok',
    'Listicle Reel',
    'Rapid-fire numbered breakdown with escalating stakes and a final secret fix.',
    'Draft a punchy 45-second "3 Mistakes" Reel where Mistake #3 is an unexpected insider twist.',
    'short-script',
  ],
  [
    'tpl-ig-green-screen',
    'Green Screen News & Trend Breakdown',
    'IG Reels / TikTok',
    'Trend Jack',
    'React to a viral industry headline or outlier clip with authoritative commentary.',
    'Write a 35-second Green Screen reaction script dissecting the wired article/video with a sharp takeaway.',
    'short-script',
  ],
  [
    'tpl-ig-story-loop',
    'Seamless Loop Retention Script',
    'IG Reels / TikTok',
    'Infinite Loop',
    'Connect the final spoken clause directly back into the opening hook for 120%+ watch time.',
    'Write a 30-second Reel script engineered with a seamless spoken loop connecting the ending into frame 1.',
    'short-script',
  ],
  [
    'tpl-ig-comment-reply',
    'Viral Comment Reply Follow-Up',
    'IG Reels / TikTok',
    'Part 2 Engine',
    'Turn a skeptical or curious audience comment into a high-engagement sequel Reel.',
    'Turn the wired audience question into a confident, proof-backed 35s reply Reel that drives profile visits.',
    'short-script',
  ],
  [
    'tpl-ig-day-in-life',
    'Structured Day-in-the-Life With Thesis',
    'IG Reels / TikTok',
    'Lifestyle',
    'Anchor vlog clips around one memorable central insight instead of random routines.',
    'Outline a 45-second narrative Day-in-the-Life Reel anchored by one strong thesis and 5 visual time-stamps.',
    'short-script',
  ],
  [
    'tpl-ig-steal-my-tool',
    '"This Free Tool / Trick Feels Illegal"',
    'IG Reels / TikTok',
    'Share Magnet',
    'Demo a practical workflow shortcut that viewers immediately bookmark and DM to friends.',
    'Write a high-share 30-second tutorial Reel demonstrating the wired workflow hack step by step.',
    'short-script',
  ],
  [
    'tpl-ig-manychat-cta',
    'Keyword Comment DM Funnel Reel',
    'IG Reels / TikTok',
    'Lead Gen',
    'Deliver massive value upfront then trigger high-intent comment keywords naturally.',
    'Write a value-first 40s Reel ending with a natural keyword comment CTA that never feels salesy.',
    'short-script',
  ],

  // YouTube (11)
  [
    'tpl-yt-outlier-pack',
    'YouTube Outlier Title & Thumbnail Lab',
    'YouTube',
    'Packaging',
    'Develop 10 high-CTR title + visual thumbnail concepts before writing a single word.',
    'Generate 10 high-CTR YouTube title and thumbnail visual pairings inspired by the wired outlier sources.',
    'youtube-script',
  ],
  [
    'tpl-yt-30s-intro',
    'First 30 Seconds Retention Hook Builder',
    'YouTube',
    'Intro Script',
    'Eliminate early drop-off with Promise Confirmation, Stakes, and Immediate Open Loop.',
    'Write 3 high-retention 30-second YouTube intros that validate the thumbnail click immediately.',
    'youtube-script',
  ],
  [
    'tpl-yt-documentary',
    'Mini-Documentary Storytelling Blueprint',
    'YouTube',
    'Long-Form',
    '3-act narrative tension with B-roll beats, sound shifts, and emotional payoff.',
    'Build a 10-minute YouTube mini-documentary outline with Act 1 hook, Act 2 obstacles, and Act 3 revelation.',
    'youtube-script',
  ],
  [
    'tpl-yt-deep-tutorial',
    'Zero-Fluff Step-by-Step Tutorial Script',
    'YouTube',
    'Education',
    'Structured chapter flow with live proof moments and mid-roll retention resets.',
    'Create a complete YouTube tutorial script with timestamps, visual callouts, and retention resets between steps.',
    'youtube-script',
  ],
  [
    'tpl-yt-challenge-experiment',
    '"I Tried X for 30 Days" Experiment Arc',
    'YouTube',
    'Challenge',
    'Document day-by-day escalation, unexpected setbacks, and data-backed final verdict.',
    'Outline a compelling "I Tested X" YouTube experiment with Day 1 baseline, Day 14 twist, and Day 30 payoff.',
    'youtube-script',
  ],
  [
    'tpl-yt-tier-list',
    'Opinionated Tier List & Breakdown',
    'YouTube',
    'High Debate',
    'Rank tools, strategies, or setups with clear criteria to spark comment debates.',
    'Build an engaging YouTube tier-list script with crisp S-to-F justifications and polarizing takes.',
    'youtube-script',
  ],
  [
    'tpl-yt-podcast-clips',
    'Long Podcast to 8 Viral Shorts Extractor',
    'YouTube',
    'Clipping',
    'Extract standalone emotional peaks, contrarian quotes, and story clips from transcripts.',
    'Analyze the wired transcript and extract the 8 strongest standalone short-form clip moments with titles and hooks.',
    'mindmap',
  ],
  [
    'tpl-yt-video-essay',
    'Creator Video Essay Mindmap & Script',
    'YouTube',
    'Essay',
    'Synthesize multiple research links into a sharp thesis-driven YouTube video essay.',
    'Synthesize all wired research into a thesis mindmap and chapter-by-chapter YouTube video essay outline.',
    'mindmap',
  ],
  [
    'tpl-yt-gear-review',
    'Honest Field-Test Review Script',
    'YouTube',
    'Review',
    'Skip spec-sheet reading—anchor the review in 3 real-world stress tests.',
    'Write a real-world YouTube gear/tool review structured around 3 field tests, pros, dealbreakers, and who should skip it.',
    'youtube-script',
  ],
  [
    'tpl-yt-listicle-10x',
    '7 Proven Frameworks Deep Dive',
    'YouTube',
    'Framework',
    'Deliver a bookmarkable masterclass where each point builds toward the strongest final play.',
    'Script a structured 7-framework YouTube deep dive with concrete examples and visual diagram cues.',
    'youtube-script',
  ],
  [
    'tpl-yt-end-screen-bridge',
    'Binge-Session End Screen Bridge Writer',
    'YouTube',
    'Session Time',
    'Turn viewers into multi-video binge watchers with a seamless 12-second closing bridge.',
    'Write 5 seamless YouTube outro bridges that create a fresh curiosity gap leading directly into the next video.',
    'hook-pack',
  ],

  // Carousels (10)
  [
    'tpl-car-7-slide-authority',
    '7-Slide Save-Magnet Authority Deck',
    'Carousels',
    '7 Slides',
    'Bold tension cover, myth flip, 4 crisp tactical slides, and save CTA.',
    'Build a 7-slide Instagram Carousel from the wired sources optimized for high saves and clean visual hierarchy.',
    'carousel',
  ],
  [
    'tpl-car-life-to-craft',
    'Personal Story -> Craft Lesson Carousel',
    'Carousels',
    '8 Slides',
    'Open with a relatable human moment and bridge cleanly into a practical framework.',
    'Draft an 8-slide Story-to-Lesson Carousel combining personal authenticity with sharp actionable takeaways.',
    'carousel',
  ],
  [
    'tpl-car-before-after',
    'Visual Before vs After Swipe Deck',
    'Carousels',
    '6 Slides',
    'Side-by-side comparisons showing exact mistakes vs pro upgrades on every swipe.',
    'Create a 6-slide Before vs After visual comparison Carousel with crisp side-by-side labels and takeaways.',
    'carousel',
  ],
  [
    'tpl-car-cheat-sheet',
    'One-Topic Pocket Cheat Sheet Carousel',
    'Carousels',
    '7 Slides',
    'Dense reference value designed so followers screenshot and return to it weekly.',
    'Turn the wired notes into a super-clean 7-slide Cheat Sheet Carousel with scannable micro-rules.',
    'carousel',
  ],
  [
    'tpl-car-myth-vs-reality',
    '5 Myths vs Reality Contrarian Deck',
    'Carousels',
    '7 Slides',
    'Bust common industry advice on each slide with crisp visual callouts.',
    'Write a 7-slide Myth vs Reality Carousel challenging outdated niche advice with concrete alternatives.',
    'carousel',
  ],
  [
    'tpl-car-step-playbook',
    'Exact 5-Step Execution Playbook',
    'Carousels',
    '7 Slides',
    'Walk the audience through a repeatable checklist from step 1 to finished outcome.',
    'Build a 7-slide Step-by-Step Playbook Carousel where every slide contains one clear executable action.',
    'carousel',
  ],
  [
    'tpl-car-linkedin-doc',
    'LinkedIn Swipe Document Deck',
    'Carousels',
    '9 Slides',
    'Executive clarity, high-contrast minimal headlines, and insight-dense diagrams.',
    'Draft a 9-slide LinkedIn PDF Carousel with sharp B2B creator insights and zero fluff.',
    'carousel',
  ],
  [
    'tpl-car-tool-stack',
    'My Exact Tool / Gear Stack Carousel',
    'Carousels',
    '7 Slides',
    'Showcase each tool, why it earned its spot, and one pro tip per slide.',
    'Build a 7-slide Stack Breakdown Carousel highlighting tools, exact use cases, and hidden time-savers.',
    'carousel',
  ],
  [
    'tpl-car-mini-case',
    'Data-Backed Breakdown Carousel',
    'Carousels',
    '7 Slides',
    'Analyze a viral post or growth milestone with exact numbers and repeatable lessons.',
    'Create a 7-slide Breakdown Carousel dissecting the wired case study into 4 repeatable takeaways.',
    'carousel',
  ],
  [
    'tpl-car-photo-dump',
    'Editorial Photo-Essay Caption Deck',
    'Carousels',
    '6 Slides',
    'Minimalist visual storytelling with short poetic punchlines overlaid on moody stills.',
    'Write a 6-slide editorial photo-essay Carousel with short 4-8 word cinematic lines and a deep caption.',
    'carousel',
  ],

  // Ads & Hooks (11)
  [
    'tpl-ad-ugc-problem',
    'UGC Problem-Agitate-Proof Ad Script',
    'Ads & Hooks',
    '30s Ad',
    'Native phone-filmed direct response script that feels organic in Reels/TikTok feeds.',
    'Write 3 native UGC ad scripts (25-35s each) using the wired customer pain points and Brand Offer.',
    'short-script',
  ],
  [
    'tpl-ad-3-hooks-1-body',
    'Modular Ad Matrix (5 Hooks x 1 Body)',
    'Ads & Hooks',
    'Paid Testing',
    'Test 5 radically different 3-second openers attached to one high-converting core body.',
    'Build a modular paid-ad testing matrix: 5 distinct 3-second visual/spoken hooks paired with 1 tight conversion body.',
    'hook-pack',
  ],
  [
    'tpl-ad-founder-story',
    'Founder Face-to-Camera Authority Ad',
    'Ads & Hooks',
    '45s Ad',
    'Authentic direct-to-camera explanation of why you built your offer and who it helps.',
    'Script a genuine 45-second founder-led ad speaking directly to our ideal audience without hype.',
    'short-script',
  ],
  [
    'tpl-ad-objection-crusher',
    'Top 5 Buyer Objection Crusher Pack',
    'Ads & Hooks',
    'Retargeting',
    'Turn hesitation ("no time", "too complex", "will it work for me?") into short proof clips.',
    'Write 5 short retargeting scripts that directly dismantle the top buyer objections with proof.',
    'hook-pack',
  ],
  [
    'tpl-ad-us-vs-them',
    'Old Way vs New Way Comparison Ad',
    'Ads & Hooks',
    'Split-Screen',
    'Visual side-by-side contrast highlighting speed, simplicity, and superior output.',
    'Create an Old Way vs New Way split-screen ad script + visual headline card.',
    'create-image',
  ],
  [
    'tpl-ad-hook-psychology',
    '15 Viral Hook Archetypes Generator',
    'Ads & Hooks',
    '15 Hooks',
    'Generate hooks across Curiosity, Fear, Identity, Social Proof, and Contrarian triggers.',
    'Write 15 distinct hooks across 5 psychological triggers tailored to our wired topic and Brand Voice.',
    'hook-pack',
  ],
  [
    'tpl-ad-3-reasons',
    '"3 Reasons Creators Switched" Ad',
    'Ads & Hooks',
    'Social Proof',
    'Fast-paced social proof ad driven by tangible before/after creator results.',
    'Draft a crisp 30-second "3 Reasons" social proof ad highlighting tangible creator outcomes.',
    'short-script',
  ],
  [
    'tpl-ad-demo-first',
    'Visual Demo-First 15s Bumper Ad',
    'Ads & Hooks',
    '15s Cut',
    'Zero preamble—show the product or result working inside the first second.',
    'Write two ultra-tight 15-second demo-first ad scripts with bold on-screen captions.',
    'short-script',
  ],
  [
    'tpl-ad-static-concepts',
    'High-Converting Static Ad Headline Deck',
    'Ads & Hooks',
    'Static Ads',
    'Punchy headlines, visual hierarchy, and proof callouts for feed & story placements.',
    'Generate 6 high-converting static ad concepts with visual layout, headline, subhead, and CTA button text.',
    'create-image',
  ],
  [
    'tpl-ad-offer-angle-map',
    'Offer Angle & Avatar Pain Mindmap',
    'Ads & Hooks',
    'Mindmap',
    'Map audience desires, failed alternatives, and fresh positioning hooks visually.',
    'Create a branching positioning mindmap mapping our avatar\'s pains, dream outcomes, and 4 untapped ad angles.',
    'mindmap',
  ],
  [
    'tpl-ad-testimonial-edit',
    'Customer Story to Winning Ad Script',
    'Ads & Hooks',
    'Case Ad',
    'Shape raw testimonials or DMs into a tight 30-second proof narrative.',
    'Turn the wired customer wins into a punchy 30-second proof ad with hook, transformation, and soft CTA.',
    'short-script',
  ],

  // Newsletters & VSLs (6)
  [
    'tpl-nl-story-lesson-email',
    'High-Open Story-to-Lesson Newsletter',
    'Newsletters & VSLs',
    'Email Issue',
    'Open with a vivid personal moment and pivot smoothly into one crisp tactical play.',
    'Write an engaging newsletter issue from wired sources with 3 curiosity subject lines, a vivid story lead, and 1 clear CTA.',
    'chat',
  ],
  [
    'tpl-nl-5min-vsl',
    'High-Converting 5-Minute VSL Script',
    'Newsletters & VSLs',
    'VSL Script',
    'Big Promise, Failed Old Way, New Mechanism, Proof Stack, Risk Reversal, Call to Action.',
    'Turn our wired offer notes and social proof into a persuasive 5-minute VSL script spoken naturally.',
    'vsl-page',
  ],
  [
    'tpl-nl-welcome-sequence',
    '3-Part Subscriber Welcome Sequence',
    'Newsletters & VSLs',
    '3-Email Flow',
    'Deliver the promised asset, build deep origin trust, and drive day-3 replies.',
    'Draft a 3-email subscriber welcome sequence tailored to our Brand Voice and core offer.',
    'chat',
  ],
  [
    'tpl-nl-weekly-curation',
    'Curated 3-Link Deep Dive Digest',
    'Newsletters & VSLs',
    'Weekly Digest',
    'Synthesize 3 wired creator links into concise takeaways subscribers forward to friends.',
    'Synthesize our wired reference cards into a snappy 3-insight weekly digest email.',
    'chat',
  ],

  // Marketing (4)
  [
    'tpl-mkt-content-flywheel',
    'Full-Funnel Content Distribution Flywheel',
    'Marketing',
    'Omnichannel',
    'Turn 1 flagship pillar topic into YouTube, Reels, Carousel, and Email angles.',
    'Build a weekly omnichannel marketing matrix from these wired assets across YouTube, IG Reels, LinkedIn, and Email.',
    'mindmap',
  ],
  [
    'tpl-mkt-category-positioning',
    'Category-of-One Offer Positioning Board',
    'Marketing',
    'Positioning',
    'Sharpen differentiation against noisy competitors with clear mechanism naming.',
    'Synthesize our wired competitor research and define 3 Category-of-One positioning angles for our brand.',
    'deep-research',
  ],
  [
    'tpl-mkt-launch-waitlist',
    '14-Day Product Waitlist Pre-Launch System',
    'Marketing',
    'Launch Map',
    'Teaser hooks, waitlist opt-in page copy, and countdown urgency emails.',
    'Design a 14-day pre-launch waitlist campaign with daily social hooks and landing page copy.',
    'landing-page',
  ],
  [
    'tpl-mkt-lead-audit',
    'Organic Funnel Bottleneck Audit Board',
    'Marketing',
    'Audit',
    'Pinpoint drop-offs between views, profile clicks, DM keywords, and booked calls.',
    'Audit this creator funnel and rewrite the top 3 weak CTAs hurting lead conversion.',
    'chat',
  ],

  // Copywriting (4)
  [
    'tpl-copy-sales-page',
    'Long-Form Sales Letter & Objection Crusher',
    'Copywriting',
    'Landing Page',
    'Write complete above-the-fold copy, mechanism reveal, proof stack, and FAQ.',
    'Turn our wired offer notes and customer proof into a full interactive landing page with clear HTML layout.',
    'landing-page',
  ],
  [
    'tpl-copy-humanizer',
    'Anti-AI Slop Voice Humanizer Bench',
    'Copywriting',
    'Voice Rewrite',
    'Strip robotic clichés and rewrite drafts so they sound unmistakably human.',
    'Rewrite the wired drafts using zero buzzwords, conversational rhythm, and sharp concrete examples.',
    'chat',
  ],
  [
    'tpl-copy-headline-matrix',
    '25 Direct-Response Headlines & Subheads',
    'Copywriting',
    'Headlines',
    'Speed, specificity, risk-reversal, and curiosity variants for hero sections.',
    'Write 25 high-converting hero headlines and subheads tailored to our audience pain points.',
    'hook-pack',
  ],
  [
    'tpl-copy-dm-sequence',
    'Instagram Keyword-to-Close DM Conversation Script',
    'Copywriting',
    'DM Funnel',
    'Natural 4-message qualification flow without pushy templates.',
    'Write a natural 4-step DM conversation framework that qualifies inbound comments cleanly.',
    'chat',
  ],

  // Sales (4)
  [
    'tpl-sales-deck',
    'High-Ticket Pitch Presentation Architect',
    'Sales',
    'Presentation',
    '10-slide persuasive deck mapping status quo, shift, proof, and guarantee.',
    'Build a crisp 10-slide sales presentation outline with slide headlines, bullets, and speaker cues.',
    'presentation',
  ],
  [
    'tpl-sales-discovery-prep',
    'Prospect Research & Discovery Call Brief',
    'Sales',
    'Call Prep',
    'Wire a lead website + social profile to generate custom diagnostic questions.',
    'Analyze the wired prospect links and draft 8 tailored discovery questions plus likely objections.',
    'deep-research',
  ],
  [
    'tpl-sales-proposal',
    'One-Page Retainer Proposal & ROI Calculator',
    'Sales',
    'Proposal',
    'Frame deliverables in business outcomes rather than hourly line items.',
    'Draft a crisp 1-page creative retainer proposal anchored to business outcomes.',
    'chat',
  ],
  [
    'tpl-sales-follow-up',
    'No-Show & Ghosted Prospect Revival Pack',
    'Sales',
    'Follow-Up',
    '3 pattern-interrupt check-ins and micro-value assets that restart stalled deals.',
    'Write 4 value-first follow-up messages tailored to our wired prospect brief.',
    'chat',
  ],

  // Visuals (4)
  [
    'tpl-vis-thumbnail-studio',
    'YouTube High-CTR Thumbnail Concept Studio',
    'Visuals',
    'Thumbnail',
    'Generate 4 visual thumbnail layouts testing curiosity, scale, and color contrast.',
    'Design a bold YouTube thumbnail concept frame focusing on 2-word mobile readability and tension.',
    'create-image',
  ],
  [
    'tpl-vis-static-ad-pack',
    'Meta Static Ad Creative Batch Lab',
    'Visuals',
    'Static Ad',
    'Us-vs-Them, checklist, and annotated UI visual ad frames ready for design.',
    'Create a high-contrast static ad concept card and 3 direct-response copy variations.',
    'static-ad',
  ],
  [
    'tpl-vis-carousel-art',
    'Minimalist Editorial Carousel Art Direction',
    'Visuals',
    'Art Direction',
    'Pairing negative space, hairline dividers, and film stills slide by slide.',
    'Design a 7-slide editorial carousel with clean visual direction notes per frame.',
    'carousel',
  ],
  [
    'tpl-vis-moodboard',
    'Client Brand Aesthetic & Lighting Moodboard',
    'Visuals',
    'Lookbook',
    'Color palette, lens choices, set practicals, and cover look directions.',
    'Generate a signature visual look concept and shot lighting breakdown from wired references.',
    'create-image',
  ],

  // Power Users (4)
  [
    'tpl-pwr-5step-system',
    '5-Step Master Content Agent System',
    'Power Users',
    'Full System',
    'All 5 inputs (Business, Voice, Models, Ideas, Expert Brain) wired to Chat + Post.',
    'Use all 5 wired workflow groups to generate a shoot-ready script, 5 hooks, and a scheduled post draft.',
    'short-script',
  ],
  [
    'tpl-pwr-competitor-matrix',
    'Multi-Creator Outlier Reverse-Engineering Matrix',
    'Power Users',
    'Research',
    'Compare 3 top niche creators side-by-side to isolate repeatable breakout patterns.',
    'Perform deep research across all wired creator sources to extract the 5 repeatable viral mechanics.',
    'deep-research',
  ],
  [
    'tpl-pwr-course-curriculum',
    'Flagship Course / Community Curriculum Architect',
    'Power Users',
    'Mindmap',
    'Map modules, lessons, quick wins, and milestone templates from braindumps.',
    'Map all wired notes into a clear 5-module curriculum mindmap with lesson titles and deliverables.',
    'mindmap',
  ],
  [
    'tpl-pwr-batch-sprint',
    '30-Day Batch Production Sprint Matrix',
    'Power Users',
    'Sprint System',
    'Turn 1 core pillar theme into 12 Reels, 4 Carousels, and a full monthly shoot schedule.',
    'Use all wired pillar topics, hooks, and creator voice notes to generate a 30-day batch filming and publishing matrix.',
    'short-script',
  ],
];

export const BOARD_TEMPLATES: BoardTemplate[] = TEMPLATE_SEEDS.map(
  ([id, title, category, formatLabel, description, starterPrompt, toolMode], idx) => ({
    id,
    title,
    category,
    formatLabel,
    description,
    starterPrompt,
    groupNames:
      category === 'Ads & Hooks' || category === 'Visuals'
        ? ['Winning Ad Swipes', 'Offer & Pain Points']
        : category === 'YouTube'
          ? ['Outlier References', 'Research & Script Notes']
          : category === 'Newsletters & VSLs' || category === 'Copywriting' || category === 'Sales'
            ? ['Swipe Examples', 'Story & Offer Angles']
            : ['Inspiration', 'Research & Voice Notes'],
    sampleCardTitle: `${title} — Starter Brief`,
    sampleCardContent: `${description}\n\nStarter angle: ${starterPrompt}`,
    toolMode,
    tags: [
      category.split(' ')[0],
      formatLabel,
      toolMode === 'short-script' ? 'Reels' : toolMode === 'carousel' ? 'Carousel' : 'Strategy',
      idx % 3 === 0 ? 'Viral' : idx % 3 === 1 ? 'Systems' : 'Growth',
    ],
    authorName: 'Studio Blueprint',
    usageCountLabel: `${formatLabel} Template`,
    isOfficial: idx < 12 || category === 'Creator Signature',
  })
);

export const AGENT_TUTORIAL_COURSES: Array<{
  id: string;
  title: string;
  duration: string;
  level: string;
  summary: string;
  actionLabel: string;
  targetTemplateId?: string;
}> = [
  {
    id: 'tut-start-here',
    title: 'Start Here · Meet YouTuMax AI Agent',
    duration: '3 min',
    level: 'Foundations',
    summary: 'Learn the core 4-step loop: Wire Sources -> Apply Brand Voice -> Prompt Agent -> Publish in Content Studio.',
    actionLabel: 'Launch 5-Step System',
    targetTemplateId: 'tpl-pwr-5step-system',
  },
  {
    id: 'tut-youtube-starter',
    title: 'YouTube Outlier & Script Engine',
    duration: '5 min',
    level: 'YouTube',
    summary: 'Reverse-engineer 4x outlier videos, wire winning titles/thumbnails, and script a 30s retention cold open.',
    actionLabel: 'Open YT Template',
    targetTemplateId: 'tpl-yt-outlier-pack',
  },
  {
    id: 'tut-reels-tiktok',
    title: 'Viral Reels & TikTok Matrix',
    duration: '4 min',
    level: 'Short-Form',
    summary: 'Combine creator profiles, @mentions, and Sound More Human mode for crisp speakable scripts.',
    actionLabel: 'Open Reels Engine',
    targetTemplateId: 'tpl-oc-viral-engine',
  },
  {
    id: 'tut-meta-ads',
    title: 'Meta Ads Breakdown & Remix',
    duration: '4 min',
    level: 'Paid Growth',
    summary: 'Pull winning ads from the Meta Ads drawer, inspect visual hooks, and generate 3 fresh variations.',
    actionLabel: 'Open Ads Matrix',
    targetTemplateId: 'tpl-ad-3-hooks-1-body',
  },
];

// Empty by default so the platform never displays hardcoded/fabricated creator view metrics.
// Real creators and live verified references are fetched on-demand via /api/agent/discover-creators.
export const DISCOVERY_CREATORS: Array<{
  id: string;
  handle: string;
  displayName: string;
  platform: 'youtube' | 'instagram' | 'tiktok' | 'linkedin';
  niche: string;
  followersLabel: string;
  medianViewsLabel: string;
  topPostTitle: string;
  topPostViews: string;
  outlierMultiplier: string;
  hookFormula: string;
  sourceUrl: string;
}> = [];

export const STARTER_META_ADS: MetaAdLibraryItem[] = [
  {
    id: 'meta-ad-1',
    brandName: 'Creator Growth Studio',
    pageHandle: '@creatorstudio.hq',
    platform: 'instagram',
    headline: 'Stop Staring at Blank Docs — Wire Your Winners',
    primaryText:
      'Most creators lose hours every week hunting hooks across 14 tabs. Drop 3 proven references onto one board, plug in your Brand Voice, and walk out with 5 tailored script angles in minutes.',
    ctaLabel: 'Watch System Demo',
    format: 'Video Ad',
    activeDays: 47,
    hookAngle: 'Split-screen workflow chaos vs calm single visual workspace',
    whyItConverts: 'Names exact weekly time pain + demonstrates the visual mechanism inside 3 seconds.',
  },
  {
    id: 'meta-ad-2',
    brandName: 'Proof-First Academy',
    pageHandle: '@prooffirst.lab',
    platform: 'facebook',
    headline: 'You Do Not Need More Content — You Need Better Hooks',
    primaryText:
      'Same topic. Same audience. One simple change to the first 3 seconds turned flat posts into save-worthy breakdowns. Grab the free 1-page hook checklist we use on every post.',
    ctaLabel: 'Download Cheat Sheet',
    format: 'Static Image',
    activeDays: 64,
    hookAngle: 'Side-by-side before/after structure with clear callouts',
    whyItConverts: 'Instant visual proof kills skepticism before the prospect reads line two.',
  },
  {
    id: 'meta-ad-3',
    brandName: 'Creator OS',
    pageHandle: '@creatoros.hq',
    platform: 'instagram',
    headline: '1 Core Breakdown = 1 Week of High-Trust Posts',
    primaryText:
      'Recorded one 45-second domain breakdown on Tuesday. Repurposed it into 1 Reel, 1 Carousel swipe deck, and 1 short post that brought qualified inbound DMs all week.',
    ctaLabel: 'See Case Breakdown',
    format: 'Carousel Ad',
    activeDays: 31,
    hookAngle: 'Specific leverage math (1 core idea -> 3 formats)',
    whyItConverts: 'Concrete output leverage paired with proof slides rather than vague promises.',
  },
];

// Starter studio drafts carry ZERO fabricated views, likes, comments, or saves.
// Metrics only populate when synced from a verified source or manually logged by the creator.
export const STARTER_STUDIO_POSTS: StudioPostProject[] = [
  {
    id: 'post-starter-1',
    brandId: DEFAULT_OTTERCREW_BRAND_ID,
    title: 'The #1 Mistake Holding Your Audience Back',
    postText:
      'Most people focus on the wrong variable first.\n\nOpen with the real-world mistake, show the side-by-side fix in 3 crisp steps, and close with one save-worthy checklist.\n\nSave this before your next post.',
    status: 'draft',
    targetChannels: ['instagram'],
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    updatedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  },
  {
    id: 'post-starter-2',
    brandId: DEFAULT_OTTERCREW_BRAND_ID,
    title: 'Why I Stopped Writing Scripts in Blank Docs',
    postText:
      'Blank docs kill creative momentum.\n\nWhen you wire 3 winning references + your strategic brief + your Brand Voice onto one board, every script starts 80% done.',
    status: 'ready',
    targetChannels: ['instagram', 'linkedin'],
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    updatedAt: new Date(Date.now() - 86400000).toISOString(),
  },
];

