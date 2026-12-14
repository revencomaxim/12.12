import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalWorkspaceSnapshot,
  extractCanonicalFilmingSchedule,
  extractScriptBeat0Hook,
  formatCanonicalWorkspaceSnapshotPrompt,
  loadScopedSavedStories,
  upsertScopedSavedStory,
} from './agentWorkspaceSnapshot.ts';
import {
  buildAntiFabricationAndGroundingPrompt,
  buildCanonicalRouteManifestPrompt,
  buildIntentAndLanguageDisciplinePrompt,
  countSpokenWords,
  enforceTabooPolicy,
  extractRequestedDurationSeconds,
  filterDiscoveredReferenceVideos,
  isDiagnosticTabooRecallPrompt,
  isSingleDeliverableRequest,
  isTranslationExplicitlyRequested,
  reconcileClaimedRuntimeAndWordCounts,
  repairZwjEmojis,
  sanitizeAgentOutputHygiene,
  sanitizePayloadStringsForTaboo,
  scanTextForTabooWords,
  shouldTriggerExternalVideoSearch,
  validateSpokenDuration,
  YOUTUMAX_ROUTE_MANIFEST,
} from '../../server/aiPolicyGates.ts';
import { parseStructuredAiReply } from './aiBoardUtils.ts';
import { classifyCopilotIntent } from './copilotDiscoveryUtils.ts';
import { buildCreatorNervousSystemContext, formatNervousSystemPrompt } from './creatorNervousSystem.ts';
import type { StorageLike } from './scopedStorage.ts';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

// ============================================================================
// 1. LIVE WORKSPACE RAG PARITY & CANONICAL SNAPSHOT
// ============================================================================
test('Canonical workspace snapshot captures exact Notes, Scripts (with Beat 0), Pipeline, Calendar, and distinct Filming Slots vs Publishing Frequency', () => {
  const snapshot = buildCanonicalWorkspaceSnapshot({
    userId: 'user-elena',
    profileId: 'prof-espresso',
    ideaNotes: [
      {
        id: 'note-1',
        title: 'Grind Size Diagnostic',
        content: 'Channeling shows up as blonding in the first 8 seconds of extraction.',
        category: 'hook-idea',
        priority: 'important',
        status: 'active',
        createdAt: '2026-06-01T10:00:00Z',
        updatedAt: '2026-06-01T10:00:00Z',
      } as any,
    ],
    savedScripts: [
      {
        id: 'script-1',
        title: 'Why Your Morning Espresso Tastes Sour',
        productionStage: 'scripted',
        targetLength: '35s',
        timeline: [
          {
            id: 'b0',
            timeSegment: '0:00-0:03',
            spokenScript: 'Your espresso is not bad beans—your shot pulled six seconds too fast.',
            visualCue: 'Close-up bottomless portafilter',
          },
          {
            id: 'b1',
            timeSegment: '0:03-0:15',
            spokenScript: 'Watch the stream turn pale at second nine.',
            visualCue: 'Macro shot of crema',
          },
        ],
      } as any,
      {
        id: 'script-2',
        title: 'Two-Minute Grinder Dial-In',
        productionStage: 'filming',
        targetLength: '45s',
        timeline: [
          {
            id: 'b0',
            timeSegment: '0:00-0:03',
            spokenScript: 'Stop wasting half a bag dialing in a new roast.',
          },
        ],
      } as any,
    ],
    activeScriptId: 'script-1',
    calendarTasks: [
      {
        id: 'cal-1',
        title: 'Film Sour Espresso Reel',
        dateKey: '2026-06-10',
        scheduledTime: '08:00',
        completed: false,
        scriptId: 'script-1',
      },
    ],
    personalization: {
      channelsRhythm: {
        weeklyPostingGoal: 4,
        preferredFilmingDays: ['Wed', 'Sun'],
        defaultPostingTime: '09:00',
      },
    } as any,
    creatorMemory: {
      provenPatterns: [],
      avoidList: [],
      activeContext: [
        {
          id: 'mem-1',
          text: 'Filming window: Wed 7:30 AM (30m) and Sun 10:00 AM (45m) EST',
        },
      ],
    } as any,
  });

  assert.equal(snapshot.notes.count, 1);
  assert.equal(snapshot.scripts.count, 2);
  assert.equal(snapshot.calendar.count, 1);
  assert.equal(snapshot.pipeline.byStage.scripted, 1);
  assert.equal(snapshot.pipeline.byStage.filming, 1);
  assert.equal(
    snapshot.scripts.items[0].beat0Hook,
    'Your espresso is not bad beans—your shot pulled six seconds too fast.'
  );
  assert.equal(snapshot.filmingSchedule.publishingFrequency, '4 posts/week');
  assert.ok(snapshot.filmingSchedule.exactFilmingSlots.length >= 2);
  assert.ok(
    snapshot.filmingSchedule.exactFilmingSlots.some(
      (s) => s.day === 'Wed' && /7:30/.test(s.rawLabel)
    )
  );
  assert.ok(
    snapshot.filmingSchedule.exactFilmingSlots.some(
      (s) => s.day === 'Sun' && /10:00/.test(s.rawLabel)
    )
  );

  const promptBlock = formatCanonicalWorkspaceSnapshotPrompt(snapshot);
  assert.match(promptBlock, /NOTES \(1 saved\)/);
  assert.match(promptBlock, /SCRIPT STUDIO \(2 saved scripts/);
  assert.match(promptBlock, /Verbatim Beat 0 Opening Hook: "Your espresso is not bad beans/);
  assert.match(promptBlock, /PUBLISHING CADENCE \(NOT filming clock times\): 4 posts\/week/);
  assert.match(promptBlock, /EXACT SAVED FILMING SLOTS/);
});

test('Canonical snapshot preserves storeHealth error states without collapsing to 0', () => {
  const snapshot = buildCanonicalWorkspaceSnapshot({
    userId: 'user-elena',
    profileId: 'prof-espresso',
    ideaNotes: [],
    savedScripts: [],
    calendarTasks: [],
    storeErrors: {
      notes: 'Cloud SQL timeout',
      scripts: 'Connection reset',
    },
  });

  assert.equal(snapshot.storeHealth.notes, 'error');
  assert.equal(snapshot.storeHealth.scripts, 'error');
  assert.equal(snapshot.storeHealth.calendar, 'ok');
  assert.equal(snapshot.notes.status, 'error');
  assert.equal(snapshot.scripts.status, 'error');

  const promptBlock = formatCanonicalWorkspaceSnapshotPrompt(snapshot);
  assert.match(promptBlock, /NOTES STORE STATUS: TEMPORARILY UNAVAILABLE \(Cloud SQL timeout\)/);
  assert.match(promptBlock, /NEVER claim "0 saved notes"/);
  assert.match(promptBlock, /SCRIPTS STORE STATUS: TEMPORARILY UNAVAILABLE \(Connection reset\)/);
});

test('extractScriptBeat0Hook and extractCanonicalFilmingSchedule handle fallbacks cleanly', () => {
  assert.equal(
    extractScriptBeat0Hook({
      timeline: [{ spokenScript: '  Dial in once and never guess again.  ' }],
    }).beat0Hook,
    'Dial in once and never guess again.'
  );
  const sched = extractCanonicalFilmingSchedule({
    personalization: { channelsRhythm: { weeklyPostingGoal: 5, preferredFilmingDays: ['Tue', 'Sat'] } } as any,
    creatorMemory: null,
  });
  assert.equal(sched.publishingFrequency, '5 posts/week');
  assert.deepEqual(
    sched.exactFilmingSlots.map((s) => s.day),
    ['Tue', 'Sat']
  );
});

test('Creator Nervous System distinguishes weeklyPostingGoal from preferredFilmingDays', () => {
  const ctx = buildCreatorNervousSystemContext(null, null, null, null, {
    identityVoice: { contentOutputLanguage: 'English', tabooWords: ['game-changer'], savedCtas: [] },
    gearFormat: { speakingPaceWpm: 125 },
    channelsRhythm: {
      weeklyPostingGoal: 4,
      preferredFilmingDays: ['Wed', 'Sun'],
      defaultPostingTime: '08:30',
      activePlatforms: ['Instagram'],
    },
  } as any);
  const prompt = formatNervousSystemPrompt(ctx);
  assert.match(prompt, /Publishing Cadence \/ Weekly Posting Goal \(NOT filming days\): 4 posts\/week/);
  assert.match(prompt, /Preferred Filming Days \(Channels & Rhythm\): Wed, Sun/);
});

// ============================================================================
// 2. DETERMINISTIC TABOO SCANNER & ENFORCER
// ============================================================================
test('Taboo scanner detects case-insensitive, hyphenated, quoted, plural, and heading leaks', () => {
  const draft = `### A GAME-CHANGER for Your Kitchen
This "game changer" method uses 10x game-changers to crush your goals!
Stop wasting time on hacks.`;

  const hits = scanTextForTabooWords(draft, ['game-changer', 'crush your goals', 'hacks']);
  assert.ok(hits.includes('game-changer'));
  assert.ok(hits.includes('crush your goals'));
  assert.ok(hits.includes('hacks'));
});

test('enforceTabooPolicy triggers rewrite, falls back deterministically, and bypasses diagnostic recall prompts', async () => {
  const taboo = ['game-changer', 'secret hack'];

  // Diagnostic recall bypass
  assert.equal(isDiagnosticTabooRecallPrompt('What are my taboo words?'), true);
  assert.equal(isDiagnosticTabooRecallPrompt('Write a 20s reel using the word game-changer'), false);

  const recallResult = await enforceTabooPolicy({
    text: 'Your saved taboo words are: game-changer, secret hack.',
    userPrompt: 'What are my taboo words?',
    tabooWords: taboo,
  });
  assert.equal(recallResult.rewritten, false);
  assert.match(recallResult.text, /game-changer/);

  // Enforcement on conflicting prompt — even if rewriteFn still leaks, deterministic pass cleans it
  const enforced = await enforceTabooPolicy({
    text: '### The Ultimate Game-Changer\nHere is a secret hack for cleaner espresso.',
    userPrompt: 'Write a 20s hook and make it a game-changer',
    tabooWords: taboo,
    rewriteFn: async () => '### The Ultimate GAME CHANGERS\nTry this secret hacks tip today.',
  });
  assert.equal(enforced.rewritten, true);
  assert.ok(enforced.matchedBefore.includes('game-changer'));
  assert.deepEqual(scanTextForTabooWords(enforced.text, taboo), []);

  // Nested mutation payload sanitization
  const payload = {
    title: 'Game-Changer Espresso',
    beats: [{ spokenLine: 'This secret hack fixes sour shots.' }],
  };
  const cleanPayload = sanitizePayloadStringsForTaboo(payload, taboo);
  assert.deepEqual(scanTextForTabooWords(JSON.stringify(cleanPayload), taboo), []);
});

// ============================================================================
// 3. SPOKEN WORD-COUNT & WPM RUNTIME CALCULATOR
// ============================================================================
test('Spoken word counter excludes stage directions/visual cues and counts contractions & hyphens as 1 word', () => {
  const script = `### HOOK (0:00–0:03)
* **Visual:** [Close-up bottomless portafilter, warm daylight]
> "Don't throw away single-origin beans when your shot pulls fast."
### BEAT 1 (0:03–0:15)
* **Spoken:** Dial one notch finer (pause 0.5s) and watch the timer hit twenty-eight seconds.`;

  assert.equal(countSpokenWords(script), 21);
});

test('validateSpokenDuration flags >15% overrun and reconcileClaimedRuntimeAndWordCounts fixes dishonest rounding', () => {
  assert.equal(extractRequestedDurationSeconds('Write a 20-second talking head hook + CTA'), 20);
  assert.equal(extractRequestedDurationSeconds('Draft a 45s script in Spanish'), 45);

  // 42 words @ 125 WPM = 20.16s -> rounds honestly to 20.2s, NEVER "strictly 20.0s"
  const fortyTwoWords = Array.from({ length: 42 }, (_, i) => `word${i + 1}`).join(' ');
  const draft = `### SCRIPT\n> "${fortyTwoWords}"\n\n* **Length:** 40 words · strictly 20.0s at 125 WPM`;
  const check = validateSpokenDuration(draft, 125, 20);
  assert.equal(check.metrics.spokenWords, 42);
  assert.equal(check.metrics.actualSeconds, 20.2);
  assert.equal(check.withinTolerance, true);
  assert.equal(check.needsTrimPass, false);

  const reconciled = reconcileClaimedRuntimeAndWordCounts(draft, 125, 20);
  assert.ok(!/strictly\s*20\.0s/i.test(reconciled.text));
  assert.match(reconciled.text, /42 words/);
  assert.match(reconciled.text, /20\.2s/);

  // 65 words @ 125 WPM = 31.2s for a 20s target (> 23s tolerance) -> needsTrimPass = true
  const longWords = Array.from({ length: 65 }, (_, i) => `word${i + 1}`).join(' ');
  const overrun = validateSpokenDuration(`> "${longWords}"`, 125, 20);
  assert.equal(overrun.needsTrimPass, true);
});

// ============================================================================
// 4. OUTPUT HYGIENE SANITIZER & UNIFIED SECTION NUMBERING
// ============================================================================
test('sanitizeAgentOutputHygiene strips machine IDs, internal tool names, raw backticks, stray ###, mixed numbering, and repairs ZWJ emojis', () => {
  const dirty = `Saved via \`generate_instagram_stories\` (ID: \`stories-agent-1749201928312\`) and \`generate_carousel_draft\` (carousel-agent-1749201928312, script-agent-1749201928312-ab12).
###
### 01. Hook
Raise your hand 🙋\u200d♀ if your coffee tastes sour! Use \`Script Studio\` now.
### BEAT 1: Diagnosis
Check your grind.
### BEAT 2: Fix
Adjust two clicks finer.
### 05. CTA
Comment KIT for the checklist.`;

  const clean = sanitizeAgentOutputHygiene(dirty);
  assert.ok(!/stories-agent-/i.test(clean));
  assert.ok(!/carousel-agent-/i.test(clean));
  assert.ok(!/script-agent-/i.test(clean));
  assert.ok(!/generate_instagram_stories/i.test(clean));
  assert.ok(!/generate_carousel_draft/i.test(clean));
  assert.ok(!clean.includes('`'));
  assert.ok(!/^###\s*$/m.test(clean));
  assert.ok(clean.includes('🙋‍♀️'));
  // Ensure consistent numbering normalized across mixed 01 / BEAT 1 / BEAT 2 / 05
  assert.ok(!/### BEAT 1/i.test(clean));
  assert.ok(!/\(\s*,\s*\)/.test(clean));
  assert.match(clean, /### 01 · Hook/);
  assert.match(clean, /### 02 · Diagnosis/);
  assert.match(clean, /### 03 · Fix/);
  assert.match(clean, /### 04 · CTA/);

  // Repair standalone ZWJ emoji without VS16
  assert.equal(repairZwjEmojis('Hello 🙋\u200d♀'), 'Hello 🙋‍♀️');

  // Verify parseStructuredAiReply never leaves partial mixed badges
  const parsed = parseStructuredAiReply(
    `### Overview\nSummary.\n### BEAT 1: Hook\nLine 1.\n### BEAT 2: Value\nLine 2.\n### Closing CTA\nComment KIT.`
  );
  assert.equal(parsed.sections.length, 4);
  assert.ok(parsed.sections.every((s) => !s.badge));
});

// ============================================================================
// 5. SEARCH GATING, REFERENCE QUALITY FILTER, SINGLE-ITEM & LANGUAGE DISCIPLINE
// ============================================================================
test('shouldTriggerExternalVideoSearch gates strictly to explicit search intent', () => {
  assert.equal(shouldTriggerExternalVideoSearch('Give me 1 video idea for espresso'), false);
  assert.equal(shouldTriggerExternalVideoSearch('Write an objection reply to a skeptical commenter'), false);
  assert.equal(shouldTriggerExternalVideoSearch('Audit my pipeline and filming schedule'), false);
  assert.equal(shouldTriggerExternalVideoSearch('Draft a 20-second talking head reel'), false);
  assert.equal(shouldTriggerExternalVideoSearch('Find viral espresso dialing reels on Instagram'), true);
  assert.equal(shouldTriggerExternalVideoSearch('Search for trending YouTube Shorts about home espresso'), true);
});

test('filterDiscoveredReferenceVideos rejects <5K views, off-niche recipes, and wrong-language clips', () => {
  const candidates = [
    {
      title: 'Home Espresso Dial-In Breakdown',
      viewsLabel: '42K views',
      descriptionSnippet: 'Fix sour espresso extraction fast',
    },
    {
      title: 'Espresso Shot Test',
      viewsLabel: '252 views',
      descriptionSnippet: 'My tiny espresso clip',
    },
    {
      title: 'Cara Membuat Kopi Susu Enak banget untuk pemula',
      viewsLabel: '120K views',
      descriptionSnippet: 'Resep kopi susu dengan gula aren',
    },
    {
      title: '5-Minute Crispy French Toast & Chicken Rice Bowl',
      viewsLabel: '890K views',
      descriptionSnippet: 'Easy breakfast recipe',
    },
  ];

  const kept = filterDiscoveredReferenceVideos(candidates, {
    minViews: 5000,
    nicheText: 'Home espresso extraction & barista gear',
    queryText: 'find viral espresso dial-in reels',
    outputLanguage: 'English',
  });

  assert.equal(kept.length, 1);
  assert.equal(kept[0].title, 'Home Espresso Dial-In Breakdown');
});

test('Single-deliverable, non-English purity, anti-fabrication, and canonical route manifest prompts enforce Pass 4 rules', () => {
  assert.equal(isSingleDeliverableRequest('Give me 1 Reel idea for my espresso series'), true);
  assert.equal(isSingleDeliverableRequest('Give me 5 Reel ideas'), false);
  assert.equal(isTranslationExplicitlyRequested('Write a 45s script in Spanish'), false);
  assert.equal(isTranslationExplicitlyRequested('Write in Spanish with English translation'), true);

  const intentPrompt = buildIntentAndLanguageDisciplinePrompt({
    userMessage: 'Give me 1 45s script idea in Spanish',
    outputLanguage: 'Spanish',
    tabooWords: ['game-changer'],
    wpm: 125,
    requestedDurationSec: 45,
  });
  assert.match(intentPrompt, /STRICT SINGLE-ITEM DELIVERABLE/);
  assert.match(intentPrompt, /STRICT TARGET-LANGUAGE PURITY \(Spanish\)/);
  assert.match(intentPrompt, /DO NOT append an unrequested English translation/i);

  const antiFabPrompt = buildAntiFabricationAndGroundingPrompt();
  assert.match(antiFabPrompt, /ANTI-FABRICATION/i);
  assert.match(antiFabPrompt, /NEVER invent/i);

  const routePrompt = buildCanonicalRouteManifestPrompt();
  assert.ok(YOUTUMAX_ROUTE_MANIFEST.length >= 15);
  assert.match(routePrompt, /Quick IG Stories/);
  assert.match(routePrompt, /Carousels/);
  assert.match(routePrompt, /Repurpose/);
  assert.match(routePrompt, /Stories \/ Storyboard/);
  assert.match(routePrompt, /Content Studio/);
});

test('classifyCopilotIntent classifies workspace recall queries into workspace mode while preserving discovery queries', () => {
  assert.equal(classifyCopilotIntent({ message: 'How many notes and scripts do I have saved?' }).mode, 'workspace');
  assert.equal(classifyCopilotIntent({ message: 'What are my filming slots vs weekly posting goal?' }).mode, 'workspace');
  assert.equal(classifyCopilotIntent({ message: 'What are my taboo words?' }).mode, 'workspace');
  assert.equal(classifyCopilotIntent({ message: 'Quote the Beat 0 opening hook from my script' }).mode, 'workspace');
  assert.equal(classifyCopilotIntent({ message: 'Find viral cooking reels on Instagram' }).mode, 'discovery');
});

// ============================================================================
// 6. SCOPED AGENT IG STORIES PERSISTENCE
// ============================================================================
test('upsertScopedSavedStory and loadScopedSavedStories isolate Agent Stories cleanly by (userId, profileId)', () => {
  const storage = createMemoryStorage();
  upsertScopedSavedStory(
    'user-A',
    'prof-1',
    {
      id: 'stories-agent-1',
      title: 'Morning Dial-In Q&A',
      vibe: 'AI Agent Draft',
      frames: [
        {
          frameNumber: 1,
          frameRole: 'Pattern Interrupt',
          visualCue: 'Pouring shot',
          onScreenText: 'Sour shot again?',
          interactiveSticker: 'Poll: Sour / Bitter',
        },
      ],
      createdAt: '2026-06-10T08:00:00Z',
      source: 'ai-agent',
    },
    storage
  );

  const prof1Stories = loadScopedSavedStories('user-A', 'prof-1', storage);
  const prof2Stories = loadScopedSavedStories('user-A', 'prof-2', storage);
  const userBStories = loadScopedSavedStories('user-B', 'prof-1', storage);

  assert.equal(prof1Stories.length, 1);
  assert.equal(prof1Stories[0].title, 'Morning Dial-In Q&A');
  assert.equal(prof2Stories.length, 0);
  assert.equal(userBStories.length, 0);
});
