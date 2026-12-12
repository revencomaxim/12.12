import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  base64Pcm16ToFloat32,
  downsampleFloat32ToInt16,
  downsampleFloat32ToPcm16Base64,
  extractLiveErrorMessage,
  sanitizeStudioTab,
  sanitizeVoiceNoteCategory,
  sanitizeVoiceReminderPreset,
} from './liveVoiceUtils.ts';

describe('extractLiveErrorMessage', () => {
  it('never returns [object Object] for WebSocket ErrorEvent-like objects', () => {
    const errorEventLike = {
      type: 'error',
      message: 'Unexpected server response: 404',
      error: new Error('Inner error'),
    };
    assert.equal(extractLiveErrorMessage(errorEventLike), 'Unexpected server response: 404');
  });

  it('extracts nested error.message and CloseEvent code/reason cleanly', () => {
    assert.equal(
      extractLiveErrorMessage({ error: { message: 'Invalid voice config' } }),
      'Invalid voice config'
    );
    assert.equal(
      extractLiveErrorMessage({ code: 1008, reason: 'Policy violation' }),
      'Policy violation'
    );
    assert.equal(extractLiveErrorMessage({ code: 1006 }), 'Live voice closed (code 1006).');
    assert.equal(extractLiveErrorMessage({}), 'Live voice connection error.');
    assert.equal(extractLiveErrorMessage('[object Object]'), 'Live voice connection error.');
  });
});

describe('downsampleFloat32ToInt16 & PCM base64 roundtrip', () => {
  it('downsamples 48kHz to 16kHz at 3:1 ratio accurately', () => {
    const input = new Float32Array(480);
    input.fill(0.5);
    const out = downsampleFloat32ToInt16(input, 48000, 16000);
    assert.equal(out.length, 160);
    assert.ok(out[0] > 16000 && out[0] < 16500);
  });

  it('roundtrips 16kHz PCM through base64 cleanly', () => {
    const input = new Float32Array([0, 0.25, -0.5, 0.99, -1]);
    const b64 = downsampleFloat32ToPcm16Base64(input, 16000, 16000);
    const decoded = base64Pcm16ToFloat32(b64);
    assert.equal(decoded.length, input.length);
    assert.ok(Math.abs(decoded[1] - 0.25) < 0.01);
    assert.ok(Math.abs(decoded[2] + 0.5) < 0.01);
  });
});

describe('voice command sanitizers', () => {
  it('maps spoken tab aliases to valid StudioTabId values', () => {
    assert.equal(sanitizeStudioTab('Carousels'), 'carousels');
    assert.equal(sanitizeStudioTab('script-studio'), 'studio');
    assert.equal(sanitizeStudioTab('idea-notes'), 'notes');
    assert.equal(sanitizeStudioTab('unknown-page'), null);
  });

  it('sanitizes note categories and reminder presets with safe fallbacks', () => {
    assert.equal(sanitizeVoiceNoteCategory('hook'), 'hook');
    assert.equal(sanitizeVoiceNoteCategory('random'), 'film-idea');
    assert.equal(sanitizeVoiceReminderPreset('tomorrow'), 'tomorrow_9am');
    assert.equal(sanitizeVoiceReminderPreset('tonight'), '3h');
    assert.equal(sanitizeVoiceReminderPreset('next-year'), 'none');
  });
});
