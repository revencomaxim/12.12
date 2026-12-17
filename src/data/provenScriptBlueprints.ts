import type {
  BlueprintPromptBeat,
  BlueprintPromptStructure,
  BriefDurationSec,
  DeliveryToneKey,
  EndingStyleKey,
  StoryAngleKey,
} from '../types/scriptBrief.ts';

export type { BlueprintPromptBeat, BlueprintPromptStructure };

export type BlueprintGoalCategory =
  | 'Viral Reach'
  | 'Authority / Proof'
  | 'Story / Trust'
  | 'Debate';

export type BlueprintFormatCategory =
  | 'Voiceover + B-Roll'
  | 'Talking Head'
  | 'POV / Raw';

export type BlueprintIdealFormat =
  | 'Voiceover + B-Roll'
  | 'Talking Head + B-Roll'
  | 'POV / Walk & Talk'
  | 'Raw 1-Take to Camera';

export type BlueprintBeatRoleColor = 'amber' | 'sky' | 'emerald' | 'rose' | 'violet';

export interface ProvenBlueprintBeat {
  index: number;
  label: string;
  timeRange: string;
  durationPct: number;
  roleColor: BlueprintBeatRoleColor;
  spokenExample: string;
  visualShot: string;
  sfxCutCue: string;
  retentionPsychology: string;
  adaptQuestion: string;
  adaptPlaceholder: string;
}

export interface ProvenScriptBlueprint {
  id: string;
  order: number;
  name: string;
  shortSubtitle: string;
  goalCategory: BlueprintGoalCategory;
  idealFormat: BlueprintIdealFormat;
  formatCategory: BlueprintFormatCategory;
  idealLengthLabel: string;
  durationSec: BriefDurationSec;
  videoGoal: string;
  storyAngleKey: StoryAngleKey;
  endingStyle: EndingStyleKey;
  deliveryTone: DeliveryToneKey;
  retentionHookMechanic: string;
  whyItWorks: string;
  bestForTags: string[];
  matchFormats: string[];
  beats: ProvenBlueprintBeat[];
}

export const BLUEPRINT_GOAL_FILTERS: readonly ('All' | BlueprintGoalCategory)[] = [
  'All',
  'Viral Reach',
  'Authority / Proof',
  'Story / Trust',
  'Debate',
] as const;

export const BLUEPRINT_FORMAT_FILTERS: readonly ('All Formats' | BlueprintFormatCategory)[] = [
  'All Formats',
  'Voiceover + B-Roll',
  'Talking Head',
  'POV / Raw',
] as const;

export const PROVEN_SCRIPT_BLUEPRINTS: readonly ProvenScriptBlueprint[] = [
  {
    id: 'cold-open-tension-arc',
    order: 1,
    name: 'Cold-Open Tension Arc',
    shortSubtitle: 'Drop straight into a high-stakes failure moment, rewind the context, then deliver the earn-outshift.',
    goalCategory: 'Story / Trust',
    idealFormat: 'Voiceover + B-Roll',
    formatCategory: 'Voiceover + B-Roll',
    idealLengthLabel: '45s–60s',
    durationSec: 45,
    videoGoal: 'Build deep trust & saves through narrative tension',
    storyAngleKey: 'turning_point',
    endingStyle: 'loop_to_hook',
    deliveryTone: 'cinematic_calm',
    retentionHookMechanic: 'In-Media-Res Crisis Cold Open',
    whyItWorks:
      'Starting mid-consequence forces the brain to demand context before deciding to swipe away; delaying the resolution until beat four keeps mid-roll hold rate above 65%.',
    bestForTags: ['Founder Diaries', 'Case Studies', 'Behind-the-Scenes Builds'],
    matchFormats: ['voiceover_broll', 'storytelling', 'cinematic_broll', 'faceless_broll'],
    beats: [
      {
        index: 1,
        label: 'Crisis Cold Open',
        timeRange: '0–4s',
        durationPct: 12,
        roleColor: 'amber',
        spokenExample:
          'Twelve minutes before the launch went live, every single checkout link started returning a blank white screen.',
        visualShot:
          'Tight handheld macro of a laptop screen with an error console reflected in dark glasses, shallow depth of field.',
        sfxCutCue: 'Sub-bass riser cutoff at 0.8s into sharp mechanical keyboard click + room tone drop.',
        retentionPsychology:
          'Drops viewers straight into an active countdown without an intro hello, opening an immediate curiosity gap.',
        adaptQuestion: 'What exact high-stakes moment or near-disaster kicks off your story?',
        adaptPlaceholder: 'e.g., Right before sending the client deck, I noticed our core number was upside down...',
      },
      {
        index: 2,
        label: 'Rewind & Cost',
        timeRange: '4–14s',
        durationPct: 22,
        roleColor: 'sky',
        spokenExample:
          'Three weeks of late-night edits and four thousand dollars in production cost were riding on one traffic spike.',
        visualShot:
          'Quick 0.7s B-roll montage: sticky notes on monitor, half-empty coffee mug at 2 AM, clock ticking past midnight.',
        sfxCutCue: 'Tape rewind whoosh into low rhythmic pulse beat (95 BPM) tucked -18dB under voice.',
        retentionPsychology:
          'Raises emotional and practical stakes quickly so the viewer cares whether the protagonist recovers.',
        adaptQuestion: 'What was genuinely on the line if that moment went wrong?',
        adaptPlaceholder: 'e.g., Six weeks of shooting or a $5,000 retainer we could not afford to lose...',
      },
      {
        index: 3,
        label: 'False Fix / Escalation',
        timeRange: '14–27s',
        durationPct: 28,
        roleColor: 'rose',
        spokenExample:
          'My first instinct was to roll back the whole page, except that wiped the tracking pixels we needed to measure ad spend.',
        visualShot:
          'Screen-capture flash zoomed 140% on settings panel, followed by over-the-shoulder rub of the forehead in moody amber light.',
        sfxCutCue: 'Muted error thud + hard J-cut breath before next sentence.',
        retentionPsychology:
          'Prevents predictable linear storytelling; eliminating the obvious fix keeps analytical viewers locked in.',
        adaptQuestion: 'What obvious first fix did you try—and why did it backfire or fall short?',
        adaptPlaceholder: 'e.g., I re-exported at half bitrate, which only crushed the shadows worse...',
      },
      {
        index: 4,
        label: 'The Turn & Proof',
        timeRange: '27–39s',
        durationPct: 26,
        roleColor: 'emerald',
        spokenExample:
          'So I bypassed the theme wrapper entirely, routed checkout straight to a clean one-click fallback, and pushed live with ninety seconds left—bringing in thirty-eight orders that night.',
        visualShot:
          'Crisp wide tripod shot turning lights on, clean screen showing real notification strip or finished deliverable.',
        sfxCutCue: 'Warm swell resolving into clean acoustic snap as receipt proof appears on beat.',
        retentionPsychology:
          'Delivers concrete payoff with specific numbers and sensory closure, triggering saves for the tactical lesson.',
        adaptQuestion: 'What unconventional move solved it, and what specific outcome proved it worked?',
        adaptPlaceholder: 'e.g., Stripped the intro down to one visual proof shot and average watch time jumped 18s...',
      },
      {
        index: 5,
        label: 'Philosophical Loop',
        timeRange: '39–45s',
        durationPct: 12,
        roleColor: 'violet',
        spokenExample:
          'Your backup plan is never what you build after things go quiet—it is what saves you twelve minutes before go-live.',
        visualShot:
          'Calm medium close-up closing the laptop lid smoothly, matching lighting tone of frame one for seamless loop.',
        sfxCutCue: 'Music trails cleanly to last syllable with soft cloth rustle; loop points cleanly back to word one.',
        retentionPsychology:
          'Connects final cadence directly back to the cold open phrase so replays happen before users realize the loop ended.',
        adaptQuestion: 'What one-sentence takeaway ties back directly to your opening crisis?',
        adaptPlaceholder: 'e.g., Complexity breaks under pressure—clarity holds twelve minutes before launch...',
      },
    ],
  },
  {
    id: 'contrarian-myth-buster',
    order: 2,
    name: 'Contrarian Myth-Buster',
    shortSubtitle: 'Challenge a sacred industry rule in frame one, expose why it fails real creators, then install the upgrade.',
    goalCategory: 'Debate',
    idealFormat: 'Talking Head + B-Roll',
    formatCategory: 'Talking Head',
    idealLengthLabel: '35s–60s',
    durationSec: 45,
    videoGoal: 'Spark high-intent comments, shares & contrarian authority',
    storyAngleKey: 'debatable_take',
    endingStyle: 'comment_debate',
    deliveryTone: 'sharp_contrarian',
    retentionHookMechanic: 'Sacred Cow Refutation',
    whyItWorks:
      'Naming a popular habit people follow blindly triggers instant cognitive friction—believers watch to argue while skeptics watch to feel validated.',
    bestForTags: ['Opinion / Hot Takes', 'Coaching', 'Breaking Industry Habits'],
    matchFormats: ['talking_head_broll', 'talking_head', 'educational_breakdown', 'commentary'],
    beats: [
      {
        index: 1,
        label: 'Sacred Cow Punch',
        timeRange: '0–4s',
        durationPct: 11,
        roleColor: 'amber',
        spokenExample:
          'Posting every single day is the fastest way to train your audience to ignore everything you make.',
        visualShot:
          'Direct eye-level talking head at 35mm, slight punch-in from 100% to 112% scale on the word "ignore", clean key light.',
        sfxCutCue: 'Dry record-stop snap + bold 2-word caption stamp ("POST DAILY?").',
        retentionPsychology:
          'Attacks widely repeated advice cleanly without yelling, prompting both supporters and critics to stay past 3 seconds.',
        adaptQuestion: 'What popular piece of advice in your niche do you strongly disagree with?',
        adaptPlaceholder: 'e.g., Buying $4,000 glass won’t fix flat framing if your story has no contrast...',
      },
      {
        index: 2,
        label: 'Why People Repeat It',
        timeRange: '4–12s',
        durationPct: 18,
        roleColor: 'sky',
        spokenExample:
          'Big accounts tell beginners to flood the feed because they already have built-in trust and a six-person editing team.',
        visualShot:
          'Side-angle B-roll of scrolling an over-crowded feed contrasted with a multi-monitor edit bay.',
        sfxCutCue: 'Crisp whoosh transition into subtle ticking percussion.',
        retentionPsychology:
          'Acknowledging why the myth sounds logical removes viewer defensiveness before delivering the takedown.',
        adaptQuestion: 'Why do smart creators keep repeating this outdated rule?',
        adaptPlaceholder: 'e.g., It sounds disciplined and sells courses to beginners who mistake volume for taste...',
      },
      {
        index: 3,
        label: 'Data / Logic Takedown',
        timeRange: '12–24s',
        durationPct: 27,
        roleColor: 'rose',
        spokenExample:
          'When you rush seven mid videos a week, retention drops in beat one, the system throttles distribution, and even your real supporters stop tapping.',
        visualShot:
          'Cut to simple high-contrast whiteboard sketch or screen metric curve dipping downward over three red markers.',
        sfxCutCue: '3 quick digital blip ticks synced to each consequence clause.',
        retentionPsychology:
          'Replaces vague opinion with cause-and-effect mechanics so the argument feels earned rather than clickbait.',
        adaptQuestion: 'What observable breakdown happens when someone actually follows the myth?',
        adaptPlaceholder: 'e.g., Retention dips at 0:04 because beat two never fulfills beat one’s promise...',
      },
      {
        index: 4,
        label: 'The Replacement Rule',
        timeRange: '24–38s',
        durationPct: 30,
        roleColor: 'emerald',
        spokenExample:
          'Switch to two engineered videos a week where every opening three seconds answers one sharp tension, and spend the spare hours sharpening the visual cut.',
        visualShot:
          'Return to warm, steady talking-head shot framed slightly wider with calmer posture + clean side overlay text ("2x/wk Engineered").',
        sfxCutCue: 'Open chord hit + warm lowpad lift signaling solution shift.',
        retentionPsychology:
          'Gives the viewer an actionable rule they can apply immediately, converting debate energy into bookmarks.',
        adaptQuestion: 'What clear, testable rule replaces the bad advice?',
        adaptPlaceholder: 'e.g., Two deliberate releases per week with 48 hours of cut refinement each...',
      },
      {
        index: 5,
        label: 'Polarizing Verdict',
        timeRange: '38–45s',
        durationPct: 14,
        roleColor: 'violet',
        spokenExample:
          'One video people rewatch twice beats seven forgettable uploads—unless you are chasing vanity output. Disagree below.',
        visualShot:
          'Lean slightly toward lens, hold steady eye contact for half-beat after finishing line.',
        sfxCutCue: 'Clean bass decay—leave 0.3s silence to prompt comment response.',
        retentionPsychology:
          'Ends on a crisp binary stance that makes commenting effortless while avoiding cringe "follow for more" begging.',
        adaptQuestion: 'What sharp one-liner invites genuine debate from viewers who disagree?',
        adaptPlaceholder: 'e.g., Quality compounds; noise resets you to zero every Monday—prove me wrong...',
      },
    ],
  },
  {
    id: 'three-beat-visual-proof-breakdown',
    order: 3,
    name: '3-Beat Visual Proof Breakdown',
    shortSubtitle: 'Show undeniable before-and-after proof first, dissect the exact 3 levers, and cement tactile authority.',
    goalCategory: 'Authority / Proof',
    idealFormat: 'Talking Head + B-Roll',
    formatCategory: 'Talking Head',
    idealLengthLabel: '35s–45s',
    durationSec: 35,
    videoGoal: 'Demonstrate high-craft skill & convert profile visitors',
    storyAngleKey: 'visual_proof',
    endingStyle: 'dm_keyword',
    deliveryTone: 'tactical_fast',
    retentionHookMechanic: 'Show Result Before Explaining',
    whyItWorks:
      'Earning credibility visually inside the first two seconds kills skepticism and turns passive scrollers into note-takers.',
    bestForTags: ['Tutorials', 'Color Grading / Editing', 'Design & Craft Walkthroughs'],
    matchFormats: ['educational_breakdown', 'talking_head_broll', 'screen_demo', 'tutorial'],
    beats: [
      {
        index: 1,
        label: 'Proof Frame First',
        timeRange: '0–4s',
        durationPct: 13,
        roleColor: 'amber',
        spokenExample:
          'This flat bedroom wall became a three-thousand-dollar studio look using one cheap paper lantern and three tweaks.',
        visualShot:
          'Split wipe at 0.5s: dull gray webcam shot wiping cleanly into rich warm filmic portrait.',
        sfxCutCue: 'Crisp shutter wipe SFX + energetic snap on reveal.',
        retentionPsychology:
          'Visual contrast validates competence faster than verbal bragging, creating immediate "how did you do that?" momentum.',
        adaptQuestion: 'What stark before-and-after transformation can you show in frame one?',
        adaptPlaceholder: 'e.g., Turning harsh overhead kitchen light into soft tungsten cinema light...',
      },
      {
        index: 2,
        label: 'Lever 1: Foundation Fix',
        timeRange: '4–13s',
        durationPct: 26,
        roleColor: 'sky',
        spokenExample:
          'First, kill every ceiling bulb and pull the single practical light forty-five degrees off-axis so shadows wrap instead of flattening.',
        visualShot:
          'Overhead / wide B-roll flipping ceiling switch off, sliding stand 2 feet left as face contour appears.',
        sfxCutCue: 'Light-switch click SFX + "01 / 45° Wrap" minimal lower-third pop.',
        retentionPsychology:
          'Numbered micro-steps anchor mental progress so viewers wait for levers two and three.',
        adaptQuestion: 'What is the single foundational change in Step 1 that drives 60% of the shift?',
        adaptPlaceholder: 'e.g., Turning off ceiling bulbs and angling key light 45 degrees off camera axis...',
      },
      {
        index: 3,
        label: 'Lever 2: Texture & Contrast',
        timeRange: '13–22s',
        durationPct: 26,
        roleColor: 'violet',
        spokenExample:
          'Second, hang dark fabric just outside the frame on the shadow side—negative fill drops background glare instantly.',
        visualShot:
          'Close-up clipping black duveteen cloth onto C-stand; instant real-time histogram darkening on monitor.',
        sfxCutCue: 'Clamp snap sound + subtle deep swoosh.',
        retentionPsychology:
          'A counter-intuitive pro trick (adding darkness instead of more light) rewards skilled viewers and sparks saves.',
        adaptQuestion: 'What subtle Step 2 nuance separates amateurs from pros in this breakdown?',
        adaptPlaceholder: 'e.g., Placing negative fill on the shadow cheek instead of buying another lamp...',
      },
      {
        index: 4,
        label: 'Lever 3: Separation Polish',
        timeRange: '22–30s',
        durationPct: 22,
        roleColor: 'emerald',
        spokenExample:
          'Third, park one warm tungsten lamp three feet behind your shoulder to carve depth off the back wall.',
        visualShot:
          'Smooth slider move across shoulder showing warm practical glow separating subject silhouette cleanly.',
        sfxCutCue: 'Warm shimmer chime tucked under clean snap.',
        retentionPsychology:
          'Completing the triad delivers satisfying symmetry right before the CTA transition.',
        adaptQuestion: 'What final finishing detail locks in the polished result in Step 3?',
        adaptPlaceholder: 'e.g., Tucked a 2200K warm bulb behind my right shoulder for edge separation...',
      },
      {
        index: 5,
        label: 'Gear / Keyword Deliverable',
        timeRange: '30–35s',
        durationPct: 13,
        roleColor: 'amber',
        spokenExample:
          'Comment "LIGHT" and I will send the exact three-piece diagram and bulb specs I use on every shoot.',
        visualShot:
          'Clean wide shot holding finished frame with crisp PDF diagram card floating in lower corner.',
        sfxCutCue: 'Quick double-click confirm pop as music resolves sharply.',
        retentionPsychology:
          'Rewards attention with a concrete schematic rather than a vague pitch, driving high keyword conversion.',
        adaptQuestion: 'What resource or diagram makes viewers want to save or comment for your workflow?',
        adaptPlaceholder: 'e.g., Exact 3-step checklist + LUT / wiring diagram via DM keyword...',
      },
    ],
  },
  {
    id: 'i-tried-x-so-you-dont-have-to',
    order: 4,
    name: '"I Tried X So You Don\'t Have To"',
    shortSubtitle: 'Run a disciplined real-world experiment with clear rules, track the ugly middle, and reveal the verdict.',
    goalCategory: 'Viral Reach',
    idealFormat: 'POV / Walk & Talk',
    formatCategory: 'POV / Raw',
    idealLengthLabel: '60s–90s',
    durationSec: 60,
    videoGoal: 'Maximize watch time & broad discovery reach',
    storyAngleKey: 'turning_point',
    endingStyle: 'soft_follow',
    deliveryTone: 'raw_unfiltered',
    retentionHookMechanic: 'Sacrificial Test & Verdict',
    whyItWorks:
      'Viewers love vicariously inheriting hard-earned test results without paying the time, money, or embarrassment cost themselves.',
    bestForTags: ['30-Day Challenges', 'Tool & Product Stress Tests', 'Workflow Audits'],
    matchFormats: ['pov_walk_talk', 'documentary_vlog', 'challenge', 'talking_head_broll'],
    beats: [
      {
        index: 1,
        label: 'High-Cost Commitment',
        timeRange: '0–5s',
        durationPct: 10,
        roleColor: 'amber',
        spokenExample:
          'I tested shooting thirty Reels on nothing but an old smartphone in terrible office lighting so you know if gear really matters.',
        visualShot:
          'POV holding scratched older phone up beside a dusty cinema rig sitting unplugged on the desk.',
        sfxCutCue: 'Crisp phone lock click + "DAY 01 / 30" typewriter badge sound.',
        retentionPsychology:
          'Quantified personal sacrifice ("30 Reels", "zero upgrades") builds an immediate contract to stay until Day 30.',
        adaptQuestion: 'What specific constraint or experiment did you commit to testing?',
        adaptPlaceholder: 'e.g., I posted only 25-second raw takes for 21 straight days—zero B-roll or music...',
      },
      {
        index: 2,
        label: 'Rules & Baseline',
        timeRange: '5–15s',
        durationPct: 17,
        roleColor: 'sky',
        spokenExample:
          'Same posting time, same topic niche, zero external lights—only one rule: I still had to obsess over the first sentence.',
        visualShot:
          'Quick 3-cut montage of timer app, handwritten hook sheet, and locking exposure on screen.',
        sfxCutCue: 'Fast checklist ticks (3 quick hits) over subtle steady percussive groove.',
        retentionPsychology:
          'Fair test rules prevent audience skepticism ("you cheated with X"), making the eventual outcome believable.',
        adaptQuestion: 'What strict rules kept this experiment fair and controlled?',
        adaptPlaceholder: 'e.g., Same posting schedule, zero paid boost, same topic depth every day...',
      },
      {
        index: 3,
        label: 'The Ugly Middle Dip',
        timeRange: '15–33s',
        durationPct: 30,
        roleColor: 'rose',
        spokenExample:
          'By day twelve the footage felt embarrassing—views stalled around four hundred, comments pointed out noise, and I almost pulled the cinema lens back out.',
        visualShot:
          'Handheld walk-and-talk under harsh fluorescent hallway light with flat low analytics screenshot flash.',
        sfxCutCue: 'Audio filters slightly muffled during low point, then snaps crisp again at turn.',
        retentionPsychology:
          'Honest vulnerability at the midpoint hooks viewers emotionally right where curiosity typically dips.',
        adaptQuestion: 'What went wrong midway through that nearly made you quit?',
        adaptPlaceholder: 'e.g., Week two engagement tanked and people mocked the audio echo...',
      },
      {
        index: 4,
        label: 'Unexpected Breakout',
        timeRange: '33–50s',
        durationPct: 28,
        roleColor: 'emerald',
        spokenExample:
          'Then on video nineteen I stood facing a window instead of under the ceiling tube—the raw delivery felt less like an ad, and two clips crossed ninety thousand views.',
        visualShot:
          'Clean window-lit POV selfie frame cutting directly to real analytics spike climbing past 90K.',
        sfxCutCue: 'Crisp swoosh + warm triumphant synth swell under key metric reveal.',
        retentionPsychology:
          'Unexpected adaptation proves nuance over dogma—viewers save videos that isolate the single real variable.',
        adaptQuestion: 'What tiny mid-experiment shift changed the numbers?',
        adaptPlaceholder: 'e.g., Cutting the greeting and opening straight with a specific number flipped saves 4x...',
      },
      {
        index: 5,
        label: 'Verdict & Who Should Try It',
        timeRange: '50–60s',
        durationPct: 15,
        roleColor: 'violet',
        spokenExample:
          'The verdict: gear only amplifies pacing once retention works. Follow along—next week I am testing whether editing speed actually moves watch time.',
        visualShot:
          'Back at desk tossing cinema lens cap calmly beside smartphone; subtle smile, zero hard pitch.',
        sfxCutCue: 'Clean bass drop out into soft ambient room tail.',
        retentionPsychology:
          'Gives definitive closure on this test while planting a forward curiosity seed for the next episode.',
        adaptQuestion: 'What is your honest 1-sentence verdict—and what test naturally comes next?',
        adaptPlaceholder: 'e.g., Worth it only if your hook rate is under 25%; next test drops Friday...',
      },
    ],
  },
  {
    id: 'mistake-to-shift-confession',
    order: 5,
    name: 'Mistake-to-Shift Confession',
    shortSubtitle: 'Own a painful mistake candidly in one take, dissect the blind spot, and share the principle shift.',
    goalCategory: 'Story / Trust',
    idealFormat: 'Raw 1-Take to Camera',
    formatCategory: 'POV / Raw',
    idealLengthLabel: '45s–60s',
    durationSec: 45,
    videoGoal: 'Turn vulnerability into loyal follower affinity & DMs',
    storyAngleKey: 'friction_mistake',
    endingStyle: 'clean_cut',
    deliveryTone: 'raw_unfiltered',
    retentionHookMechanic: 'Blunt Self-Callout',
    whyItWorks:
      'In a feed full of fake flexes, unvarnished accountability immediately resets viewer trust and sparks "needed this" comments.',
    bestForTags: ['Founder Lessons', 'Client Losses', 'Mindset Shifts'],
    matchFormats: ['raw_one_take', 'talking_head', 'storytelling', 'pov_walk_talk'],
    beats: [
      {
        index: 1,
        label: 'Unflinching Confession',
        timeRange: '0–5s',
        durationPct: 13,
        roleColor: 'amber',
        spokenExample:
          'I cost my biggest client eight grand in wasted production last spring because I was scared to tell them their offer made zero sense.',
        visualShot:
          'Static 1-take chest-up frame in natural side window light, honest eye contact, zero heavy color gloss.',
        sfxCutCue: 'Zero music intro—pure crisp lapel voice + natural breath pause.',
        retentionPsychology:
          'Raw admission of an expensive mistake cuts straight through polished creator armor in under four seconds.',
        adaptQuestion: 'What real mistake or painful loss are you willing to own publicly?',
        adaptPlaceholder: 'e.g., I spent six months building a course nobody asked for because I avoided talking to buyers...',
      },
      {
        index: 2,
        label: 'The Rationalization Trap',
        timeRange: '5–17s',
        durationPct: 26,
        roleColor: 'sky',
        spokenExample:
          'I told myself I was just being easy to work with. Really, I wanted the invoice paid without the uncomfortable thirty-minute pushback call.',
        visualShot:
          'Subtle 104% digital push-in only, holding raw eye contact so body language carries the weight.',
        sfxCutCue: 'Very low warm ambient drone fades gently in at -24dB beneath voice.',
        retentionPsychology:
          'Naming the internal excuse hits listeners personally—everyone recognizes hiding avoidance inside "politeness."',
        adaptQuestion: 'What quiet excuse or comfort trap made you ignore the warning signs?',
        adaptPlaceholder: 'e.g., I called it "refining my craft" when really I was terrified of publishing...',
      },
      {
        index: 3,
        label: 'The Consequences Hit',
        timeRange: '17–28s',
        durationPct: 25,
        roleColor: 'rose',
        spokenExample:
          'The campaign launched to crickets, nobody converted, and I lost the retainer anyway—except with a bruised reputation on top.',
        visualShot:
          'Brief glance down at desk notes and straight back into lens; zero flash transitions.',
        sfxCutCue: 'Natural pause + subtle low piano chord hit on "crickets."',
        retentionPsychology:
          'Proving the fear came true anyway collapses the viewer’s illusion that playing safe prevents loss.',
        adaptQuestion: 'What happened when the bill finally came due?',
        adaptPlaceholder: 'e.g., Zero signups on launch week and four months of quiet resentment...',
      },
      {
        index: 4,
        label: 'The Non-Negotiable Shift',
        timeRange: '28–39s',
        durationPct: 24,
        roleColor: 'emerald',
        spokenExample:
          'Now our kickoff call has a mandatory "red-flag audit" before we touch a camera—and twice last quarter clients thanked me for killing weak briefs early.',
        visualShot:
          'Voice brightens slightly, upright posture, clean 1-line overlay rule ("Rule: Red-Flag Audit Day 1").',
        sfxCutCue: 'Quiet melodic pulse warms up, giving audible emotional lift.',
        retentionPsychology:
          'Turns personal regret into an actionable boundary others can copy immediately into their own work.',
        adaptQuestion: 'What permanent system or boundary did you put in place afterward?',
        adaptPlaceholder: 'e.g., Never shoot a frame until the one-sentence offer passes a stranger test...',
      },
      {
        index: 5,
        label: 'Clean Cut Resonance',
        timeRange: '39–45s',
        durationPct: 12,
        roleColor: 'violet',
        spokenExample:
          'Polite agreement never protects a client—honest friction early does.',
        visualShot:
          'Hold eye contact 0.6s after the final word, cut cleanly to black without nagging CTA.',
        sfxCutCue: 'Single resonant note lingers 0.4s then hard-cuts clean.',
        retentionPsychology:
          'Ending sharply mid-reflection creates high save and share rates because viewers forward wisdom, not sales pitches.',
        adaptQuestion: 'What parting truth lands like a microphone drop without any pitch?',
        adaptPlaceholder: 'e.g., Delayed honesty always costs double...',
      },
    ],
  },
  {
    id: 'thirty-second-micro-fix',
    order: 6,
    name: '30-Second Micro-Fix',
    shortSubtitle: 'Pinpoint one universal daily friction in 2 seconds, show the exact tweak in 15, and lock a clean replay loop.',
    goalCategory: 'Viral Reach',
    idealFormat: 'Talking Head + B-Roll',
    formatCategory: 'Talking Head',
    idealLengthLabel: '20s–35s',
    durationSec: 20,
    videoGoal: 'Drive rapid completions, shares & effortless saves',
    storyAngleKey: 'visual_proof',
    endingStyle: 'loop_to_hook',
    deliveryTone: 'tactical_fast',
    retentionHookMechanic: 'Instant Friction Callout',
    whyItWorks:
      'Zero fat at 20 seconds routinely exceeds 105% average watch duration because viewers loop once to double-check the exact setting or finger placement.',
    bestForTags: ['Quick Hacks', 'Editing Shortcuts', 'Camera & Workflow Speedups'],
    matchFormats: ['tutorial', 'screen_demo', 'talking_head_broll', 'quick_tip'],
    beats: [
      {
        index: 1,
        label: 'Symptom Callout',
        timeRange: '0–3s',
        durationPct: 15,
        roleColor: 'amber',
        spokenExample:
          'If your voiceover still sounds hollow like a bathroom even with a good mic, flip this one toggle.',
        visualShot:
          'Tight talking-head leaning straight toward screen + glowing red highlight circle over timeline audio.',
        sfxCutCue: 'Echoey voice on first half snaps cleanly to studio-dry crisp audio at "flip this."',
        retentionPsychology:
          'Demonstrating the audio/visual flaw directly inside the hook triggers instant "wait, mine does that!" recognition.',
        adaptQuestion: 'What annoying everyday symptom does your target viewer recognize in 2 seconds?',
        adaptPlaceholder: 'e.g., If your color export washes out the second Instagram uploads it...',
      },
      {
        index: 2,
        label: 'Exact Menu / Physical Fix',
        timeRange: '3–10s',
        durationPct: 35,
        roleColor: 'sky',
        spokenExample:
          'Cut everything below ninety hertz, dip four hundred hertz by three decibels, and turn room attenuation up to thirty-five.',
        visualShot:
          'Macro screen-grab punching straight into sliders moving to 90Hz / -3dB / 35% with bold arrows.',
        sfxCutCue: '3 tight mouse-click pops synced cleanly to each slider value.',
        retentionPsychology:
          'Hyper-specific numbers ("90Hz", "-3dB", "35%") force replays so creators copy exact values.',
        adaptQuestion: 'What exact button, slider, angle, or formula solves it cleanly?',
        adaptPlaceholder: 'e.g., Set export color space to Rec.709-A and turn off HDR smart preview...',
      },
      {
        index: 3,
        label: 'Instant Live A/B Test',
        timeRange: '10–16s',
        durationPct: 30,
        roleColor: 'emerald',
        spokenExample:
          'Listen before—now listen after—warm, upfront, zero boxy echo in four seconds.',
        visualShot:
          'Fast side-by-side waveform comparison A vs. B while speaker smiles slightly nodding on beat.',
        sfxCutCue: 'Clear toggle click switching visibly between "BEFORE" and "AFTER" audio chains.',
        retentionPsychology:
          'Audible/visible proof inside the reel turns an instructional tip into undeniable dopamine.',
        adaptQuestion: 'How will you show the immediate A/B difference on screen?',
        adaptPlaceholder: 'e.g., Split frame showing washed gray sky vs. rich skin tone & highlight roll-off...',
      },
      {
        index: 4,
        label: 'Tight Replay Loop',
        timeRange: '16–20s',
        durationPct: 20,
        roleColor: 'violet',
        spokenExample:
          'Save this preset once—and remember—',
        visualShot:
          'Hand snaps finger right as frame cuts straight back to frame one motion.',
        sfxCutCue: 'Snap whoosh seamlessly overlaps beat one restart ("...if your voiceover still sounds...").',
        retentionPsychology:
          'Incomplete syntactic bridge seamlessly wraps back into sentence one, lifting completion rate past 100%.',
        adaptQuestion: 'How can the final 3 words bridge straight back into your opening hook?',
        adaptPlaceholder: 'e.g., Save this setup—because if your voiceover still sounds hollow...',
      },
    ],
  },
  {
    id: 'pov-walk-and-talk-monologue',
    order: 7,
    name: 'POV Walk-and-Talk Monologue',
    shortSubtitle: 'Kinetic real-world walking momentum paired with unfiltered mental clarity for high parasocial trust.',
    goalCategory: 'Story / Trust',
    idealFormat: 'POV / Walk & Talk',
    formatCategory: 'POV / Raw',
    idealLengthLabel: '35s–60s',
    durationSec: 45,
    videoGoal: 'Build personal brand magnetism & direct reply DMs',
    storyAngleKey: 'debatable_take',
    endingStyle: 'soft_follow',
    deliveryTone: 'raw_unfiltered',
    retentionHookMechanic: 'Motion-Anchored Thought Drop',
    whyItWorks:
      'Natural walking parallax constantly refreshes background texture subconsciously while conversational cadence feels like a voice memo from a sharp friend.',
    bestForTags: ['Founder Thoughts', 'Creative Philosophy', 'Post-Session Reflections'],
    matchFormats: ['pov_walk_talk', 'raw_one_take', 'talking_head', 'storytelling'],
    beats: [
      {
        index: 1,
        label: 'Mid-Stride Thought Drop',
        timeRange: '0–5s',
        durationPct: 12,
        roleColor: 'amber',
        spokenExample:
          'Nobody talks about how lonely the week right after you finally leave your safety-net job actually feels.',
        visualShot:
          'Eye-level selfie-arm walk past morning brick alley or sunlit sidewalk, wind rustling slightly, mid-stride entrance.',
        sfxCutCue: 'Footstep crunch + authentic outdoor street air—minimal lo-fi guitar note fading gently.',
        retentionPsychology:
          'Physical forward motion visually signals momentum while emotionally specific intimacy stops passive thumb movement.',
        adaptQuestion: 'What candid thought just hit you in real life that nobody says out loud?',
        adaptPlaceholder: 'e.g., Half of creative burnout is just trying to look smart for peers instead of serving viewers...',
      },
      {
        index: 2,
        label: 'Relatable Scene Snapshot',
        timeRange: '5–15s',
        durationPct: 22,
        roleColor: 'sky',
        spokenExample:
          'Monday morning comes around, nobody pings you at nine, and suddenly you realize structure wasn’t holding you back—you now have to invent it.',
        visualShot:
          'Camera swings softly while turning a corner or stepping past café glass, catching golden rim light.',
        sfxCutCue: 'Natural breath + muted street crosswalk chime seamlessly reinforcing grounded reality.',
        retentionPsychology:
          'Specific sensory time-stamps ("Monday at nine") anchor universal emotion inside lived detail.',
        adaptQuestion: 'What tiny everyday scene illustrates that realization vividly?',
        adaptPlaceholder: 'e.g., Staring at an empty calendar on a rainy Tuesday afternoon with three tabs open...',
      },
      {
        index: 3,
        label: 'The Reframe That Clicked',
        timeRange: '15–29s',
        durationPct: 31,
        roleColor: 'emerald',
        spokenExample:
          'What saved me was shrinking the scoreboard: stop asking if this year works, ask if today shipped one honest piece someone could feel.',
        visualShot:
          'Slow pace for 3 seconds facing shade-to-sunlight shift, slight smile, grounded conversational tone.',
        sfxCutCue: 'Guitar chord opens subtly at the reframe inflection point.',
        retentionPsychology:
          'Moving from overwhelm to an immediate micro-compass releases tension and makes the thought deeply bookmarkable.',
        adaptQuestion: 'What mental shift turned that heaviness into clear forward momentum?',
        adaptPlaceholder: 'e.g., Stopped treating every post like a verdict on my talent—just logged reps...',
      },
      {
        index: 4,
        label: 'Actionable Rule of Thumb',
        timeRange: '29–39s',
        durationPct: 22,
        roleColor: 'rose',
        spokenExample:
          'Pick one anchor block before noon—write, shoot, or pitch before touching anyone else’s inbox.',
        visualShot:
          'Quick step up curb + playful gesture with coffee cup as morning light crosses lens.',
        sfxCutCue: 'Soft finger snap on "write, shoot, or pitch."',
        retentionPsychology:
          'Grounds philosophy in concrete morning action so listeners finish with something tangible to try tomorrow.',
        adaptQuestion: 'What small practical habit proves this shift tomorrow morning?',
        adaptPlaceholder: 'e.g., Twenty minutes of raw voice-note outlining before checking notifications...',
      },
      {
        index: 5,
        label: 'Warm Sign-Off',
        timeRange: '39–45s',
        durationPct: 13,
        roleColor: 'violet',
        spokenExample:
          'If you are in week one of figuring that out right now, keep walking—we are building in real time.',
        visualShot:
          'Turn gently into crosswalk as camera pulls slightly back toward chest pocket.',
        sfxCutCue: 'Guitar + footsteps naturally fade out cleanly—zero abrupt alarm.',
        retentionPsychology:
          'Speaks directly to "you right now," sparking high-value DMs and quiet organic follows.',
        adaptQuestion: 'Who specifically needs to hear your closing reassurance today?',
        adaptPlaceholder: 'e.g., Anyone silently rebuilding after a quiet reset...',
      },
    ],
  },
  {
    id: 'amateur-vs-pro-split-screen',
    order: 8,
    name: 'Amateur vs. Pro Split-Screen',
    shortSubtitle: 'Put good and great side-by-side in frame one, isolate 3 subtle upgrades, and train your audience’s taste.',
    goalCategory: 'Authority / Proof',
    idealFormat: 'Voiceover + B-Roll',
    formatCategory: 'Voiceover + B-Roll',
    idealLengthLabel: '30s–45s',
    durationSec: 35,
    videoGoal: 'Position your eye for quality & generate high saves',
    storyAngleKey: 'visual_proof',
    endingStyle: 'dm_keyword',
    deliveryTone: 'tactical_fast',
    retentionHookMechanic: 'Instant Side-by-Side Taste Test',
    whyItWorks:
      'Dual-panel contrast activates pattern-spotting curiosity—even viewers outside the craft pause just to figure out why the right side feels sharper.',
    bestForTags: ['Design Critiques', 'Cinematography / Audio Comparisons', 'Copywriting Rewrites'],
    matchFormats: ['voiceover_broll', 'screen_demo', 'educational_breakdown', 'tutorial'],
    beats: [
      {
        index: 1,
        label: 'Dual-Panel Hook',
        timeRange: '0–4s',
        durationPct: 12,
        roleColor: 'amber',
        spokenExample:
          'Both videos cost zero dollars to shoot—so why does the right frame look like a commercial while the left feels noisy?',
        visualShot:
          'Clean 50/50 vertical split screen: top labeled "AMATEUR" (cluttered background, harsh eye-level) vs. bottom "PRO" (clean depth, angled light).',
        sfxCutCue: 'Sharp dual whoosh slamming divider line cleanly across center frame.',
        retentionPsychology:
          'Rhetorical visual riddle engages active judgment immediately; viewers stick around to grade their own eye.',
        adaptQuestion: 'What two identical-budget examples can you put side by side in Beat 1?',
        adaptPlaceholder: 'e.g., Two talking-head hooks recorded in the exact same bedroom with identical camera specs...',
      },
      {
        index: 2,
        label: 'Contrast 1: Frame & Space',
        timeRange: '4–13s',
        durationPct: 26,
        roleColor: 'sky',
        spokenExample:
          'Difference one is distance: amateur flattens against the wall; pro steps four feet forward and shoots at chest height.',
        visualShot:
          'Top zooms tight on distracting wall outlets; bottom tracks smooth parallax depth across foreground object.',
        sfxCutCue: 'Spotlight ping highlighting bottom panel while top dims 40%.',
        retentionPsychology:
          'Dimming the "wrong" side visually trains the eye effortlessly without dense jargon.',
        adaptQuestion: 'What is the #1 compositional or structural difference between Left and Right?',
        adaptPlaceholder: 'e.g., Pulling subject four feet off the back wall and dropping camera 4 inches below eyes...',
      },
      {
        index: 3,
        label: 'Contrast 2: Signal vs. Noise',
        timeRange: '13–22s',
        durationPct: 26,
        roleColor: 'rose',
        spokenExample:
          'Difference two is clutter: amateur leaves bright blue LEDs and messy cables fighting skin tone; pro strips every competing color.',
        visualShot:
          'Quick masking highlight circling noisy neon glare on top vs. restrained 2-tone palette on bottom.',
        sfxCutCue: 'Crisp mute-pop SFX as distracting background fades cleanly into bokeh.',
        retentionPsychology:
          'Pointing out mistakes viewers already make in their own studio drives immediate saves.',
        adaptQuestion: 'What hidden clutter or distraction quietly ruins the amateur version?',
        adaptPlaceholder: 'e.g., Over-styled bouncing yellow captions hiding emotional facial beats...',
      },
      {
        index: 4,
        label: 'Contrast 3: Rhythm & Breath',
        timeRange: '22–30s',
        durationPct: 23,
        roleColor: 'emerald',
        spokenExample:
          'Difference three is pacing: amateur cuts dead air awkwardly every two words; pro lets movement carry across J-cuts.',
        visualShot:
          'Timeline beat strip overlay showing choppy red jump-cuts vs. flowing staggered teal audio tracks.',
        sfxCutCue: 'Staccato glitch clicks for Amateur snapping straight into buttery audio bleed for Pro.',
        retentionPsychology:
          'Auditory pacing comparison makes editing feel musical rather than robotic, cementing craft authority.',
        adaptQuestion: 'What timing or pacing choice separates the pro execution in Beat 4?',
        adaptPlaceholder: 'e.g., Leading audio 4 frames before the visual cut instead of cutting cold on dead air...',
      },
      {
        index: 5,
        label: 'Steal-the-Setup CTA',
        timeRange: '30–35s',
        durationPct: 13,
        roleColor: 'violet',
        spokenExample:
          'Want my full before-you-hit-record framing checklist? Comment "PRO" and I will send the exact pocket guide.',
        visualShot:
          'Full-screen clean Pro frame resolving crisply with subtle amber checklist badge.',
        sfxCutCue: 'Clean percussive stop—no lingering trail.',
        retentionPsychology:
          'Pairs aspirational visual standard with an instant repeatable checklist, converting authority directly into leads.',
        adaptQuestion: 'What pocket checklist or teardown resource fits the Pro side naturally?',
        adaptPlaceholder: 'e.g., My 5-point "Pre-Record Visual Taste Audit" checklist via DM...',
      },
    ],
  },
  {
    id: 'the-three-level-ladder',
    order: 9,
    name: 'The 3-Level Ladder',
    shortSubtitle: 'Walk any craft from Level 1 beginner to Level 3 master in crisp escalating steps viewers love to benchmark.',
    goalCategory: 'Authority / Proof',
    idealFormat: 'Talking Head + B-Roll',
    formatCategory: 'Talking Head',
    idealLengthLabel: '45s–60s',
    durationSec: 45,
    videoGoal: 'Deepen educational authority, shares & profile binges',
    storyAngleKey: 'visual_proof',
    endingStyle: 'comment_debate',
    deliveryTone: 'tactical_fast',
    retentionHookMechanic: 'Skill Tier Benchmark Hook',
    whyItWorks:
      'Humans instinctively rank themselves on tiers; once viewers spot themselves at Level 1 or 2, staying through Level 3 becomes compulsive.',
    bestForTags: ['Skill Progression', 'Scripting & Storytelling Tiers', 'Pricing / Strategy Levels'],
    matchFormats: ['educational_breakdown', 'talking_head_broll', 'talking_head', 'tutorial'],
    beats: [
      {
        index: 1,
        label: 'Tier Premise Hook',
        timeRange: '0–4s',
        durationPct: 11,
        roleColor: 'amber',
        spokenExample:
          'Here is the difference between Level One, Level Two, and Level Three hooks—and why ninety percent stay stuck at Level One.',
        visualShot:
          'Standing talking-head holding three fingers up, clean 3-step ladder graphic rising faintly behind shoulder.',
        sfxCutCue: 'Three ascending marimba/synth ticks finishing sharply at beat drop.',
        retentionPsychology:
          'Explicit three-rung roadmap triggers self-diagnosis ("which level am I on?") within two seconds.',
        adaptQuestion: 'What skill or discipline in your niche splits cleanly into Level 1, 2, and 3?',
        adaptPlaceholder: 'e.g., Short-form hooks / B-roll transitions / Client discovery calls...',
      },
      {
        index: 2,
        label: 'Level 1: Rookie Habit',
        timeRange: '4–14s',
        durationPct: 22,
        roleColor: 'rose',
        spokenExample:
          'Level One announces the topic politely: "Hey guys, today I want to share three tips about productivity." Instant swipe.',
        visualShot:
          'Playful mock-boring posture with muted cool color tint + "LEVEL 1 · TOPIC ANNOUNCEMENT" label.',
        sfxCutCue: 'Flat cardboard thud + short descending whistle blip.',
        retentionPsychology:
          'Showing a gentle parody of the beginner habit without insulting the viewer creates instant head-nods.',
        adaptQuestion: 'What does a typical Level 1 beginner actually do or say?',
        adaptPlaceholder: 'e.g., Opens with "Hey guys today we’re talking about..." and zero visual tension...',
      },
      {
        index: 3,
        label: 'Level 2: Competent Craft',
        timeRange: '14–27s',
        durationPct: 28,
        roleColor: 'sky',
        spokenExample:
          'Level Two uses a curiosity headline: "Three morning habits ruining your focus." Better—viewers stop, yet half still bounce by second nine.',
        visualShot:
          'Crisper normal lighting, faster hand gesture, "LEVEL 2 · CURIOSITY HEADLINE" tag cleanly stacked.',
        sfxCutCue: 'Snappy mid-pitch click + subtle upbeat pulse entering cleanly.',
        retentionPsychology:
          'Validating why Level 2 gets views—and exposing its hidden ceiling—hooks intermediate creators hard.',
        adaptQuestion: 'What does solid Level 2 look like, and where does it still hit a ceiling?',
        adaptPlaceholder: 'e.g., Uses a punchy listicle hook, gets views, but attracts tourists instead of buyers...',
      },
      {
        index: 4,
        label: 'Level 3: Mastery Execution',
        timeRange: '27–40s',
        durationPct: 28,
        roleColor: 'emerald',
        spokenExample:
          'Level Three fuses tension, visual proof, and personal stakes in one breath: "I cut my workday in half by breaking one rule—watch the clock on frame two."',
        visualShot:
          'Dynamic visual match cut showing live clock & rapid execution B-roll with rich amber glow.',
        sfxCutCue: 'Deep sub hit + bright harmonic swell confirming peak mastery rung.',
        retentionPsychology:
          'Demonstrates tangible Level 3 superiority live in-line, earning massive saves for swipe-file study.',
        adaptQuestion: 'What concrete example proves Level 3 mastery in action?',
        adaptPlaceholder: 'e.g., Opens mid-scene with visual contradiction plus earned emotional stakes...',
      },
      {
        index: 5,
        label: 'Benchmark Prompt',
        timeRange: '40–45s',
        durationPct: 11,
        roleColor: 'violet',
        spokenExample:
          'Be honest—which level showed up in your last post: one, two, or three? Drop the number below.',
        visualShot:
          'Steady camera return, subtle raise of eyebrows, clean text overlay: "1 · 2 · 3?"',
        sfxCutCue: 'Quick clean percussion halt leaving crisp room tone.',
        retentionPsychology:
          'Single-digit comment prompt removes all friction, flooding the thread with algorithmic engagement signals.',
        adaptQuestion: 'How will you prompt viewers to self-score between Level 1, 2, or 3?',
        adaptPlaceholder: 'e.g., Comment 1, 2, or 3 for where your last video landed...',
      },
    ],
  },
  {
    id: 'open-loop-mystery-seamless-loop',
    order: 10,
    name: 'Open-Loop Mystery + Seamless Loop',
    shortSubtitle: 'Plant an unforgettable unanswered visual object early, weave layered clues, and loop cleanly back to frame one.',
    goalCategory: 'Viral Reach',
    idealFormat: 'Voiceover + B-Roll',
    formatCategory: 'Voiceover + B-Roll',
    idealLengthLabel: '45s–90s',
    durationSec: 60,
    videoGoal: 'Maximize watch completion & effortless multi-replays',
    storyAngleKey: 'turning_point',
    endingStyle: 'loop_to_hook',
    deliveryTone: 'cinematic_calm',
    retentionHookMechanic: 'Locked Mystery Box + Circular Ending',
    whyItWorks:
      'Nesting an unresolved concrete clue across B-roll engages forensic attention while a circular sentence structure converts completions into automatic second views.',
    bestForTags: ['Deep Dives', 'Creator Essays', 'Visual Breakdowns & Case Mysteries'],
    matchFormats: ['voiceover_broll', 'storytelling', 'cinematic_broll', 'documentary_vlog'],
    beats: [
      {
        index: 1,
        label: 'The Odd Detail Open Loop',
        timeRange: '0–6s',
        durationPct: 11,
        roleColor: 'amber',
        spokenExample:
          'Notice that red sticky note taped upside down on the lens hood? Without it, this entire fifty-thousand-dollar shoot would have failed silently.',
        visualShot:
          'Slow push-in macro on an unusual physical detail (upside-down red note on matte box) on set.',
        sfxCutCue: 'Resonant low ambient chord + subtle shutter tick drawing focus strictly to object.',
        retentionPsychology:
          'Tying a weird visual artifact to huge silent stakes activates forensic curiosity until explained.',
        adaptQuestion: 'What specific detail, metric, or visual clue opens an irresistible mystery?',
        adaptPlaceholder: 'e.g., That blank second line on our script template looked pointless until watch time doubled...',
      },
      {
        index: 2,
        label: 'Context Layer & Red Herring',
        timeRange: '6–19s',
        durationPct: 22,
        roleColor: 'sky',
        spokenExample:
          'Most crews spend ninety percent of prep obsessing over sensor specs and lens coatings—and almost nobody checks human pacing fatigue in hour six.',
        visualShot:
          'Wide moody studio timelapse of crew adjusting cinema stands and color monitors while clock spins.',
        sfxCutCue: 'Soft hypnotic ticking groove enters cleanly under calm voiceover cadence.',
        retentionPsychology:
          'Deliberately widening context pauses gratification while subtly pointing closer to the mystery object.',
        adaptQuestion: 'What wider context makes most people look in the wrong direction?',
        adaptPlaceholder: 'e.g., Everyone obsessed over gear resolution while ignoring vocal fatigue past beat three...',
      },
      {
        index: 3,
        label: 'Second Loop Widens',
        timeRange: '19–35s',
        durationPct: 26,
        roleColor: 'rose',
        spokenExample:
          'Halfway through day two, our flagship lead kept freezing after beat one—identical lighting, perfect teleprompter, yet every take lacked pulse.',
        visualShot:
          'Close-up on frozen monitor playback, timeline pausing awkwardly three frames after hook.',
        sfxCutCue: 'Heartbeat thump slows deliberately, audio drops briefly to highlight tension.',
        retentionPsychology:
          'Adding a real on-set crisis intensifies the need for that opening red sticky note to pay off.',
        adaptQuestion: 'What escalating complication made the hidden fix urgently necessary?',
        adaptPlaceholder: 'e.g., Retention tanked 40% at second eleven across three completely separate shoots...',
      },
      {
        index: 4,
        label: 'Mystery Unlock & Payoff',
        timeRange: '35–51s',
        durationPct: 27,
        roleColor: 'emerald',
        spokenExample:
          'So I wrote one physical cue—just three reminder words to pause and smirk before the turn—stuck it beside the glass, and the very next take became the ad that scaled all quarter.',
        visualShot:
          'Flip focus clearly revealing the scribbled cue on the red note; smooth B-roll of nailed final take.',
        sfxCutCue: 'Lifted shimmering chord resolving smoothly into crisp triumphant cut rhythm.',
        retentionPsychology:
          'Closing the early curiosity gap delivers a crisp "aha" dopamine reward that triggers shares and saves.',
        adaptQuestion: 'What unexpected simple mechanism solves the mystery in Beat 4?',
        adaptPlaceholder: 'e.g., That odd blank line wasn’t wasted space—it forced a 0.4s micro-beat silence before the twist...',
      },
      {
        index: 5,
        label: 'Seamless Sentence Loop',
        timeRange: '51–60s',
        durationPct: 14,
        roleColor: 'violet',
        spokenExample:
          'And that small cue right beside the lens is why you should always—',
        visualShot:
          'Camera glides slowly back into identical macro framing of the red sticky note on matte box.',
        sfxCutCue: 'Music loop crossfades invisibly back to millisecond zero ("—notice that red sticky note...").',
        retentionPsychology:
          'Seamless visual and grammatical continuity bridges the final breath back to frame one, stacking 130%+ replay watch time.',
        adaptQuestion: 'How do your final words seamlessly glide right back into your opening hook?',
        adaptPlaceholder: 'e.g., ...and that silent line is exactly why you should always notice that red sticky note...',
      },
    ],
  },
] as const;

export function getProvenScriptBlueprintById(
  blueprintId: string | null | undefined
): ProvenScriptBlueprint | null {
  if (!blueprintId) return null;
  const trimmed = String(blueprintId).trim();
  return PROVEN_SCRIPT_BLUEPRINTS.find((bp) => bp.id === trimmed) ?? null;
}

export function toPromptBlueprintStructure(
  blueprint: ProvenScriptBlueprint
): BlueprintPromptStructure {
  return {
    blueprintId: blueprint.id,
    name: blueprint.name,
    idealFormat: blueprint.idealFormat,
    durationSec: blueprint.durationSec,
    retentionHookMechanic: blueprint.retentionHookMechanic,
    whyItWorks: blueprint.whyItWorks,
    beats: blueprint.beats.map((b) => ({
      index: b.index,
      label: b.label,
      timeRange: b.timeRange,
      durationPct: b.durationPct,
      purpose: b.retentionPsychology,
      visualDirection: b.visualShot,
      audioCue: b.sfxCutCue,
    })),
  };
}

export function filterProvenScriptBlueprints(params: {
  goalFilter?: 'All' | BlueprintGoalCategory;
  formatFilter?: 'All Formats' | BlueprintFormatCategory;
  searchQuery?: string;
}): ProvenScriptBlueprint[] {
  const goal = params.goalFilter || 'All';
  const format = params.formatFilter || 'All Formats';
  const q = String(params.searchQuery || '')
    .trim()
    .toLowerCase();

  return PROVEN_SCRIPT_BLUEPRINTS.filter((bp) => {
    if (goal !== 'All' && bp.goalCategory !== goal) {
      return false;
    }
    if (format !== 'All Formats' && bp.formatCategory !== format) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      bp.name,
      bp.shortSubtitle,
      bp.goalCategory,
      bp.idealFormat,
      bp.retentionHookMechanic,
      bp.whyItWorks,
      ...bp.bestForTags,
      ...bp.beats.map((b) => `${b.label} ${b.spokenExample} ${b.visualShot}`),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}
