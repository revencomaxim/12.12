import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHAT_VERBATIM_WINDOW,
  composePrefixCachedChatPrompt,
  splitChatHistoryWindow,
  summarizeOlderChatTurns,
} from './chatWindowUtils.ts';
import { TIER_3_UTILITY_MODEL } from './aiRouter.ts';
import { clearMemoryAiCacheForTests } from '../db/aiCacheRepo.ts';

test('splitChatHistoryWindow caps verbatim turns at last 10 messages and isolates older turns for compression', () => {
  const turns = Array.from({ length: 14 }, (_, idx) => ({
    role: idx % 2 === 0 ? 'user' : 'model',
    text: `Turn ${idx + 1} content`,
  }));

  const split = splitChatHistoryWindow(turns);
  assert.equal(split.needsSummary, true);
  assert.equal(split.olderMessages.length, 4);
  assert.equal(split.recentMessages.length, CHAT_VERBATIM_WINDOW);
  assert.equal(split.olderMessages[0].text, 'Turn 1 content');
  assert.equal(split.olderMessages[3].text, 'Turn 4 content');
  assert.equal(split.recentMessages[0].text, 'Turn 5 content');
  assert.equal(split.recentMessages[9].text, 'Turn 14 content');

  const shortSplit = splitChatHistoryWindow(turns.slice(0, 8));
  assert.equal(shortSplit.needsSummary, false);
  assert.equal(shortSplit.olderMessages.length, 0);
  assert.equal(shortSplit.recentMessages.length, 8);
});

test('summarizeOlderChatTurns routes strictly through Tier 3 (gemini-3.5-flash-lite) and caches repeat summaries', async () => {
  clearMemoryAiCacheForTests();
  const calls: Array<{ model: string; thinkingLevel: string }> = [];
  const runSeed = `chat-sum-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const olderMessages = [
    { role: 'user' as const, text: 'My niche is indie automotive videography for Sony FX3 shooters.' },
    { role: 'model' as const, text: 'Locked in: Sony FX3 automotive videography, avoiding gym references.' },
    { role: 'user' as const, text: 'Let us focus on 45-second Reels with crisp natural pacing.' },
  ];

  const first = await summarizeOlderChatTurns({
    olderMessages,
    threadKey: runSeed,
    byokApiKey: 'test-byok-chat-sum-123456',
    invokeModelFn: async ({ model, thinkingLevel }) => {
      calls.push({ model, thinkingLevel });
      return {
        text: '- Niche: Sony FX3 automotive videography.\n- Format: 45s Reels, natural pacing.',
      };
    },
  });

  assert.equal(first.cached, false);
  assert.equal(first.summarizedCount, 3);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, TIER_3_UTILITY_MODEL);
  assert.equal(calls[0].thinkingLevel, 'minimal');
  assert.ok(first.rollingSummary.includes('Sony FX3'));

  // Repeat call for same older turn slice returns cached summary with zero new LLM calls
  const second = await summarizeOlderChatTurns({
    olderMessages,
    threadKey: runSeed,
    byokApiKey: 'test-byok-chat-sum-123456',
    invokeModelFn: async () => {
      calls.push({ model: 'should-not-call', thinkingLevel: 'minimal' });
      return { text: 'unexpected' };
    },
  });

  assert.equal(second.cached, true);
  assert.equal(calls.length, 1);
  assert.equal(second.rollingSummary, first.rollingSummary);
});

test('composePrefixCachedChatPrompt orders static -> profile/Voice DNA -> project context -> rollingSummary -> recent turns -> volatile UI + user message LAST', () => {
  const out = composePrefixCachedChatPrompt({
    staticSystemInstruction: 'STATIC SYSTEM INSTRUCTIONS',
    creatorProfileBlock: 'CREATOR PROFILE BLOCK',
    voiceDnaBlock: 'VOICE DNA BLOCK',
    activeProjectContextBlock: 'ACTIVE PROJECT SCRIPT SNAPSHOT',
    rollingSummary: '- Decided on Myth-Busting Cold Open',
    recentMessages: [
      { role: 'user', text: 'Recent message 1' },
      { role: 'model', text: 'Recent reply 1' },
    ],
    volatileTurnContextBlock: 'CURRENT SCREEN: Script Studio\nDATE: 2026-12-07',
    userMessage: 'Tighten beat 2',
  });

  // System instruction starts strictly with static -> profile -> voice DNA -> active project context
  assert.equal(
    out.systemInstruction,
    'STATIC SYSTEM INSTRUCTIONS\n\nCREATOR PROFILE BLOCK\n\nVOICE DNA BLOCK\n\nACTIVE PROJECT SCRIPT SNAPSHOT'
  );
  // Volatile screen/date info is NOT inside systemInstruction (keeps implicit prefix cache hot!)
  assert.equal(out.systemInstruction.includes('CURRENT SCREEN:'), false);
  assert.equal(out.systemInstruction.includes('2026-12-07'), false);

  // Contents sequence: rolling summary exchange -> recent messages -> final user turn with volatile context
  assert.equal(out.contents.length, 5);
  assert.ok(String(out.contents[0].parts[0].text).includes('[EARLIER CONVERSATION SUMMARY]'));
  assert.equal(out.contents[2].parts[0].text, 'Recent message 1');
  assert.equal(out.contents[3].parts[0].text, 'Recent reply 1');
  const lastTurn = String(out.contents[4].parts[0].text);
  assert.ok(lastTurn.includes('CURRENT SCREEN: Script Studio'));
  assert.ok(lastTurn.endsWith('Tighten beat 2'));
});
