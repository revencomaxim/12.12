import type {
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  StructureBeatPlanItem,
  StructureContract,
  StructureContractSlot,
  StructureContractSourceType,
} from '../types/scriptBrief.ts';
import type { ProvenScriptBlueprint } from '../data/provenScriptBlueprints.ts';
import { getProvenScriptBlueprintById } from '../data/provenScriptBlueprints.ts';

function cleanContractText(raw: unknown, maxLen = 320): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function slugifySlotId(raw: unknown, fallback: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function normalizeWordShares(items: StructureBeatPlanItem[]): StructureBeatPlanItem[] {
  if (items.length === 0) return [];
  const rawShares = items.map((item) =>
    typeof item.targetWordShare === 'number' &&
    Number.isFinite(item.targetWordShare) &&
    item.targetWordShare > 0
      ? item.targetWordShare
      : 1 / items.length
  );
  const sum = rawShares.reduce((acc, val) => acc + val, 0) || 1;
  const rounded = rawShares.map((val) => Number((val / sum).toFixed(4)));
  const roundedSum = rounded.reduce((acc, val) => acc + val, 0);
  const delta = Number((1 - roundedSum).toFixed(4));
  if (rounded.length > 0 && Math.abs(delta) > 0) {
    rounded[rounded.length - 1] = Number(
      Math.max(0.05, rounded[rounded.length - 1] + delta).toFixed(4)
    );
  }
  return items.map((item, idx) => ({
    ...item,
    index: idx + 1,
    targetWordShare: rounded[idx] ?? Number((1 / items.length).toFixed(4)),
  }));
}

const CONTRACT_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'about', 'what',
  'when', 'where', 'which', 'while', 'will', 'must', 'only', 'just', 'then', 'than',
  'also', 'very', 'more', 'most', 'some', 'such', 'beat', 'beats', 'viewer', 'viewers',
  'line', 'lines', 'opening', 'hook', 'deliver', 'state', 'show', 'make', 'keep', 'use',
]);

function extractContractTokens(raw: string): Set<string> {
  const words = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !CONTRACT_STOPWORDS.has(w));
  return new Set(words);
}

function tokenJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let overlap = 0;
  for (const tok of a) {
    if (b.has(tok)) overlap += 1;
  }
  const union = a.size + b.size - overlap;
  return union > 0 ? overlap / union : 0;
}

function mentionsDistinctBeatLabel(text: string, targetLabel: string, ownLabel: string): boolean {
  const normPhrase = (s: string) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const normTarget = normPhrase(targetLabel);
  if (!normTarget) return false;
  const targetTokens = extractContractTokens(targetLabel);
  const ownTokens = extractContractTokens(ownLabel);
  const distinctTokens = Array.from(targetTokens).filter((t) => !ownTokens.has(t));
  if (distinctTokens.length < 2) return false;
  const normText = normPhrase(text);
  if (normText.includes(normTarget)) return true;
  const textTokens = extractContractTokens(text);
  return distinctTokens.every((t) => textTokens.has(t));
}

/**
 * Guarantees adjacent beats NEVER share the same retention job — specifically preventing
 * Beat 1 (`beat1HookRule` / `beatPlan[0].structuralJob`) from absorbing Beat 2's job
 * (e.g. "Time-Boxed Promise").
 */
export function deduplicateAdjacentBeatJobs(
  beatPlan: StructureBeatPlanItem[],
  beat1HookRule: string
): { beatPlan: StructureBeatPlanItem[]; beat1HookRule: string } {
  const nextBeats = beatPlan.map((b) => ({ ...b }));
  let nextHookRule = cleanContractText(beat1HookRule, 280);

  if (nextBeats.length >= 2) {
    const b1 = nextBeats[0];
    const b2 = nextBeats[1];
    const b1JobTokens = extractContractTokens(b1.structuralJob);
    const b2JobTokens = extractContractTokens(b2.structuralJob);
    const hookRulePositiveClause = nextHookRule
      .replace(/\b(?:stop before entering|do not (?:absorb|enter|preview)|never (?:bundle|absorb|enter)|save\s+["“][^"”]+["”]\s+strictly for)\s+beat\s*2[\s\S]*$/i, '')
      .trim();
    const hookRuleTokens = extractContractTokens(hookRulePositiveClause || nextHookRule);

    const hookRuleCollidesWithB2 =
      mentionsDistinctBeatLabel(hookRulePositiveClause, b2.label, b1.label) ||
      tokenJaccard(hookRuleTokens, b2JobTokens) >= 0.55;
    if (hookRuleCollidesWithB2) {
      nextHookRule = cleanContractText(
        `Beat 1 (${b1.label}) MUST deliver ONLY the immediate opening hook/callout — save "${b2.label}" strictly for Beat 2.`,
        280
      );
    }

    const b1JobCollidesWithB2 =
      mentionsDistinctBeatLabel(b1.structuralJob, b2.label, b1.label) ||
      tokenJaccard(b1JobTokens, b2JobTokens) >= 0.55;
    if (b1JobCollidesWithB2) {
      nextBeats[0] = {
        ...b1,
        structuralJob: cleanContractText(
          `Open immediately on the scroll-stop hook/callout for "${b1.label}" — leave the follow-up beat's job out of Beat 1.`,
          240
        ),
        forbiddenDrift: cleanContractText(
          `Do not absorb Beat 2's "${b2.label}" job or preview downstream beats.`,
          180
        ),
      };
    }
  }

  for (let i = 1; i < nextBeats.length; i += 1) {
    const prev = nextBeats[i - 1];
    const curr = nextBeats[i];
    const prevNorm = prev.structuralJob.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const currNorm = curr.structuralJob.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const sim = tokenJaccard(
      extractContractTokens(prev.structuralJob),
      extractContractTokens(curr.structuralJob)
    );
    if ((prevNorm && prevNorm === currNorm) || sim >= 0.6) {
      const roleHint =
        i === nextBeats.length - 1
          ? `Deliver the distinct payoff, verdict, or close for "${curr.label}" without repeating Beat ${i}.`
          : i === 1
            ? `Advance momentum with the specific escalation or promise for "${curr.label}" distinct from Beat 1's opening hook.`
            : `Execute the concrete progression or proof for "${curr.label}" distinct from Beat ${i}'s job.`;
      nextBeats[i] = {
        ...curr,
        structuralJob: cleanContractText(roleHint, 240),
        forbiddenDrift: cleanContractText(
          `Do not repeat Beat ${i} ("${prev.label}") or blend adjacent beat jobs.`,
          180
        ),
      };
    }
  }

  return { beatPlan: nextBeats, beat1HookRule: nextHookRule };
}

/**
 * Pure validator & normalizer guaranteeing every StructureContract obeys:
 * - 2-4 deduplicated requiredSlots
 * - At most ONE slot with `isHookSlot: true`
 * - At most 3 `required: true` slots
 * - Every `powersBeats` value valid within `[1, beatPlan.length]`
 * - Adjacent beats never share duplicate retention jobs
 * - `beatPlan.targetWordShare` sums cleanly to 1.0
 */
export function normalizeStructureContract(
  raw: Partial<StructureContract>,
  fallback: StructureContract
): StructureContract {
  const rawBeatPlan = Array.isArray(raw.beatPlan) && raw.beatPlan.length > 0
    ? raw.beatPlan
    : fallback.beatPlan;

  const beatCount = Math.max(2, Math.min(8, rawBeatPlan.length));
  const slicedBeatPlan = rawBeatPlan.slice(0, beatCount).map((beat, idx) => {
    const fbBeat = fallback.beatPlan[idx] ?? fallback.beatPlan[fallback.beatPlan.length - 1];
    return {
      index: idx + 1,
      label: cleanContractText(beat?.label, 72) || fbBeat?.label || `Beat ${idx + 1}`,
      timeRange: cleanContractText(beat?.timeRange, 32) || fbBeat?.timeRange || `${idx * 8}–${(idx + 1) * 8}s`,
      structuralJob:
        cleanContractText(beat?.structuralJob, 240) ||
        fbBeat?.structuralJob ||
        `Deliver the structural narrative beat for ${beat?.label || `Beat ${idx + 1}`}.`,
      transitionToNext:
        cleanContractText(beat?.transitionToNext, 180) ||
        fbBeat?.transitionToNext ||
        (idx === beatCount - 1
          ? 'Resolve cleanly with intentional payoff or loop cadence.'
          : 'Bridge momentum smoothly into the next structural beat.'),
      targetWordShare:
        typeof beat?.targetWordShare === 'number' &&
        Number.isFinite(beat.targetWordShare) &&
        beat.targetWordShare > 0
          ? beat.targetWordShare
          : fbBeat?.targetWordShare ?? 1 / beatCount,
      forbiddenDrift:
        cleanContractText(beat?.forbiddenDrift, 180) ||
        fbBeat?.forbiddenDrift ||
        'Do not wander off this beat’s structural job or duplicate an adjacent beat.',
    };
  });

  const normalizedSharesPlan = normalizeWordShares(slicedBeatPlan);
  const dedupedJobs = deduplicateAdjacentBeatJobs(
    normalizedSharesPlan,
    cleanContractText(raw.beat1HookRule, 280) || fallback.beat1HookRule
  );
  const beatPlan = dedupedJobs.beatPlan;

  const candidateSlots =
    Array.isArray(raw.requiredSlots) && raw.requiredSlots.length > 0
      ? raw.requiredSlots
      : fallback.requiredSlots;

  const seenSlotIds = new Set<string>();
  const seenQuestions = new Set<string>();
  const dedupedSlots: StructureContractSlot[] = [];
  let hookSlotAssigned = false;
  let requiredCount = 0;

  for (let i = 0; i < candidateSlots.length && dedupedSlots.length < 4; i++) {
    const slot = candidateSlots[i];
    if (!slot) continue;
    const label = cleanContractText(slot.label, 80);
    const question = cleanContractText(slot.question, 220);
    if (!label || !question) continue;

    const qKey = question.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const slotId = slugifySlotId(slot.slotId || label, `slot_${dedupedSlots.length + 1}`);
    if (!qKey || seenQuestions.has(qKey) || seenSlotIds.has(slotId)) continue;

    const rawPowers = Array.isArray(slot.powersBeats)
      ? Array.from(
          new Set(
            slot.powersBeats
              .map((n) => Math.round(Number(n)))
              .filter((n) => Number.isFinite(n) && n >= 1 && n <= beatPlan.length)
          )
        ).sort((a, b) => a - b)
      : [];
    const powersBeats =
      rawPowers.length > 0
        ? rawPowers
        : [Math.min(beatPlan.length, dedupedSlots.length + 1)];

    const wantsHook = Boolean(slot.isHookSlot) || powersBeats.includes(1);
    const isHookSlot = !hookSlotAssigned && wantsHook;
    if (isHookSlot) hookSlotAssigned = true;

    const wantsRequired = slot.required !== false;
    const isRequired = wantsRequired && requiredCount < 3;
    if (isRequired) requiredCount += 1;

    seenSlotIds.add(slotId);
    seenQuestions.add(qKey);

    dedupedSlots.push({
      slotId,
      label,
      question,
      placeholder:
        cleanContractText(slot.placeholder, 220) ||
        fallback.requiredSlots[Math.min(dedupedSlots.length, fallback.requiredSlots.length - 1)]?.placeholder ||
        'Add concrete, real-world specifics...',
      powersBeats,
      isHookSlot,
      required: isRequired,
      structuralRule:
        cleanContractText(slot.structuralRule, 220) ||
        `Must fulfill ${powersBeats.map((b) => `Beat ${b}`).join(' & ')} structural intent.`,
    });
  }

  // Ensure minimum 2 slots (up to 3 required slots max)
  for (const fbSlot of fallback.requiredSlots) {
    if (dedupedSlots.length >= 2) break;
    const qKey = fbSlot.question.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seenSlotIds.has(fbSlot.slotId) || seenQuestions.has(qKey)) continue;
    const isHookSlot = !hookSlotAssigned && fbSlot.isHookSlot;
    if (isHookSlot) hookSlotAssigned = true;
    const isRequired = fbSlot.required && requiredCount < 3;
    if (isRequired) requiredCount += 1;
    seenSlotIds.add(fbSlot.slotId);
    seenQuestions.add(qKey);
    dedupedSlots.push({
      ...fbSlot,
      isHookSlot,
      required: isRequired,
    });
  }

  // Guarantee at least 1 required slot & at most 1 hook slot covering Beat 1 if any hook exists
  if (requiredCount === 0 && dedupedSlots.length > 0) {
    dedupedSlots[0] = { ...dedupedSlots[0], required: true };
  }
  if (!hookSlotAssigned && dedupedSlots.length > 0) {
    const beat1OwnerIdx = dedupedSlots.findIndex((s) => s.powersBeats.includes(1));
    const targetIdx = beat1OwnerIdx >= 0 ? beat1OwnerIdx : 0;
    dedupedSlots[targetIdx] = { ...dedupedSlots[targetIdx], isHookSlot: true };
  }

  const sourceType: StructureContractSourceType =
    raw.sourceType === 'blueprint' ||
    raw.sourceType === 'vault_reel' ||
    raw.sourceType === 'custom_reference'
      ? raw.sourceType
      : fallback.sourceType;

  return {
    contractId: cleanContractText(raw.contractId, 96) || fallback.contractId,
    sourceType,
    structureName: cleanContractText(raw.structureName, 120) || fallback.structureName,
    structureArchetype:
      slugifySlotId(raw.structureArchetype, '') || fallback.structureArchetype,
    premiseRule: cleanContractText(raw.premiseRule, 280) || fallback.premiseRule,
    premisePromptQuestion:
      cleanContractText(raw.premisePromptQuestion, 200) || fallback.premisePromptQuestion,
    premisePlaceholder:
      cleanContractText(raw.premisePlaceholder, 220) || fallback.premisePlaceholder,
    beat1HookRule: dedupedJobs.beat1HookRule,
    requiredSlots: dedupedSlots,
    beatPlan,
  };
}

interface BlueprintContractSpec {
  structureArchetype: string;
  premiseRule: string;
  premisePromptQuestion: string;
  premisePlaceholder: string;
  beat1HookRule: string;
  requiredSlots: StructureContractSlot[];
  transitions?: string[];
  forbiddenDrifts?: string[];
}

const BLUEPRINT_CONTRACT_SPECS: Record<string, BlueprintContractSpec> = {
  'cold-open-tension-arc': {
    structureArchetype: 'cold_open_tension',
    premiseRule:
      'Must center on a real high-stakes moment, countdown crisis, or near-disaster where failure had an immediate personal or client cost—not generic advice.',
    premisePromptQuestion:
      'What high-stakes crisis moment, deadline, or near-disaster kicks off your story?',
    premisePlaceholder:
      'e.g., Twelve minutes before a $5k client shoot, our primary audio recorder wiped every wireless track.',
    beat1HookRule:
      'Beat 1 MUST drop straight into the sensory crisis countdown in sentence one—zero hello, zero setup preamble.',
    requiredSlots: [
      {
        slotId: 'crisis_cold_open',
        label: 'Crisis Cold Open & Cost on the Line',
        question: 'What exact disaster moment happened—and what real money, time, or trust was on the line?',
        placeholder: 'e.g., 12 minutes before launch, checkout threw blank errors with 3 weeks of work riding on it.',
        powersBeats: [1, 2],
        isHookSlot: true,
        required: true,
        structuralRule: 'Must combine an urgent in-media-res scene and quantified stakes for Beats 1–2.',
      },
      {
        slotId: 'failed_first_fix',
        label: 'The Obvious Fix That Backfired',
        question: 'What first fix did you try under pressure—and why did it make things worse?',
        placeholder: 'e.g., Rolled back the theme wrapper, which silently killed every ad tracking pixel.',
        powersBeats: [3],
        isHookSlot: false,
        required: true,
        structuralRule: 'Must name a believable false fix and escalate the complication in Beat 3.',
      },
      {
        slotId: 'turn_and_loop_lesson',
        label: 'Unconventional Turn & Closing Loop',
        question: 'What unexpected move solved it, what proof confirmed it, and what 1-sentence lesson loops back?',
        placeholder: 'e.g., Bypassed checkout into a 1-click fallback -> 38 orders that night -> backup plans save you before go-live.',
        powersBeats: [4, 5],
        isHookSlot: false,
        required: true,
        structuralRule: 'Must state concrete numerical/visual proof and a crisp philosophical loop closing Beat 5.',
      },
    ],
  },
  'contrarian-myth-buster': {
    structureArchetype: 'myth_buster',
    premiseRule:
      'Must target a specific widely repeated rule or sacred habit in your niche that secretly hurts results—plus the sharper replacement rule.',
    premisePromptQuestion:
      'What popular piece of niche advice or sacred habit do you strongly disagree with?',
    premisePlaceholder:
      'e.g., Posting every single day ruins small creator accounts when you have zero trust or edit system yet.',
    beat1HookRule:
      'Beat 1 MUST bluntly refute the sacred myth in frame one so believers want to argue and skeptics pause.',
    requiredSlots: [
      {
        slotId: 'sacred_cow_myth',
        label: 'The Sacred Myth & Why People Repeat It',
        question: 'What common rule are you calling out—and why do smart creators keep repeating it?',
        placeholder: 'e.g., "Post daily to grow" — big accounts preach it only because they already have editors.',
        powersBeats: [1, 2],
        isHookSlot: true,
        required: true,
        structuralRule: 'Beat 1 refutes the myth directly; Beat 2 steel-mans why people fall for it.',
      },
      {
        slotId: 'observable_breakdown',
        label: 'The Logic / Retention Breakdown',
        question: 'What observable breakdown happens when someone actually follows that bad rule?',
        placeholder: 'e.g., Retention dips at 0:04, rushed edits throttle reach, and core followers stop clicking.',
        powersBeats: [3],
        isHookSlot: false,
        required: true,
        structuralRule: 'Must show cause-and-effect proof of why the myth fails in Beat 3.',
      },
      {
        slotId: 'replacement_rule_verdict',
        label: 'The Replacement Rule & Binary Debate',
        question: 'What clear rule replaces it—and what sharp closing stance invites comments?',
        placeholder: 'e.g., Two engineered uploads a week. One replayable post beats seven forgettable ones—disagree below.',
        powersBeats: [4, 5],
        isHookSlot: false,
        required: true,
        structuralRule: 'Must deliver an actionable alternative rule in Beat 4 and a crisp comment prompt in Beat 5.',
      },
    ],
  },
  'three-beat-visual-proof-breakdown': {
    structureArchetype: 'visual_proof_breakdown',
    premiseRule:
      'Must showcase an unmistakable visual before-and-after transformation unlocked by 3 concrete, actionable steps or levers.',
    premisePromptQuestion:
      'What clear before-and-after transformation or craft upgrade can you show visually in frame one?',
    premisePlaceholder:
      'e.g., Turning harsh overhead kitchen light into a soft tungsten film frame using one paper lantern and 3 tweaks.',
    beat1HookRule:
      'Beat 1 MUST put the visual before/after result on screen immediately while stating the tight constraint.',
    requiredSlots: [
      {
        slotId: 'before_after_proof',
        label: 'Frame-One Before & After Result',
        question: 'What stark transformation (and tight constraint like budget/gear/time) opens Beat 1?',
        placeholder: 'e.g., Flat grey bedroom wall turned into a $3k studio look with one cheap paper lantern.',
        powersBeats: [1],
        isHookSlot: true,
        required: true,
        structuralRule: 'Beat 1 must anchor immediate visual contrast and tight constraint.',
      },
      {
        slotId: 'three_craft_levers',
        label: 'The 3 Specific Craft Levers',
        question: 'What exact Steps 1, 2, and 3 (settings, angles, materials, or nuance) create that result?',
        placeholder: 'e.g., 1) Kill ceiling bulbs & 45° key, 2) Hang black duveteen negative fill, 3) Warm 2200K rim lamp.',
        powersBeats: [2, 3, 4],
        isHookSlot: false,
        required: true,
        structuralRule: 'Must break down 3 numbered concrete tweaks across Beats 2, 3, and 4.',
      },
      {
        slotId: 'checklist_keyword_cta',
        label: 'Save / DM Resource Deliverable',
        question: 'What schematic, diagram, preset, or checklist can viewers save or comment a keyword for?',
        placeholder: 'e.g., Comment "LIGHT" for the 3-piece lighting diagram & bulb wattage sheet.',
        powersBeats: [5],
        isHookSlot: false,
        required: false,
        structuralRule: 'Optional crisp closing resource CTA matching Beat 5.',
      },
    ],
  },
  'i-tried-x-so-you-dont-have-to': {
    structureArchetype: 'experiment_verdict',
    premiseRule:
      'Must be a concrete, repeatable real-world experiment, constraint, or time-bound test ("I did X for Y days / with Z restriction") yielding an objective outcome—NEVER generic filming tips.',
    premisePromptQuestion:
      'What specific experiment, constraint, or test do you want to run?',
    premisePlaceholder:
      'e.g., I shot 30 Reels on a cracked old phone under office fluorescents to test if pacing beats camera gear.',
    beat1HookRule:
      'Beat 1 MUST name the exact sacrificial experiment, numeric constraint/timeframe, and why the viewer benefits—zero generic opening commentary.',
    requiredSlots: [
      {
        slotId: 'experiment_commitment',
        label: 'The Experiment & Opening Commitment',
        question: 'What exact experiment, duration/count constraint, and baseline rules did you commit to?',
        placeholder: 'e.g., Posted 30 Reels on an old iPhone in bad light—same niche, same time, zero external lights.',
        powersBeats: [1, 2],
        isHookSlot: true,
        required: true,
        structuralRule: 'Beat 1 states the exact test + stakes ("I tried X so you don\'t have to"); Beat 2 locks fair baseline rules.',
      },
      {
        slotId: 'ugly_middle_dip',
        label: 'The Ugly Middle Dip & Temptation to Quit',
        question: 'What went embarrassingly wrong halfway through the test that nearly made you abandon the rules?',
        placeholder: 'e.g., By Day 12 footage looked awful, views stalled at 400, and comments mocked the echo.',
        powersBeats: [3],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beat 3 must capture authentic mid-test failure metrics or friction without jumping straight to the verdict.',
      },
      {
        slotId: 'honest_verdict',
        label: 'The Breakout Shift & Honest Verdict',
        question: 'What tiny mid-test pivot changed the numbers—and what is your unfiltered 1-sentence verdict?',
        placeholder: 'e.g., Stood facing a window on Reel 19 -> two hit 90K. Verdict: gear only amplifies retention once hooks work.',
        powersBeats: [4, 5],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beat 4 isolates the variable that flipped outcomes; Beat 5 delivers an honest verdict on who should try it.',
      },
    ],
  },
  'mistake-to-shift-confession': {
    structureArchetype: 'mistake_confession',
    premiseRule:
      'Must own a specific costly personal/client mistake candidly, expose the internal excuse that caused it, and establish a non-negotiable new rule.',
    premisePromptQuestion:
      'What real mistake, painful loss, or expensive blind spot are you willing to own candidly?',
    premisePlaceholder:
      'e.g., I cost a client $8,000 in wasted shoots because I was too polite to challenge a weak offer early.',
    beat1HookRule:
      'Beat 1 MUST deliver the unvarnished self-callout with concrete stakes in sentence one—no soft disclaimers.',
    requiredSlots: [
      {
        slotId: 'confession_and_excuse',
        label: 'The Confession & Internal Excuse',
        question: 'What costly mistake did you make—and what polite comfort trap made you ignore warning signs?',
        placeholder: 'e.g., Wasted $8k shooting a broken offer because I told myself I was "being easy to work with."',
        powersBeats: [1, 2],
        isHookSlot: true,
        required: true,
        structuralRule: 'Beat 1 confesses the tangible mistake; Beat 2 names the internal rationalization.',
      },
      {
        slotId: 'consequence_hit',
        label: 'When the Bill Came Due',
        question: 'What exact fallout proved the fear came true anyway?',
        placeholder: 'e.g., Campaign launched to zero conversions and I lost the retainer anyway with a bruised reputation.',
        powersBeats: [3],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beat 3 must show the painful real-world cost cleanly.',
      },
      {
        slotId: 'non_negotiable_shift',
        label: 'New Non-Negotiable Boundary & Closing Truth',
        question: 'What permanent system/rule did you install—and what sharp closing truth sticks without a pitch?',
        placeholder: 'e.g., Mandatory Day-1 red-flag audit before touching a camera. Polite agreement never protects a client.',
        powersBeats: [4, 5],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beat 4 states the repeatable boundary; Beat 5 delivers clean-cut wisdom.',
      },
    ],
  },
  'thirty-second-micro-fix': {
    structureArchetype: 'micro_fix_loop',
    premiseRule:
      'Must isolate one specific annoying friction viewers recognize immediately, reveal exact dial/setting numbers, show live A/B proof, and loop fast in ~20s.',
    premisePromptQuestion:
      'What annoying daily friction or technical snag can you solve in 20 seconds flat?',
    premisePlaceholder:
      'e.g., Fixing hollow bathroom-sounding voiceovers in 15 seconds with three exact EQ sliders.',
    beat1HookRule:
      'Beat 1 MUST call out the unmistakable everyday symptom in <= 15 words while showing the flaw immediately.',
    requiredSlots: [
      {
        slotId: 'symptom_callout',
        label: 'Instant Symptom Callout',
        question: 'What frustrating everyday flaw does your viewer recognize within 2 seconds?',
        placeholder: 'e.g., Your crisp microphone still sounds hollow like a bathroom when you hit record.',
        powersBeats: [1],
        isHookSlot: true,
        required: true,
        structuralRule: 'Must name the concrete observable symptom rapidly in Beat 1.',
      },
      {
        slotId: 'exact_tweak_and_ab',
        label: 'Exact Settings Fix & Live A/B Proof',
        question: 'What exact button, numbers, or physical step fixes it—and how will viewers see/hear the instant A/B?',
        placeholder: 'e.g., High-pass 90Hz, dip 400Hz by -3dB, attenuation 35% -> before-vs-after vocal toggle.',
        powersBeats: [2, 3],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beat 2 states exact repeatable specs/values; Beat 3 triggers immediate A/B comparison proof.',
      },
      {
        slotId: 'replay_loop_bridge',
        label: 'Seamless Replay Bridge (Optional)',
        question: 'How should the final 3–5 words bridge directly back into Beat 1’s opening line?',
        placeholder: 'e.g., Save this preset once—and remember— [loops to: if your voiceover still sounds...]',
        powersBeats: [4],
        isHookSlot: false,
        required: false,
        structuralRule: 'Optional circular loop bridge closing Beat 4 back to Beat 1 word one.',
      },
    ],
  },
  'pov-walk-and-talk-monologue': {
    structureArchetype: 'pov_monologue',
    premiseRule:
      'Must feel like an unfiltered voice-memo realization on the move—specific lived scene, mental reframe, and one grounded rule for tomorrow morning.',
    premisePromptQuestion:
      'What candid real-life thought just hit you that feels like an honest voice memo to a peer?',
    premisePlaceholder:
      'e.g., Nobody talks about how disorienting the first quiet Monday after leaving a safety-net job feels.',
    beat1HookRule:
      'Beat 1 MUST drop mid-thought in conversational first-person without "hey guys" or polished creator stiffness.',
    requiredSlots: [
      {
        slotId: 'mid_stride_thought',
        label: 'Candid Opening Thought & Lived Scene',
        question: 'What blunt emotional insight hits in frame one—and what specific sensory scene makes it relatable?',
        placeholder: 'e.g., Leaving safety feels lonely; Monday at 9am nobody pings you and structure is suddenly on you.',
        powersBeats: [1, 2],
        isHookSlot: true,
        required: true,
        structuralRule: 'Beats 1–2 combine intimate candor with a specific day/time scene snapshot.',
      },
      {
        slotId: 'the_reframe',
        label: 'The Reframe That Unlocked Clarity',
        question: 'What mental shift shrunk the overwhelm into forward momentum?',
        placeholder: 'e.g., Shrunk the scoreboard from "does this year work" to "did today ship one honest piece."',
        powersBeats: [3],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beat 3 releases narrative tension with a sharp, bookmarkable reframe.',
      },
      {
        slotId: 'morning_rule_signoff',
        label: 'Practical Morning Rule & Warm Sign-Off (Optional)',
        question: 'What small practical habit proves this tomorrow—and who needs the closing reassurance?',
        placeholder: 'e.g., 20 minutes building before opening any inbox. If you’re in week one, keep walking.',
        powersBeats: [4, 5],
        isHookSlot: false,
        required: false,
        structuralRule: 'Grounds philosophy in Beat 4 morning action and speaks directly to viewers in Beat 5.',
      },
    ],
  },
  'amateur-vs-pro-split-screen': {
    structureArchetype: 'amateur_vs_pro',
    premiseRule:
      'Must compare two same-budget or identical-tool executions (Amateur vs. Pro) and isolate 3 tactile craft differences.',
    premisePromptQuestion:
      'What same-budget Amateur vs. Pro comparison lets you train your audience’s taste side by side?',
    premisePlaceholder:
      'e.g., Two $0 talking-head frames in the exact same room—why one feels like a commercial and one feels noisy.',
    beat1HookRule:
      'Beat 1 MUST pose the split-screen contrast riddle immediately ("Same gear, same cost—why does Pro look sharper?").',
    requiredSlots: [
      {
        slotId: 'dual_panel_comparison',
        label: 'The Same-Budget Split-Screen Premise',
        question: 'What two identical-budget examples sit side by side in Beat 1?',
        placeholder: 'e.g., Two $0 bedroom clips shot on the exact same phone camera.',
        powersBeats: [1],
        isHookSlot: true,
        required: true,
        structuralRule: 'Beat 1 locks immediate visual comparison parity so skill is the only variable.',
      },
      {
        slotId: 'three_upgrade_contrasts',
        label: 'The 3 Amateur-vs-Pro Differences',
        question: 'What exact 3 contrasts (e.g., space/composition, clutter/signal, rhythm/timing) separate them?',
        placeholder: 'e.g., 1) 4ft off wall at chest height, 2) Strip neon glare clutter, 3) Audio J-cuts instead of choppy gaps.',
        powersBeats: [2, 3, 4],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beats 2, 3, and 4 dissect 3 contrasting Amateur failures vs. Pro upgrades.',
      },
      {
        slotId: 'pocket_checklist_cta',
        label: 'Steal-the-Setup Checklist CTA (Optional)',
        question: 'What pocket checklist or audit template can viewers grab via keyword?',
        placeholder: 'e.g., Comment "PRO" for my 5-point before-you-record framing checklist.',
        powersBeats: [5],
        isHookSlot: false,
        required: false,
        structuralRule: 'Optional crisp lead magnet CTA anchored to the Pro standard.',
      },
    ],
  },
  'the-three-level-ladder': {
    structureArchetype: 'three_level_ladder',
    premiseRule:
      'Must benchmark one recognizable craft skill cleanly across Level 1 (rookie habit), Level 2 (competent ceiling), and Level 3 (mastery).',
    premisePromptQuestion:
      'What craft skill in your niche splits sharply into Level 1 rookie, Level 2 solid, and Level 3 master?',
    premisePlaceholder:
      'e.g., Short-form opening hooks: why 90% stall at Level 1 and what separates Level 3.',
    beat1HookRule:
      'Beat 1 MUST announce the 3-level benchmark ladder immediately so viewers self-diagnose where they stand.',
    requiredSlots: [
      {
        slotId: 'ladder_skill_premise',
        label: 'The Skill Being Benchmarked',
        question: 'What exact skill splits into Level 1, 2, and 3—and why do most people stall early?',
        placeholder: 'e.g., Client discovery calls—90% stay stuck pitching deliverables in Level 1.',
        powersBeats: [1],
        isHookSlot: true,
        required: true,
        structuralRule: 'Beat 1 introduces the explicit 3-tier benchmark promise cleanly.',
      },
      {
        slotId: 'levels_one_to_three',
        label: 'Exact Examples for Level 1, Level 2 & Level 3',
        question: 'What does each rung sound or look like verbatim—from Level 1 mistake to Level 2 ceiling to Level 3 mastery?',
        placeholder: 'e.g., L1: generic hello; L2: decent curiosity headline (bounces at 9s); L3: live visual contradiction + stakes.',
        powersBeats: [2, 3, 4],
        isHookSlot: false,
        required: true,
        structuralRule: 'Must contrast concrete Level 1, Level 2, and Level 3 executions across Beats 2, 3, and 4.',
      },
      {
        slotId: 'self_score_cta',
        label: '1 · 2 · 3 Benchmark Question (Optional)',
        question: 'How should viewers self-score themselves in the comments in Beat 5?',
        placeholder: 'e.g., Be honest—which level showed up in your last post: 1, 2, or 3?',
        powersBeats: [5],
        isHookSlot: false,
        required: false,
        structuralRule: 'Low-friction single-digit comment prompt in Beat 5.',
      },
    ],
  },
  'open-loop-mystery-seamless-loop': {
    structureArchetype: 'open_loop_mystery',
    premiseRule:
      'Must plant a concrete mysterious visual clue or counter-intuitive detail in Beat 1, build tension before explaining it, unlock the simple answer in Beat 4, and loop to word one.',
    premisePromptQuestion:
      'What specific odd visual detail, cue, or overlooked mechanism creates an irresistible mystery?',
    premisePlaceholder:
      'e.g., Why taping an upside-down red sticky note beside our lens saved a $50,000 commercial shoot.',
    beat1HookRule:
      'Beat 1 MUST spotlight the unexplained physical detail or anomaly immediately with huge implied stakes—never spoil the answer in Beat 1.',
    requiredSlots: [
      {
        slotId: 'mystery_object_hook',
        label: 'The Odd Detail Open Loop',
        question: 'What strange visual object or metric detail kicks off the mystery—and what big outcome depended on it?',
        placeholder: 'e.g., An upside-down red sticky note taped on our matte box saved a $50k shoot from flopping.',
        powersBeats: [1, 2],
        isHookSlot: true,
        required: true,
        structuralRule: 'Beat 1 plants the unexplained visual clue; Beat 2 sets wider red-herring context without spoiling.',
      },
      {
        slotId: 'escalating_complication',
        label: 'Escalating Tension / Why It Mattered',
        question: 'What escalating on-set failure or metric stall made solving that mystery urgent?',
        placeholder: 'e.g., Lead talent froze after Beat 1 repeatedly; lighting and prompter were spotless, yet pacing felt dead.',
        powersBeats: [3],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beat 3 deepens mystery stakes without revealing the secret early.',
      },
      {
        slotId: 'mystery_unlock_loop',
        label: 'The Unlock Reveal & Circular Ending',
        question: 'What unexpected simple fix unlocks the mystery—and how does your last phrase glide back into word one?',
        placeholder: 'e.g., Note simply said "pause + smirk" -> scaled all quarter -> "...is why you should always [notice that note]"',
        powersBeats: [4, 5],
        isHookSlot: false,
        required: true,
        structuralRule: 'Beat 4 pays off the Beat 1 object cleanly; Beat 5 loops syntactically to Beat 1.',
      },
    ],
  },
};

export function compileProvenBlueprintContract(
  blueprint: ProvenScriptBlueprint
): StructureContract {
  const spec = BLUEPRINT_CONTRACT_SPECS[blueprint.id];

  const beatPlan: StructureBeatPlanItem[] = blueprint.beats.map((b, idx) => {
    const nextBeat = blueprint.beats[idx + 1];
    return {
      index: idx + 1,
      label: b.label,
      timeRange: b.timeRange,
      structuralJob: b.retentionPsychology,
      transitionToNext: nextBeat
        ? `Advance seamlessly from ${b.label} into ${nextBeat.label} (${nextBeat.timeRange}).`
        : blueprint.endingStyle === 'loop_to_hook'
          ? 'Bridge final words seamlessly back into Beat 1’s opening line.'
          : 'Deliver decisive narrative closure aligned with video goal.',
      targetWordShare: b.durationPct / 100,
      forbiddenDrift:
        idx === 0
          ? spec?.beat1HookRule ||
            `Must execute ${blueprint.retentionHookMechanic}; do not soften with warm-up greetings.`
          : `Do not prematurely answer downstream beats or drift from "${b.label}".`,
    };
  });

  if (spec) {
    const fallbackSlots = spec.requiredSlots;
    const base: StructureContract = {
      contractId: `bp_${blueprint.id}`,
      sourceType: 'blueprint',
      structureName: blueprint.name,
      structureArchetype: spec.structureArchetype,
      premiseRule: spec.premiseRule,
      premisePromptQuestion: spec.premisePromptQuestion,
      premisePlaceholder: spec.premisePlaceholder,
      beat1HookRule: spec.beat1HookRule,
      requiredSlots: fallbackSlots,
      beatPlan,
    };
    return normalizeStructureContract(base, base);
  }

  // Generic deterministic fallback for any newly added blueprint
  const genericContract: StructureContract = {
    contractId: `bp_${blueprint.id}`,
    sourceType: 'blueprint',
    structureName: blueprint.name,
    structureArchetype: slugifySlotId(blueprint.id, 'proven_blueprint'),
    premiseRule: blueprint.whyItWorks,
    premisePromptQuestion: `What specific topic or story fits the "${blueprint.name}" structure?`,
    premisePlaceholder: blueprint.beats[0]?.adaptPlaceholder || 'Enter your concrete premise...',
    beat1HookRule: `Beat 1 (${blueprint.beats[0]?.label || 'Opening'}) MUST execute ${blueprint.retentionHookMechanic}.`,
    requiredSlots: [
      {
        slotId: 'opening_hook_premise',
        label: blueprint.beats[0]?.label || 'Opening Hook Commitment',
        question: blueprint.beats[0]?.adaptQuestion || 'What specific hook opens Beat 1?',
        placeholder: blueprint.beats[0]?.adaptPlaceholder || 'Concrete opening specifics...',
        powersBeats: [1],
        isHookSlot: true,
        required: true,
        structuralRule: blueprint.beats[0]?.retentionPsychology || 'Must establish Beat 1 hook tension.',
      },
      {
        slotId: 'core_turn_mechanism',
        label: blueprint.beats[Math.min(2, blueprint.beats.length - 1)]?.label || 'Core Mechanism',
        question:
          blueprint.beats[Math.min(2, blueprint.beats.length - 1)]?.adaptQuestion ||
          'What key turn, breakdown, or obstacle drives the middle?',
        placeholder:
          blueprint.beats[Math.min(2, blueprint.beats.length - 1)]?.adaptPlaceholder ||
          'Concrete proof, step, or tension...',
        powersBeats:
          blueprint.beats.length > 3
            ? [2, 3]
            : [Math.min(2, blueprint.beats.length)],
        isHookSlot: false,
        required: true,
        structuralRule: 'Drives middle progression without repeating Beat 1.',
      },
      {
        slotId: 'payoff_verdict',
        label: blueprint.beats[blueprint.beats.length - 1]?.label || 'Payoff & Closing',
        question:
          blueprint.beats[blueprint.beats.length - 1]?.adaptQuestion ||
          'What final verdict or closing line completes the arc?',
        placeholder:
          blueprint.beats[blueprint.beats.length - 1]?.adaptPlaceholder ||
          'Specific closing payoff...',
        powersBeats:
          blueprint.beats.length >= 4
            ? [blueprint.beats.length - 1, blueprint.beats.length]
            : [blueprint.beats.length],
        isHookSlot: false,
        required: true,
        structuralRule: 'Resolves open tension and ties directly back to Beat 1.',
      },
    ],
    beatPlan,
  };

  return normalizeStructureContract(genericContract, genericContract);
}

export function compileProvenBlueprintByIdContract(
  blueprintId: string | null | undefined
): StructureContract | null {
  const bp = getProvenScriptBlueprintById(blueprintId);
  return bp ? compileProvenBlueprintContract(bp) : null;
}

/**
 * Deterministic zero-AI fallback builder for Vault Reels or pasted Custom Structures
 * so structure compilation succeeds cleanly even when Gemini is unavailable or times out.
 */
export function buildFallbackStructureContractFromSource(params: {
  sourceType: 'vault_reel' | 'custom_reference';
  referenceReel?: BriefReferenceReelInput | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  customStructureText?: string;
}): StructureContract {
  const { sourceType, referenceReel, referenceBlueprint, customStructureText } = params;

  if (sourceType === 'vault_reel') {
    const skeleton = Array.isArray(referenceBlueprint?.beatSkeleton)
      ? referenceBlueprint.beatSkeleton
      : [];
    const deepBeats = Array.isArray(referenceReel?.deepAnalysis?.beats)
      ? referenceReel.deepAnalysis.beats
      : [];
    const totalDur = referenceReel?.durationSec || referenceBlueprint?.recommendedDurationSec || 45;

    const beatPlan: StructureBeatPlanItem[] =
      skeleton.length >= 2
        ? skeleton.slice(0, 6).map((b, idx) => {
            const pct = Math.max(0.08, b.wordRatio || b.durationRatio || 1 / skeleton.length);
            const approxStart = Math.round((idx / skeleton.length) * totalDur);
            const approxEnd = Math.round(((idx + 1) / skeleton.length) * totalDur);
            return {
              index: idx + 1,
              label: cleanContractText(b.label, 70) || `Beat ${idx + 1}`,
              timeRange: `${approxStart}–${Math.max(approxStart + 2, approxEnd)}s`,
              structuralJob:
                cleanContractText(b.purpose || b.emotionalShift, 220) ||
                'Execute this reference beat’s structural shift cleanly for your niche.',
              transitionToNext:
                idx === skeleton.length - 1
                  ? 'Land crisp final resolution.'
                  : 'Maintain pacing momentum into the next reference beat.',
              targetWordShare: pct,
              forbiddenDrift: 'Never copy the reference creator’s handle, niche nouns, or verbatim phrasing.',
            };
          })
        : deepBeats.length >= 2
          ? deepBeats.slice(0, 6).map((b, idx) => ({
              index: idx + 1,
              label: cleanContractText(b.label || `Beat ${idx + 1}`, 70),
              timeRange: `${b.startSec}–${Math.max(b.startSec + 1, b.endSec)}s`,
              structuralJob:
                cleanContractText(b.retentionRole || b.summary, 220) ||
                'Mirror this section’s retention shift in the creator’s own topic.',
              transitionToNext: 'Advance briskly without recap filler.',
              targetWordShare: 1 / deepBeats.slice(0, 6).length,
              forbiddenDrift: 'Never parrot reference examples or filler greetings.',
            }))
          : [
              {
                index: 1,
                label: 'Pattern-Match Opening Hook',
                timeRange: '0–4s',
                structuralJob:
                  cleanContractText(
                    referenceBlueprint?.hook?.whyItStopsScroll ||
                      referenceBlueprint?.hookMechanic ||
                      'Trigger immediate scroll-stop curiosity matching the reference pacing.',
                    220
                  ),
                transitionToNext: 'Expand tension directly into context without greeting.',
                targetWordShare: 0.16,
                forbiddenDrift: 'No generic intro greeting or slow wind-up.',
              },
              {
                index: 2,
                label: 'Context & Core Escalation',
                timeRange: '4–18s',
                structuralJob: 'Deliver concrete proof, stakes, or tension matching reference cadence.',
                transitionToNext: 'Pivot sharply toward the turning insight.',
                targetWordShare: 0.36,
                forbiddenDrift: 'Do not stay abstract—ground in concrete specifics.',
              },
              {
                index: 3,
                label: 'Pivot / Key Mechanism',
                timeRange: '18–32s',
                structuralJob: 'Reveal the core insight or proof shift that rewards staying past midpoint.',
                transitionToNext: 'Compress cleanly into the closing beat.',
                targetWordShare: 0.32,
                forbiddenDrift: 'Avoid repeating Beat 1 phrasing.',
              },
              {
                index: 4,
                label: 'Resolution & CTA Loop',
                timeRange: `32–${Math.max(35, totalDur)}s`,
                structuralJob:
                  cleanContractText(referenceBlueprint?.cta?.wordingPattern, 200) ||
                  'Close cleanly on a memorable punchline or save-worthy takeaway.',
                transitionToNext: 'End cleanly on peak impact.',
                targetWordShare: 0.16,
                forbiddenDrift: 'No generic "like and follow for part 2" fluff.',
              },
            ];

    const hookMech =
      cleanContractText(
        referenceBlueprint?.hook?.mechanicType ||
          referenceBlueprint?.hookMechanic ||
          referenceReel?.deepAnalysis?.hookMechanic?.type ||
          'Scroll-Stop Hook Callout',
        120
      ) || 'Opening Hook Callout';
    const beat1Label = beatPlan[0]?.label || 'Opening Hook';
    const beat2Label = beatPlan[1]?.label || '';
    const structureName = referenceReel?.creatorHandle
      ? `Adapted @${referenceReel.creatorHandle.replace(/^@+/, '')} Pattern`
      : cleanContractText(referenceReel?.title, 80) || 'Adapted Reel Structure';

    const beatCount = beatPlan.length;
    const midBeat = Math.min(beatCount, 2);
    const lateBeat = Math.max(midBeat, Math.min(beatCount, beatCount - 1));

    const draft: StructureContract = {
      contractId: `vault_${cleanContractText(referenceReel?.shortcode || referenceReel?.id || 'reel', 40)}`,
      sourceType: 'vault_reel',
      structureName,
      structureArchetype: 'vault_adaptation',
      premiseRule: `Must mirror the "${hookMech}" retention engine from the reference reel while translating 100% into your own niche topic.`,
      premisePromptQuestion: 'What specific topic, story, or demonstration from your niche fits this reel’s pacing?',
      premisePlaceholder:
        'e.g., How I diagnosed why client Reels die at 0:04 using a simple audio cut audit.',
      beat1HookRule: beat2Label
        ? `Beat 1 (${beat1Label}) MUST cover ONLY the opening "${hookMech}" hook/callout in <= 18 spoken words — save "${beat2Label}" strictly for Beat 2.`
        : `Beat 1 (${beat1Label}) MUST mirror the reference’s "${hookMech}" opening energy in <= 18 spoken words—never mention the reference creator.`,
      requiredSlots: [
        {
          slotId: 'adapted_hook_tension',
          label: 'Beat 1 Hook Adaptation',
          question: `What opening claim, visual contrast, or tension mirrors "${hookMech}" for your topic?`,
          placeholder: 'e.g., Most creators blame the algorithm at 0:04—when one silent audio gap causes the swipe.',
          powersBeats: [1],
          isHookSlot: true,
          required: true,
          structuralRule: `Must execute ${hookMech} in Beat 1 in the user’s own voice.`,
        },
        {
          slotId: 'core_proof_evidence',
          label: 'Middle Proof / Turning Shift',
          question: 'What real example, metric, or mechanism drives the middle beats forward?',
          placeholder: 'e.g., Trimming 0.6s dead air before the breath lifted 3-second hold from 41% to 68%.',
          powersBeats: Array.from(new Set([midBeat, lateBeat])),
          isHookSlot: false,
          required: true,
          structuralRule: 'Supplies specific niche evidence so middle beats never sound generic.',
        },
        {
          slotId: 'closing_takeaway_cta',
          label: 'Payoff & Closing Angle (Optional)',
          question: 'What final verdict, takeaway, or low-friction CTA seals the ending?',
          placeholder: 'e.g., Comment "PACING" if you want my 3-cut timing template.',
          powersBeats: [beatCount],
          isHookSlot: false,
          required: false,
          structuralRule: 'Drives clean final closure aligned with the reference rhythm.',
        },
      ],
      beatPlan,
    };
    return normalizeStructureContract(draft, draft);
  }

  // custom_reference fallback: extract clean structural lines if pasted
  const rawLines = String(customStructureText || '')
    .split(/\r?\n+/)
    .map((l) => cleanContractText(l.replace(/^[\d\-*•.)\]]+\s*/, ''), 140))
    .filter((l) => l.length >= 4)
    .slice(0, 6);

  const beatCount = Math.max(3, Math.min(6, rawLines.length || 4));
  const beatLabels =
    rawLines.length >= 3
      ? rawLines.slice(0, beatCount)
      : ['Opening Hook', 'Stakes & Setup', 'Core Turn / Proof', 'Payoff & Close'].slice(0, beatCount);

  const beatPlan: StructureBeatPlanItem[] = beatLabels.map((lbl, idx) => ({
    index: idx + 1,
    label: lbl.slice(0, 64),
    timeRange: `${idx * 10}–${(idx + 1) * 10}s`,
    structuralJob: `Execute the structural function of "${lbl.slice(0, 64)}" clearly in your own words.`,
    transitionToNext:
      idx === beatLabels.length - 1
        ? 'Close decisively on impact.'
        : 'Lead naturally into the next pasted beat.',
    targetWordShare: 1 / beatLabels.length,
    forbiddenDrift: 'Never copy example names verbatim from your pasted reference.',
  }));

  const draft: StructureContract = {
    contractId: `custom_${Date.now().toString(36)}`,
    sourceType: 'custom_reference',
    structureName: 'Custom Structure Contract',
    structureArchetype: 'custom_structure',
    premiseRule:
      'Must match the narrative arc and progression implied by your pasted custom script or outline.',
    premisePromptQuestion:
      'What specific topic or story of yours do you want to pour into this custom structure?',
    premisePlaceholder:
      'e.g., Applying this structure to explain why simple lighting beats expensive lenses.',
    beat1HookRule: `Beat 1 (${beatPlan[0].label}) MUST honor the exact opening tension pattern of your pasted reference.`,
    requiredSlots: [
      {
        slotId: 'custom_opening_hook',
        label: `Opening Hook (${beatPlan[0].label})`,
        question: 'What concrete opening premise or hook kicks off Beat 1 of your custom structure?',
        placeholder: 'e.g., Your exact Beat 1 claim, contrast, or story opening...',
        powersBeats: [1],
        isHookSlot: true,
        required: true,
        structuralRule: 'Locks Beat 1 opening tension to match the custom outline.',
      },
      {
        slotId: 'custom_middle_pivot',
        label: 'Core Middle Turn & Specifics',
        question: 'What core example, friction, or evidence powers the middle beats of this structure?',
        placeholder: 'e.g., The real numbers, mistake, or before/after evidence inside the body...',
        powersBeats:
          beatPlan.length >= 3
            ? Array.from({ length: beatPlan.length - 2 }, (_, i) => i + 2)
            : [2],
        isHookSlot: false,
        required: true,
        structuralRule: 'Supplies concrete substance for the middle beats.',
      },
      {
        slotId: 'custom_ending_payoff',
        label: `Ending & Payoff (${beatPlan[beatPlan.length - 1].label})`,
        question: 'What closing payoff, lesson, or CTA lands in the final beat?',
        placeholder: 'e.g., Your 1-line takeaway or save/comment callout...',
        powersBeats: [beatPlan.length],
        isHookSlot: false,
        required: false,
        structuralRule: 'Completes the pasted custom arc cleanly.',
      },
    ],
    beatPlan,
  };

  return normalizeStructureContract(draft, draft);
}
