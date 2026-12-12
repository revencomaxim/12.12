import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyMicrophoneError,
  extractWebSpeechTranscript,
  mergeTranscriptText,
} from './dictationUtils.ts';

test('classifyMicrophoneError explicitly identifies browser and Web Speech permission denials', () => {
  const domDenied = Object.assign(new Error('Permission dismissed'), { name: 'NotAllowedError' });
  const r1 = classifyMicrophoneError(domDenied);
  assert.equal(r1.code, 'permission-denied');
  assert.match(r1.message, /Microphone permission was denied/i);

  const speechDenied = { error: 'not-allowed' };
  const r2 = classifyMicrophoneError(speechDenied);
  assert.equal(r2.code, 'permission-denied');
  assert.match(r2.message, /Microphone permission was denied/i);

  const serviceDenied = { error: 'service-not-allowed' };
  assert.equal(classifyMicrophoneError(serviceDenied).code, 'permission-denied');
});

test('classifyMicrophoneError distinguishes missing mic, busy mic, no-speech, and network errors', () => {
  assert.equal(
    classifyMicrophoneError(Object.assign(new Error('No device'), { name: 'NotFoundError' })).code,
    'no-microphone'
  );
  assert.equal(
    classifyMicrophoneError(Object.assign(new Error('Busy'), { name: 'NotReadableError' })).code,
    'mic-busy'
  );
  assert.equal(classifyMicrophoneError({ error: 'no-speech' }).code, 'no-speech');
  assert.equal(classifyMicrophoneError({ error: 'network' }).code, 'network');
});

test('extractWebSpeechTranscript safely handles final, interim, empty, and duplicated mobile segments', () => {
  assert.deepEqual(extractWebSpeechTranscript(null), {
    finalText: '',
    interimText: '',
    combinedText: '',
  });

  const results = [
    { isFinal: true, 0: { transcript: 'Shoot in 24fps' } },
    { isFinal: true, 0: { transcript: 'shoot in 24fps' } }, // duplicate mobile segment
    { isFinal: true, 0: { transcript: '  at 1/50 shutter.  ' } },
    { isFinal: false, 0: { transcript: 'use an ND filter' } },
    { isFinal: false }, // missing alternative should not throw
  ];

  const extracted = extractWebSpeechTranscript(results);
  assert.equal(extracted.finalText, 'Shoot in 24fps at 1/50 shutter.');
  assert.equal(extracted.interimText, 'use an ND filter');
  assert.equal(extracted.combinedText, 'Shoot in 24fps at 1/50 shutter. use an ND filter');
});

test('mergeTranscriptText cleanly appends transcripts and strips duplicate trailing phrases', () => {
  assert.equal(mergeTranscriptText('', '  Hello   world  '), 'Hello world');
  assert.equal(mergeTranscriptText('Lock your shutter.', 'Use an ND filter.'), 'Lock your shutter. Use an ND filter.');
  assert.equal(mergeTranscriptText('Lock your shutter.', 'lock your shutter.'), 'Lock your shutter.');
  assert.equal(mergeTranscriptText('Existing thought', '   '), 'Existing thought');
});
