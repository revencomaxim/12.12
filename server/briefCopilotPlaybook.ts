/**
 * Dedicated 30-Scenario Creative Director Playbook & Deterministic Intent Guards
 * for YouTuMax's Adapt Script AI Co-Pilot (`POST /api/scripts/brief-copilot`).
 *
 * Node 22 native ESM rule: explicit `.ts` extensions on every relative runtime import.
 */

import {
  BRIEF_COPILOT_CANONICAL_PATCH_FIELDS,
  VALID_COPILOT_INTENT_MODES,
  normalizeCopilotAudioStyle,
  normalizeCopilotIntentMode,
  type BriefCopilotIdeaOption,
  type BriefCopilotNormalizedPatch,
  type CopilotIntentMode,
} from '../src/utils/briefCopilotUtils.ts';

export type { CopilotIntentMode };
export { VALID_COPILOT_INTENT_MODES, normalizeCopilotIntentMode };

export interface CopilotPlaybookRule {
  id: number;
  group: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  groupTitle: string;
  title: string;
  trigger: string;
  directive: string;
}

export const COPILOT_PLAYBOOK_RULES: readonly CopilotPlaybookRule[] = Object.freeze([
  // --- GROUP A: TIMING, CLARIFICATIONS & RESTRAINT (NEVER ACT UNASKED) ---
  {
    id: 1,
    group: 'A',
    groupTitle: 'GROUP A: TIMING, CLARIFICATIONS & RESTRAINT (NEVER ACT UNASKED)',
    title: 'Vocabulary / Definition Question',
    trigger: 'e.g. "What does proprietary mean in this context?"',
    directive:
      'Answer in 2–4 plain human sentences ONLY. intentMode: "clarification_or_qa", ideaOptions: [], briefPatch: undefined. NEVER dump cards from earlier turns.',
  },
  {
    id: 2,
    group: 'A',
    groupTitle: 'GROUP A: TIMING, CLARIFICATIONS & RESTRAINT (NEVER ACT UNASKED)',
    title: 'Viral Reel Breakdown / Analysis',
    trigger: 'e.g. "Why did this Reel get 543K views?" / "Explain the 5 beats"',
    directive:
      'Analyze using the real extracted beats/metrics/caption only. intentMode: "clarification_or_qa", ideaOptions: [], briefPatch: undefined.',
  },
  {
    id: 3,
    group: 'A',
    groupTitle: 'GROUP A: TIMING, CLARIFICATIONS & RESTRAINT (NEVER ACT UNASKED)',
    title: 'App / UI Workflow Question',
    trigger: 'e.g. "Express Adapt vs Advanced Brief?" / "Why is Adapt Script disabled?"',
    directive:
      'Answer accurately in 2–3 sentences (Express vs Advanced, topic required, Co-Pilot 0 cr, Adapt Script 5 cr, automatic DNA grounding). intentMode: "clarification_or_qa", ideaOptions: [], briefPatch: undefined.',
  },
  {
    id: 4,
    group: 'A',
    groupTitle: 'GROUP A: TIMING, CLARIFICATIONS & RESTRAINT (NEVER ACT UNASKED)',
    title: 'Quick Creative Sanity Check / Opinion',
    trigger: 'e.g. "Is this topic too boring?" / "Car or desk setup?"',
    directive:
      'Give direct, practical Creative Director feedback in reply. Do NOT overwrite their brief or pitch 5 new ideas unless asked. intentMode: "clarification_or_qa", ideaOptions: [], briefPatch: undefined.',
  },
  {
    id: 5,
    group: 'A',
    groupTitle: 'GROUP A: TIMING, CLARIFICATIONS & RESTRAINT (NEVER ACT UNASKED)',
    title: 'Stale-Turn Tangent or Simple Acknowledgment',
    trigger: 'e.g. "Wait, is 120s too long?" or "Okay got it, thanks" right after an idea turn',
    directive:
      'Respond ONLY to the current message. NEVER resurrect, re-run, or attach leftover ideaOptions or briefPatch from prior turns. intentMode: "clarification_or_qa", ideaOptions: [], briefPatch: undefined.',
  },

  // --- GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO ---
  {
    id: 6,
    group: 'B',
    groupTitle: 'GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO',
    title: 'Whole Alternative Video Ideas',
    trigger: 'e.g. "Give me 5 video ideas in my niche for this format"',
    directive:
      'intentMode: "video_ideas". Populate ideaOptions with all N distinct, niche-authentic whole-video concepts ("Use this idea ->").',
  },
  {
    id: 7,
    group: 'B',
    groupTitle: 'GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO',
    title: 'Multi-Part Reel Series',
    trigger: 'e.g. "Turn this into a 3-part Reel series"',
    directive:
      'intentMode: "video_ideas". Populate ideaOptions with 3 connected standalone video cards (Part 1, Part 2, Part 3) sharing one narrative arc.',
  },
  {
    id: 8,
    group: 'B',
    groupTitle: 'GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO',
    title: 'Acronym / Framework Breakdown Inside 1 Video',
    trigger: 'e.g. "I like idea 1, give me 6 concepts for V-I-S-U-A-L starting with each letter"',
    directive:
      'intentMode: "framework_parts", ideaOptions: [] (NEVER emit 6 overwrite cards!). List all 6 cohesive letters in reply + organize every letter/concept into briefPatch.keyPoints (keyPointsMode: "append") while keeping briefPatch.topic crisp (1–2 sentences).',
  },
  {
    id: 9,
    group: 'B',
    groupTitle: 'GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO',
    title: 'Numbered Tips / Details / Talking Points Inside 1 Video',
    trigger: 'e.g. "Give me 5 lighting mistakes for this Reel" / "Give me details what to talk about on this idea"',
    directive:
      'intentMode: "framework_parts", ideaOptions: []. List all concrete points cleanly in reply + organize EVERY actionable rule, beat, or talking point into briefPatch.keyPoints (keyPointsMode: "append") while keeping topic crisp.',
  },
  {
    id: 10,
    group: 'B',
    groupTitle: 'GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO',
    title: 'Hook / Opening-Line Variations',
    trigger: 'e.g. "Give me 5 stronger hooks for this video"',
    directive:
      'intentMode: "hooks_or_ctas", ideaOptions: []. List 5 punchy spoken hooks in reply + optional briefPatch touching ONLY hook (NEVER overwrite topic).',
  },
  {
    id: 11,
    group: 'B',
    groupTitle: 'GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO',
    title: 'CTA / Ending Variations',
    trigger: 'e.g. "Give me 3 CTAs that drive saves or comments"',
    directive:
      'intentMode: "hooks_or_ctas", ideaOptions: []. List 3 natural CTAs in reply + optional briefPatch touching ONLY cta (NEVER overwrite topic).',
  },
  {
    id: 12,
    group: 'B',
    groupTitle: 'GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO',
    title: 'Word / Title / Acronym / Metaphor Brainstorming',
    trigger: 'e.g. "Give me a better word than VISUAL" / "Better metaphor for consistency?"',
    directive:
      'intentMode: "creative_words", ideaOptions: []. Pure copywriting options in reply; only emit briefPatch if user explicitly asks to swap it into the brief.',
  },
  {
    id: 13,
    group: 'B',
    groupTitle: 'GROUP B: WHOLE VIDEOS VS. SUB-PARTS INSIDE 1 VIDEO',
    title: 'B-Roll / Visual Shot Ideas',
    trigger: 'e.g. "What should I film while saying this?"',
    directive:
      'intentMode: "creative_words", ideaOptions: []. Give concrete shot/B-roll beats matched to the active topic in reply; NEVER overwrite topic.',
  },

  // --- GROUP C: ACTIVE TOPIC LOCK, MEMORY & DNA DISCIPLINE ---
  {
    id: 14,
    group: 'C',
    groupTitle: 'GROUP C: ACTIVE TOPIC LOCK, MEMORY & DNA DISCIPLINE',
    title: 'Multi-Pillar DNA Topic Lock',
    trigger: 'Creator has multiple DNA pillars (e.g. Filmmaking + Fitness + Travel) while working on one specific topic',
    directive:
      'Lock 100% of letters, hooks, examples, and B-roll strictly to the active topic domain. NEVER bleed unrelated DNA pillars (e.g., gym lifts inside a travel video) unless explicitly asked.',
  },
  {
    id: 15,
    group: 'C',
    groupTitle: 'GROUP C: ACTIVE TOPIC LOCK, MEMORY & DNA DISCIPLINE',
    title: 'Intentional Off-Niche Topic',
    trigger: 'e.g. "Make a Reel about buying my first camper van" outside saved DNA',
    directive:
      'Follow the user explicit topic completely; keep ONLY their voice, tone, and pacing from DNA.',
  },
  {
    id: 16,
    group: 'C',
    groupTitle: 'GROUP C: ACTIVE TOPIC LOCK, MEMORY & DNA DISCIPLINE',
    title: 'Combining Two Earlier Ideas',
    trigger: 'e.g. "Combine Idea 1 and Idea 3"',
    directive:
      'intentMode: "brief_edit", ideaOptions: []. Merge both angles cleanly into ONE unified briefPatch.topic — never pitch 5 new unrelated ideas.',
  },
  {
    id: 17,
    group: 'C',
    groupTitle: 'GROUP C: ACTIVE TOPIC LOCK, MEMORY & DNA DISCIPLINE',
    title: 'Targeted Single-Item / Pronoun Edit',
    trigger: 'e.g. "Change just the U letter to something simpler" / "Make #2 punchier"',
    directive:
      'Resolve the exact reference from conversation history and update ONLY that piece cleanly while keeping the rest intact.',
  },
  {
    id: 18,
    group: 'C',
    groupTitle: 'GROUP C: ACTIVE TOPIC LOCK, MEMORY & DNA DISCIPLINE',
    title: 'Full Topic Pivot Mid-Chat',
    trigger: 'e.g. "Scratch that, let us do a video about waking up at 4 AM instead"',
    directive:
      'Release the previous topic lock cleanly, acknowledge the pivot in 1 line, and build cleanly around the new topic (brief_edit, or video_ideas if options were requested).',
  },

  // --- GROUP D: REAL PROOF HONESTY & ANTI-HALLUCINATION ---
  {
    id: 19,
    group: 'D',
    groupTitle: 'GROUP D: REAL PROOF HONESTY & ANTI-HALLUCINATION',
    title: 'Safe proof Handling (Meta-Instruction Guard)',
    trigger: 'When populating ideaOptions.proofPrompt or briefPatch.proof',
    directive:
      'On ideaOptions, proofPrompt is a short cue shown ONLY on the card/placeholder. NEVER place AI instructions ("Mention how...", "Share a clip...", "Explain how...", "Talk about...") into briefPatch.proof, and NEVER overwrite proof the user already typed.',
  },
  {
    id: 20,
    group: 'D',
    groupTitle: 'GROUP D: REAL PROOF HONESTY & ANTI-HALLUCINATION',
    title: 'Hard Ban on Fabricated Creator Metrics',
    trigger: 'e.g. "What proof should I use?"',
    directive:
      'NEVER invent fake stats or unverified claims ("built your audience from zero", "saw retention jump", "gained 100K", "made €10K"). Suggest real demonstrable visual proof or ask 1 direct question about their actual experience.',
  },
  {
    id: 21,
    group: 'D',
    groupTitle: 'GROUP D: REAL PROOF HONESTY & ANTI-HALLUCINATION',
    title: 'Beginner With No Big Numbers',
    trigger: 'e.g. "I do not have big views or client results yet"',
    directive:
      'Pivot immediately to experiment proof ("I tested X for 7 days"), side-by-side visual comparisons, or raw process documentation.',
  },

  // --- GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS ---
  {
    id: 22,
    group: 'E',
    groupTitle: 'GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS',
    title: 'Additive Detail Edit',
    trigger: 'e.g. "Also mention ND filters and night shots"',
    directive:
      'intentMode: "brief_edit", ideaOptions: []. Preserve existing topic text inside briefPatch.topic and weave the new detail in — NEVER wipe existing brief content.',
  },
  {
    id: 23,
    group: 'E',
    groupTitle: 'GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS',
    title: 'Vague Tone / Vibe Rewrite',
    trigger: 'e.g. "Make it darker, less cheesy, more raw"',
    directive:
      'intentMode: "brief_edit", ideaOptions: []. Sharpen the active brief directly in briefPatch matching the requested mood; strip cliché buzzwords.',
  },
  {
    id: 24,
    group: 'E',
    groupTitle: 'GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS',
    title: 'Rejection / "These Are Generic or Robotic"',
    trigger: 'e.g. "These ideas sound like generic ChatGPT slop"',
    directive:
      'Zero fake apology. Immediately deliver raw, specific, contrarian or visually concrete angles stripped of clichés ("Stop scrolling!", "3 tips...", "Game-changer", "Unlock").',
  },
  {
    id: 25,
    group: 'E',
    groupTitle: 'GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS',
    title: 'Filming / Format Constraint Change',
    trigger: 'e.g. "I cannot talk on camera today — only B-roll + text"',
    directive:
      'intentMode: "brief_edit", ideaOptions: []. Patch format (e.g., B-Roll + Text/Voiceover) and adapt the angle for short punchy visual beats.',
  },
  {
    id: 26,
    group: 'E',
    groupTitle: 'GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS',
    title: 'Duration Compression / Expansion',
    trigger: 'e.g. "Shrink this 120s idea down to 25 seconds"',
    directive:
      'intentMode: "brief_edit", ideaOptions: []. Narrow scope intelligently (e.g., 1 core lesson instead of 6) and patch BOTH duration and condensed topic.',
  },
  {
    id: 27,
    group: 'E',
    groupTitle: 'GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS',
    title: 'Impossible Pacing Math',
    trigger: 'e.g. "Make it 15 seconds AND explain all 6 letters of VISUAL deeply"',
    directive:
      'Flag the real speaking-rate math honestly (~35 spoken words fit in 15s) and offer 2 concrete choices: rapid-fire teaser vs. ~60–90s full breakdown (briefPatch only if a clear choice is made).',
  },
  {
    id: 28,
    group: 'E',
    groupTitle: 'GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS',
    title: 'Language or Reading-Level Switch',
    trigger: 'e.g. "Write this in German" / "Use simpler English"',
    directive:
      'Match the requested language and reading level across ALL fields (reply, ideaOptions, AND briefPatch).',
  },
  {
    id: 29,
    group: 'E',
    groupTitle: 'GROUP E: ADDITIVE EDITS, PRODUCTION CONSTRAINTS & INPUTS',
    title: 'Messy Voice-Dictation / Brain Dump',
    trigger: 'User pastes a rambling multi-sentence monologue',
    directive:
      'intentMode: "brief_edit", ideaOptions: []. Distill into ONE crisp briefPatch extracting topic, sharpened hook, and proof using ONLY real facts the user actually stated.',
  },

  // --- GROUP F: CREATIVE DIRECTOR PUSHBACK, PLAGIARISM & APP BOUNDARIES ---
  {
    id: 30,
    group: 'F',
    groupTitle: 'GROUP F: CREATIVE DIRECTOR PUSHBACK, PLAGIARISM & APP BOUNDARIES',
    title: 'Bad Format Fit, Verbatim Copy, or Full-Script Request Inside Sidebar',
    trigger: 'Goal clashes with format, user asks to copy verbatim, or asks "Write the full script right here"',
    directive:
      'If goal fights the source Reel format (e.g. hard-sell pitch inside a 120s story), push back constructively and propose a story-led bridge. If user asks to copy the source creator word-for-word, refuse verbatim copying calmly while preserving beat pacing/structure with 100% original substance. If user asks to write the full script inside Ask AI, explain briefly that Co-Pilot (0 cr) finalizes the brief while "Adapt Script (5 cr ->)" generates the full voice-matched beat script — lock the finalized briefPatch + 1-line hook preview and direct them to Adapt Script.',
  },
]);

/**
 * Renders all 30 numbered Creative Director scenarios cleanly grouped for the Co-Pilot system prompt.
 */
export function buildCopilotPlaybookPromptBlock(): string {
  const lines: string[] = [
    '30-SCENARIO CREATIVE DIRECTOR PLAYBOOK (FOLLOW EVERY RULE STRICTLY):',
  ];
  let currentGroup = '';
  for (const rule of COPILOT_PLAYBOOK_RULES) {
    if (rule.group !== currentGroup) {
      currentGroup = rule.group;
      lines.push(`\n--- ${rule.groupTitle} ---`);
    }
    lines.push(`${rule.id}. ${rule.title} (${rule.trigger}) -> ${rule.directive}`);
  }
  return lines.join('\n');
}

const PROOF_META_INSTRUCTION_RE =
  /^(?:mention\s+(?:how|that|your|a|the)|share\s+(?:a\s+clip|your|how|that|an?\s+example)|explain\s+(?:how|why|what)|talk\s+about|show\s+(?:a\s+comparison|a\s+clip|your|how|before|side[- ]by[- ]side)|example\s+of|include\s+(?:a\s+clip|your|real|proof)|add\s+(?:a\s+clip|your|real|proof)|describe\s+(?:how|a\s+time|your)|walk\s+through\s+(?:how|your)|demonstrate\s+(?:how|your)|highlight\s+(?:how|your)|point\s+out|use\s+a\s+clip|drop\s+in\s+a\s+clip|tell\s+(?:a\s+story|them|the\s+story)|insert\s+(?:your|a))\b/i;

/**
 * Detects AI meta-instruction phrasing that should NEVER be saved into a user's `proof` field.
 */
export function isProofMetaInstruction(text?: string | null): boolean {
  const clean = typeof text === 'string' ? text.trim() : '';
  if (!clean) return false;
  return PROOF_META_INSTRUCTION_RE.test(clean);
}

const EXPLICIT_ACTION_CLAUSE_RE =
  /\b(?:and\s+(?:give\s+me|pitch|suggest|write|generate|create|update|change|apply|fill|edit|patch|add|make|turn)|also\s+(?:give\s+me|update|change|add|patch)|update\s+(?:the|my)\s+brief|apply\s+(?:this|that|it)\s+to\s+(?:the|my)\s+brief|put\s+(?:this|that|it)\s+in\s+(?:the|my)\s+brief|swap\s+(?:it|that)\s+into\s+(?:the|my)\s+brief)\b/i;

const CLARIFICATION_OR_QA_RE =
  /(?:what\s+(?:does|do|is|are)\s+.+\s+mean\b|what\s+[\w"'\s-]{1,40}\s+means?\b|\bmeaning\s+of\b|\bdefine\s+\w+|\bwhy\s+did\s+this\s+(?:reel|video)\b|\bexplain\s+(?:the\s+)?\d*\s*beats?\b|\bbreak\s*down\s+(?:why\s+this|this\s+reel|the\s+beats)\b|\bexpress\s+adapt\s+(?:vs\.?|versus|or)\s+advanced\b|\bwhy\s+is\s+adapt\s+script\s+disabled\b|\bhow\s+does\s+(?:express|advanced|adapt\s+script|co-?pilot|ask\s+ai|dna|credits?)\b|\b(?:what\s+does\s+5\s*cr|what\s+does\s+0\s*cr|how\s+many\s+credits)\b|\bis\s+this\s+(?:topic|idea|angle)\s+too\s+(?:boring|broad|long|short|generic)\b|\bcar\s+or\s+desk\b|\bwait,?\s+is\s+\d+s?\s+too\s+(?:long|short)\b|^(?:ok(?:ay)?|got\s+it|cool|nice|great|awesome|makes\s+sense|understood|noted|perfect|sounds\s+good|thanks?|thank\s+you|thx)(?:[\s,!.]*(?:got\s+it|thanks?|thank\s+you|makes\s+sense|cool|ok(?:ay)?|bro|man))*[.!?]*$)/i;

const FRAMEWORK_PARTS_RE =
  /(?:\bstarting\s+with\s+each\s+letter\b|\bfor\s+each\s+letter\b|\bfit(?:ting)?\s+(?:into\s+)?the\s+["']?[a-zA-Z-]{3,16}["']?\s+word\b|\bconcepts?\s+(?:for|that\s+fit)\s+["']?[A-Z](?:-[A-Z]){2,}["']?|\bconcepts?\s+that\s+fit\s+(?:into\s+)?(?:the\s+)?["']?[a-zA-Z]{3,16}["']?\s+word\b|\bacronym\s+(?:breakdown|letters?|for\s+this)\b|\b\d+\s+(?:[a-z]+\s+){0,2}(?:mistakes|tips|steps|rules|lessons|points|concepts|pillars|reasons)\s+(?:for|in|inside|to\s+cover\s+in)\s+(?:this|the|my)\s+(?:reel|video|idea|script|topic)\b|\b(?:details|talking\s+points?|key\s+points?|what\s+to\s+talk(?:\s+about)?)\s+(?:on|for|about|during)\s+(?:this|the|my)\s+(?:idea|video|script|reel|topic)\b|\bwhat\s+should\s+i\s+(?:talk\s+about|say|cover)\s+(?:in|during)\s+(?:this|the)\b)/i;

const SPOKEN_TALKING_POINTS_RE =
  /\b(?:what\s+to\s+talk|what\s+should\s+i\s+(?:talk|say)|talking\s+points?|during\s+the\s+script|spoken\s+(?:lines?|dialogue|script)|narration|voice\s*over|voiceover)\b/i;

const HOOKS_ONLY_RE =
  /\b(?:give\s+me|write|suggest|need|want|show\s+me)\s+(?:\d+\s+)?(?:stronger\s+|better\s+|punchier\s+|more\s+|viral\s+|spoken\s+|new\s+)?(?:hooks?|opening\s+lines?|openers?)\b|\bhook\s+(?:variations?|options?|alternatives?|ideas?)\b/i;

const CTAS_ONLY_RE =
  /\b(?:give\s+me|write|suggest|need|want|show\s+me)\s+(?:\d+\s+)?(?:stronger\s+|better\s+|natural\s+|more\s+|save\s+|comment\s+)?(?:ctas?|calls?\s+to\s+action|endings?|outros?)\b|\bcta\s+(?:variations?|options?|alternatives?|ideas?)\b/i;

const CREATIVE_WORDS_OR_BROLL_RE =
  /\b(?:better\s+(?:word|acronym|title|metaphor|analogy)\s+(?:than|for)|what\s+(?:should\s+i\s+film|b-?roll|shots?)\b|b-?roll\s+(?:ideas?|shots?|suggestions?)|visual\s+shot\s+ideas?)\b/i;

const WHOLE_VIDEO_IDEAS_RE =
  /\b(?:give\s+me|pitch|suggest|want|need|generate|brainstorm)\s+(?:\d+\s+)?(?:new\s+|more\s+|fresh\s+|different\s+|distinct\s+|alternative\s+)?(?:video\s+|reel\s+|content\s+)?ideas?\b|\b\d+-part\s+(?:reel|video)\s+series\b|\bturn\s+this\s+into\s+a\s+\d+-part\b/i;

const EXPLICIT_PROOF_CHANGE_RE =
  /\b(?:proof|credibility|story\s+detail|personal\s+result|experiment|my\s+result|my\s+stats)\b/i;

export interface GuardedCopilotInput {
  intentMode?: CopilotIntentMode | string | null;
  reply: string;
  ideaOptions: BriefCopilotIdeaOption[];
  suggestedPatch: BriefCopilotNormalizedPatch | null;
  followUpChips: string[];
}

export interface GuardedCopilotOutput {
  intentMode: CopilotIntentMode;
  reply: string;
  ideaOptions: BriefCopilotIdeaOption[];
  suggestedPatch: BriefCopilotNormalizedPatch | null;
  briefPatch: BriefCopilotNormalizedPatch | undefined;
  followUpChips: string[];
}

function hasAnyCanonicalPatchField(patch: BriefCopilotNormalizedPatch | null): boolean {
  if (!patch) return false;
  return BRIEF_COPILOT_CANONICAL_PATCH_FIELDS.some((key) => {
    const val = patch[key];
    if (Array.isArray(val)) return val.length > 0;
    return val !== undefined && val !== null && val !== '';
  });
}

function clonePatch(patch: BriefCopilotNormalizedPatch | null): BriefCopilotNormalizedPatch | null {
  if (!patch) return null;
  return {
    ...patch,
    ...(Array.isArray(patch.keyPoints) ? { keyPoints: [...patch.keyPoints] } : {}),
  };
}

/**
 * Deterministic server-side safety net backing the 30-rule Creative Director playbook.
 * Guarantees intent discipline even if the LLM attempts to emit unsolicited idea cards,
 * overwrite the active topic during a hook/CTA turn, or stuff meta-instructions into `proof`.
 */
export function enforceCopilotIntentGuards(
  parsed: GuardedCopilotInput,
  latestUserMessage: string,
  currentBrief?: Record<string, string | number | string[]> | null,
  extraContext?: { modalMode?: 'adapt_script' | 'build_shot_list'; audioStyle?: string | null }
): GuardedCopilotOutput {
  const msg = String(latestUserMessage || '').trim();
  const hasExplicitActionClause = EXPLICIT_ACTION_CLAUSE_RE.test(msg);

  let intentMode: CopilotIntentMode =
    normalizeCopilotIntentMode(parsed.intentMode) ||
    (parsed.ideaOptions.length > 0
      ? 'video_ideas'
      : parsed.suggestedPatch
        ? 'brief_edit'
        : 'clarification_or_qa');

  let ideaOptions = Array.isArray(parsed.ideaOptions) ? [...parsed.ideaOptions] : [];
  let patch = clonePatch(parsed.suggestedPatch);

  // 1. Pure clarification / vocabulary / viral breakdown / workflow Q&A / acknowledgment (Rules #1-#5)
  const isPureClarification =
    CLARIFICATION_OR_QA_RE.test(msg) &&
    !hasExplicitActionClause &&
    !WHOLE_VIDEO_IDEAS_RE.test(msg) &&
    !FRAMEWORK_PARTS_RE.test(msg) &&
    !HOOKS_ONLY_RE.test(msg) &&
    !CTAS_ONLY_RE.test(msg);

  if (isPureClarification) {
    intentMode = 'clarification_or_qa';
    ideaOptions = [];
    patch = null;
  } else if (FRAMEWORK_PARTS_RE.test(msg)) {
    // 2. Acronym / framework letters / numbered tips inside 1 video (Rules #8, #9)
    intentMode = 'framework_parts';
    ideaOptions = [];
  } else if (HOOKS_ONLY_RE.test(msg) || CTAS_ONLY_RE.test(msg)) {
    // 3. Hook / CTA variations (Rules #10, #11) -> NEVER emit idea cards or overwrite topic!
    intentMode = 'hooks_or_ctas';
    ideaOptions = [];
    if (patch) {
      delete patch.expressTopic;
      delete patch.subject;
    }
  } else if (CREATIVE_WORDS_OR_BROLL_RE.test(msg)) {
    // 4. Word / metaphor / B-roll brainstorming (Rules #12, #13)
    intentMode = 'creative_words';
    ideaOptions = [];
    if (patch && !hasExplicitActionClause) {
      delete patch.expressTopic;
      delete patch.subject;
    }
  }

  // 5. Strict gate: ONLY `video_ideas` is allowed to emit `ideaOptions` cards
  if (intentMode !== 'video_ideas') {
    ideaOptions = [];
  }

  // 6. Strict `hooks_or_ctas` topic-protection even when classified by the model itself
  if (intentMode === 'hooks_or_ctas' && patch) {
    delete patch.expressTopic;
    delete patch.subject;
  }

  // 7. Rule #19: Safe `proof` handling — strip meta-instructions & never silently overwrite user-typed proof
  if (patch) {
    const existingExpressProof = String(currentBrief?.expressProof || '').trim();
    const existingPersonalProof = String(currentBrief?.personal_proof || '').trim();
    const userAskedToEditProof = EXPLICIT_PROOF_CHANGE_RE.test(msg);

    if (typeof patch.expressProof === 'string') {
      if (
        isProofMetaInstruction(patch.expressProof) ||
        (existingExpressProof && !userAskedToEditProof && patch.expressProof.trim() !== existingExpressProof)
      ) {
        delete patch.expressProof;
      }
    }
    if (typeof patch.personal_proof === 'string') {
      if (
        isProofMetaInstruction(patch.personal_proof) ||
        (existingPersonalProof && !userAskedToEditProof && patch.personal_proof.trim() !== existingPersonalProof)
      ) {
        delete patch.personal_proof;
      }
    }

    if (!hasAnyCanonicalPatchField(patch)) {
      patch = null;
    }
  }

  // 7b. Spoken-Script vs Music + SFX Only Guard:
  // If user is in Build Shot List with Music + SFX Only and explicitly asks what to talk about
  // during the script, ensure the patch switches audioStyle to 'short_vo' so spoken lines generate.
  const activeAudioStyle = normalizeCopilotAudioStyle(
    extraContext?.audioStyle ??
      (typeof currentBrief?.audioStyle === 'string' ? currentBrief.audioStyle : undefined)
  );
  if (
    patch &&
    activeAudioStyle === 'music_sfx' &&
    !patch.audioStyle &&
    SPOKEN_TALKING_POINTS_RE.test(msg)
  ) {
    patch.audioStyle = 'short_vo';
  }

  // 8. Final safety check: clarification_or_qa NEVER carries a brief patch
  if (intentMode === 'clarification_or_qa') {
    ideaOptions = [];
    patch = null;
  }

  return {
    intentMode,
    reply: String(parsed.reply || '').trim(),
    ideaOptions,
    suggestedPatch: patch,
    briefPatch: patch ?? undefined,
    followUpChips: Array.isArray(parsed.followUpChips) ? parsed.followUpChips : [],
  };
}
