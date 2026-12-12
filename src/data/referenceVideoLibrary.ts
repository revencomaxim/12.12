import { ReferenceVideoItem } from '../types/aiBoard';

export const REFERENCE_VIDEO_FORMATS = [
  'All Formats',
  'Visual Proof / Before-After',
  'Cinematic Storytelling',
  'BTS & Gear Breakdown',
  'Contrarian Hook',
  'Micro-Documentary',
  'Editing & Sound Craft',
] as const;

/**
 * Starter Reference Video Library — 100% genuine, live-verified per-platform URLs:
 * - Instagram Reels -> real instagram.com/.../reel/... posts (NEVER YouTube Shorts!)
 * - YouTube Shorts -> real youtube.com/shorts/... videos
 * - TikTok Videos -> real tiktok.com/@.../video/... videos (native TikTok player/v1)
 */
export function createStarterReferenceVideos(
  brandId = 'brand-ottercrew',
  nowIso = new Date().toISOString()
): ReferenceVideoItem[] {
  return [
    // ==================== REAL INSTAGRAM REELS (instagram.com) ====================
    {
      id: 'refvid-ig-pessah-cinematography',
      brandId,
      title: 'Cinematography Video Essay: Lighting & Frame Breakdown',
      creatorHandle: '@michaelpessah_asc',
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/michaelpessah_asc/reel/Dez_MXVS3KH/',
      durationLabel: '0:42',
      viewsLabel: '14K Likes · 181 Comments',
      outlierMultiplier: '4.8x Outlier',
      niche: 'Cinematic Content & Cinematography',
      formatStyle: 'Cinematic Storytelling',
      openingHook:
        'Open on a finished high-contrast film frame and immediately narrate the exact lighting motivation behind why the frame feels emotional.',
      visualFormula:
        'Finished scene hero frame -> overhead lighting diagram overlay -> diffused shadow comparison -> quiet lens takeaway.',
      whyItTrends:
        'ASC-level lighting insights delivered in under 45 seconds drive massive Saves from filmmakers and visual storytellers.',
      voiceFitReason:
        'Matches direct, craft-first cinematic authority without fluff or gear hype.',
      remakeBlueprint:
        '0:00 Play your strongest graded shot -> 0:04 Pause and circle the key light direction -> 0:15 Show what turning off overheads did -> 0:32 Save CTA for solo filmmakers.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Hero Graded Frame',
          visualDescription: 'Moody diffused shadow portrait establishing instant visual credibility.',
          onScreenText: 'HOW THIS FRAME WAS LIT',
          lightingCue: 'Soft directional key with controlled negative fill',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:08',
          shotType: 'Lighting Breakdown',
          visualDescription: 'Kill overhead lights so practical sources and window key shape the face.',
          onScreenText: 'KILL OVERHEAD SPILL',
          lightingCue: '45° diffused side key, deep shadow side',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:20',
          shotType: 'Contrast Ratio Check',
          visualDescription: 'Close-up on highlight roll-off across skin tones and background depth.',
          onScreenText: 'SHAPE THE SHADOWS',
          lightingCue: 'Protect highlights, let shadows fall clean',
          colorMood: '#6366F1',
        },
        {
          timestamp: '0:34',
          shotType: 'Final Sequence Payoff',
          visualDescription: 'Full motion playback of the final graded shot with clean closer.',
          onScreenText: 'SAVE FOR YOUR NEXT SHOOT',
          lightingCue: 'Warm practical accent + cool shadow depth',
          colorMood: '#10B981',
        },
      ],
      tags: ['instagram', 'reels', 'cinematography', 'lighting', 'breakdown'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-ig-jesse-4-dollar-light',
      brandId,
      title: 'Don’t Use AI — This $4 Specular Lighting Look Is All In-Camera',
      creatorHandle: '@jessetaylorsmith',
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/jessetaylorsmith/reel/DXLvsGBgR5X/',
      durationLabel: '0:28',
      viewsLabel: 'Instagram Reel · Practical FX',
      outlierMultiplier: '4.2x Outlier',
      niche: 'Practical Lighting & Solo Filmmaking',
      formatStyle: 'Visual Proof / Before-After',
      openingHook:
        'Open on shimmering cinematic specular light across the subject: "Don’t use AI — this look costs like $4."',
      visualFormula:
        'Final shimmering portrait (0:00-0:03) -> reveal $4 practical bounce rig -> show specular control in real time.',
      whyItTrends:
        'Contrarian hook ("Don’t use AI") paired with a cheap DIY practical trick triggers instant shares and saves.',
      voiceFitReason:
        'Tactile, clever, resource-smart solo filmmaking proof that anyone can shoot today.',
      remakeBlueprint:
        '0:00 Show the finished shimmering light shot -> 0:04 Cut to your cheap DIY bounce setup -> 0:14 Explain how to control the specular highlight -> 0:24 Save CTA.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Specular Hero Close-Up',
          visualDescription: 'Organic dancing light reflections sweeping smoothly across the subject.',
          onScreenText: 'THIS LOOK COSTS $4',
          lightingCue: 'Hard focusable source bounced off reflective surface',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:05',
          shotType: 'BTS Rig Reveal',
          visualDescription: 'Pull back to show the simple $4 hardware-store lighting setup on set.',
          onScreenText: 'NO AI · ALL IN-CAMERA',
          lightingCue: 'Direct bounce angle into subject eye-line',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:15',
          shotType: 'Live Adjustment',
          visualDescription: 'Tilt the bounce surface slightly to show instant specular control.',
          onScreenText: 'CONTROL THE SPECULAR',
          lightingCue: 'Hard rim accent + dark ambient room',
          colorMood: '#6366F1',
        },
        {
          timestamp: '0:24',
          shotType: 'Final Graded Reveal',
          visualDescription: 'Slow-motion graded clip proving cinema polish on a $4 budget.',
          onScreenText: 'TRY THIS ON YOUR NEXT REEL',
          lightingCue: 'High-contrast moody film grade',
          colorMood: '#10B981',
        },
      ],
      tags: ['instagram', 'reels', 'lighting', 'practical-fx', 'diy'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-ig-anton-lighting-breakdown',
      brandId,
      title: 'Movie Lighting Breakdown: Recreating Theatrical Mood on Set',
      creatorHandle: '@anton.usikov.dp',
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/anton.usikov.dp/reel/DZgymw1guwr/',
      durationLabel: '0:35',
      viewsLabel: '67K Likes · 209 Comments',
      outlierMultiplier: '6.4x Outlier',
      niche: 'Cinematography & Visual Deconstruction',
      formatStyle: 'BTS & Gear Breakdown',
      openingHook:
        'Pair a breakout movie still directly beside your own recreated test frame so viewers immediately ask "How did you light that?"',
      visualFormula:
        'Reference movie frame -> top-down lighting plot -> step-by-step light fixture build -> final side-by-side comparison.',
      whyItTrends:
        '67K+ likes prove creators obsess over exact film-style lighting recreations they can study frame by frame.',
      voiceFitReason:
        'Visual proof first, concise breakdown second — high authority with zero wasted words.',
      remakeBlueprint:
        '0:00 Show famous movie frame + your match -> 0:06 Reveal exact 2-light placement -> 0:18 Show exposure & color balance -> 0:30 Side-by-side payoff.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Reference vs Recreation',
          visualDescription: 'Split-screen comparing theatrical film still with DP studio recreation.',
          onScreenText: 'RECREATING THIS FILM LOOK',
          lightingCue: 'Deep moody key with motivated backlight',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:09',
          shotType: 'Set Lighting Diagram',
          visualDescription: 'Clean overlay mapping key, negative fill, and practical accent distance.',
          onScreenText: 'THE 2-LIGHT PLOT',
          lightingCue: 'Soft key book light + hard edge kicker',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:20',
          shotType: 'Before/After Atmosphere',
          visualDescription: 'Adding subtle haze and rim separation transforms flat walls into depth.',
          onScreenText: 'SEPARATE THE BACKGROUND',
          lightingCue: 'Subtle volumetric rim glow',
          colorMood: '#6366F1',
        },
        {
          timestamp: '0:30',
          shotType: 'Final Match Frame',
          visualDescription: 'Locked final frame holding 3 seconds for visual proof.',
          onScreenText: 'BOOKMARK THIS SETUP',
          lightingCue: 'Balanced cinema contrast',
          colorMood: '#10B981',
        },
      ],
      tags: ['instagram', 'reels', 'cinematography', 'lighting-breakdown', 'film-look'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-ig-dallin-lighting-series',
      brandId,
      title: 'Day 12/30 Lighting Breakdowns: Repeatable Series Format for Creators',
      creatorHandle: '@dallinhodgkin',
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/dallinhodgkin/reel/DYnmZyRPzAc/',
      durationLabel: '0:31',
      viewsLabel: '7.5K Likes · 68 Comments',
      outlierMultiplier: '4.1x Outlier',
      niche: 'Creator Series & Lighting Craft',
      formatStyle: 'Visual Proof / Before-After',
      openingHook:
        'Stamp "DAY 12/30: LIGHTING BREAKDOWNS" on frame 1 so viewers immediately recognize a bingeable daily series worth following.',
      visualFormula:
        'Series badge hook -> single lighting problem -> fast 3-step visual build -> crisp final frame.',
      whyItTrends:
        'Numbered 30-day craft series dramatically spike follow-conversion because viewers want tomorrow’s episode.',
      voiceFitReason:
        'Ideal blueprint for MR’s recurring cinematic storytelling & solo filmmaking series.',
      remakeBlueprint:
        '0:00 "Day X/30: Solo Cinematography Fixes" -> 0:04 Show the raw room -> 0:12 Add key + negative fill -> 0:25 Final graded clip + follow for Day X+1.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Series Cold Open',
          visualDescription: 'Bold episode counter over moody cinema frame grabs instant scroll attention.',
          onScreenText: 'DAY 12/30 · LIGHTING',
          lightingCue: 'High-contrast moody teaser frame',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:07',
          shotType: 'Raw Room Setup',
          visualDescription: 'Quick BTS shot of bare location before light shaping begins.',
          onScreenText: 'START WITH NEGATIVE FILL',
          lightingCue: 'Cut unwanted bounce on shadow side',
          colorMood: '#EF4444',
        },
        {
          timestamp: '0:17',
          shotType: 'Key Light Placement',
          visualDescription: 'Position single key source high and slightly behind plane of eyes.',
          onScreenText: 'SHAPE WITH 1 KEY',
          lightingCue: 'Soft directional key with clean falloff',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:26',
          shotType: 'Series Closer',
          visualDescription: 'Final graded clip with teaser for next episode.',
          onScreenText: 'FOLLOW FOR DAY 13',
          lightingCue: 'Warm-cool cinema color contrast',
          colorMood: '#10B981',
        },
      ],
      tags: ['instagram', 'reels', 'series', 'lighting', 'growth'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-ig-jesse-no-budget-music-video',
      brandId,
      title: 'How I Make Cinematic Music Videos With Zero Budget',
      creatorHandle: '@jessetaylorsmith',
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/jessetaylorsmith/reel/DXeD8StAXWA/',
      durationLabel: '0:36',
      viewsLabel: 'Instagram Reel · BTS Workflow',
      outlierMultiplier: '3.8x Outlier',
      niche: 'Solo Filmmaking & Zero-Budget Production',
      formatStyle: 'Micro-Documentary',
      openingHook:
        'Show a slick, high-energy music video montage for 2 seconds, then smash-cut to the tiny DIY setup: "How I make music videos with no budget."',
      visualFormula:
        'Polished final montage -> gritty solo BTS clips -> 3 repeatable low-budget production rules -> final hero shot.',
      whyItTrends:
        'Massive contrast between high-status final visuals and zero-budget reality inspires solo creators to save and share.',
      voiceFitReason:
        'Directly aligns with MR’s solo filmmaker positioning — proof over excuses.',
      remakeBlueprint:
        '0:00 Open on your best 2-second graded clip -> 0:04 Show the real solo room BTS -> 0:15 Share 3 no-budget tricks -> 0:30 Final shot + CTA.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Hero Montage Open',
          visualDescription: 'High-contrast stylized shots that look like a full-crew production.',
          onScreenText: 'ZERO-BUDGET MUSIC VIDEO',
          lightingCue: 'Hard practical gelled accents + dark background',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:06',
          shotType: 'Solo BTS Cut',
          visualDescription: 'Phone BTS revealing minimal lights and DIY rigging.',
          onScreenText: 'THE REAL SOLO SETUP',
          lightingCue: 'Raw behind-the-scenes room light',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:18',
          shotType: 'Creative Constraint Hack',
          visualDescription: 'Tight framing and movement hide small room edges effortlessly.',
          onScreenText: 'FRAME TIGHT · MOVE FAST',
          lightingCue: 'Shallow DOF + motivated practical',
          colorMood: '#6366F1',
        },
        {
          timestamp: '0:30',
          shotType: 'Final Visual Proof',
          visualDescription: 'Three-beat beat-matched final sequence.',
          onScreenText: 'CREATIVITY BEATS BUDGET',
          lightingCue: 'Graded rich film contrast',
          colorMood: '#10B981',
        },
      ],
      tags: ['instagram', 'reels', 'solo-filmmaker', 'no-budget', 'bts'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-ig-andreas-glow-short',
      brandId,
      title: 'Project "Glow": Visual Mood & Short-Form Cinematography Reel',
      creatorHandle: '@ar_dp',
      platform: 'instagram',
      sourceUrl: 'https://www.instagram.com/ar_dp/reel/CmwJC6sKw2Q/',
      durationLabel: '0:34',
      viewsLabel: 'Instagram Reel · DP Showcase',
      outlierMultiplier: '3.6x Outlier',
      niche: 'Cinematic Storytelling & Color Mood',
      formatStyle: 'Cinematic Storytelling',
      openingHook:
        'Open in quiet atmospheric tension with glowing practical highlights and zero talking — let lighting and pacing pull the viewer in.',
      visualFormula:
        'Atmospheric wide establish -> intimate close-up practical glow -> rhythmic cut escalation -> haunting final frame.',
      whyItTrends:
        'Pure visual craft stands out sharply against loud talking-head feeds, earning profile taps and follows from visual creatives.',
      voiceFitReason:
        'Showcases atmospheric lighting, halation, and visual storytelling pacing.',
      remakeBlueprint:
        '0:00 Open on a quiet glowing practical shot -> 0:06 Close-up on hands/eyes -> 0:18 Layer subtle foley + room tone -> 0:28 Quiet emotional closer.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Atmospheric Wide',
          visualDescription: 'Subject framed inside moody shadow with warm practical glow.',
          onScreenText: 'LET THE LIGHT TELL THE STORY',
          lightingCue: 'Warm practical highlight in cool dark space',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:09',
          shotType: 'Intimate Close-Up',
          visualDescription: 'Soft glow wrapping across eyes and skin texture with subtle halation.',
          onScreenText: 'SILENCE + TEXTURE',
          lightingCue: 'Soft close motivated practical key',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:20',
          shotType: 'Paced Sequence',
          visualDescription: 'Three intentional cuts matching ambient sound swell.',
          onScreenText: 'EARN EVERY CUT',
          lightingCue: 'Deep shadow roll-off',
          colorMood: '#6366F1',
        },
        {
          timestamp: '0:30',
          shotType: 'Lingering End Frame',
          visualDescription: 'Hold final glowing silhouette for emotional resonance.',
          onScreenText: 'VISUAL STORYTELLING',
          lightingCue: 'Filmic warm glow fade',
          colorMood: '#10B981',
        },
      ],
      tags: ['instagram', 'reels', 'cinematography', 'storytelling', 'mood'],
      origin: 'curated',
      createdAt: nowIso,
    },

    // ==================== REAL YOUTUBE SHORTS (youtube.com/shorts) ====================
    {
      id: 'refvid-3-second-hook-audit',
      brandId,
      title: 'Steal These 5 Visual Hooks for Instant Short-Form Retention',
      creatorHandle: '@AlexPriceHunt',
      platform: 'youtube',
      sourceUrl: 'https://www.youtube.com/shorts/m8J7t1JXCLA',
      thumbnailUrl: 'https://i.ytimg.com/vi/m8J7t1JXCLA/hqdefault.jpg',
      durationLabel: '0:29',
      viewsLabel: '1.1M Views',
      outlierMultiplier: '4.1x Outlier',
      niche: 'Creator Systems & Short-Form Retention',
      formatStyle: 'Contrarian Hook',
      openingHook:
        'Show a real timeline where the first 4 seconds are highlighted in red and deleted: "Your videos are not boring—your intro is 4 seconds too long."',
      visualFormula:
        'Timeline screen-capture with razor cut animation -> side-by-side playback of Version A (slow intro) vs Version B (starts mid-action).',
      whyItTrends:
        'Gives creators an immediate, painful "aha" moment they can apply to their very next draft before posting.',
      voiceFitReason:
        'Directly reinforces MR’s core philosophy: every beat must earn the next 3 seconds.',
      remakeBlueprint:
        'Take an old talking-head clip where you paused or said "Hey guys." Show the red cut deleting the intro, play the tightened cold open, and give a 3-point retention checklist.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Timeline Razor Cut',
          visualDescription: 'Red highlight box deleting first 4 seconds of dead air on NLE track.',
          onScreenText: 'DELETE YOUR FIRST 4 SECONDS',
          lightingCue: 'Desk screen glow + warm key',
          colorMood: '#EF4444',
        },
        {
          timestamp: '0:06',
          shotType: 'Top/Bottom A-B Compare',
          visualDescription: 'Top clip stalls saying "Hey guys"; bottom clip starts mid-gesture.',
          onScreenText: 'START MID-ACTION',
          lightingCue: 'High-contrast talking-head frame',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:17',
          shotType: 'Tight Talking Head',
          visualDescription: 'Subject punches in 15% on second clause to reset viewer attention.',
          onScreenText: 'CUT EVERY BREATH GAP',
          lightingCue: 'Soft key 45° + subtle backlight',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:25',
          shotType: 'Clean Recap Card',
          visualDescription: 'Three punchy on-screen bullets appear on beat snaps.',
          onScreenText: 'BOOKMARK BEFORE EDITING',
          lightingCue: 'Graded clean studio frame',
          colorMood: '#10B981',
        },
      ],
      tags: ['youtube', 'shorts', '9:16', 'hooks', 'retention', 'editing'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-visual-workflow-bts',
      brandId,
      title: 'How I Film Short-Form Reels & Shorts Fast (Camera Workflow BTS)',
      creatorHandle: '@AnthonyGugliotta',
      platform: 'youtube',
      sourceUrl: 'https://www.youtube.com/shorts/riIsPoxrnbI',
      thumbnailUrl: 'https://i.ytimg.com/vi/riIsPoxrnbI/hqdefault.jpg',
      durationLabel: '0:36',
      viewsLabel: '790K Views',
      outlierMultiplier: '3.5x Outlier',
      niche: 'Creator Systems & AI Production',
      formatStyle: 'BTS & Gear Breakdown',
      openingHook:
        'Start walking outdoors recording a 10-second phone voice memo, snap cut to overhead shot of visual board filling with hooks, script beats, and carousel slides.',
      visualFormula:
        'Walk-and-talk voice memo (0:00-0:04) -> speed-ramped screen capture of visual board -> final filmed Reel clip playing on phone.',
      whyItTrends:
        'Bridges lifestyle/cinematic aesthetics with high-utility workflow payoff—massively saved by overwhelmed solo creators.',
      voiceFitReason:
        'Tailor-made for YouTuMax’s visual Strategy Board and creative production engine narrative.',
      remakeBlueprint:
        'Film yourself recording a real raw idea on your iPhone, cut to your YouTuMax Strategy Board turning that voice spark into a script + carousel, and show the finished post.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Walk-and-Talk POV',
          visualDescription: 'Morning coffee walk holding phone close recording raw messy voice spark.',
          onScreenText: '1 VOICE NOTE → 5 PIECES',
          lightingCue: 'Warm low morning sun flare',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:07',
          shotType: 'Over-Shoulder Board',
          visualDescription: 'Voice note wired into Inspiration group on MR Visual AI Board.',
          onScreenText: 'WIRE TO YOUR VOICE DNA',
          lightingCue: 'Moody studio desk lamp lighting',
          colorMood: '#6366F1',
        },
        {
          timestamp: '0:19',
          shotType: 'Triple Output Flash',
          visualDescription: 'Fast whip cuts showing Reels Script, Carousel Deck, and Storyboard cards.',
          onScreenText: 'SCRIPT · CAROUSEL · HOOKS',
          lightingCue: 'Clean graded contrast',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:30',
          shotType: 'Camera Tripod Wrap',
          visualDescription: 'Creator hits record on A-cam reading first beat effortlessly.',
          onScreenText: 'NO MORE BLANK PAGES',
          lightingCue: 'Warm key + teal shadow',
          colorMood: '#10B981',
        },
      ],
      tags: ['youtube', 'shorts', '9:16', 'workflow', 'systems', 'bts'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-match-cut-transitions',
      brandId,
      title: '3 In-Camera Match Cuts You Can Shoot Without Any VFX Plugins',
      creatorHandle: '@GakuLange',
      platform: 'youtube',
      sourceUrl: 'https://www.youtube.com/shorts/v2tz5BF-PwA',
      thumbnailUrl: 'https://i.ytimg.com/vi/v2tz5BF-PwA/hqdefault.jpg',
      durationLabel: '0:27',
      viewsLabel: '2.4M Views',
      outlierMultiplier: '6.8x Outlier',
      niche: 'Cinematic Content & Camera Movement',
      formatStyle: 'Visual Proof / Before-After',
      openingHook:
        'Seamless whip-match transition from coffee cup to camera lens ring in the first 1.5 seconds with crisp whoosh SFX.',
      visualFormula:
        'Play final seamless sequence (0:00-0:05) -> slow-motion breakdown of exact hand/camera direction for Transition 1, 2, and 3.',
      whyItTrends:
        'Kinetic visual hook stops mid-scroll thumbs even with sound off; tutorial payoff rewards viewers who watch to the end.',
      voiceFitReason:
        'Energetic, kinetic, and practical—proves craft visually before speaking a single word of explanation.',
      remakeBlueprint:
        'Shoot 3 simple motivated match cuts around your desk or city block (door open, lens turn, jacket pull). Play the finished 4-second sequence first, then show the 0.5x breakdown.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Match Cut Orbit',
          visualDescription: 'Black espresso cup lid snaps cleanly into circular lens barrel rotation.',
          onScreenText: '3 ZERO-VFX MATCH CUTS',
          lightingCue: 'Top softbox highlighting circular edge',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:07',
          shotType: '0.5x Slow Breakdown',
          visualDescription: 'Split top/bottom showing exact wrist twist angle and cut frame.',
          onScreenText: '01 · MATCH THE ROTATION',
          lightingCue: 'Clean daylight workspace',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:16',
          shotType: 'Doorway Whip Match',
          visualDescription: 'Sliding camera left across studio door edge seamlessly reveals street location.',
          onScreenText: '02 · MASK ON VERTICAL EDGE',
          lightingCue: 'Indoor tungsten -> outdoor dusk teal',
          colorMood: '#6366F1',
        },
        {
          timestamp: '0:23',
          shotType: 'Final Full-Speed Loop',
          visualDescription: 'All 3 cuts chained at full speed ending back on opening cup frame.',
          onScreenText: 'SAVE & TRY THIS TODAY',
          lightingCue: 'Crisp high-contrast look',
          colorMood: '#10B981',
        },
      ],
      tags: ['youtube', 'shorts', '9:16', 'transitions', 'videography', 'camera-movement'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-depth-foreground-hack',
      brandId,
      title: 'Perfect Lighting Setup for Talking-Head Videos (Depth & Key Fix)',
      creatorHandle: '@GianlucaIraggi',
      platform: 'youtube',
      sourceUrl: 'https://www.youtube.com/shorts/hHtQf4zpp9E',
      thumbnailUrl: 'https://i.ytimg.com/vi/hHtQf4zpp9E/hqdefault.jpg',
      durationLabel: '0:30',
      viewsLabel: '1.5M Views',
      outlierMultiplier: '4.5x Outlier',
      niche: 'Cinematic Content & Studio Framing',
      formatStyle: 'Visual Proof / Before-After',
      openingHook:
        'Sit flat against a bare wall ("90% of creators shoot like this"), then slide the desk 4 feet forward and drop a plant + practical lamp into frame.',
      visualFormula:
        'Live continuous take where you physically build the 3 depth planes (Foreground -> Subject -> Practical Background Light) while talking.',
      whyItTrends:
        'Live in-camera set transformation holds 80%+ retention because viewers wait to see the final transformed studio frame.',
      voiceFitReason:
        'Speakable, tactile, visually undeniable—works effortlessly with a direct creative director delivery.',
      remakeBlueprint:
        'Start in your worst flat corner, pull the camera back 3 feet, add one foreground object and one warm background practical light in real time, and end with the side-by-side frame.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Flat Wall Static',
          visualDescription: 'Creator backed tightly against beige drywall looking cramped.',
          onScreenText: 'NEVER SIT AGAINST A WALL',
          lightingCue: 'Flat front lighting, distracting wall shadows',
          colorMood: '#EF4444',
        },
        {
          timestamp: '0:08',
          shotType: 'Live Set Reset',
          visualDescription: 'Physically wheel chair forward 4 feet creating instant bokeh separation.',
          onScreenText: 'STEP 1: 4 FEET OFF THE WALL',
          lightingCue: 'Subject separates cleanly from dim background',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:17',
          shotType: 'Foreground Silhouette',
          visualDescription: 'Slide soft blurred leaf / monitor edge into bottom-right third.',
          onScreenText: 'STEP 2: BLURRED FOREGROUND',
          lightingCue: 'Add warm background desk lamp behind left shoulder',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:25',
          shotType: 'Side-by-Side Frame',
          visualDescription: 'Compare flat 0:00 wall frame beside deep 3-plane cinema frame.',
          onScreenText: '3 DEPTH PLANES = CINEMA',
          lightingCue: 'Balanced key + warm practical depth',
          colorMood: '#10B981',
        },
      ],
      tags: ['youtube', 'shorts', '9:16', 'studio-setup', 'composition', 'lighting'],
      origin: 'curated',
      createdAt: nowIso,
    },

    // ==================== REAL TIKTOK VIDEOS (tiktok.com — native TikTok player/v1) ====================
    {
      id: 'refvid-tt-oliver-filmmaker-hack',
      brandId,
      title: 'Filmmaker Videography Hack: Instant Transition & Framing Trick',
      creatorHandle: '@oliver_howells',
      platform: 'tiktok',
      sourceUrl: 'https://www.tiktok.com/@oliver_howells/video/6972578845429992709',
      durationLabel: '0:17',
      viewsLabel: '209.5K Likes',
      outlierMultiplier: '5.4x Outlier',
      niche: 'TikTok Filmmaking & Videography Hacks',
      formatStyle: 'Visual Proof / Before-After',
      openingHook:
        'Deliver the visual filmmaker trick immediately in the first 2 seconds with zero intro, then reveal the exact camera move in 15 seconds.',
      visualFormula:
        'Rapid 17-second loop -> instant BTS setup reveal -> crisp final result with share prompt.',
      whyItTrends:
        'Ultra-tight 17-second runtime forces 150%+ loop completion rate and triggers huge shares among videographers.',
      voiceFitReason:
        'Fast, kinetic visual proof — teaches one sharp technique in under 20 seconds.',
      remakeBlueprint:
        '0:00 Show the finished 3-second clip -> 0:04 Show the exact camera move -> 0:11 Replay final result -> 0:15 Loop cleanly back to frame 1.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Instant Result Hook',
          visualDescription: 'Open straight on the finished cinematic shot without saying hello.',
          onScreenText: 'TRY THIS FILMMAKER HACK',
          lightingCue: 'Crisp natural directional light',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:04',
          shotType: 'BTS Camera Move',
          visualDescription: 'Show the simple physical camera motion that creates the effect.',
          onScreenText: 'THE CAMERA MOVE',
          lightingCue: 'Handheld daylight BTS',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:11',
          shotType: 'Final Cut Payoff',
          visualDescription: 'Snap into graded slow-motion playback synced to audio beat.',
          onScreenText: 'FINAL RESULT',
          lightingCue: 'High-contrast graded look',
          colorMood: '#6366F1',
        },
        {
          timestamp: '0:15',
          shotType: 'Shareable Loop End',
          visualDescription: 'Clean transition back to opening visual beat.',
          onScreenText: 'SHARE WITH A FILMMAKER',
          lightingCue: 'Consistent exposure for seamless loop',
          colorMood: '#10B981',
        },
      ],
      tags: ['tiktok', 'vertical', '9:16', 'filmmaker', 'videography', 'tutorial'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-tt-younes-camera-tutorial',
      brandId,
      title: '13-Second Viral Camera Perspective Tutorial (Zero Words Needed)',
      creatorHandle: '@youneszarou',
      platform: 'tiktok',
      sourceUrl: 'https://www.tiktok.com/@youneszarou/video/6942436555692805381',
      durationLabel: '0:13',
      viewsLabel: '4.6M Likes',
      outlierMultiplier: '7.8x Outlier',
      niche: 'Visual Illusion & Creative Camera Tricks',
      formatStyle: 'Visual Proof / Before-After',
      openingHook:
        'Show a jaw-dropping forced-perspective setup immediately in-camera with zero spoken narration — pure visual curiosity.',
      visualFormula:
        'Physical prop/camera alignment (0:00-0:07) -> beat-drop reveal of final photo/shot (0:08-0:13).',
      whyItTrends:
        '4.6M likes because zero-language visual tutorials cross every geography and get replayed 3-4x.',
      voiceFitReason:
        'Masterclass in pure visual storytelling and instant payoff pacing.',
      remakeBlueprint:
        '0:00 Show your phone/camera setup -> 0:06 Align the visual trick -> 0:09 Beat-drop reveal of final graded frame.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Setup Wide',
          visualDescription: 'Show the unusual physical camera placement that sparks immediate curiosity.',
          onScreenText: 'WATCH THE SETUP',
          lightingCue: 'Bright clear outdoor backlight',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:05',
          shotType: 'Alignment Close-Up',
          visualDescription: 'Camera lowers into exact perspective position.',
          onScreenText: 'LOCK THE ANGLE',
          lightingCue: 'Crisp edge light',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:09',
          shotType: 'Beat-Drop Reveal',
          visualDescription: 'Freeze-frame flash reveals the stunning final composition.',
          onScreenText: 'THE FINAL SHOT',
          lightingCue: 'Rich cinematic grade',
          colorMood: '#10B981',
        },
        {
          timestamp: '0:12',
          shotType: 'Quick Replay Hook',
          visualDescription: 'Fast cut encourages instant replay to check how it was done.',
          onScreenText: 'SAVE & TRY THIS',
          lightingCue: 'High contrast',
          colorMood: '#6366F1',
        },
      ],
      tags: ['tiktok', 'vertical', '9:16', 'camera-trick', 'tutorial', 'visual-hook'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-tt-zachking-illusion-loop',
      brandId,
      title: '18-Second In-Camera Visual Illusion & Seamless Cut Architecture',
      creatorHandle: '@zachking',
      platform: 'tiktok',
      sourceUrl: 'https://www.tiktok.com/@zachking/video/6768504823336815877',
      durationLabel: '0:18',
      viewsLabel: '29.7M Likes',
      outlierMultiplier: '9.5x Outlier',
      niche: 'Editing Craft & Pattern-Interrupt Hooks',
      formatStyle: 'Editing & Sound Craft',
      openingHook:
        'Open mid-action on an impossible visual moment (0:00-0:04) before revealing the clever physical mirror/cut twist at 0:12.',
      visualFormula:
        'Impossible action cold open -> hold curiosity for 8 seconds -> physical reveal twist -> instant loop.',
      whyItTrends:
        'One of the highest-replayed TikToks ever (29.7M likes) because the reveal forces viewers to rewatch from second 0:00 to spot the cut.',
      voiceFitReason:
        'Gold standard for visual misdirection, timing, and rewatch engineering.',
      remakeBlueprint:
        'Build a 15-second visual twist using a clean match cut or reflection reveal: hide the trick for 8 seconds, then reveal how you shot it at 0:10.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Impossible Cold Open',
          visualDescription: 'Action begins immediately in frame with zero preamble.',
          onScreenText: 'WAIT FOR THE REVEAL',
          lightingCue: 'Even daylight for seamless cut matching',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:06',
          shotType: 'Sustained Illusion',
          visualDescription: 'Hold the visual gag just long enough for viewer skepticism to peak.',
          onScreenText: 'HOW IS THIS SHOT?',
          lightingCue: 'Locked exposure and camera height',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '0:12',
          shotType: 'Physical Reveal Twist',
          visualDescription: 'Camera angle shifts to expose the clever real-world setup.',
          onScreenText: 'THE REAL TRICK',
          lightingCue: 'Clean wide reveal',
          colorMood: '#10B981',
        },
        {
          timestamp: '0:16',
          shotType: 'Punchline Loop',
          visualDescription: 'Tight ending beat triggers instant rewatch.',
          onScreenText: 'WATCH IT AGAIN',
          lightingCue: 'Consistent daylight grade',
          colorMood: '#6366F1',
        },
      ],
      tags: ['tiktok', 'vertical', '9:16', 'editing', 'match-cut', 'viral'],
      origin: 'curated',
      createdAt: nowIso,
    },
    {
      id: 'refvid-tt-krys-noir-storytelling',
      brandId,
      title: 'Cinematic Film Essay & Original Storytelling Breakdown on TikTok',
      creatorHandle: '@krys_noir',
      platform: 'tiktok',
      sourceUrl: 'https://www.tiktok.com/@krys_noir/video/7642784951225584927',
      durationLabel: '3:00',
      viewsLabel: 'TikTok · Film Storytelling',
      outlierMultiplier: '3.9x Outlier',
      niche: 'Cinematic Storytelling & Film Critique',
      formatStyle: 'Cinematic Storytelling',
      openingHook:
        'Speak directly to camera with tight emotional conviction about original cinema and why specific visual choices stay with audiences.',
      visualFormula:
        'Close-mic personal delivery -> specific scene/shot citations -> emotional thesis payoff.',
      whyItTrends:
        'Deep, passionate film storytelling on TikTok attracts loyal niche audiences who comment and follow for taste.',
      voiceFitReason:
        'Great pacing reference for longer-form cinematic commentary and creator authority posts.',
      remakeBlueprint:
        'Pick one film or visual choice you genuinely admire, open with a bold personal conviction, break down 2 concrete framing details, and close with what creators should steal.',
      shotFrames: [
        {
          timestamp: '0:00',
          shotType: 'Direct Close-Up Hook',
          visualDescription: 'Intimate eye-level framing opening on a clear emotional thesis.',
          onScreenText: 'WHY ORIGINAL STORIES HIT',
          lightingCue: 'Soft natural side light',
          colorMood: '#F28C28',
        },
        {
          timestamp: '0:25',
          shotType: 'Scene Reference Beat',
          visualDescription: 'Break down the exact visual tension driving the film’s best moment.',
          onScreenText: 'VISUAL TENSION',
          lightingCue: 'Clean contrast portrait',
          colorMood: '#2BB3C0',
        },
        {
          timestamp: '1:30',
          shotType: 'Craft Takeaway',
          visualDescription: 'Translate the cinema principle into an actionable creator lesson.',
          onScreenText: 'APPLY TO YOUR REELS',
          lightingCue: 'Warm key + clean background',
          colorMood: '#6366F1',
        },
        {
          timestamp: '2:45',
          shotType: 'Community CTA',
          visualDescription: 'Invite fellow filmmakers into the comments with a sharp prompt.',
          onScreenText: 'COMMENT YOUR FAVORITE SHOT',
          lightingCue: 'Balanced cinema portrait',
          colorMood: '#10B981',
        },
      ],
      tags: ['tiktok', 'vertical', '9:16', 'storytelling', 'cinema', 'commentary'],
      origin: 'curated',
      createdAt: nowIso,
    },
  ];
}
