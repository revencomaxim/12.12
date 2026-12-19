import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addClientReviewComment,
  buildClientReviewShareUrl,
  buildClientReviewSnapshot,
  createDefaultScriptReviewState,
  decodeClientReviewToken,
  encodeClientReviewToken,
  extractReviewTokenFromSearch,
  mergeClientReviewStates,
  resolveClientReviewComment,
  setClientReviewDecision,
} from './clientReviewModel';
import type { ScriptBlueprint } from '../types/script';

function makeMockScript(): ScriptBlueprint {
  return {
    id: 'script-client-42',
    dayNumber: 1,
    seriesTotal: 7,
    title: '3 Lighting Tricks That Make Phone Reels Look Cinema-Grade',
    subtitle: 'Quick 30s tutorial for solo founders',
    category: 'Cinematography',
    targetLength: '32s',
    goal: 'Drive saves and profile follows',
    studioSetup: {
      framingAndLighting: 'Window key light at 45 degrees',
      bRollNeeded: 'Phone mount close-up',
    },
    timeline: [
      {
        id: 'beat-1',
        timeSegment: '0:00–0:04',
        section: 'Hook',
        spokenScript: 'Stop blaming your phone camera—your key light is in the wrong spot.',
        onScreenText: 'FIX YOUR KEY LIGHT FIRST',
        visualCue: 'Snap from flat overhead light to moody side window light',
      },
      {
        id: 'beat-2',
        timeSegment: '0:04–0:15',
        section: 'Proof + Step 1',
        spokenScript: 'Turn off the ceiling bulb and face 45 degrees from any window.',
        onScreenText: 'STEP 1: 45° WINDOW KEY',
        visualCue: 'Split screen before/after — includes unicode arrow →',
      },
    ],
    caption: 'Save this before your next shoot day.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('clientReviewModel', () => {
  it('encodes and decodes a unicode script snapshot into a shareable URL token', () => {
    const script = makeMockScript();
    const snapshot = buildClientReviewSnapshot(script, {
      allowComments: true,
      allowApproval: true,
      showVisualCues: true,
      clientLabel: 'Acme Brand Team',
    });

    const url = buildClientReviewShareUrl('https://youtumax.com/?tab=studio', snapshot);
    const parsedUrl = new URL(url);
    const token = extractReviewTokenFromSearch(parsedUrl.search);
    assert.ok(token, 'expected review query param token');

    const decoded = decodeClientReviewToken(token);
    assert.ok(decoded, 'expected token to decode cleanly');
    assert.equal(decoded.scriptId, script.id);
    assert.equal(decoded.title, script.title);
    assert.equal(decoded.config.clientLabel, 'Acme Brand Team');
    assert.equal(decoded.beats.length, 2);
    assert.match(decoded.beats[1].visualCue || '', /→/);
  });

  it('strips visual cues when showVisualCues is false', () => {
    const snapshot = buildClientReviewSnapshot(makeMockScript(), {
      showVisualCues: false,
    });
    const decoded = decodeClientReviewToken(encodeClientReviewToken(snapshot));
    assert.ok(decoded);
    assert.equal(decoded.beats[0].visualCue, undefined);
  });

  it('safely rejects malformed, tampered, or oversized review tokens', () => {
    assert.equal(decodeClientReviewToken(''), null);
    assert.equal(decodeClientReviewToken('not-valid-base64!!!'), null);
    assert.equal(decodeClientReviewToken('eyJ2IjoyfQ'), null);
    assert.equal(decodeClientReviewToken('a'.repeat(25_000)), null);
  });

  it('tracks beat-anchored comments, resolution, approvals, and merges local + script states', () => {
    const base = createDefaultScriptReviewState({ clientLabel: 'Client A' });
    const withEdit = addClientReviewComment(base, {
      authorName: 'Jordan',
      body: 'Make the Beat 1 hook 2 seconds punchier.',
      kind: 'edit_request',
      beatId: 'beat-1',
      beatLabel: '0:00–0:04 · Hook',
    });
    assert.equal(withEdit.status, 'changes_requested');
    assert.equal(withEdit.comments.length, 1);

    const resolved = resolveClientReviewComment(withEdit, withEdit.comments[0].id, true);
    assert.equal(resolved.comments[0].resolved, true);

    const approved = setClientReviewDecision(resolved, 'approved', 'Jordan');
    assert.equal(approved.status, 'approved');

    const merged = mergeClientReviewStates(withEdit, approved);
    assert.equal(merged.status, 'approved');
    assert.equal(merged.comments.length, 1);
    assert.equal(merged.comments[0].resolved, true);
  });
});
