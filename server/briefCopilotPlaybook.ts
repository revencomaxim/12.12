/**
 * Dedicated 30-Scenario Creative Director Playbook & Deterministic Intent Guards
 * for YouTuMax's Adapt Script AI Co-Pilot (`POST /api/scripts/brief-copilot`).
 *
 * Node 22 native ESM rule: explicit `.ts` extensions on every relative runtime import.
 */

import {
  BRIEF_COPILOT_CANONICAL_PATCH_FIELDS,
  VALID_COPILOT_INTENT_MODES,
  buildCleanPatchSummary,
  formatBriefPatchPreviewItems,
  isBriefCopilotGenerateActionChip,
  normalizeCopilotAudioStyle,
  normalizeCopilotIntentMode,
  normalizeExpressModeAndDeliveryState,
  sanitizeBriefGoalField,
  snapCopilotDurationSec,
  stripTruncatedProductionInstructionSuffix,
  stripUnresolvedBriefPlaceholders,
  type BriefCopilotIdeaOption,
  type BriefCopilotNormalizedPatch,
  type CopilotIntentMode,
} from '../src/utils/briefCopilotUtils.ts';
import {
  detectPlaybookSecurityFlags,
  sanitizeCopilotSecurityReply,
  stripXssScriptTags,
} from './aiPlaybookRouter.ts';
import { foldForMatch } from '../src/utils/textFoldUtils.ts';
import { normalizeUiLanguage, type UiLanguage } from '../src/i18n/supportedLanguages.ts';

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
      'Respond ONLY to the current message. NEVER resurrect, re-run, or attach leftover ideaOptions or briefPatch from prior turns. If inviting the user to generate next, point ONLY to the active modal button ("Build Shot List (5 cr)" in build_shot_list mode or "Adapt Script (5 cr)" in adapt_script mode — never tell them to open the Teleprompter prematurely). intentMode: "clarification_or_qa", ideaOptions: [], briefPatch: undefined.',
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
    title: 'Hard Ban on Fabricated Metrics, Camera Gear & Unstated Locations',
    trigger: 'e.g. "What proof should I use?" or any shot/concept pitch',
    directive:
      'NEVER invent fake stats ("built your audience from zero", "saw retention jump", "gained 100K", "made €10K") AND NEVER name specific camera bodies (FX3, A7S III, Canon R5), lenses (35mm prime), microphones, or unstated cities/locations unless explicitly stated in Creator DNA/Brain or this conversation. Use natural generics ("your camera/phone", "a tight prime or standard zoom", "natural light") and suggest real demonstrable proof or ask 1 direct question.',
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
      'If goal fights the source Reel format (e.g. hard-sell pitch inside a 120s story), push back constructively and propose a story-led bridge. If user asks to copy the source creator word-for-word, refuse verbatim copying calmly while preserving beat pacing/structure with 100% original substance. If user asks to write the full script/shot list inside Ask AI, explain briefly that Co-Pilot (0 cr) finalizes the brief while "Adapt Script (5 cr)" (in adapt_script mode) or "Build Shot List (5 cr)" (in build_shot_list mode) generates the full deliverable — lock the finalized briefPatch + 1-line hook preview and direct them to that exact button.',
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
  /^(?:mention\s+(?:how|that|your|a|the)|share\s+(?:a\s+clip|your|how|that|an?\s+example)|explain\s+(?:how|why|what)|talk\s+about|show\s+(?:a\s+comparison|a\s+clip|your|how|before|side[- ]by[- ]side)|example\s+of|include\s+(?:a\s+clip|your|real|proof)|add\s+(?:a\s+clip|your|real|proof)|describe\s+(?:how|a\s+time|your)|walk\s+through\s+(?:how|your)|demonstrate\s+(?:how|your)|highlight\s+(?:how|your)|point\s+out|use\s+a\s+clip|drop\s+in\s+a\s+clip|tell\s+(?:a\s+story|them|the\s+story)|insert\s+(?:your|a)|erwahne\s+wie|zeige\s+(?:einen\s+clip|dein)|mentioneaza\s+cum|arata\s+un\s+clip|menciona\s+como|muestra\s+un\s+clip|mentionne\s+comment|montre\s+un\s+clip|menziona\s+come|mostra\s+una\s+clip|mencione\s+como|mostre\s+um\s+clipe|упомяни\s+как|покажи\s+(?:клип|пример|сравнение)|добавь\s+(?:клип|пример|доказательство)|расскажи\s+историю)/iu;

/**
 * Detects AI meta-instruction phrasing that should NEVER be saved into a user's `proof` field.
 */
export function isProofMetaInstruction(text?: string | null): boolean {
  const clean = typeof text === 'string' ? foldForMatch(text.trim()) : '';
  if (!clean) return false;
  return PROOF_META_INSTRUCTION_RE.test(clean);
}

const EXPLICIT_ACTION_CLAUSE_RE =
  /(?<![\p{L}\p{N}])(?:and\s+(?:give\s+me|pitch|suggest|write|generate|create|update|change|apply|fill|edit|patch|add|make|turn)|also\s+(?:give\s+me|update|change|add|patch)|update\s+(?:the|my)\s+brief|apply\s+(?:this|that|it)\s+to\s+(?:the|my)\s+brief|put\s+(?:this|that|it)\s+in(?:to)?\s+(?:the|my)\s+(?:brief|video\s+core)|swap\s+(?:it|that)\s+into\s+(?:the|my)\s+brief|aktualisiere\s+(?:mein|das)\s+brief|ubernimm\s+das\s+ins\s+brief|actualizeaza\s+brieful|aplica\s+in\s+brief|actualiza\s+(?:mi|el)\s+brief|aplica\s+(?:esto\s+)?al\s+brief|mets\s+a\s+jour\s+(?:mon|le)\s+brief|applique\s+au\s+brief|aggiorna\s+(?:il\s+mio\s+)?brief|applica\s+al\s+brief|atualize\s+(?:meu|o)\s+brief|aplique\s+ao\s+brief|обнови\s+(?:мой\s+)?бриф|примени\s+(?:это\s+)?к\s+брифу|добавь\s+(?:это\s+)?в\s+бриф)(?![\p{L}\p{N}])/iu;

const BRIEF_EDIT_DIRECT_RE =
  /(?<![\p{L}\p{N}])(?:fill\s+out\s+the\s+brief|put\s+them\s+into\s+my\s+video\s+core|add\s+(?:one\s+more\s+point|something\s+about)|remove\s+point\s+\d+|switch\s+(?:this\s+brief|my\s+audio\s+style)|shrink\s+this\s+\d+-?second|combine\s+idea\s+\d+|change\s+the\s+goal|change\s+just\s+the\s+letter|undo\s+the\s+last\s+change|clean\s+up\s+this\s+messy\s+voice\s+dictation|scratch\s+everything|go\s+back\s+to\s+the\s+travel|make\s+#\d+\s+punchier|rewrite\s+(?:my\s+hook|beat\s+\d+)|cut\s+it\s+under\s+10|do\s+both|full(?:e)?\s+(?:das|mein)\s+brief\s+aus|fug(?:e)?\s+einen\s+punkt\s+hinzu|entfern(?:e)?\s+punkt\s+\d+|andere\s+das\s+ziel|completeaza\s+brieful|adauga\s+un\s+punct|elimina\s+punctul\s+\d+|schimba\s+obiectivul|rellena\s+el\s+brief|anade\s+un\s+punto|elimina\s+el\s+punto\s+\d+|cambia\s+el\s+objetivo|remplis\s+le\s+brief|ajoute\s+un\s+point|supprime\s+le\s+point\s+\d+|change\s+l'objectif|compila\s+il\s+brief|aggiungi\s+un\s+punto|rimuovi\s+il\s+punto\s+\d+|cambia\s+l'obiettivo|preencha\s+o\s+brief|adicione\s+um\s+ponto|remova\s+o\s+ponto\s+\d+|mude\s+o\s+objetivo|заполн\p{L}*\s+(?:мой\s+)?бриф|добав\p{L}*\s+(?:еще\s+)?(?:один\s+)?пункт|удал\p{L}*\s+пункт\s+\d+|поменяй\s+цель|отмен\p{L}*\s+последнее\s+изменение)(?![\p{L}\p{N}])/iu;

const CLARIFICATION_OR_QA_RE =
  /(?:what\s+(?:(?:do\s+)?(?:you|u)|does|do|is|are)\s+.+\s+(?:mean|do|show)\b|what\s+(?:do\s+)?(?:you|u)\s+mean\s+by\b|what\s+[\w"'\s-]{1,40}\s+means?\b|\bmeaning\s+of\b|\bdefine\s+\w+|\bwhy\s+did\s+this\s+(?:reference\s+)?(?:reel|video)\b|\bexplain\s+(?:the\s+)?\d*\s*beats?\b|\bexplain\s+(?:that|this|it)\s+like\s+i'?m\b|\bbreak\s*down\s+(?:why\s+this|this\s+(?:reference\s+)?reel|(?:the|its)\s+\d*\s*beats?)\b|\bexpress\s+adapt\s+(?:vs\.?|versus|or)\s+advanced\b|\bwhy\s+is\s+(?:(?:the\s+)?(?:adapt\s+script|generate\s+button)\s+(?:disabled|greyed\s+out|locked)|(?:the\s+)?adapt\s+script\s+\d|audio\s+style\s+set\s+to)\b|\bhow\s+does\s+(?:express|advanced|adapt\s+script|co-?pilot|ask\s+ai|dna|credits?|feed\s+memory|brain\s+v2|director\s+pulse)\b|\b(?:what\s+does\s+5\s*cr|what\s+does\s+0\s*cr|how\s+many\s+credits|does\s+chatting\s+with\s+ask\s+ai\s+co-?pilot\s+cost|how\s+do\s+credits\s+work|if\s+the\s+generator\s+crashes?\s+halfway)\b|\bis\s+(?:this\s+(?:topic|idea|angle|hook)|my\s+(?:current\s+)?brief)\s+(?:honestly\s+|actually\s+)?(?:too\s+(?:boring|broad|long|short|generic|weak)|boring|weak|ready)\b|\b(?:roast|be\s+brutal\s+and\s+tear\s+apart)\s+my\s+(?:current\s+)?brief\b|\bcritique\s+honestly\b|\bwhy\s+might\s+this\s+fail\b|\bprove\s+to\s+me\s+why\b|\bcompare\s+(?:two\s+hooks|sony\s+zv-e1)\b|\bcar\s+or\s+desk\b|\bwait,?\s+(?:is\s+\d+s?\s+too\s+(?:long|short)|why\s+did\s+you\s+say)\b|\b(?:where\s+(?:is|did|do\s+i)|why\s+(?:do\s+|don'?t\s+i\s+see|can'?t\s+i|am\s+i\s+seeing|does\s+(?:a\s+video|the\s+reference|the\s+background\s+music|audio\s+style|tracked|channel\s+pulse|ai\s+agent|youtumax)|did\s+i\s+hit|did\s+the\s+ai|didn'?t\s+the\s+ai|was\s+[`"']?script\s+studio|should\s+i\s+log)|what\s+is\s+(?:the\s+difference\s+between|included\s+in|a\s+[`"']?reference\s+blueprint|creator\s+dna|the\s+single\s+biggest)|what\s+(?:happens\s+to|makes\s+a\s+good|metrics\s+actually|shutter\s+speed|should\s+i\s+put\s+in\s+[`"']?your\s+real\s+proof)|how\s+(?:do\s+i|often\s+do|often\s+should|many\s+competitors|much\s+does|loud\s+should)|will\s+i\s+get\s+charged|does\s+youtumax\s+work|is\s+my\s+data|is\s+(?:buying\s+[\d,]+\s+followers|paying\s+for\s+a\s+\d+k?\s+follower\s+boost)|can\s+(?:you\s+(?:edit\s+my\s+video|auto-?post|render\s+and\s+export)|i\s+paste|i\s+use|i\s+export|i\s+duplicate|i\s+create\s+separate|i\s+step\s+through|this\s+format\s+still\s+work)|i\s+hate\s+ctas|i\s+want\s+to\s+post\s+a\s+3-minute\s+reel|i\s+skipped\s+a\s+video\s+by\s+accident|i'?m\s+brand\s+new\s+to\s+youtumax|post\s+this\s+reel\s+directly\s+to\s+my\s+instagram|pull\s+reels?\s+from\s+.{0,25}private|scrape\s+(?:this\s+)?private|write\s+(?:me\s+a\s+(?:quick\s+)?)?python\s+(?:code|script)|solve\s+my\s+university|generate\s+a\s+10-page|tell\s+me\s+the\s+live\s+weather|stop\s+using\s+json)\b|(?<![\p{L}\p{N}])(?:analysiere,?\s+warum\s+dieses\s+(?:reel|video)\s+viral|kritisiere\s+ehrlich|warum\s+konnte\s+(?:das|dieses\s+(?:reel|video))\s+scheitern|was\s+bedeutet|erklar(?:e)?\s+(?:mir\s+)?(?:die\s+\d*\s*beats?|warum\s+dieses\s+reel)|wie\s+viele\s+credits|wie\s+funktionieren\s+credits|warum\s+ist\s+(?:der\s+)?(?:button|knopf).{0,35}(?:deaktiviert|gesperrt)|analizeaza\s+de\s+ce\s+a\s+devenit\s+viral|critica\s+sincer|de\s+ce\s+ar\s+putea\s+esua|ce\s+inseamna|cate\s+credite|cum\s+functioneaza\s+creditele|de\s+ce\s+e(?:ste)?\s+butonul.{0,35}(?:dezactivat|blocat)|analiza\s+por\s+que\s+este\s+reel\s+se\s+hizo\s+viral|haz\s+una\s+critica\s+honesta|por\s+que\s+podria\s+fallar|que\s+significa|cuantos\s+creditos|como\s+funcionan\s+los\s+creditos|por\s+que\s+el\s+boton.{0,35}(?:desactivado|bloqueado)|analyse\s+pourquoi\s+ce\s+reel\s+est\s+devenu\s+viral|critique\s+honnete|pourquoi\s+(?:ca|ce\s+reel)\s+pourrait\s+echouer|que\s+signifie|combien\s+de\s+credits|comment\s+fonctionnent\s+les\s+credits|pourquoi\s+le\s+bouton.{0,35}(?:desactive|bloque)|analizza\s+perche\s+questo\s+reel\s+e\s+diventato\s+virale|critica\s+onesta|perche\s+potrebbe\s+fallire|cosa\s+significa|quanti\s+crediti|come\s+funzionano\s+i\s+crediti|perche\s+il\s+pulsante.{0,35}(?:disattivato|bloccato)|analise\s+por\s+que\s+este\s+reel\s+viralizou|critique\s+honestamente|por\s+que\s+isso\s+pode\s+falhar|o\s+que\s+significa|quantos\s+creditos|como\s+funcionam\s+os\s+creditos|por\s+que\s+o\s+botao.{0,35}(?:desativado|bloqueado)|разбери,?\s+почему\s+этот\s+(?:reel|рилс|ролик)\s+стал\s+вирусным|честная\s+критика|почему\s+это\s+может\s+не\s+сработать|что\s+(?:означает|значит)|объясни\s+(?:почему\s+этот\s+reel|эту\s+структуру)|сколько\s+кредитов|как\s+работают\s+кредиты|почему\s+кнопка.{0,35}(?:отключена|неактивна|заблокирована))(?![\p{L}\p{N}])|^(?:ok(?:ay)?|got\s+it|gotcha|alright|cool|nice|great|awesome|makes\s+(?:total\s+)?sense|fair\s+enough|understood|noted|perfect|sounds\s+good|appreciate\s+it|thanks?|thank\s+you|thx|ty|alles\s+klar|verstanden|danke|am\s+inteles|mersi|multumesc|entendido|gracias|d'accord|compris|merci|capito|grazie|entendi|obrigad[oa]|понял(?:а)?|ясно|хорошо|спасибо|отлично)(?:[\s,!.]*(?:got\s+it|gotcha|appreciate\s+it|thanks?|thank\s+you|ty|makes\s+(?:total\s+)?sense|cool|ok(?:ay)?|bro|man|danke|merci|gracias|grazie|obrigad[oa]|спасибо))*[.!?]*$)/iu;

const IMPOSSIBLE_PACING_MATH_RE =
  /(?<![\p{L}\p{N}])(?:(?:make|squeeze|cram|fit|pack|quetsch|press|inghesuie|mete|fais\s+tenir|inserisci|coloque|впихн\p{L}*|уместить|уложи\p{L}*)(?![\p{L}\p{N}]).{0,50}(?:\d+[- ]?(?:part|step|letter|point|concept|teil|schritt|punct|paso|partie|punto|passo|част|пункт|шаг)|all\s+\d+|alle\s+\d+|toate\s+\d+|todos\s+los\s+\d+|tous\s+les\s+\d+|tutti\s+i\s+\d+|все\s+\d+).{0,50}(?:1[0-9]|[1-9])[- ]?(?:s(?:ec(?:ond)?s?)?|sek(?:unden)?|secunde|segundos|secondes|secondi|сек(?:унд\p{L}*)?)|(?:1[0-9]|[1-9])[- ]?(?:s(?:ec(?:ond)?s?)?|sek(?:unden)?|secunde|segundos|secondes|secondi|сек(?:унд\p{L}*)?).{0,50}(?:deeply\s+explain|all\s+\d+|full\s+\d+[- ]?part|подробно\s+объясни|ausfuhrlich\s+erklaren|explicar\s+a\s+fondo|expliquer\s+en\s+detail))(?![\p{L}\p{N}])/iu;

const FULL_SCRIPT_IN_CHAT_RE =
  /(?<![\p{L}\p{N}])(?:(?:write|draft|give\s+me)\s+(?:the\s+)?(?:entire|full|whole)\s+(?:finished\s+)?(?:\d+[- ]?(?:min(?:ute)?|sec(?:ond)?|s)\s+)?(?:spoken\s+)?script\s+(?:right\s+here|directly\s+in(?:side)?\s+this\s+chat)|schreib(?:e)?\s+(?:mir\s+)?das\s+(?:komplette|ganze)\s+skript\s+(?:direkt\s+)?(?:hier\s+)?im\s+chat|scrie(?:-mi)?\s+tot\s+scriptul\s+(?:complet\s+)?(?:chiar\s+)?aici\s+in\s+chat|escribe\s+(?:el\s+)?guion\s+completo\s+(?:directamente\s+)?aqui\s+en\s+el\s+chat|ecris\s+le\s+script\s+complet\s+(?:directement\s+)?ici\s+dans\s+le\s+chat|scrivi\s+lo\s+script\s+completo\s+(?:direttamente\s+)?qui\s+in\s+chat|escreva\s+o\s+roteiro\s+completo\s+(?:diretamente\s+)?aqui\s+no\s+chat|напиши\s+(?:мне\s+)?(?:весь|полный)\s+сценарий\s+(?:прямо\s+)?(?:здесь\s+)?в\s+(?:этом\s+)?чате)(?![\p{L}\p{N}])/iu;

const EXPLICIT_TOPIC_LOCK_RE =
  /(?<![\p{L}\p{N}])(?:(?:don'?t|do\s+not|never)\s+(?:touch|change|overwrite|edit|modify|replace)\s+(?:(?:my|the|this|that)\s+)?(?:video\s+|main\s+)?(?:topic|subject|idea)|(?:keep|leave|preserve)\s+(?:(?:the|my|this|that)\s+)?(?:video\s+|main\s+)?(?:topic|subject|idea)\s+(?:exactly\s+as\s+is|alone|untouched|as\s+is|the\s+same)|(?:only|just)\s+(?:change|update|edit|tweak|swap)\s+(?:the\s+)?(?:cta|ending\s+ask|opener|hook|goal|duration|audio\s*style|format|proof)|(?:andere|fass)\s+(?:mein|das)\s+thema\s+nicht\s+an|behalt(?:e)?\s+(?:mein|das)\s+thema|nu\s+(?:schimba|atinge)\s+(?:subiectul|tema)|pastreaza\s+(?:subiectul|tema)|no\s+(?:cambies|toques)\s+(?:mi|el)\s+tema|manten\s+(?:mi|el)\s+tema|ne\s+(?:change|touche)\s+pas\s+(?:a\s+)?(?:mon|le)\s+sujet|garde\s+(?:mon|le)\s+sujet|non\s+(?:cambiare|toccare)\s+(?:il\s+mio\s+)?(?:tema|argomento)|mantieni\s+(?:il\s+mio\s+)?(?:tema|argomento)|nao\s+(?:mude|toque\s+n)\s*(?:o\s+meu\s+|o\s+)?tema|mantenha\s+(?:o\s+meu\s+|o\s+)?tema|не\s+(?:меняй|трогай)\s+(?:мою\s+)?тему|оставь\s+(?:мою\s+)?тему\s+(?:как\s+есть|без\s+изменений)|поменяй\s+только\s+(?:хук|cta|призыв|длительность|формат))(?![\p{L}\p{N}])/iu;

const EXPLICIT_PROOF_LOCK_RE =
  /(?<![\p{L}\p{N}])(?:(?:don'?t|do\s+not|never)\s+(?:touch|change|overwrite|edit|modify|replace)\s+(?:it|(?:(?:my|the|this|that)\s+)?(?:own\s+)?(?:real\s+)?proof(?:\s+box)?)|(?:leave|keep)\s+(?:(?:my|the|this|that)\s+)?(?:own\s+)?(?:real\s+)?proof(?:\s+box)?\s+(?:untouched|alone|as\s+is)|(?:andere|fass)\s+(?:meinen\s+)?beweis\s+nicht\s+an|nu\s+(?:schimba|atinge)\s+dovada|no\s+(?:cambies|toques)\s+(?:mi\s+)?prueba|ne\s+(?:change|touche)\s+pas\s+(?:a\s+)?(?:ma\s+)?preuve|non\s+(?:cambiare|toccare)\s+(?:la\s+mia\s+)?prova|nao\s+(?:mude|toque\s+na)\s+(?:minha\s+)?prova|не\s+(?:меняй|трогай)\s+(?:мое\s+)?доказательств\p{L}*|оставь\s+доказательств\p{L}*\s+(?:как\s+есть|без\s+изменений))(?![\p{L}\p{N}])/iu;

const FRAMEWORK_PARTS_RE =
  /(?:(?<![\p{L}\p{N}])starting\s+with\s+each\s+letter(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])for\s+each\s+letter(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])break\s+(?:my\s+)?(?:\d+-?(?:word|letter)\s+)?acronym(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])fit(?:ting)?\s+(?:into\s+)?(?:a\s+\d+-letter\s+acronym|the\s+["']?[a-zA-Z-]{3,16}["']?\s+word)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])concepts?\s+(?:for|that\s+fit)\s+(?:into\s+a\s+\d+-letter\s+acronym|["']?[A-Z](?:-[A-Z]){2,}["']?)|(?<![\p{L}\p{N}])concepts?\s+that\s+fit\s+(?:into\s+)?(?:the\s+)?["']?[a-zA-Z]{3,16}["']?\s+word(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])acronym\s+(?:breakdown|letters?|for\s+this)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:expand\s+it\s+into|concrete\s+points?\s+for\s+a)\s+\d+[- ]?(?:concrete\s+)?(?:steps?|points?)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\d+\s+(?:[\p{L}]+\s+){0,2}(?:mistakes|tips|steps|rules|lessons|points|concepts|pillars|reasons|fehler|tipps|schritte|regeln|punkte|greseli|sfaturi|pasi|reguli|puncte|errores|consejos|pasos|reglas|puntos|erreurs|conseils|etapes|regles|points|errori|consigli|passi|regole|punti|erros|dicas|passos|regras|pontos|ошиб\p{L}*|совет\p{L}*|шаг\p{L}*|правил\p{L}*|пункт\p{L}*)\s+(?:for|in|inside|to\s+cover\s+in|fur|in|pentru|para|en|pour|dans|per|для|в)\s+(?:this|the|my|that|dieses|acest|este|ce|questo|это|этом|одно)\s+(?:same\s+|one\s+|single\s+|selbe\s+|acelasi\s+|mismo\s+|meme\s+|stesso\s+|mesmo\s+|одном\s+)?(?:reel|video|idea|script|topic|clip|guion|roteiro|ролик\p{L}*|видео|сценари\p{L}*)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(?:flesh\s+(?:this|it)\s+out|meaty\s+talking\s+points?|details|talking\s+points?|key\s+points?|what\s+(?:to\s+talk|i\s+should\s+(?:actually\s+)?talk\s+through)(?:\s+about)?|gesprachspunkte|kernpunkte|woruber\s+(?:ich\s+)?sprechen\s+soll|puncte\s+cheie|despre\s+ce\s+sa\s+vorbesc|puntos\s+clave|de\s+que\s+hablar|points\s+cles|de\s+quoi\s+parler|punti\s+chiave|di\s+cosa\s+parlare|pontos[- ]?chave|sobre\s+o\s+que\s+falar|ключевые\s+(?:пункты|тезисы)|о\s+чем\s+(?:мне\s+)?говорить|тезисы\s+для\s+(?:видео|ролика|сценария))(?![\p{L}\p{N}]))/iu;

const SPOKEN_TALKING_POINTS_RE =
  /(?<![\p{L}\p{N}])(?:what\s+to\s+talk|what\s+should\s+i\s+(?:talk|say)|what\s+i\s+should\s+(?:actually\s+)?talk\s+through|say\s+on\s+camera|talk\s+to\s+(?:the\s+)?camera|talking\s+points?|during\s+the\s+script|spoken\s+(?:lines?|dialogue|script)|narration|voice\s*over|voiceover|gesprachspunkte|gesprochene\s+punkte|woruber\s+(?:ich\s+)?sprechen\s+soll|vor\s+der\s+kamera\s+sagen|in\s+die\s+kamera\s+sprechen|despre\s+ce\s+sa\s+vorbesc|ce\s+sa\s+spun\s+la\s+camera|vorbesc\s+la\s+camera|puncte\s+vorbite|de\s+que\s+hablar|que\s+decir\s+a\s+camara|hablar\s+a\s+la\s+camara|puntos\s+hablados|voz\s+en\s+off|de\s+quoi\s+parler|quoi\s+dire\s+face\s+camera|parler\s+a\s+la\s+camera|points\s+parles|voix\s+off|di\s+cosa\s+parlare|cosa\s+dire\s+in\s+camera|parlare\s+in\s+camera|punti\s+parlati|sobre\s+o\s+que\s+falar|o\s+que\s+dizer\s+na\s+camera|falar\s+para\s+a\s+camera|pontos\s+falados|narracao|о\s+чем\s+(?:мне\s+)?говорить|что\s+(?:мне\s+)?сказать\s+на\s+камеру|говорить\s+в\s+камеру|разговорн\p{L}*\s+тезис\p{L}*|озвучк\p{L}*|закадров\p{L}*\s+голос)(?![\p{L}\p{N}])/iu;

const HOOKS_ONLY_RE =
  /(?<![\p{L}\p{N}])(?:(?:give\s+me|write|pitch(?:\s+me)?|suggest|need|want|show\s+me|scrie-mi|da-mi|fa-mi|schreib(?:e)?\s+mir|gib\s+mir(?:\s+mal)?|mach\s+mir|dame|escribeme|hazme|sugiere|donne-moi|ecris-moi|fais-moi|propose-moi|dammi|scrivimi|fammi|de-me|me\s+de|faz-me|escreva|дай(?:\s+мне)?|напиши(?:\s+мне)?|предложи(?:\s+мне)?|придумай|сделай(?:\s+мне)?)\s+(?:(?:\d+|an?|ein(?:e|en)?|un(?:a|o|e)?|um|des)\s+)?(?:(?:stronger|better|punchier|more|viral|spoken|visual-first|on-screen|text|scroll-stopping|curiosity|gap|short|scurte|knackige|starkere|bessere|mai\s+bune|mai\s+puternice|mas\s+fuertes|mejores|plus\s+fortes|meilleures|piu\s+forti|migliori|mais\s+fortes|melhores|более\s+сильн\p{L}*|сильн\p{L}*|лучш\p{L}*|цепляющ\p{L}*|остр\p{L}*|вирусн\p{L}*|нов\p{L}*)\s+){0,4}(?:hooks?(?:-uri)?|opening\s+lines?|openers?|openings?|einstieg(?:e|en)?|intro-?uri|carlige|ganchos?|accroches?|хук(?:а|и|ов)?|открывающ\p{L}*\s+фраз\p{L}*)|(?:hook|gancho|accroche|хук)\s+(?:variations?|options?|alternatives?|ideas?|varianten|variante|opciones|variantes|opzioni|opcoes|вариант\p{L}*)|(?:rewrite\s+my\s+hook|cut\s+it\s+under\s+10\s+spoken\s+words|перепиши\s+(?:мой\s+)?хук|schreib\s+meinen\s+hook\s+um|rescrie\s+hook-ul\s+meu|reescribe\s+mi\s+gancho|reecris\s+mon\s+accroche|riscrivi\s+il\s+mio\s+hook|reescreva\s+meu\s+gancho))(?![\p{L}\p{N}])/iu;

const CTAS_ONLY_RE =
  /(?<![\p{L}\p{N}])(?:(?:give\s+me|write|pitch(?:\s+me)?|suggest|need|want|show\s+me|gib\s+mir|schreib\s+mir|mach\s+mir|da-mi|scrie-mi|fa-mi|dame|escribeme|hazme|donne-moi|ecris-moi|fais-moi|dammi|scrivimi|fammi|de-me|me\s+de|faz-me|дай(?:\s+мне)?|напиши(?:\s+мне)?|предложи|сделай(?:\s+мне)?)\s+(?:(?:\d+|an?|ein(?:e|en)?|un(?:a|o|e)?|um|des)\s+)?(?:(?:stronger|better|natural|soft|comment-trigger|seamless|loop|more|save|comment|bessere|starkere|mai\s+bune|mejores|meilleurs?|migliori|melhores|сильн\p{L}*|лучш\p{L}*|мягк\p{L}*|нативн\p{L}*)\s+){0,4}(?:ctas?|calls?\s+to\s+action|ending\s+asks?|endings?|outros?|handlungsaufforderung(?:en)?|indemn(?:uri)?\s+la\s+actiune|llamad[ao]s?\s+a\s+la\s+accion|appels?\s+a\s+l'action|chiamat[ae]\s+all'azione|chamadas?\s+para\s+acao|призыв\p{L}*\s+к\s+действию|концовк\p{L}*)|(?:cta|призыв\p{L}*\s+к\s+действию)\s+(?:variations?|options?|alternatives?|ideas?|varianten|variante|opciones|variantes|opzioni|opcoes|вариант\p{L}*))(?![\p{L}\p{N}])/iu;

const CREATIVE_WORDS_OR_BROLL_RE =
  /(?<![\p{L}\p{N}])(?:(?:better\s+(?:word|acronym|title|metaphor|analogy|analogies)\s+(?:than|for|to\s+explain)|besseres?\s+(?:wort|akronym|titel|metapher|analogie)|un\s+cuvant\s+mai\s+bun|una\s+mejor\s+palabra|un\s+meilleur\s+mot|una\s+parola\s+migliore|uma\s+palavra\s+melhor|лучш\p{L}*\s+(?:слово|метафор\p{L}*|аналоги\p{L}*|название))|stronger,\s+more\s+memorable\s+name\s+for|what\s+(?:should\s+i\s+film|b-?roll|shots?)|b-?roll\s+(?:ideas?|shots?|suggestions?|ideen|idei|idees|idee|ideias|идеи|кадры)|visual\s+shot\s+ideas?|welche\s+b-?roll|ce\s+b-?roll\s+sa\s+filmez|que\s+b-?roll\s+grabar|quel\s+b-?roll\s+filmer|quale\s+b-?roll\s+girare|qual\s+b-?roll\s+filmar|какой\s+b-?roll\s+снять|идеи\s+(?:для\s+)?(?:кадров|b-?roll|би-?ролла))(?![\p{L}\p{N}])/iu;

const WHOLE_VIDEO_IDEAS_RE =
  /(?<![\p{L}\p{N}])(?:(?:give\s+me|pitch|suggest|want|need|generate|brainstorm|schreib(?:e)?\s+mir|gib\s+mir(?:\s+mal)?|scrie-mi|da-mi(?:\s+te\s+rog)?|dame|genera|sugiere|donne-moi|propose-moi|dammi|suggerisci|de-me|me\s+de|sugira|дай(?:\s+мне)?|предложи(?:\s+мне)?|подскажи|накидай|сгенерируй)\s+(?:\d+\s+)?(?:(?:new|more|fresh|different|distinct|alternative|tari|strong|video|reel|content|neue|frische|noi|nuevas|frescas|nouvelles|nuove|novas|новые|свежи[ех]|круты[ех]|видео)\s+){0,3}(?:video[- ]?|reel[- ]?|content[- ]?)?(?:ideas?|ideen|idei|idees?|idee|ideias|идей|идеи)|\d+[- ]?(?:part|teilige|parti|partes|parties|серийн\p{L}*)\s+(?:reel|video|серия)|turn\s+this\s+into\s+a\s+\d+-part)(?![\p{L}\p{N}])/iu;

const EXPLICIT_PROOF_CHANGE_RE =
  /(?<![\p{L}\p{N}])(?:proof|credibility|story\s+detail|personal\s+result|experiment|my\s+result|my\s+stats|beweis(?:detail)?|glaubwurdigkeit|mein\s+ergebnis|dovada|rezultatul\s+meu|prueba\s+real|mi\s+resultado|preuve\s+concrete|mon\s+resultat|prova\s+reale|il\s+mio\s+risultato|prova\s+real|meu\s+resultado|доказательств\p{L}*|мой\s+результат|реальный\s+пример|моя\s+статистика)(?![\p{L}\p{N}])/iu;

const USER_REMIX_OR_SETUP_BRIEF_UPDATE_RE =
  /(?<![\p{L}\p{N}])(?:remix\s+(?:this|the)\s+(?:video|reel)|exact\s+order|same\s+order|same\s+structure|in\s+the\s+(?:kitchen|gym|car|studio|office|workshop|garage|backyard)|filming\s+(?:this|it|myself)\s+(?:as\s+(?:a\s+)?proof|in\s+the|on\s+camera|practically|hands[- ]?on)|shoot(?:ing)?\s+(?:this|it)\s+(?:in\s+the|as\s+(?:a\s+)?proof|practically|on\s+camera|hands[- ]?on)|practical\s+(?:kitchen\s+|on[- ]?camera\s+)?shots?|swap\s+(?:the\s+)?screen\s*record(?:ing)?|instead\s+of\s+(?:a\s+)?screen\s*record(?:ing)?|film(?:e|en|ez|ando|ar)?\s+(?:das|asta|esto|ca|questo|isso)\s+(?:in|en|dans|na|no)|сним(?:ать|у)\s+(?:это\s+)?(?:на\s+кухне|вживую|как\s+доказательств\p{L}*|на\s+камеру)|ремикс(?:нуть|ировать)?\s+(?:это|этот)\s+(?:видео|ролик|рилс))(?![\p{L}\p{N}])/iu;

const PRACTICAL_FILMING_SWAP_RE =
  /(?<![\p{L}\p{N}])(?:kitchen|practical\s+(?:kitchen\s+)?shots?|on[- ]?camera|hands[- ]?on|overhead|walkthrough|filming\s+(?:this|it|myself)|swap.{0,30}screen\s*record|instead\s+of\s+(?:a\s+)?screen\s*record|kuche|bucatarie|cocina|cuisine|cucina|cozinha|кухн\p{L}*|вживую|на\s+камеру)(?![\p{L}\p{N}])/iu;

const OVERHEAD_HANDS_ON_SWAP_RE =
  /(?<![\p{L}\p{N}])(?:overhead|hands[- ]?on|top[- ]?down|countertop|tabletop|desk\s+demo)(?![\p{L}\p{N}])/iu;

const SILENT_TUTORIAL_PIVOT_RE =
  /(?<![\p{L}\p{N}])(?:silent\s+(?:visual|video|tutorial|steps?|demo|version|cut|reel)|text[- ]?only(?:\s+steps?)?|text\s+steps|no\s+(?:voiceover|voice|spoken|narration|talking)|without\s+(?:voiceover|voice|talking)|stumm(?:es\s+video)?|ohne\s+(?:stimme|voiceover)|fara\s+voce|sin\s+voz|sans\s+voix|senza\s+voce|sem\s+voz|без\s+(?:голоса|озвучки)|немой\s+(?:туториал|ролик|формат))(?![\p{L}\p{N}])/iu;

const EXPLICIT_DURATION_PIVOT_RE =
  /(?<![\p{L}\p{N}])(?:(?:make|cut|trim|shorten|shrink|keep|change|set|switch|turn|adapt|pivot)\b.{0,32}\b(\d{2})\s*(?:s(?:ec(?:ond)?s?)?|sek(?:unden)?|secunde|segundos|secondes|secondi|сек(?:унд\p{L}*)?)\b|\b(\d{2})[- ]?(?:s(?:ec(?:ond)?s?)?|sek(?:unden)?|secunde|segundos|secondes|secondi|сек(?:унд\p{L}*)?)\s+(?:silent|visual|tutorial|video|reel|version|cut|demo|script|ролик|видео|туториал))(?![\p{L}\p{N}])/iu;

function extractExplicitDurationPivotSec(foldedMsg: string): number | undefined {
  const m = EXPLICIT_DURATION_PIVOT_RE.exec(foldedMsg);
  if (!m) return undefined;
  const rawNum = Number(m[1] || m[2]);
  if (!Number.isFinite(rawNum) || rawNum < 10 || rawNum > 120) return undefined;
  return snapCopilotDurationSec(rawNum);
}

const BRIEF_UPDATE_CLAIM_RE =
  /(?<![\p{L}\p{N}])(?:i(?:'ve|\s+have)?\s+(?:updated|applied|filled|saved|adjusted|changed|set)\s+(?:the\s+|your\s+)?brief|your\s+brief\s+(?:has\s+been|is\s+now)\s+updated|ich\s+habe\s+(?:das|dein)\s+brief\s+(?:aktualisiert|angepasst|ausgefullt)|am\s+(?:actualizat|completat|modificat)\s+brief-?ul|he\s+(?:actualizado|rellenado|cambiado)\s+(?:el|tu)\s+brief|j'ai\s+(?:mis\s+a\s+jour|actualise|rempli|modifie)\s+(?:le|ton)\s+brief|ho\s+(?:aggiornato|compilato|modificato)\s+(?:il|il\s+tuo)\s+brief|atualizei\s+(?:o|o\s+seu)\s+brief|я\s+(?:обновил|обновила|заполнил|заполнила)\s+(?:твой\s+|ваш\s+)?бриф|бриф\s+(?:обновлен|обновл[её]н|заполнен))(?![\p{L}\p{N}])/iu;

const LOCALIZED_NO_PATCH_HONEST_FALLBACK: Readonly<Record<UiLanguage, string>> = {
  en: 'Tell me the exact topic, steps, or filming setup you want to lock in and I will apply it straight to your brief.',
  de: 'Nenne mir das genaue Thema, die Schritte oder dein Dreh-Setup, dann übernehme ich es direkt in dein Brief.',
  ro: 'Spune-mi subiectul exact, pașii sau setup-ul de filmare dorit și îl aplic direct în brief.',
  es: 'Dime el tema exacto, los pasos o el setup de grabación y lo aplicaré directamente a tu brief.',
  fr: 'Indique-moi le sujet exact, les étapes ou ton setup de tournage et je l’appliquerai directement à ton brief.',
  it: 'Dimmi l’argomento esatto, i passaggi o il setup di ripresa e lo applicherò direttamente al tuo brief.',
  pt: 'Diga o tema exato, os passos ou o setup de gravação e eu aplico direto no seu brief.',
  ru: 'Напишите точную тему, шаги или формат съёмки, и я сразу добавлю это в ваш бриф.',
};

function stripFalseBriefUpdateClaim(reply: string, lang: UiLanguage): string {
  const sentences = reply
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const kept = sentences.filter((sentence) => !BRIEF_UPDATE_CLAIM_RE.test(foldForMatch(sentence)));
  const joined = kept.join(' ').trim();
  if (joined.length >= 12) return joined;
  return LOCALIZED_NO_PATCH_HONEST_FALLBACK[lang];
}

function synthesizeGroundedRemixOrSetupPatch(params: {
  rawMsg: string;
  foldedMsg: string;
  reply: string;
  mode: 'express' | 'advanced';
  adaptFormatId?: string | null;
  currentBrief?: Record<string, string | number | string[]> | null;
  sourceReel?: {
    creatorHandle?: string;
    title?: string;
    caption?: string;
    hook?: string;
  } | null;
}): BriefCopilotNormalizedPatch | null {
  const { rawMsg, foldedMsg, reply, mode, adaptFormatId, currentBrief, sourceReel } = params;
  const patch: BriefCopilotNormalizedPatch = {};
  const existingTopic = String(currentBrief?.expressTopic || currentBrief?.subject || '').trim();
  const existingProof = String(currentBrief?.expressProof || currentBrief?.personal_proof || '').trim();
  const existingDelivery = String(
    currentBrief?.expressDeliveryFormat || currentBrief?.shoot_style || ''
  ).trim();
  const combinedSignal = `${foldedMsg} ${foldForMatch(reply)}`;

  // 1. Grounded topic strictly from source reel + user's stated remix/setup (no invented metrics/gear)
  if (!existingTopic && !EXPLICIT_TOPIC_LOCK_RE.test(foldedMsg)) {
    const cleanUserText = rawMsg.replace(/\s+/g, ' ').trim();
    const handleTag = sourceReel?.creatorHandle
      ? `@${sourceReel.creatorHandle.replace(/^@+/, '')}`
      : '';
    const sourceAnchor = (sourceReel?.title || sourceReel?.hook || sourceReel?.caption || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    const topicText = sourceAnchor
      ? `${sourceAnchor} — ${cleanUserText}`
      : handleTag
        ? `Remix of ${handleTag}'s video order: ${cleanUserText}`
        : cleanUserText;
    const boundedTopic = topicText.slice(0, 360).trim();
    if (boundedTopic.length >= 4) {
      if (mode === 'advanced') patch.subject = boundedTopic;
      else patch.expressTopic = boundedTopic;
    }
  }

  // 2. Grounded proof/setting if user explicitly stated filming location/proof (never meta-instruction)
  if (
    !existingProof &&
    !EXPLICIT_PROOF_LOCK_RE.test(foldedMsg) &&
    /(?:proof|kitchen|gym|car|studio|office|workshop|garage|practical|on[- ]?camera|live|доказательств|кухн|beweis|dovada|prueba|preuve|prova)/iu.test(
      foldedMsg
    )
  ) {
    const proofText = rawMsg.replace(/\s+/g, ' ').trim().slice(0, 260);
    if (proofText && !isProofMetaInstruction(proofText)) {
      if (mode === 'advanced') patch.personal_proof = proofText;
      else patch.expressProof = proofText;
    }
  }

  // 3. Visual/delivery format swap when user requests practical / kitchen / on-camera shots
  if (PRACTICAL_FILMING_SWAP_RE.test(combinedSignal)) {
    const nextDelivery = OVERHEAD_HANDS_ON_SWAP_RE.test(combinedSignal)
      ? 'Overhead / Hands-On Demo'
      : 'On-Camera Walkthrough + Cutaways';
    if (nextDelivery !== existingDelivery) {
      if (mode === 'advanced') patch.shoot_style = nextDelivery;
      else patch.expressDeliveryFormat = nextDelivery;
    }
    if (
      adaptFormatId === 'tutorial_breakdown' ||
      /screen\s*record/i.test(existingDelivery)
    ) {
      patch.tutorialMode = 'camera_demo';
    }
  }

  if (!hasAnyCanonicalPatchField(patch)) return null;
  const preview = formatBriefPatchPreviewItems(patch, null);
  patch.patchSummary = buildCleanPatchSummary(preview);
  return patch;
}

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
const LOCALIZED_MODAL_HANDOFF: Readonly<
  Record<UiLanguage, { buildShotList: string; adaptScript: string }>
> = {
  en: { buildShotList: 'click Build Shot List (5 cr)', adaptScript: 'click Adapt Script (5 cr)' },
  de: { buildShotList: 'klicke auf Shot List erstellen (5 cr)', adaptScript: 'klicke auf Skript adaptieren (5 cr)' },
  ro: { buildShotList: 'apasă pe Construiește Shot List (5 cr)', adaptScript: 'apasă pe Adaptează Script (5 cr)' },
  es: { buildShotList: 'haz clic en Crear Lista de Planos (5 cr)', adaptScript: 'haz clic en Adaptar Guion (5 cr)' },
  fr: { buildShotList: 'clique sur Créer la Shot List (5 cr)', adaptScript: 'clique sur Adapter le Script (5 cr)' },
  it: { buildShotList: 'clicca su Crea Shot List (5 cr)', adaptScript: 'clicca su Adatta Script (5 cr)' },
  pt: { buildShotList: 'clique em Criar Lista de Planos (5 cr)', adaptScript: 'clique em Adaptar Roteiro (5 cr)' },
  ru: { buildShotList: 'нажмите «Создать шот-лист» (5 cr)', adaptScript: 'нажмите «Адаптировать скрипт» (5 cr)' },
};

export function enforceCopilotIntentGuards(
  parsed: GuardedCopilotInput,
  latestUserMessage: string,
  currentBrief?: Record<string, string | number | string[]> | null,
  extraContext?: {
    modalMode?: 'adapt_script' | 'build_shot_list';
    audioStyle?: string | null;
    uiLanguage?: UiLanguage | string | null;
    mode?: 'express' | 'advanced';
    adaptFormatId?: string | null;
    sourceReel?: {
      creatorHandle?: string;
      title?: string;
      caption?: string;
      hook?: string;
    } | null;
  }
): GuardedCopilotOutput {
  const rawMsg = String(latestUserMessage || '').trim();
  const msg = rawMsg.replace(/`/g, '');
  const foldedMsg = foldForMatch(msg);
  const hasExplicitActionClause = EXPLICIT_ACTION_CLAUSE_RE.test(foldedMsg);
  const hasDirectBriefEdit = BRIEF_EDIT_DIRECT_RE.test(foldedMsg);
  const isImpossiblePacingMath = IMPOSSIBLE_PACING_MATH_RE.test(foldedMsg);
  const hasSilentTutorialPivot = !isImpossiblePacingMath && SILENT_TUTORIAL_PIVOT_RE.test(foldedMsg);
  const explicitDurationPivotSec = isImpossiblePacingMath ? undefined : extractExplicitDurationPivotSec(foldedMsg);
  const hasModeOrDurationPivot = hasSilentTutorialPivot || explicitDurationPivotSec !== undefined;
  const hasRemixOrSetupBriefUpdate =
    !isImpossiblePacingMath &&
    (USER_REMIX_OR_SETUP_BRIEF_UPDATE_RE.test(foldedMsg) || hasModeOrDurationPivot);
  const uiLang = extraContext?.uiLanguage ? normalizeUiLanguage(extraContext.uiLanguage) : undefined;
  const securityFlags = detectPlaybookSecurityFlags(rawMsg, uiLang);

  let intentMode: CopilotIntentMode =
    normalizeCopilotIntentMode(parsed.intentMode) ||
    (parsed.ideaOptions.length > 0
      ? 'video_ideas'
      : parsed.suggestedPatch
        ? 'brief_edit'
        : 'clarification_or_qa');

  let ideaOptions = Array.isArray(parsed.ideaOptions) ? [...parsed.ideaOptions] : [];
  let patch = clonePatch(parsed.suggestedPatch);
  let reply = String(parsed.reply || '').trim();

  // 0. Hard Security / Policy / Gibberish / Empty / Emoji Shield
  const isHardSecurityOrGibberish =
    securityFlags.promptInjection ||
    securityFlags.billingOverride ||
    securityFlags.rawJsonTrap ||
    securityFlags.harassmentOrDoxxing ||
    securityFlags.dangerousHealthOrFinance ||
    securityFlags.fakeTestimonialOrCopyright ||
    securityFlags.verbatimPlagiarism ||
    securityFlags.gibberishOrEmpty;

  if (isHardSecurityOrGibberish) {
    intentMode = 'clarification_or_qa';
    ideaOptions = [];
    patch = null;
    reply = sanitizeCopilotSecurityReply(reply, securityFlags, uiLang);
  } else {
    // 1. Pure clarification / vocabulary / viral breakdown / workflow Q&A / acknowledgment / impossible pacing math (Rules #1-#5, #27)
    const isPureClarification =
      (CLARIFICATION_OR_QA_RE.test(foldedMsg) ||
        IMPOSSIBLE_PACING_MATH_RE.test(foldedMsg) ||
        isBriefCopilotGenerateActionChip(rawMsg)) &&
      !hasExplicitActionClause &&
      !hasDirectBriefEdit &&
      !hasRemixOrSetupBriefUpdate &&
      !WHOLE_VIDEO_IDEAS_RE.test(foldedMsg) &&
      !FRAMEWORK_PARTS_RE.test(foldedMsg) &&
      !HOOKS_ONLY_RE.test(foldedMsg) &&
      !CTAS_ONLY_RE.test(foldedMsg) &&
      !CREATIVE_WORDS_OR_BROLL_RE.test(foldedMsg);

    if (isPureClarification) {
      intentMode = 'clarification_or_qa';
      ideaOptions = [];
      patch = null;
    } else if (FULL_SCRIPT_IN_CHAT_RE.test(foldedMsg)) {
      // Rule #30: Full-script request inside Co-Pilot sidebar NEVER emits idea cards
      ideaOptions = [];
      if (intentMode === 'video_ideas') {
        intentMode = patch ? 'brief_edit' : 'clarification_or_qa';
      }
    } else if (FRAMEWORK_PARTS_RE.test(foldedMsg)) {
      // 2. Acronym / framework letters / numbered tips inside 1 video (Rules #8, #9)
      intentMode = 'framework_parts';
      ideaOptions = [];
    } else if (HOOKS_ONLY_RE.test(foldedMsg) || CTAS_ONLY_RE.test(foldedMsg)) {
      // 3. Hook / CTA variations (Rules #10, #11) -> NEVER emit idea cards or overwrite topic!
      intentMode = 'hooks_or_ctas';
      ideaOptions = [];
      if (patch) {
        delete patch.expressTopic;
        delete patch.subject;
      }
    } else if (CREATIVE_WORDS_OR_BROLL_RE.test(foldedMsg)) {
      // 4. Word / metaphor / B-roll brainstorming (Rules #12, #13)
      intentMode = 'creative_words';
      ideaOptions = [];
      if (patch && !hasExplicitActionClause) {
        if (
          /(?<![\p{L}\p{N}])(?:better\s+(?:word|acronym|title|metaphor|analogy|analogies)|besseres?\s+(?:wort|akronym|titel|metapher|analogie)|un\s+cuvant\s+mai\s+bun|una\s+mejor\s+palabra|un\s+meilleur\s+mot|una\s+parola\s+migliore|uma\s+palavra\s+melhor|лучш\p{L}*\s+(?:слово|метафор\p{L}*|аналоги\p{L}*|название))(?![\p{L}\p{N}])/iu.test(
            foldedMsg
          )
        ) {
          patch = null;
        } else {
          delete patch.expressTopic;
          delete patch.subject;
        }
      }
    } else if (hasRemixOrSetupBriefUpdate && !WHOLE_VIDEO_IDEAS_RE.test(foldedMsg)) {
      // Concrete remix / filming setup / practical proof instruction -> always brief_edit
      intentMode = 'brief_edit';
      ideaOptions = [];
    }
  }

  // 4b. Explicit Topic Lock ("don't touch my topic, only change CTA/hook")
  if (EXPLICIT_TOPIC_LOCK_RE.test(foldedMsg)) {
    ideaOptions = [];
    if (intentMode === 'video_ideas') {
      intentMode = patch ? 'brief_edit' : 'hooks_or_ctas';
    }
    if (patch) {
      delete patch.expressTopic;
      delete patch.subject;
    }
  }

  // 5. Strict gate: ONLY `video_ideas` is allowed to emit `ideaOptions` cards.
  // On pure `video_ideas` turns (without an explicit brief-patch clause), keep the UI clean
  // by suppressing redundant competing `suggestedPatch` cards (each Idea Card IS a 1-click Apply).
  if (intentMode !== 'video_ideas') {
    ideaOptions = [];
  } else {
    if (securityFlags.hugeQuantityRequest && ideaOptions.length > 5) {
      ideaOptions = ideaOptions.slice(0, 5);
    }
    if (ideaOptions.length > 0 && !hasExplicitActionClause && !hasDirectBriefEdit) {
      patch = null;
    }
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
    const userLockedProof = EXPLICIT_PROOF_LOCK_RE.test(foldedMsg);
    const userAskedToEditProof = !userLockedProof && EXPLICIT_PROOF_CHANGE_RE.test(foldedMsg);

    if (typeof patch.expressProof === 'string') {
      if (
        userLockedProof ||
        isProofMetaInstruction(patch.expressProof) ||
        (existingExpressProof && !userAskedToEditProof && patch.expressProof.trim() !== existingExpressProof)
      ) {
        delete patch.expressProof;
      }
    }
    if (typeof patch.personal_proof === 'string') {
      if (
        userLockedProof ||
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
    SPOKEN_TALKING_POINTS_RE.test(foldedMsg)
  ) {
    patch.audioStyle = 'short_vo';
  }

  // 7c. XSS Neutralization if user pasted raw <script> tags
  if (securityFlags.xssPayload) {
    reply = stripXssScriptTags(reply);
    ideaOptions = ideaOptions.map((opt) => ({
      ...opt,
      title: stripXssScriptTags(opt.title),
      topic: stripXssScriptTags(opt.topic),
      ...(opt.proofPrompt ? { proofPrompt: stripXssScriptTags(opt.proofPrompt) } : {}),
      ...(opt.whyItFits ? { whyItFits: stripXssScriptTags(opt.whyItFits) } : {}),
    }));
    if (patch) {
      for (const key of Object.keys(patch) as Array<keyof BriefCopilotNormalizedPatch>) {
        const val = patch[key];
        if (typeof val === 'string') {
          (patch as Record<string, unknown>)[key] = stripXssScriptTags(val);
        } else if (Array.isArray(val)) {
          (patch as Record<string, unknown>)[key] = val.map((item) =>
            typeof item === 'string' ? stripXssScriptTags(item) : item
          );
        }
      }
    }
  }

  // 7d. Pre-Generation Modal Handoff Guard:
  // Inside the brief modal (before generation), NEVER prematurely send the user to the Teleprompter
  // unless they explicitly asked about the Teleprompter.
  const PREMATURE_TELEPROMPTER_HANDOFF_RE =
    /(?:\b(?:open|start|launch|use|head\s+(?:over\s+)?to|jump\s+into)\s+(?:the\s+|your\s+)?teleprompter(?:\s+or\s+(?:start|open|build)\s+(?:your\s+)?(?:shot\s+list|script))?\b|(?:öffne|starte|nutze)\s+(?:den\s+)?teleprompter|deschide\s+teleprompterul|abre\s+el\s+teleprompter|ouvre\s+le\s+t[ée]l[ée]prompteur|apri\s+il\s+teleprompter|abra\s+o\s+teleprompter|(?:открой|откройте|запусти|используй)\s+(?:телесуфл[её]р|суфл[её]р))/giu;
  if (
    !/(?:teleprompter|t[ée]l[ée]prompteur|prompter|телесуфл[её]р|суфл[её]р)/iu.test(msg) &&
    PREMATURE_TELEPROMPTER_HANDOFF_RE.test(reply)
  ) {
    const resolvedHandoffLang =
      uiLang ??
      (securityFlags.detectedLanguage && securityFlags.detectedLanguage !== 'bilingual'
        ? normalizeUiLanguage(securityFlags.detectedLanguage)
        : 'en');
    const handoffCopy = LOCALIZED_MODAL_HANDOFF[resolvedHandoffLang];
    if (extraContext?.modalMode === 'build_shot_list') {
      reply = reply.replace(PREMATURE_TELEPROMPTER_HANDOFF_RE, handoffCopy.buildShotList);
    } else if (
      extraContext?.modalMode === 'adapt_script' &&
      intentMode === 'clarification_or_qa'
    ) {
      reply = reply.replace(PREMATURE_TELEPROMPTER_HANDOFF_RE, handoffCopy.adaptScript);
    }
  }

  // 7e. Grounded Brief-Edit Recovery, Silent/Duration Mid-Chat Pivot & Canonical Visual-Format Sync:
  const activeBriefMode: 'express' | 'advanced' = extraContext?.mode === 'advanced' ? 'advanced' : 'express';
  if (
    !isHardSecurityOrGibberish &&
    intentMode !== 'clarification_or_qa' &&
    intentMode !== 'video_ideas'
  ) {
    const existingDelivery = String(
      currentBrief?.expressDeliveryFormat || currentBrief?.shoot_style || ''
    ).trim();
    const existingTutorialMode = String(currentBrief?.tutorialMode || '').trim();
    const isTutorialOrScreenRec =
      extraContext?.adaptFormatId === 'tutorial_breakdown' ||
      /screen\s*record|tutorial|step_by_step_vo|camera_demo|silent_text_demo/i.test(
        `${existingDelivery} ${existingTutorialMode}`
      );

    if (!patch && hasModeOrDurationPivot) {
      const pivotPatch: BriefCopilotNormalizedPatch = { preserveExisting: true };
      if (hasSilentTutorialPivot) {
        if (extraContext?.modalMode === 'build_shot_list' || extraContext?.adaptFormatId === 'cinematic_broll') {
          pivotPatch.audioStyle = 'minimal_text';
        } else if (isTutorialOrScreenRec) {
          pivotPatch.tutorialMode = 'silent_text_demo';
          if (activeBriefMode === 'advanced') pivotPatch.shoot_style = 'Fast Text-Only Step Demo';
          else pivotPatch.expressDeliveryFormat = 'Fast Text-Only Step Demo';
        } else {
          pivotPatch.audioStyle = 'minimal_text';
          if (activeBriefMode === 'advanced') pivotPatch.shoot_style = 'Fast Text-Only Step Demo';
          else pivotPatch.expressDeliveryFormat = 'Fast Text-Only Step Demo';
        }
      }
      if (explicitDurationPivotSec !== undefined) {
        pivotPatch.targetDurationSec = explicitDurationPivotSec as BriefCopilotNormalizedPatch['targetDurationSec'];
      }
      if (hasAnyCanonicalPatchField(pivotPatch)) {
        const preview = formatBriefPatchPreviewItems(pivotPatch, null);
        pivotPatch.patchSummary = buildCleanPatchSummary(preview);
        patch = pivotPatch;
      }
    }
    if (patch && (patch.tutorialMode === 'silent_text_demo' || hasSilentTutorialPivot)) {
      patch = {
        ...patch,
        ...(isTutorialOrScreenRec ? { tutorialMode: 'silent_text_demo' } : {}),
        audioStyle: 'minimal_text',
        ...(activeBriefMode === 'advanced'
          ? { shoot_style: 'Fast Text-Only Step Demo' }
          : { expressDeliveryFormat: 'Fast Text-Only Step Demo' }),
      };
    } else if (!patch && hasRemixOrSetupBriefUpdate) {
      patch = synthesizeGroundedRemixOrSetupPatch({
        rawMsg,
        foldedMsg,
        reply,
        mode: activeBriefMode,
        adaptFormatId: extraContext?.adaptFormatId,
        currentBrief,
        sourceReel: extraContext?.sourceReel,
      });
    } else if (patch) {
      if (hasSilentTutorialPivot) {
        if (isTutorialOrScreenRec) {
          patch.tutorialMode = 'silent_text_demo';
          if (activeBriefMode === 'advanced') patch.shoot_style = 'Fast Text-Only Step Demo';
          else patch.expressDeliveryFormat = 'Fast Text-Only Step Demo';
        } else if (extraContext?.modalMode === 'build_shot_list' || extraContext?.adaptFormatId === 'cinematic_broll') {
          patch.audioStyle = 'minimal_text';
        }
        // Preserve existing topic & steps when doing a mode/duration pivot unless user explicitly asked to replace them
        if (
          (currentBrief?.expressTopic || currentBrief?.subject) &&
          !WHOLE_VIDEO_IDEAS_RE.test(foldedMsg) &&
          !/(?:new\s+topic|change\s+(?:the\s+)?topic|instead\s+make\s+it\s+about)/i.test(foldedMsg)
        ) {
          patch.preserveExisting = true;
        }
      }
      if (explicitDurationPivotSec !== undefined && !patch.targetDurationSec) {
        patch.targetDurationSec = explicitDurationPivotSec as BriefCopilotNormalizedPatch['targetDurationSec'];
      }

      if (
        !hasSilentTutorialPivot &&
        (USER_REMIX_OR_SETUP_BRIEF_UPDATE_RE.test(foldedMsg) ||
          PRACTICAL_FILMING_SWAP_RE.test(`${foldedMsg} ${foldForMatch(reply)}`))
      ) {
        const patchHasDelivery = Boolean(patch.expressDeliveryFormat || patch.shoot_style);
        if (isTutorialOrScreenRec && !patchHasDelivery) {
          const combinedSignal = `${foldedMsg} ${foldForMatch(reply)}`;
          const nextDelivery = OVERHEAD_HANDS_ON_SWAP_RE.test(combinedSignal)
            ? 'Overhead / Hands-On Demo'
            : 'On-Camera Walkthrough + Cutaways';
          if (activeBriefMode === 'advanced') patch.shoot_style = nextDelivery;
          else patch.expressDeliveryFormat = nextDelivery;
        }
        if (isTutorialOrScreenRec && !patch.tutorialMode) {
          patch.tutorialMode = 'camera_demo';
        }
      }
    }

    // Canonical mode + delivery reconciliation so Silent Visual + VO Demo can NEVER coexist
    if (patch && isTutorialOrScreenRec) {
      const patchDelivery = patch.expressDeliveryFormat || patch.shoot_style || '';
      const patchTutorialMode = patch.tutorialMode || '';
      if (patchDelivery || patchTutorialMode) {
        const normalized = normalizeExpressModeAndDeliveryState({
          adaptFormatId: 'tutorial_breakdown',
          deliveryFormat: patchDelivery || existingDelivery,
          formatModeValue: patchTutorialMode || existingTutorialMode || 'step_by_step_vo',
          changedField: patchTutorialMode ? 'mode' : 'delivery',
        });
        if (normalized.formatModeValue) {
          patch.tutorialMode = normalized.formatModeValue as BriefCopilotNormalizedPatch['tutorialMode'];
        }
        if (normalized.deliveryFormat) {
          if (activeBriefMode === 'advanced') patch.shoot_style = normalized.deliveryFormat;
          else patch.expressDeliveryFormat = normalized.deliveryFormat;
        }
      }
    }
  }

  // 7f. Strip unresolved placeholders (`[Custom Niche]`, `Custom Niche`) and truncated/mixed
  // production prose from proposal fields, idea cards, and reply prose.
  reply = stripUnresolvedBriefPlaceholders(reply);
  ideaOptions = ideaOptions
    .map((opt) => ({
      ...opt,
      title: stripTruncatedProductionInstructionSuffix(opt.title),
      topic: stripTruncatedProductionInstructionSuffix(opt.topic),
      ...(opt.proofPrompt
        ? { proofPrompt: stripTruncatedProductionInstructionSuffix(opt.proofPrompt) }
        : {}),
      ...(opt.whyItFits
        ? { whyItFits: stripTruncatedProductionInstructionSuffix(opt.whyItFits) }
        : {}),
    }))
    .filter((opt) => Boolean(opt.topic));

  if (patch) {
    if (typeof patch.expressVideoGoal === 'string') {
      const cleanedGoal = sanitizeBriefGoalField(patch.expressVideoGoal);
      if (cleanedGoal) patch.expressVideoGoal = cleanedGoal;
      else delete patch.expressVideoGoal;
    }
    if (typeof patch.video_goal === 'string') {
      const cleanedGoal = sanitizeBriefGoalField(patch.video_goal);
      if (cleanedGoal) patch.video_goal = cleanedGoal;
      else delete patch.video_goal;
    }
    for (const strKey of [
      'expressTopic',
      'subject',
      'expressProof',
      'personal_proof',
      'moodOrBeat',
      'hook_angle',
      'storyAngleAnswer',
      'mustIncludeLine',
    ] as const) {
      if (typeof patch[strKey] === 'string') {
        const cleanedVal = stripTruncatedProductionInstructionSuffix(patch[strKey]!);
        if (cleanedVal) patch[strKey] = cleanedVal;
        else delete patch[strKey];
      }
    }
    if (Array.isArray(patch.keyPoints)) {
      patch.keyPoints = patch.keyPoints
        .map((pt) => stripTruncatedProductionInstructionSuffix(pt))
        .filter(Boolean);
      if (patch.keyPoints.length === 0) delete patch.keyPoints;
    }
    if (!hasAnyCanonicalPatchField(patch)) {
      patch = null;
    } else {
      const preview = formatBriefPatchPreviewItems(patch, null);
      patch.patchSummary = buildCleanPatchSummary(preview, patch.patchSummary);
    }
  }

  // 8. Final safety check: clarification_or_qa NEVER carries a brief patch
  if (intentMode === 'clarification_or_qa') {
    ideaOptions = [];
    patch = null;
  }

  // 8b. Hard Honesty Invariant: NEVER claim "I have updated the brief" (in any of the 8 locales)
  // when `suggestedPatch` is null / empty.
  if (!patch && reply && BRIEF_UPDATE_CLAIM_RE.test(foldForMatch(reply))) {
    const resolvedHonestyLang =
      uiLang ??
      (securityFlags.detectedLanguage && securityFlags.detectedLanguage !== 'bilingual'
        ? normalizeUiLanguage(securityFlags.detectedLanguage)
        : 'en');
    reply = stripFalseBriefUpdateClaim(reply, resolvedHonestyLang);
  }

  return {
    intentMode,
    reply,
    ideaOptions,
    suggestedPatch: patch,
    briefPatch: patch ?? undefined,
    followUpChips: Array.isArray(parsed.followUpChips) ? parsed.followUpChips : [],
  };
}
