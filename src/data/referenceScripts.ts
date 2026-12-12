import { ScriptBlueprint, StyleDNA } from '../types/script';

export const DEFAULT_STYLE_DNA: StyleDNA = {
  id: 'mr-solo-system-days-20-30',
  name: 'Creator Core Short-Form Blueprint',
  sourceLabel: 'YouTuMax Core Blueprint',
  voiceTone:
    'Contrarian, direct, zero-fluff creator voice. Strips away generic advice with hard-won practical proof, concrete numbers, and sharp myth-busting.',
  pacingFormula:
    '36–40 seconds total (~90–105 spoken words at ~150 WPM). Six strict timecoded beats moving rapidly from visual contrast to a 3-step pipeline reveal and punchy follow CTA.',
  hookPattern:
    'Opens with a pain-point conditional ("If your [footage/workflow] looks like [undesired result], [unexpected root cause].") followed immediately by a 2-second punch-in retention line.',
  visualSignature:
    'Consistent talking-head studio anchor (chest-up in chair, cool key light left, warm practical bulb back-left, NLE/monitor on back-right) paired with split-screen Top (broken/amateur) vs. Bottom (cinematic fix) hooks and tactile B-roll.',
  captionFormula:
    'Punchy title hook -> 2–3 sentence contrarian setup -> numbered 3-step actionable breakdown -> Save & Follow CTA.',
  defaultFraming:
    'Chest-up framing in your chair, lapel mic clipped to center collar, cool key light on left face, warm practical bulb glowing on back-left wall, editing monitor visible back-right.',
  targetDurationSeconds: 36,
  targetWordRange: [95, 115],
  beatStructure: [
    {
      timeSegment: '0:00 – 0:04',
      section: 'Visual Hook',
      purpose: 'Split-screen Before/After contrast + bold 3–5 word ALL-CAPS overlay + contrarian diagnosis.',
    },
    {
      timeSegment: '0:04 – 0:06',
      section: 'Retention Hook',
      purpose: 'Punch-in or dynamic zoom on talking head + 1 razor-sharp line raising tension or teasing the secret sauce.',
    },
    {
      timeSegment: '0:06 – 0:15',
      section: 'Step 1',
      purpose: 'Show the root mistake or first foundational fix with dedicated B-roll or screen capture.',
    },
    {
      timeSegment: '0:15 – 0:24',
      section: 'Step 2',
      purpose: 'Demonstrate the core mechanism or exact setting with concrete values.',
    },
    {
      timeSegment: '0:24 – 0:33',
      section: 'Step 3',
      purpose: 'Deliver the "secret sauce" twist that unlocks the finished cinematic result.',
    },
    {
      timeSegment: '0:33 – 0:36',
      section: 'Final CTA',
      purpose: 'Fast cut back to talking head + punchline save command and follow teaser.',
    },
  ],
  signaturePhrases: [
    'Here is the secret sauce:',
    'Stop [common amateur habit].',
    'Save this for your next...',
    'Follow for the next breakdown...',
  ],
};

export const CANDID_STORYTELLING_STYLE_DNA: StyleDNA = {
  id: 'candid-storytelling-style',
  name: 'Candid Storytelling Style',
  sourceLabel: 'Self-Documentary Storytelling Blueprint · Active Distraction & Observer Framing',
  voiceTone:
    'Grounded peer-to-peer self-documentary cadence (120–138 WPM)—calm, candid, and unhurried like a voice memo to a friend. Intentionally preserves natural breaths, pauses, casual openers ("Dude...", "Honestly..."), and human verbal tics ("...right?") with zero guru preaching.',
  pacingFormula:
    '38–45 seconds total (~82–108 spoken words). Alternates unhurried locked-off observer anchors (5–10s holds) with quick rhythmic cutaways on physical beats and breath pauses (plates clinking, doorway transitions, shoes lacing, heavy exhales), closing on a quiet lingering beat with zero CTA begging.',
  hookPattern:
    'Zero "Hey guys" intro—enters mid-action and mid-thought in 0–3s using 4 proven shapes: Counterintuitive Reversal ("If you wanna film yourself, do something that distracts you, right?"), Casual Friend Confession ("Dude, when I first started..."), Instant-Tell Observation ("I can tell almost immediately..."), or a punchy Thesis Fragment.',
  visualSignature:
    'High-contrast, moody organic film aesthetic: lifted matte charcoal shadows, deep dark-interior-to-bright-window/doorway silhouettes, warm-neutral skin tones, desaturated concrete/teal-sage palette, soft highlight bloom, subtle 35mm grain, and selective gritty monochrome (B&W) for raw physical grit. Minimalist logo-free utility wardrobe (plain white/charcoal ribbed tank or heavyweight tee, worn or backwards cap).',
  captionFormula:
    'Lowercase intimate documentary 1-line reflection -> short 2–3 line honest journal note naming the quiet truth -> zero cringy "comment X / subscribe" begging -> minimal ambient tags.',
  defaultFraming:
    'Minimalist location-based observer framing: locked-off 24–35mm static wide or medium-wide parked on the floor, bench, rack, or high room corner with generous negative space and 30° off-axis blocking (never dead-center news-anchor talking head). Pair with foreground-blocked floor frames and an Active Distraction task (loading plates, chalking hands, lacing shoes, wiping sweat) so hands stay busy and natural.',
  targetDurationSeconds: 42,
  targetWordRange: [82, 108],
  beatStructure: [
    {
      timeSegment: '0:00 – 0:04',
      section: 'Mid-Action Cold Open',
      purpose:
        'Locked-off observer wide or dark doorway silhouette entering mid-task (Active Distraction) + conversational reversal or friend confession hook.',
    },
    {
      timeSegment: '0:04 – 0:09',
      section: 'Rhythmic Texture Cut',
      purpose:
        'Quick rhythmic 1–2s cutaway sequence (chalk dust, iron plates, footsteps, window rim light) synced to ambient room sound and a natural breath pause.',
    },
    {
      timeSegment: '0:09 – 0:18',
      section: 'Off-Axis Honest Tension',
      purpose:
        'Return to static 30° off-axis observer frame (held 6–9s uncut) naming the quiet internal resistance everyone feels while keeping hands busy.',
    },
    {
      timeSegment: '0:18 – 0:26',
      section: 'In-Between Grit Insert',
      purpose:
        'Fast rhythmic cutaways of unglamorous in-between moments (catching breath hands-on-knees, adjusting straps, gritty B&W detail) proving the lived reality.',
    },
    {
      timeSegment: '0:26 – 0:36',
      section: 'Grounded Realization',
      purpose:
        'High-contrast silhouette or wide room frame with generous negative space delivering the calm counterintuitive truth in natural voice-memo cadence.',
    },
    {
      timeSegment: '0:36 – 0:42',
      section: 'Quiet Lingering Ending',
      purpose:
        'Zero CTA begging. Land one calm final sentence, exhale or walk out of the locked frame, and cut 0.5s later over soft felt piano + room tone so it echoes.',
    },
  ],
  signaturePhrases: [
    'Dude, honestly...',
    '...do something that distracts you, right?',
    'I can tell almost immediately whether...',
    'Documenting your life—it’s a lifestyle.',
  ],
};

export const BUILT_IN_STYLE_PROFILES: StyleDNA[] = [
  DEFAULT_STYLE_DNA,
  CANDID_STORYTELLING_STYLE_DNA,
];

export const REFERENCE_SCRIPTS: ScriptBlueprint[] = [
  {
    id: 'ref-day-20',
    dayNumber: 20,
    seriesTotal: 30,
    title: 'Kill Digital Sharpness',
    subtitle: '1/4 Black Mist',
    category: 'Optics & Diffusion',
    targetLength: '~36 seconds',
    goal: 'Show how to soften harsh clinical sharpness using a 1/4 Black Mist filter and film halation.',
    studioSetup: {
      framingAndLighting:
        'Chest-up framing in your chair, cool key light on the left, warm bulb glowing on the back-left wall.',
      bRollNeeded:
        'Dual split-screen showing clinical overhead gym LEDs vs bloomed, softened cinematic LEDs. Handheld close-up of screwing the mist filter onto the lens.',
    },
    timeline: [
      {
        id: 'd20-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top Box (Clinical sharp) / Bottom Box (Softened mist)',
        onScreenText: 'KILL DIGITAL SHARPNESS',
        spokenScript:
          'If your videos look like a TV broadcast instead of a movie, your lens is too sharp. Day 20 of 30.',
      },
      {
        id: 'd20-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Talking head framing',
        onScreenText: '—',
        spokenScript: 'Modern sensors and lenses need to be softened.',
      },
      {
        id: 'd20-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'Handheld close-up of screwing 1/4 Black Mist filter onto lens',
        onScreenText: '1/4 BLACK MIST',
        spokenScript:
          'First, use a 1/4 Black Mist filter. Half strength washes out your black point, but 1/4 strength blooms the bright windows smoothly.',
      },
      {
        id: 'd20-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'B-Roll: Backlight/window behind shoulder catching filter bloom',
        onScreenText: 'CATCH THE BACKLIGHT',
        spokenScript:
          'Second, position your light. Mist filters only work if you give them a backlight to catch, like a window behind your shoulder.',
      },
      {
        id: 'd20-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'DaVinci Resolve timeline: Toggling subtle film halation on edge node',
        onScreenText: '35MM HALATION',
        spokenScript:
          'Finally, inside my DaVinci PowerGrade, I add subtle analog film halation to the edges for a true 35mm finish.',
      },
      {
        id: 'd20-b6',
        timeSegment: '0:33 – 0:36',
        section: 'Episodic CTA',
        visualCue: 'Talking head framing with subscribe graphic overlay',
        onScreenText: 'DAY 21 NEXT',
        spokenScript:
          'Kill your digital sharpness. Follow for Day 21 where we fix your cheap LUTs.',
      },
    ],
    caption: `Day 20/30: How to kill harsh digital sharpness (1/4 Black Mist + Film Halation).

Modern sensors and lenses are so clinically sharp that overhead gym LEDs and windows look like a TV broadcast instead of cinema. Here is the exact two-step combo I use to soften the image:
1. In-Camera Diffusion (1/4 Black Mist): Screw a 1/4 strength Black Mist filter onto the front of your lens. 1/2 strength washes out your black point, while 1/4 blooms bright window backlight smoothly without losing contrast.
2. Backlight Positioning (Shoot Into the Glow): Mist filters only work if you give them a light source to catch. Place a bright window or overhead tube behind your subject so the mist wraps around your shoulders.
3. Analog Film Halation (09 Halation -> 15 Post Adj.): Optical diffusion softens the white light, and my 15-node DaVinci Resolve PowerGrade adds subtle 35mm red halation around high-contrast edges for a true film finish.

Save this before your next gym session. Tomorrow (Day 21), we kick off Color Grading Week by showing why basic .cube LUTs break your footage—and how to build a real node pipeline instead.`,
    source: 'reference',
    createdAt: '2026-11-20T09:00:00.000Z',
    updatedAt: '2026-11-20T09:00:00.000Z',
  },
  {
    id: 'ref-day-21',
    dayNumber: 21,
    seriesTotal: 30,
    title: 'The 3-Stage Color Grading Pipeline',
    subtitle: 'Why One LUT Looks Cheap',
    category: 'Color Grading',
    targetLength: '~36 seconds (~95 spoken words)',
    goal: 'Show why slapping a single LUT onto raw S-Log3 footage looks broken, and how structuring your node tree builds real cinema depth.',
    studioSetup: {
      framingAndLighting:
        'Chest-up framing in your chair, lapel mic clipped to center collar, cool key light on left face, warm bulb on back-left wall, DaVinci Resolve open on back-right monitor.',
      bRollNeeded:
        'Split-screen gym clip comparing a single LUT dropped onto S-Log3 vs a 15-node PowerGrade. Screen recording of the 15-node tree.',
    },
    timeline: [
      {
        id: 'd21-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top (Raw S-Log3 ruined by 1 LUT) / Bottom (Clean grade)',
        onScreenText: 'WHY YOUR LUTS LOOK CHEAP',
        spokenScript:
          'Here is why dropping a LUT straight onto your footage ruins your colors—and the 3-stage pipeline that fixes it. Day 21 of 30.',
      },
      {
        id: 'd21-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Dynamic zoom on back-right monitor',
        onScreenText: 'PARALLEL LUTS',
        spokenScript:
          'The real secret sauce is how you blend two LUTs in parallel at the very end.',
      },
      {
        id: 'd21-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'Screen capture: Highlighting left side of node tree (Correction nodes)',
        onScreenText: '1. CLEAN LOG DATA',
        spokenScript:
          'First, never grade on top of broken exposure. On the left side of my node tree, I clean up noise, pull down my exposure, and balance white balance while the image is still in flat Log.',
      },
      {
        id: 'd21-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'Screen capture: Panning across middle section (Styling & isolation)',
        onScreenText: '2. ISOLATE & TRANSFORM',
        spokenScript:
          'Second, I build my cyan shadow look and isolate skin tones before converting out of Log—so the color transform bends the light smoothly.',
      },
      {
        id: 'd21-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'Screen capture: Zooming in on dual LUT stack (LUT1 and LUT2)',
        onScreenText: '3. PARALLEL STACKING',
        spokenScript:
          'Now, the secret sauce: instead of relying on one heavy LUT, I stack two subtle film LUTs in parallel at the end of my chain—blending their contrast curves together at low opacity.',
      },
      {
        id: 'd21-b6',
        timeSegment: '0:33 – 0:36',
        section: 'Episodic CTA',
        visualCue: 'Fast cut back to talking head',
        onScreenText: 'SAVE THIS NODE TREE',
        spokenScript:
          'Save this node order for your next edit, and follow for Day 22 where I show you how to get rich cyan shadows without ruining skin.',
      },
    ],
    caption: `Day 21/30: Why dropping a LUT straight onto your footage looks cheap (My 3-Stage Node Pipeline).

If you shoot in S-Log3 and slap a LUT onto Node 1, every exposure mistake and white balance shift gets baked into crushed blacks and orange skin. Here is the exact 3-stage structure inside my 15-node DaVinci Resolve PowerGrade:
1. Stage 1 — Clean & Balance (01 NR -> 02 Essentials -> 03 Balance): Fix noise, base exposure, and color temperature first in the wide S-Log3 working space before touching any creative colors.
2. Stage 2 — Creative Look & Transform (04 CyanLook -> 07 Skin -> 10 Conversion): Shape your cool shadow tint and protect skin tones upstream of the Color Space Transform so colors roll off naturally into Rec.709.
3. Stage 3 — Parallel LUT Polish (12 LUT1 + 13 LUT2 -> 15 Post Adj.): Running two complementary film LUTs in parallel at reduced key output gives you cinema contrast without overpowering your base grade.

Save this blueprint before your next grade. Tomorrow (Day 22), we dive into CST vs. Conversion LUTs.`,
    source: 'reference',
    createdAt: '2026-11-21T09:00:00.000Z',
    updatedAt: '2026-11-21T09:00:00.000Z',
  },
  {
    id: 'ref-day-22',
    dayNumber: 22,
    seriesTotal: 30,
    title: 'CST vs. Conversion LUTs',
    subtitle: 'Why Rec.709 LUTs Clip Your Footage',
    category: 'Color Grading',
    targetLength: '~36 seconds (~95 spoken words)',
    goal: 'Prove why using a standard S-Log3 to Rec.709 conversion LUT is mathematically destructive, and show how a CST protects dynamic range.',
    studioSetup: {
      framingAndLighting:
        'Chest-up framing in chair, DaVinci Resolve open on monitor.',
      bRollNeeded:
        'Split-screen showing standard LUT clipping bright windows vs smooth highlight roll-off with a CST node. DaVinci Waveform monitor chopping off peaks.',
    },
    timeline: [
      {
        id: 'd22-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top (Blown-out window) / Bottom (Highlight recovery)',
        onScreenText: 'DELETE YOUR REC.709 LUT',
        spokenScript:
          'If your bright windows and gym lights look blown out, your conversion LUT is mathematically destroying your footage. Day 22 of 30.',
      },
      {
        id: 'd22-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Punch-in on talking head',
        onScreenText: 'STOP USING FIXED LUTS',
        spokenScript: 'Stop using fixed LUTs to convert your Sony S-Log3 footage.',
      },
      {
        id: 'd22-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'B-Roll: DaVinci Waveform monitor showing chopped top peaks',
        onScreenText: 'RIGID GRID DESTROYS PEAKS',
        spokenScript:
          'A standard conversion LUT is a rigid grid. When you drop it onto your footage, any bright highlights that peak past that grid are permanently deleted, leaving you with harsh, clipped whites.',
      },
      {
        id: 'd22-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'Screen capture: Adding a Color Space Transform (CST) node',
        onScreenText: 'COLOR SPACE TRANSFORM',
        spokenScript:
          'Instead, use DaVinci’s Color Space Transform node at the end of your pipeline. This mathematically translates your exact Sony sensor data into Rec.709 without throwing away a single pixel.',
      },
      {
        id: 'd22-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'Screen capture: Toggling Tone Mapping inside CST settings',
        onScreenText: 'TONE MAPPING ON',
        spokenScript:
          'The secret sauce is tone mapping. Turn this on inside the CST, and watch how it smoothly compresses those bright highlights back into a safe cinematic range.',
      },
      {
        id: 'd22-b6',
        timeSegment: '0:33 – 0:36',
        section: 'Episodic CTA',
        visualCue: 'Talking head with node graphic overlay',
        onScreenText: 'SWAP LUT FOR CST',
        spokenScript:
          'Swap your LUT for a CST, and hit follow for Day 23 where I’ll show you how to protect your skin tones.',
      },
    ],
    caption: `Day 22/30: Why you need to delete your Rec.709 Conversion LUT.

If you are shooting in S-Log3 but your highlights still look harsh and blown out, it isn't your camera—it's how you are converting your footage in post. A standard conversion LUT is destructive. If your highlight data exceeds what the LUT was programmed to handle, it simply chops the data off. You lose all that dynamic range you paid for.

Here is the fix inside my 15-node MR PowerGrade:
Instead of a LUT, use a Color Space Transform (CST) node.
1. Set Input Color Space to Sony S-Gamut3.Cine.
2. Set Input Gamma to Sony S-Log3.
3. Turn on Tone Mapping.

Because it is math-based rather than a fixed grid, a CST smoothly rolls off your highlights and protects your dynamic range before you even start adding creative colors. Build this into the end of your node tree. Tomorrow (Day 23), we are covering the Skin Tone Protection Node.`,
    source: 'reference',
    createdAt: '2026-11-22T09:00:00.000Z',
    updatedAt: '2026-11-22T09:00:00.000Z',
  },
  {
    id: 'ref-day-23',
    dayNumber: 23,
    seriesTotal: 30,
    title: 'The Skin Tone Protection Node',
    subtitle: 'Cyan Shadows + Clean Skin',
    category: 'Color Grading',
    targetLength: '~36 seconds (~95 spoken words)',
    goal: 'Show why pushing global teal/cyan into a color grade ruins skin tones, and demonstrate how to use an HSL qualifier.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing in chair, studio key lighting.',
      bRollNeeded:
        'Split-screen showing pale green skin vs deep cyan shadows with golden skin. Screen recording of the HSL Qualifier mask isolating the face.',
    },
    timeline: [
      {
        id: 'd23-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Center Text overlay over sickly green footage comparison',
        onScreenText: 'WHY YOUR SKIN LOOKS DEAD',
        spokenScript:
          'If your cinematic color grade makes you look sick and green, you are missing one crucial separation node. Day 23 of 30.',
      },
      {
        id: 'd23-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Talking head framing',
        onScreenText: 'SEPARATE SKIN FROM SHADOWS',
        spokenScript:
          'You cannot push moody cyan into your shadows without protecting your skin first.',
      },
      {
        id: 'd23-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'Screen capture: Color wheel pushing cyan globally across entire image',
        onScreenText: 'GLOBAL COLOR BLEED',
        spokenScript:
          'When you push cool tones into your image to get that dark gym look, it bleeds straight into your midtones, infecting the face and killing your contrast.',
      },
      {
        id: 'd23-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'Screen capture: HSL Qualifier mask pulling a clean key on the face',
        onScreenText: 'NODE 7: HSL KEY',
        spokenScript:
          'To fix this, build a wall. Inside my PowerGrade, I use Node 7 to pull an HSL key, completely masking out the skin tones from the rest of the room.',
      },
      {
        id: 'd23-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'Screen capture: Pushing warm orange back into the isolated face node',
        onScreenText: 'PUSH WARM ORANGE',
        spokenScript:
          'Now, the secret sauce: inside that isolated node, push warm orange back into the face. The background stays dark and cinematic, but your skin pops with natural color.',
      },
      {
        id: 'd23-b6',
        timeSegment: '0:33 – 0:36',
        section: 'Episodic CTA',
        visualCue: 'Fast cut to talking head',
        onScreenText: 'SAVE THIS NODE TRICK',
        spokenScript:
          'Save this node trick for your next edit, and follow for Day 24 where we add real 35mm film halation.',
      },
    ],
    caption: `Day 23/30: How to push Cyan Shadows without ruining your Skin Tones.

If your "teal and orange" grades make people look pale, green, or sick, you are missing a crucial separation step in your node tree. You cannot push global cyan into an image without protecting your midtones first.

Here is how I manage it inside my 15-node MR DaVinci Resolve PowerGrade:
1. The Global Push (04 CyanLook): I build the base cinematic look early in the node tree by pushing cool tones into the shadows and offset.
2. The Isolation (07 Skin): Downstream, I use an HSL Qualifier to select only the skin tones.
3. The Correction: Inside that isolated skin node, I pull the color wheels back toward warm orange/red.

Because the skin is masked, the warm adjustment sits perfectly on top of the cool background, creating that high-end color contrast without looking like a cheap filter. Save this for your next color session. Tomorrow (Day 24), we are tackling Analog Film Halation.`,
    source: 'reference',
    createdAt: '2026-11-23T09:00:00.000Z',
    updatedAt: '2026-11-23T09:00:00.000Z',
  },
  {
    id: 'ref-day-24',
    dayNumber: 24,
    seriesTotal: 30,
    title: 'Analog Film Halation',
    subtitle: 'Why Digital Looks Fake',
    category: 'Color Grading',
    targetLength: '~36 seconds (~95 spoken words)',
    goal: 'Prove that modern mirrorless cameras produce a clinical image, and demonstrate how adding halation gives an organic 35mm feel.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing in chair, studio key lighting.',
      bRollNeeded:
        'Split-screen showing clinical digital lights vs organic film halation. Zooming in 400% on a bright light toggling the Halation node.',
    },
    timeline: [
      {
        id: 'd24-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Center Text overlay over crisp digital shot',
        onScreenText: 'YOUR FOOTAGE IS TOO SHARP',
        spokenScript:
          'Here is why your Sony footage looks like a clinical YouTube video, and how to make it feel like real 35mm film. Day 24 of 30.',
      },
      {
        id: 'd24-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Talking head framing',
        onScreenText: 'REAL CINEMA IS ORGANIC',
        spokenScript: 'Stop obsessing over absolute sharpness. Real cinema is organic, not perfect.',
      },
      {
        id: 'd24-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'B-Roll: 400% zoom on a bright sterile digital light edge',
        onScreenText: 'CLINICAL DIGITAL EDGE',
        spokenScript:
          'Modern mirrorless cameras are too clean. When a bright gym light hits a digital sensor, it creates a harsh, sterile edge that gives away you shot this digitally.',
      },
      {
        id: 'd24-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'B-Roll: Macro shot/graphic of analog film strip light refraction',
        onScreenText: 'ANALOG FILM HALATION',
        spokenScript:
          'On actual physical film, bright light bounces off the back of the film strip and scatters, creating a soft, red glow around the highlights. This is called halation.',
      },
      {
        id: 'd24-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'Screen capture: Toggling Halation node in DaVinci PowerGrade',
        onScreenText: 'REDUCING DIGITAL EDGE',
        spokenScript:
          'To fix the digital look, I use a dedicated Halation node at the very end of my PowerGrade. It targets just the brightest highlights and bleeds a tiny amount of warm red blur into the edges.',
      },
      {
        id: 'd24-b6',
        timeSegment: '0:33 – 0:36',
        section: 'Episodic CTA',
        visualCue: 'Fast cut back to talking head',
        onScreenText: 'FOLLOW FOR DAY 25',
        spokenScript:
          'It takes away that digital edge. Follow for Day 25 where I’ll show you why you need to overexpose your dark scenes.',
      },
    ],
    caption: `Day 24/30: How to fix the "Digital Look" with Analog Film Halation.

If your footage feels a bit too much like a vlog and not enough like a movie, it is probably too sharp and too clean. Modern cameras like the Sony ZV-E1 are incredible, but digital sensors handle bright lights in a very sterile, clinical way.

In actual 35mm cinema, very bright lights penetrate the physical film layers and reflect off the anti-halation backing. This creates a subtle, organic red/orange glow that bleeds around the edges of the highlights.

Here is how we emulate that inside the MR PowerGrade in DaVinci Resolve:
1. Placement: Add your Halation node at the very end of your node tree.
2. Threshold: Adjust the isolation/threshold so it ONLY affects your brightest peak highlights.
3. Subtlety: Keep the red/orange spread very tight.

Adding this single node strips away the harsh digital edge of mirrorless cameras. Save this for your next grade. Tomorrow (Day 25), we are tackling why you actually need to OVEREXPOSE your dark scenes.`,
    source: 'reference',
    createdAt: '2026-11-24T09:00:00.000Z',
    updatedAt: '2026-11-24T09:00:00.000Z',
  },
  {
    id: 'ref-day-25',
    dayNumber: 25,
    seriesTotal: 30,
    title: 'Exposing S-Log3',
    subtitle: 'Why Your Camera Meter is Lying',
    category: 'Camera & Exposure',
    targetLength: '~38 seconds (~105 spoken words)',
    goal: 'Explain why exposing S-Log3 at 0.0 creates muddy shadows, and how overexposing gives clean cinema blacks.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing in chair, studio lighting.',
      bRollNeeded:
        'Split-screen showing 0.0 exposed grainy shadows vs +1.7 exposure pulled down with clean blacks. Sony camera meter dialing to +1.7. Offset wheel in Resolve.',
    },
    timeline: [
      {
        id: 'd25-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Center Text over noisy shadow footage',
        onScreenText: 'YOUR CAMERA METER IS LYING',
        spokenScript:
          'If your dark gym footage has grainy, muddy shadows, your camera meter is lying to you. Day 25 of 30.',
      },
      {
        id: 'd25-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Direct eye-contact camera framing',
        onScreenText: 'STOP EXPOSING AT 0.0',
        spokenScript: 'Stop exposing S-Log3 at zero.',
      },
      {
        id: 'd25-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'B-Roll: Close-up zoom on digital shadow noise at 0.0 exposure',
        onScreenText: 'MUDDY SHADOW NOISE',
        spokenScript:
          'When you shoot dark scenes and balance your Sony exposure meter perfectly to 0.0, you are starving the sensor. All that missing shadow data turns into ugly digital noise.',
      },
      {
        id: 'd25-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'B-Roll: Sony camera screen showing exposure meter dialing up to +1.7',
        onScreenText: 'OVEREXPOSE (+1.3 TO +1.7)',
        spokenScript:
          'To fix this, you have to overexpose. I push my meter up to plus 1.3 or plus 1.7. It feels completely wrong, and your screen will look washed out while filming.',
      },
      {
        id: 'd25-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'Screen capture: Pulling exposure down using Offset wheel in DaVinci',
        onScreenText: 'CRUSH NOISE TO RICH BLACK',
        spokenScript:
          'But here is the secret sauce: inside DaVinci Resolve, when I use my PowerGrade to pull that bright exposure back down, it crushes all that digital noise into pure, rich black.',
      },
      {
        id: 'd25-b6',
        timeSegment: '0:33 – 0:38',
        section: 'Episodic CTA',
        visualCue: 'Fast cut to talking head',
        onScreenText: 'OVEREXPOSE LOG FOOTAGE',
        spokenScript:
          'Overexpose your Log footage. Follow for Day 26 where we start Batch 6, and I show you how to shoot a cinematic scene completely solo.',
      },
    ],
    caption: `Day 25/30: Why you MUST overexpose Sony S-Log3.

If you are shooting moody, dark gym content but your shadows look like a grainy, muddy mess, you are likely trusting your camera's exposure meter too much. S-Log3 requires a massive amount of light to feed the sensor's shadow data. If you expose at 0.0 in a dark room, you are starving the sensor.

The Fix: ETTR (Expose To The Right)
1. Open your aperture and adjust your lighting until your Sony meter reads between +1.3 and +1.7.
2. The image on your camera monitor will look overly bright and washed out. Ignore it. You are collecting data, not the final look.
3. In post, use the Offset wheel in your primary correction node (02 Essentials in the MR PowerGrade) to pull the overall exposure down to your desired darkness.

Because you captured so much light, pulling the exposure down pushes the noise floor down with it, crushing the grain into pure, rich, noiseless black shadows. Save this for your next shoot. Tomorrow (Day 26), we kick off Batch 6: The Solo System.`,
    source: 'reference',
    createdAt: '2026-11-25T09:00:00.000Z',
    updatedAt: '2026-11-25T09:00:00.000Z',
  },
  {
    id: 'ref-day-26',
    dayNumber: 26,
    seriesTotal: 30,
    title: 'The 3-Shot Scene Rule',
    subtitle: 'Stop Vlogging, Start Directing',
    category: 'Solo System',
    targetLength: '~36 seconds (~115 spoken words)',
    goal: 'Teach how to transform a mundane daily action into a cinematic scene using Wide, Medium, and Tight angles.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing in chair, studio lighting.',
      bRollNeeded:
        'Split-screen showing a static vlog vs a 3-angle sequence. Full screen sequences of Wide, Medium, and Tight shots.',
    },
    timeline: [
      {
        id: 'd26-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top (Boring static clip) / Bottom (Dynamic 3-shot scene)',
        onScreenText: 'WHY YOUR VLOGS LOOK BORING',
        spokenScript:
          'If your routine videos look flat and boring, you are missing the 3-shot rule. Day 26 of 30.',
      },
      {
        id: 'd26-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Dynamic zoom on talking head',
        onScreenText: 'DITCH THE TRIPOD CORNER',
        spokenScript: 'Stop leaving your camera on a tripod in the corner.',
      },
      {
        id: 'd26-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'B-Roll: Wide shot establishing full room and body action',
        onScreenText: 'SHOT 1: THE WIDE',
        spokenScript:
          'Instead of one long clip of making breakfast, shoot the action three times. First, the Wide. Put the camera far back to establish the room and show your full body.',
      },
      {
        id: 'd26-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'B-Roll: Medium shot moved in to chest level repeating action',
        onScreenText: 'SHOT 2: THE MEDIUM',
        spokenScript:
          'Second, the Medium. Move the camera in to chest level. Repeat the exact same action. This connects the viewer to what you are doing.',
      },
      {
        id: 'd26-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'B-Roll: Tight detail macro shot of hands/object',
        onScreenText: 'SHOT 3: THE TIGHT',
        spokenScript:
          'Third, the Tight. Punch all the way in on extreme detail. When you stitch these together, you aren’t vlogging anymore. You are directing a scene.',
      },
      {
        id: 'd26-b6',
        timeSegment: '0:33 – 0:36',
        section: 'Episodic CTA',
        visualCue: 'Fast cut back to talking head',
        onScreenText: 'TRY THIS TOMORROW',
        spokenScript:
          'Try this tomorrow morning, and follow for Day 27 where I teach you invisible action cuts.',
      },
    ],
    caption: `Day 26/30: The 3-Shot Scene Rule (Stop vlogging, start directing).

If your videos feel like a boring security camera feed, it’s because you are relying on a single angle to tell the whole story. To make a normal routine feel like a movie, you have to break it down into a scene. As a solo creator, that means performing the exact same action three separate times:
1. The Wide (Geography): Establish the environment. Show the whole room and your entire body moving through it.
2. The Medium (Action): Move the camera in (chest-up). Repeat the action. This connects the viewer to who is doing the action.
3. The Tight (Detail): Punch in close. Capture the macro detail—the steam, the egg cracking, the coffee dripping.

Stitch them together (Wide -> Medium -> Tight) and you instantly upgrade your footage from a basic vlog to a directed cinematic sequence. Save this for your next morning routine. Tomorrow (Day 27), we are covering Invisible Action Cuts.`,
    source: 'reference',
    createdAt: '2026-11-26T09:00:00.000Z',
    updatedAt: '2026-11-26T09:00:00.000Z',
  },
  {
    id: 'ref-day-27',
    dayNumber: 27,
    seriesTotal: 30,
    title: 'Invisible Action Cuts',
    subtitle: 'How to Hide Your Edits',
    category: 'Editing & Pacing',
    targetLength: '~36 seconds (~105 spoken words)',
    goal: 'Show how to hide cuts inside the motion blur of an action.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing in chair, studio lighting.',
      bRollNeeded:
        'Split-screen showing a jump cut vs a smooth action cut. DaVinci timeline cutting on a blurry frame.',
    },
    timeline: [
      {
        id: 'd27-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top (Jarring jump cut) / Bottom (Invisible action cut)',
        onScreenText: 'DELETE YOUR TRANSITIONS',
        spokenScript:
          'If your videos feel choppy and amateur, stop downloading transitions and learn how to cut on action. Day 27 of 30.',
      },
      {
        id: 'd27-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Direct eye-contact framing',
        onScreenText: 'INVISIBLE EDITS',
        spokenScript: 'The best edits are the ones the viewer never even notices.',
      },
      {
        id: 'd27-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'B-Roll: Example of a bad edit pausing after movement completes',
        onScreenText: 'BAD: CUTTING ON PAUSE',
        spokenScript:
          'When stitching together those three angles we shot yesterday, amateurs let the movement finish, pause, and then cut. This creates a jarring jump.',
      },
      {
        id: 'd27-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'Screen capture: Slicing timeline clip precisely inside motion blur frame',
        onScreenText: 'CUT INSIDE MOTION BLUR',
        spokenScript:
          'Instead, you have to hide the cut inside the motion blur. I slice the clip exactly halfway through my arm extension.',
      },
      {
        id: 'd27-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'B-Roll: Seamless match cut moving from Wide to Medium mid-motion',
        onScreenText: 'MATCH CUT MID-MOTION',
        spokenScript:
          'Then, I start the medium shot at that exact same halfway point. Because the viewer’s eye is tracking the fast movement, their brain completely ignores the camera cut.',
      },
      {
        id: 'd27-b6',
        timeSegment: '0:33 – 0:36',
        section: 'Episodic CTA',
        visualCue: 'Fast cut to talking head',
        onScreenText: 'CUT ON MOVEMENT',
        spokenScript:
          'Cut on the movement. Follow for Day 28, where we cover exact export settings for social media.',
      },
    ],
    caption: `Day 27/30: Invisible Action Cuts (Stop using cheap transitions).

If you are relying on zooms, whips, and digital transitions to move between clips, you are screaming to the viewer: "Hey, look at me, I'm editing a video!" Cinematic editing should be invisible.

The Rule: Cut on the Peak of the Action.
1. Find the Blur: Scrub through Clip A (the Wide shot) until the exact moment of fastest movement (e.g., swinging a dumbbell, turning your head). The frame should actually be slightly blurry with motion.
2. Make the Slice: Cut the clip right there, right in the middle of the action. Do not let the movement finish.
3. Match Clip B: Go to your Medium or Tight shot, find that exact same frame mid-movement, and stitch it to Clip A.

Because the human eye is forced to track the fast-moving subject across the screen, the brain completely misses the background changing. The cut becomes invisible. Save this trick for your timeline. Tomorrow (Day 28), we are covering exact export settings for social media.`,
    source: 'reference',
    createdAt: '2026-11-27T09:00:00.000Z',
    updatedAt: '2026-11-27T09:00:00.000Z',
  },
  {
    id: 'ref-day-28',
    dayNumber: 28,
    seriesTotal: 30,
    title: 'Export Settings',
    subtitle: 'Why Instagram Ruins Your Quality',
    category: 'Editing & Pacing',
    targetLength: '~37 seconds (~110 spoken words)',
    goal: 'Detail exact 1080p H.264 settings that survive social media algorithms.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing in chair, studio lighting.',
      bRollNeeded:
        'Split-screen showing pixelated upload vs razor-sharp upload. DaVinci Deliver page settings.',
    },
    timeline: [
      {
        id: 'd28-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top (Pixelated Instagram Reel) / Bottom (Crisp render)',
        onScreenText: 'STOP EXPORTING IN 4K',
        spokenScript:
          'If your cinematic videos look crisp on your computer but turn into a pixelated mess on Instagram, your export settings are wrong. Day 28 of 30.',
      },
      {
        id: 'd28-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Punch-in on talking head',
        onScreenText: 'DITCH 4K UPLOADS',
        spokenScript: 'Stop exporting your reels in massive 4K files.',
      },
      {
        id: 'd28-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'Screen capture: DaVinci Deliver page selecting MP4, H.264, 1080x1920',
        onScreenText: 'MP4 / H.264 / 1080P',
        spokenScript:
          'When you upload huge files, the algorithm panics and crushes your footage. Instead, I export in MP4, H.264, locked to 1920 by 1080.',
      },
      {
        id: 'd28-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'Screen capture: Setting Peak Constrained VBR, Target 15k, Peak 20k, Full Data Levels',
        onScreenText: 'TARGET: 15,000 / PEAK: 20,000',
        spokenScript:
          'Next, change your Rate Control to Peak Constrained VBR. Set target to 15,000 and peak to 20,000. Switch Data Levels to Full to protect deep blacks.',
      },
      {
        id: 'd28-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'Screen capture: Checking "Force sizing" and "Force debayer to highest quality"',
        onScreenText: 'FORCE HIGHEST QUALITY',
        spokenScript:
          'Finally, the secret sauce at the very bottom: check "Force sizing" and "Force debayer to highest quality." This forces DaVinci to squeeze every ounce of sharpness out of that file.',
      },
      {
        id: 'd28-b6',
        timeSegment: '0:33 – 0:37',
        section: 'Episodic CTA',
        visualCue: 'Screen capture freeze-frame of complete settings page',
        onScreenText: 'SCREENSHOT THIS',
        spokenScript:
          'Screenshot this exact export page. Tomorrow, Day 29, the 10-Minute Solo Gym Filming Routine.',
      },
    ],
    caption: `Day 28/30: My exact DaVinci Resolve Export Settings for Social Media.

Stop exporting your reels in 4K. It sounds counterintuitive, but social media platforms have aggressive compression algorithms. If you hand them a massive 4K file, their servers will panic and compress your video into a blurry, muddy mess.

Here is my exact DaVinci Resolve blueprint to bypass the compression:
1. The Basics: Format: MP4, Codec: H.264, Resolution: 1920 x 1080 (HD).
2. Rate Control (The Sweet Spot): Peak Constrained VBR, Target Bit Rate: 15,000 Kb/s, Peak Bit Rate: 20,000 Kb/s.
3. Advanced Settings (Don't skip this): Data Levels: FULL. Check: "Force sizing to highest quality" and "Force debayer to highest quality".

Screenshot this and build a custom preset in your Deliver page. Tomorrow (Day 29) we are getting into workflow: The 10-Minute Solo Gym Filming Routine.`,
    source: 'reference',
    createdAt: '2026-11-28T09:00:00.000Z',
    updatedAt: '2026-11-28T09:00:00.000Z',
  },
  {
    id: 'ref-day-29',
    dayNumber: 29,
    seriesTotal: 30,
    title: 'The 10-Minute Solo Gym Filming Routine',
    subtitle: 'Stop Ruining Your Workouts',
    category: 'Solo System',
    targetLength: '~38 seconds (~110 spoken words)',
    goal: 'Show the workflow for capturing 5 cinematic angles without ruining the workout.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing in chair, studio lighting.',
      bRollNeeded:
        'Split-screen showing a massive gym setup vs a small invisible tripod setup. Sequence of Wide, Medium, Tight, and B-roll.',
    },
    timeline: [
      {
        id: 'd29-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top (Obtrusive big rig) / Bottom (Fast solo setup)',
        onScreenText: 'STOP HOGGING MACHINES',
        spokenScript:
          'If it takes you two hours to film a gym video and your actual workout suffers, your workflow is broken. Day 29 of 30.',
      },
      {
        id: 'd29-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Direct camera framing',
        onScreenText: 'NOT A HOLLYWOOD SET',
        spokenScript: 'Stop treating the gym like a Hollywood set.',
      },
      {
        id: 'd29-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'B-Roll: Setting low tripod far back during a warmup set',
        onScreenText: 'WARMUP SET = WIDE SHOT',
        spokenScript:
          'First, I knock out my wide establishing shot during my warmup sets. Set the tripod low and far back, hit record, and get it out of the way early.',
      },
      {
        id: 'd29-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'B-Roll: Medium angle on set 1, Tight angle on set 2',
        onScreenText: 'WORKING SETS = MEDIUM/TIGHT',
        spokenScript:
          'Second, the working sets. I move the camera into a Medium angle for my first heavy set, and push it in for a Tight angle on set two.',
      },
      {
        id: 'd29-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'B-Roll: Quick handheld shots of racking plates and chalking hands',
        onScreenText: 'REST PERIOD B-ROLL',
        spokenScript:
          'Third, the secret sauce. I use my two-minute rest periods to grab handheld b-roll. Racking weights or chalking up. Cinematic cutaways without wasting a second of your workout.',
      },
      {
        id: 'd29-b6',
        timeSegment: '0:33 – 0:38',
        section: 'Episodic CTA',
        visualCue: 'Fast cut back to talking head',
        onScreenText: 'TRAIN FIRST, FILM SECOND',
        spokenScript:
          'Train first, film second. Follow for our final episode, Day 30, where I break down this entire cinematic pipeline from scratch.',
      },
    ],
    caption: `Day 29/30: The 10-Minute Solo Gym Filming Routine (Stop ruining your workouts).

If you are spending 3 hours in the gym just to get a 30-second Reel, you are doing it wrong. The best cinematic fitness content looks authentic because the creator is actually training hard, not pausing every 5 seconds to check focus.

Here is my exact machine workflow to get 5 angles in under 10 minutes:
1. The Warmup (Wide Shot): Establish the room while the weight is light. Set the tripod far back.
2. Set 1 (Medium Angle): Move the camera in to chest level. Do your first heavy working set.
3. Set 2 (Tight Angle): Push the camera close. Focus on the muscle contraction or the weight plates. Do your second heavy set.
4. The Rest Periods (B-Roll): Never sit on your phone between sets. Take the camera off the tripod and shoot your macro details—adjusting the pin, taking a breath, gripping the bar.

By the time you finish your 3rd or 4th working set, you have a fully directed, multi-angle cinematic scene, and you still got a massive pump. Train first, film second. Tomorrow is the finale. Day 30: The Full 30-Day Pipeline Breakdown.`,
    source: 'reference',
    createdAt: '2026-11-29T09:00:00.000Z',
    updatedAt: '2026-11-29T09:00:00.000Z',
  },
  {
    id: 'ref-day-30',
    dayNumber: 30,
    seriesTotal: 30,
    title: 'The Full Pipeline Breakdown',
    subtitle: 'The MR Solo System',
    category: 'Solo System',
    targetLength: '~39 seconds (~115 spoken words)',
    goal: 'Summarize the 30-day journey into a rapid-fire blueprint.',
    studioSetup: {
      framingAndLighting: 'Chest-up framing in chair, studio lighting.',
      bRollNeeded:
        'Split-screen showing flat vlog vs rapid montage of cinematic sequences.',
    },
    timeline: [
      {
        id: 'd30-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top (Flat low-budget vlog) / Bottom (High-end cinema montage)',
        onScreenText: 'GEAR IS NOT THE PROBLEM',
        spokenScript:
          'If you bought an expensive camera but your videos still look like a cheap vlog, your gear is not the problem. Your system is. Day 30 of 30.',
      },
      {
        id: 'd30-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Direct camera framing',
        onScreenText: 'THE CINEMATIC PIPELINE',
        spokenScript: 'Here is the exact cinematic pipeline we’ve built.',
      },
      {
        id: 'd30-b3',
        timeSegment: '0:06 – 0:15',
        section: 'Step 1',
        visualCue: 'Rapid B-Roll Montage: Lens dial at f/4.0, S-Log3 meter at +1.7',
        onScreenText: '1. PRODUCTION SYSTEM',
        spokenScript:
          'First, the shoot. We ditch the f/2.8 bokeh trap, set our aperture to f/4.0, shoot in S-Log3, and overexpose to plus 1.7 to crush noise.',
      },
      {
        id: 'd30-b4',
        timeSegment: '0:15 – 0:24',
        section: 'Step 2',
        visualCue: 'Rapid B-Roll Montage: 15-node tree, skin keying, halation node',
        onScreenText: '2. POST-PROCESSING',
        spokenScript:
          'Second, the grade. Inside DaVinci Resolve, we use a 15-node PowerGrade to isolate skin tones, push cyan into shadows, and add analog halation.',
      },
      {
        id: 'd30-b5',
        timeSegment: '0:24 – 0:33',
        section: 'Step 3',
        visualCue: 'Rapid B-Roll Montage: 3-shot cuts, motion blur slice, 1080p export window',
        onScreenText: '3. EDIT & EXPORT',
        spokenScript:
          'Finally, the edit. We build scenes using the wide, medium, tight rule, cut on motion blur, and export in 1080p.',
      },
      {
        id: 'd30-b6',
        timeSegment: '0:33 – 0:39',
        section: 'Series CTA',
        visualCue: 'Final talking head with profile link animation pop-up',
        onScreenText: 'THE MR SOLO SYSTEM',
        spokenScript:
          'This is the MR Solo System. If you missed any days, go binge the series, and hit the link in my bio to get my exact gear list and PowerGrade. Let’s get to work.',
      },
    ],
    caption: `Day 30/30: The Complete Solo Cinematic Pipeline.

We made it. For the last 30 days, we have stripped away the generic YouTube advice and built a high-end, cinematic production system designed specifically for solo creators.
If you want your videos to look like a movie instead of a vlog, you have to stop relying on expensive gear and start relying on a strict pipeline. Here is the ultimate MR Solo System recap:
1. The Shoot (Days 1-10): Stop shooting wide open. Stop trusting your camera meter. Shoot at f/3.5–f/4.0 for edge-to-edge sharpness, lock your shutter angle to 180 degrees, and overexpose S-Log3 to +1.3 or +1.7 to feed the sensor and eliminate shadow grain.
2. The Grade (Days 11-25): Delete your conversion LUTs. Use a mathematical Color Space Transform (CST) to protect your highlights. Separate your skin tones using an HSL qualifier, push your deep cinematic cyan into the background, and add analog film halation to kill the clinical digital look.
3. The Edit & Export (Days 26-29): Stop vlogging. Build scenes using the 3-Shot Rule (Wide, Medium, Tight). Hide your cuts inside the motion blur of physical actions. Export in MP4 / H.264 at 1080p using Peak Constrained VBR (15k-20k Kb/s) to bypass Instagram's destructive compression.

If you missed any of this, go back to Day 1 and binge the series. Want to instantly apply this exact system to your own footage? Hit the link in my bio to grab the Free Gear List (Vault) and get my exact 15-Node Cinematic PowerGrade to lock in these colors today. Let's get to work.`,
    source: 'reference',
    createdAt: '2026-11-30T09:00:00.000Z',
    updatedAt: '2026-11-30T09:00:00.000Z',
  },
];
