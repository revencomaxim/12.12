import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countSpokenWords,
  estimateDurationSeconds,
  evaluatePacing,
  extractGoogleDocId,
  extractTextFromGoogleDoc,
  scriptToMarkdown,
  buildGoogleDocSkeletonRequests,
  buildGoogleDocPopulationRequests,
  createBlankBlueprint,
  hasRequiredScope,
  isInsufficientScopeError,
  formatTimecode,
  getWordBudgetForSeconds,
  buildScaledBeatTimings,
  calculateVideoChunkCount,
  MAX_VIDEO_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_CHUNKS,
  formatFileSizeLabel,
  inferVideoMimeType,
  normalizeAudioMimeType,
  parseJsonResponse,
  parseBeatTimeRangeSeconds,
  analyzeScriptPacing,
  GoogleDocStructure,
} from './scriptUtils';
import { REFERENCE_SCRIPTS } from '../data/referenceScripts';

test('countSpokenWords accurately counts words across timeline beats', () => {
  const day20 = REFERENCE_SCRIPTS[0];
  const count = countSpokenWords(day20.timeline);
  assert.ok(count >= 85 && count <= 115, `Expected ~95-110 words for Day 20, got ${count}`);
});

test('estimateDurationSeconds converts spoken words at short-form WPM', () => {
  assert.equal(estimateDurationSeconds(0), 0);
  assert.equal(estimateDurationSeconds(102, 170), 36);
  assert.equal(estimateDurationSeconds(110, 170), 39);
});

test('evaluatePacing flags empty, tight, on-target, and long scripts', () => {
  assert.equal(evaluatePacing(0).status, 'tight');
  assert.equal(evaluatePacing(65).status, 'tight');
  assert.equal(evaluatePacing(102).status, 'on-target');
  assert.equal(evaluatePacing(150).status, 'long');
});

test('extractGoogleDocId parses full Docs URLs and raw IDs while rejecting invalid inputs', () => {
  assert.equal(
    extractGoogleDocId('https://docs.google.com/document/d/1aBcDeFgHiJkLmNoPqRsTuVwXyZ012345/edit?usp=sharing'),
    '1aBcDeFgHiJkLmNoPqRsTuVwXyZ012345'
  );
  assert.equal(
    extractGoogleDocId('  1aBcDeFgHiJkLmNoPqRsTuVwXyZ012345  '),
    '1aBcDeFgHiJkLmNoPqRsTuVwXyZ012345'
  );
  assert.equal(extractGoogleDocId('not a valid doc'), null);
  assert.equal(extractGoogleDocId(''), null);
});

test('extractTextFromGoogleDoc reads both paragraphs and timeline tables', () => {
  const mockDoc = {
    body: {
      content: [
        {
          paragraph: {
            elements: [{ textRun: { content: 'Day 20: Kill Digital Sharpness\n' } }],
          },
        },
        {
          table: {
            tableRows: [
              {
                tableCells: [
                  {
                    content: [
                      { paragraph: { elements: [{ textRun: { content: '0:00 - 0:04\n' } }] } },
                    ],
                  },
                  {
                    content: [
                      { paragraph: { elements: [{ textRun: { content: 'Visual Hook\n' } }] } },
                    ],
                  },
                ],
              },
            ],
          },
        },
      ],
    },
  };

  const text = extractTextFromGoogleDoc(mockDoc);
  assert.match(text, /Day 20: Kill Digital Sharpness/);
  assert.match(text, /0:00 - 0:04 \| Visual Hook/);
});

test('scriptToMarkdown outputs complete blueprint sections and markdown table', () => {
  const day22 = REFERENCE_SCRIPTS.find((s) => s.dayNumber === 22)!;
  const md = scriptToMarkdown(day22);
  assert.match(md, /# Day 22: CST vs\. Conversion LUTs \(Why Rec\.709 LUTs Clip Your Footage\)/);
  assert.match(md, /## 1\. Studio & Visual Setup/);
  assert.match(md, /## 2\. Second-by-Second Script & Visual Timeline/);
  assert.match(md, /\| 0:00 – 0:04 \| Visual Hook \|/);
  assert.match(md, /## Caption for Day 22/);
});

test('buildGoogleDocSkeletonRequests builds margins, headings, 4 structured tables, and page break on append', () => {
  const script = createBlankBlueprint(31, 30);
  const newDocReqs = buildGoogleDocSkeletonRequests(script, 1, false);
  assert.ok(newDocReqs[0].updateDocumentStyle, 'New doc should configure clean page margins');
  const tables = newDocReqs.filter((r) => Boolean(r.insertTable));
  assert.equal(tables.length, 4, 'Expected 4 tables (Meta, Studio Setup, Timeline, Caption)');
  const timelineTable = tables.find(
    (r) => (r.insertTable as { columns: number }).columns === 5
  ) as { insertTable: { rows: number; columns: number } };
  assert.equal(timelineTable.insertTable.rows, script.timeline.length + 1);

  const appendReqs = buildGoogleDocSkeletonRequests(script, 150, true);
  assert.ok(
    appendReqs[appendReqs.length - 1].insertPageBreak,
    'Appending should insert a clean page break before the new script'
  );
});

test('buildGoogleDocPopulationRequests populates all 4 tables in strict descending startIndex order', () => {
  const script = createBlankBlueprint(31, 30);

  let cursor = 1;
  const makePara = (text: string) => {
    const startIndex = cursor;
    const endIndex = cursor + text.length + 1;
    cursor = endIndex;
    return {
      startIndex,
      endIndex,
      paragraph: {
        elements: [{ startIndex, endIndex, textRun: { content: `${text}\n` } }],
      },
    };
  };
  const makeTable = (rows: number, cols: number) => {
    const startIndex = cursor;
    cursor += 1;
    const tableRows = Array.from({ length: rows }, () => {
      cursor += 1;
      const tableCells = Array.from({ length: cols }, () => {
        const cellStart = cursor + 1;
        cursor += 3;
        return {
          content: [
            {
              startIndex: cellStart,
              endIndex: cellStart + 1,
              paragraph: {
                elements: [{ startIndex: cellStart, endIndex: cellStart + 1, textRun: { content: '\n' } }],
              },
            },
          ],
        };
      });
      return { tableCells };
    });
    const endIndex = cursor;
    return { startIndex, endIndex, table: { tableRows } };
  };

  const mockLiveDoc: GoogleDocStructure = {
    documentId: 'mock-doc',
    body: {
      content: [
        makePara('REVENCO.FILM  ·  PRODUCTION BLUEPRINT'),
        makePara(`Day 31: ${script.title}`),
        makePara(script.subtitle),
        makeTable(3, 2),
        makePara('1. Studio & Visual Setup'),
        makeTable(2, 2),
        makePara('2. Second-by-Second Script & Visual Timeline'),
        makeTable(script.timeline.length + 1, 5),
        makePara('3. Social Caption (Day 31)'),
        makeTable(1, 1),
      ],
    },
  };

  const reqs = buildGoogleDocPopulationRequests(script, mockLiveDoc, 1, 0);
  const insertIndices = reqs
    .filter((r) => Boolean(r.insertText))
    .map((r) => (r.insertText as { location: { index: number } }).location.index);

  assert.ok(insertIndices.length > 35, `Expected all cells to be populated, got ${insertIndices.length}`);
  for (let i = 1; i < insertIndices.length; i++) {
    assert.ok(
      insertIndices[i] < insertIndices[i - 1],
      `Expected strict descending insert indices at position ${i}: ${insertIndices[i]} < ${insertIndices[i - 1]}`
    );
  }
});

test('hasRequiredScope checks exact scope membership in space-delimited tokeninfo scopes', () => {
  const docsScope = 'https://www.googleapis.com/auth/documents';
  assert.equal(
    hasRequiredScope('openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/documents', docsScope),
    true
  );
  assert.equal(
    hasRequiredScope('openid https://www.googleapis.com/auth/documents.readonly', docsScope),
    false
  );
  assert.equal(hasRequiredScope('', docsScope), false);
  assert.equal(hasRequiredScope(null, docsScope), false);
});

test('isInsufficientScopeError detects Google Docs scope error responses', () => {
  assert.equal(isInsufficientScopeError('Request had insufficient authentication scopes.'), true);
  assert.equal(isInsufficientScopeError('ACCESS_TOKEN_SCOPE_INSUFFICIENT'), true);
  assert.equal(isInsufficientScopeError('Google Docs permission was not granted during sign-in.'), true);
  assert.equal(isInsufficientScopeError('Document not found'), false);
});

test('formatTimecode formats seconds into M:SS cleanly', () => {
  assert.equal(formatTimecode(0), '0:00');
  assert.equal(formatTimecode(4), '0:04');
  assert.equal(formatTimecode(60), '1:00');
  assert.equal(formatTimecode(95), '1:35');
  assert.equal(formatTimecode(-5), '0:00');
});

test('getWordBudgetForSeconds scales spoken word range with target duration', () => {
  const [min30, max30] = getWordBudgetForSeconds(30);
  const [min60, max60] = getWordBudgetForSeconds(60);
  const [min90, max90] = getWordBudgetForSeconds(90);
  assert.ok(min30 < max30 && min30 >= 65 && max30 <= 105);
  assert.ok(min60 > max30 && max60 > min60);
  assert.ok(min90 > max60 && max90 > min90);
});

test('buildScaledBeatTimings produces 6 contiguous beats ending at the exact target duration', () => {
  for (const preset of [30, 40, 50, 60, 90]) {
    const beats = buildScaledBeatTimings(preset);
    assert.equal(beats.length, 6, `Expected 6 beats for ${preset}s`);
    assert.ok(beats[0].timeSegment.startsWith('0:00 – '), `First beat for ${preset}s must start at 0:00`);
    assert.ok(
      beats[5].timeSegment.endsWith(` – ${formatTimecode(preset)}`),
      `Final beat for ${preset}s must end at ${formatTimecode(preset)}, got ${beats[5].timeSegment}`
    );
    for (let i = 1; i < beats.length; i++) {
      const prevEnd = beats[i - 1].timeSegment.split(' – ')[1];
      const currStart = beats[i].timeSegment.split(' – ')[0];
      assert.equal(currStart, prevEnd, `Beats ${i - 1} and ${i} must be contiguous for ${preset}s`);
    }
  }
});

test('calculateVideoChunkCount and upload limit support large >250MB videos up to 2 GB', () => {
  assert.equal(calculateVideoChunkCount(0), 0);
  assert.equal(calculateVideoChunkCount(1024), 1);
  assert.equal(calculateVideoChunkCount(48.5 * 1024 * 1024), 13);
  assert.ok(MAX_VIDEO_UPLOAD_BYTES >= 2 * 1024 * 1024 * 1024);
  const chunks320Mb = calculateVideoChunkCount(320 * 1024 * 1024);
  assert.equal(chunks320Mb, 80);
  assert.ok(chunks320Mb < MAX_VIDEO_UPLOAD_CHUNKS);
  const chunks15Gb = calculateVideoChunkCount(1.5 * 1024 * 1024 * 1024);
  assert.equal(chunks15Gb, 384);
  assert.ok(chunks15Gb < MAX_VIDEO_UPLOAD_CHUNKS);
  assert.equal(formatFileSizeLabel(320 * 1024 * 1024), '320 MB');
  assert.equal(formatFileSizeLabel(1.5 * 1024 * 1024 * 1024), '1.5 GB');
  assert.equal(formatFileSizeLabel(MAX_VIDEO_UPLOAD_BYTES), '2 GB');
});

test('inferVideoMimeType handles .mov files even when browser omits MIME type', () => {
  assert.equal(inferVideoMimeType('hq.mov', ''), 'video/quicktime');
  assert.equal(inferVideoMimeType('clip.MP4', 'video/mp4'), 'video/mp4');
  assert.equal(inferVideoMimeType('reel.webm', 'video/webm;codecs=vp9'), 'video/webm');
  assert.equal(inferVideoMimeType('notes.txt', 'text/plain'), null);
});

test('parseJsonResponse translates HTML 413/502 proxy errors into clean messages instead of JSON syntax errors', async () => {
  const okRes = new Response(JSON.stringify({ ok: true, jobId: '123' }), { status: 200 });
  const parsed = await parseJsonResponse<{ ok: boolean; jobId: string }>(okRes);
  assert.equal(parsed.jobId, '123');

  const html413 = new Response('<html><head><title>413 Request Entity Too Large</title></head></html>', {
    status: 413,
  });
  await assert.rejects(() => parseJsonResponse(html413), /HTTP 413/);

  const html502 = new Response('<html><body>Bad Gateway</body></html>', { status: 502 });
  await assert.rejects(() => parseJsonResponse(html502), /HTTP 502/);
});

test('normalizeAudioMimeType maps Chrome, Firefox, and iPhone Safari audio MIME types cleanly', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('audio/mp4;codecs=mp4a.40.2'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/x-wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('audio/ogg;codecs=opus'), 'audio/ogg');
  assert.equal(normalizeAudioMimeType(''), 'audio/webm');
});

test('parseBeatTimeRangeSeconds extracts allocated duration cleanly across dashes and minute boundaries', () => {
  assert.equal(parseBeatTimeRangeSeconds('0:00 – 0:04'), 4);
  assert.equal(parseBeatTimeRangeSeconds('0:55 - 1:10'), 15);
  assert.equal(parseBeatTimeRangeSeconds('0s - 5s'), 5);
  assert.equal(parseBeatTimeRangeSeconds('not a timestamp', 6), 6);
});

test('analyzeScriptPacing flags dragging hooks, over-worded beats, and balanced reference scripts accurately', () => {
  const day20 = REFERENCE_SCRIPTS[0];
  const day20Report = analyzeScriptPacing(day20);
  assert.equal(day20Report.beats.length, day20.timeline.length);
  assert.ok(day20Report.totalEstimatedSeconds > 20);
  assert.ok(day20Report.hookEstimatedSeconds > 0);

  // Build a script with a bloated 45-word hook beat (must trigger dragging!)
  const bloated = createBlankBlueprint(40, 30);
  bloated.timeline[0].spokenScript =
    'Wait before you touch another dial on your mirrorless camera today I want to walk you through every single tiny exposure menu setting from top to bottom so you never accidentally clip a single highlight in the gym ever again when shooting vertical reels.';
  const bloatedReport = analyzeScriptPacing(bloated);
  assert.equal(bloatedReport.beats[0].status, 'dragging');
  assert.ok(bloatedReport.draggingCount >= 1);
  assert.equal(bloatedReport.overallStatus, 'dragging');
  assert.match(bloatedReport.beats[0].reason, /Hook/i);
  assert.match(bloatedReport.beats[0].suggestion, /Trim|hook/i);
});

test('calibrateScriptTimelineTimestamps expands impossible 15-word 2s windows to realistic 140-160 WPM timestamps that pass analyzeScriptPacing', async () => {
  const { calibrateScriptTimelineTimestamps } = await import('./scriptUtils');
  const rawTimeline = [
    {
      id: 'b1',
      timeSegment: '0:00 – 0:03',
      section: 'Visual Hook',
      visualCue: 'Split screen lighting comparison',
      onScreenText: 'FIX FLAT LIGHTING',
      spokenScript: 'Your key light is in the wrong spot and it is flattening your face.',
    },
    {
      id: 'b2',
      timeSegment: '0:03 – 0:05', // 2-second window with 15 words (impossible 450 WPM before calibration!)
      section: 'Retention Hook',
      visualCue: 'Punch in on face',
      onScreenText: '60 CM RULE',
      spokenScript: 'Move your softbox sixty centimeters from the face at a forty five degree angle today.',
    },
    {
      id: 'b3',
      timeSegment: '0:05 – 0:12',
      section: 'Step 1',
      visualCue: 'Measure 60 cm from the face',
      onScreenText: '1. DISTANCE',
      spokenScript: 'First, position the diffuser sixty centimeters from the face so falloff wraps cleanly across cheekbones.',
    },
    {
      id: 'b4',
      timeSegment: '0:12 – 0:18',
      section: 'Step 2',
      visualCue: 'Turn off ceiling light',
      onScreenText: '2. KILL OVERHEADS',
      spokenScript: 'Second, kill overhead room lights so they stop polluting your skin tone and shadow contrast.',
    },
    {
      id: 'b5',
      timeSegment: '0:18 – 0:24',
      section: 'Step 3',
      visualCue: 'Add warm practical lamp',
      onScreenText: '3. WARM PRACTICAL',
      spokenScript: 'Finally, place one warm tungsten bulb in the background to separate your shoulders from darkness.',
    },
    {
      id: 'b6',
      timeSegment: '0:24 – 0:27',
      section: 'Closing CTA',
      visualCue: 'Direct to lens',
      onScreenText: 'SAVE THIS SETUP',
      spokenScript: 'Save this lighting checklist before you film your next reel.',
    },
  ];

  const calibrated = calibrateScriptTimelineTimestamps(rawTimeline);
  // Beat 2 has 15 words -> must be allocated at least 6 seconds (never 2 seconds)
  const beat2Sec = parseBeatTimeRangeSeconds(calibrated.timeline[1].timeSegment);
  assert.ok(beat2Sec >= 6, `Expected >= 6s for 15-word beat, got ${beat2Sec}s (${calibrated.timeline[1].timeSegment})`);

  const report = analyzeScriptPacing({
    timeline: calibrated.timeline,
    targetLength: calibrated.targetLength,
  });
  assert.equal(report.draggingCount, 0, `Expected 0 dragging beats after calibration, got ${report.draggingCount}`);
  assert.equal(report.overallStatus, 'balanced');
});

test('enforceBriefFactsAndAntiFabrication preserves "60 cm from the face" verbatim and strips fake first-person struggles', async () => {
  const { enforceBriefFactsAndAntiFabrication } = await import('./scriptUtils');
  const userBrief = 'Place the key light 60 cm from the face at 45 degrees from the subject.';
  const generatedPayload = {
    title: '60 cm Lighting Rule',
    caption: 'I almost quit filming at night. Place the key light 60 cm from the wall for soft wrap.',
    slides: [
      {
        slideNumber: 1,
        headline: '60 CM FROM THE WALL',
        bodyCopy: 'My 2AM desk lamp ruined my shots until I moved the light 60 cm from the background.',
        visualDirection: 'Show softbox 60 cm from the wall.',
      },
    ],
  };

  const enforced = enforceBriefFactsAndAntiFabrication(generatedPayload, userBrief);
  assert.ok(enforced.caption.includes('60 cm from the face'), `Caption should restore "60 cm from the face", got: ${enforced.caption}`);
  assert.ok(!enforced.caption.includes('60 cm from the wall'));
  assert.ok(!/almost quit filming/i.test(enforced.caption));
  assert.ok(enforced.slides[0].bodyCopy.includes('60 cm from the face'));
  assert.ok(!/2AM desk lamp/i.test(enforced.slides[0].bodyCopy));
  assert.ok(enforced.slides[0].visualDirection.includes('60 cm from the face'));
});

test('createBlankBlueprint creates a clean series-free draft with productionStage "idea" when seriesModeEnabled is off', () => {
  const draft = createBlankBlueprint();
  assert.equal(draft.productionStage, 'idea');
  assert.equal(draft.title, 'Untitled Script');
  assert.equal(draft.caption, '');
  const serialized = JSON.stringify(draft);
  assert.ok(!serialized.includes('Day 31 of 30'));
  assert.ok(!serialized.includes('Day 32'));
  assert.ok(!serialized.includes('[Episode Hook Title]'));
});



