import type { ScriptBlueprint } from '../types/script.ts';
import { countSpokenWords, estimateDurationSeconds } from './scriptUtils.ts';

export type ScriptExportFormat = 'md' | 'txt' | 'pdf' | 'docx' | 'json';

function escapeMarkdownCell(value: string | undefined | null): string {
  return String(value || '')
    .replace(/\|/g, '/')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

function formatDifficultyLabel(script: ScriptBlueprint): string | null {
  const raw = script.creativeBrief?.difficultyLevel;
  if (!raw) return null;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Generates a clean, filesystem-safe filename for a script export.
 */
export function buildSafeScriptFilename(
  script: Pick<ScriptBlueprint, 'dayNumber' | 'title'>,
  ext: ScriptExportFormat
): string {
  const slug = (script.title || 'untitled-script')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const safeSlug = slug || 'untitled-script';
  return `day-${script.dayNumber}-${safeSlug}.${ext}`;
}

/**
 * Converts a ScriptBlueprint into a clean, readable plain-text document (.txt).
 */
export function scriptToPlainText(script: ScriptBlueprint): string {
  const words = countSpokenWords(script.timeline);
  const estSeconds = estimateDurationSeconds(words);
  const subtitlePart = script.subtitle ? ` (${script.subtitle})` : '';
  const difficultyLabel = formatDifficultyLabel(script);

  const lines: string[] = [
    `YOUTUMAX — PRODUCTION SCRIPT BLUEPRINT`,
    `============================================================`,
    `DAY ${script.dayNumber} OF ${script.seriesTotal}: ${script.title}${subtitlePart}`,
    `Category: ${script.category || 'Creator Content'}`,
    `Target Length: ${script.targetLength || `~${estSeconds} seconds`}`,
    `Spoken Words: ${words} words (Est. ~${estSeconds}s)`,
  ];

  if (difficultyLabel) {
    lines.push(`Difficulty Level: ${difficultyLabel}`);
  }

  lines.push(
    ``,
    `EPISODE GOAL`,
    `------------------------------------------------------------`,
    script.goal || '(No goal specified)',
    ``
  );

  if (Array.isArray(script.textHooks) && script.textHooks.length > 0) {
    lines.push(`OPENING HOOK OPTIONS`);
    lines.push(`------------------------------------------------------------`);
    script.textHooks.forEach((hook, idx) => {
      const label = hook.label || hook.style || `Hook ${idx + 1}`;
      lines.push(`${idx + 1}. [${label}] ${hook.text}`);
    });
    lines.push('');
  }

  lines.push(
    `1. STUDIO & VISUAL SETUP`,
    `------------------------------------------------------------`,
    `Framing & Lighting:`,
    script.studioSetup.framingAndLighting || '(Not specified)',
    ``,
    `B-Roll Needed:`,
    script.studioSetup.bRollNeeded || '(Not specified)',
    ``,
    `2. SECOND-BY-SECOND SCRIPT & VISUAL TIMELINE`,
    `------------------------------------------------------------`
  );

  script.timeline.forEach((beat, index) => {
    lines.push(`[${beat.timeSegment}] ${index + 1}. ${beat.section.toUpperCase()}`);
    lines.push(`  Spoken Script : ${beat.spokenScript || '(Empty)'}`);
    if (beat.onScreenText) {
      lines.push(`  On-Screen Text: ${beat.onScreenText}`);
    }
    if (beat.visualCue) {
      lines.push(`  Visual Cue    : ${beat.visualCue}`);
    }
    if (beat.deliveryNote) {
      lines.push(`  Delivery Note : ${beat.deliveryNote}`);
    }
    if (beat.audioOrCutCue) {
      lines.push(`  Audio / Cut   : ${beat.audioOrCutCue}`);
    }
    lines.push('');
  });

  lines.push(`3. SOCIAL CAPTION`);
  lines.push(`------------------------------------------------------------`);
  lines.push(script.caption || '(No caption yet)');
  lines.push('');

  return lines.join('\n');
}

/**
 * Converts a ScriptBlueprint into a rich, portable Markdown document (.md)
 * ready for Notion, Obsidian, GitHub, or team handoff.
 */
export function scriptToMarkdownDocument(script: ScriptBlueprint): string {
  const words = countSpokenWords(script.timeline);
  const estSeconds = estimateDurationSeconds(words);
  const fullTitle = script.subtitle
    ? `Day ${script.dayNumber}: ${script.title} (${script.subtitle})`
    : `Day ${script.dayNumber}: ${script.title}`;
  const difficultyLabel = formatDifficultyLabel(script);

  const lines: string[] = [
    `# ${fullTitle}`,
    '',
    `- **Category:** ${script.category || 'Creator Content'}`,
    `- **Target Length:** ${script.targetLength || `~${estSeconds} seconds`} (~${words} spoken words, est. ~${estSeconds}s)`,
  ];

  if (difficultyLabel) {
    lines.push(`- **Difficulty Level:** ${difficultyLabel}`);
  }
  lines.push(`- **Goal:** ${script.goal || '(No goal specified)'}`, '');

  if (Array.isArray(script.textHooks) && script.textHooks.length > 0) {
    lines.push('## Opening Hook Options', '');
    script.textHooks.forEach((hook, idx) => {
      const label = hook.label || hook.style || `Hook ${idx + 1}`;
      lines.push(`${idx + 1}. **${label}:** "${escapeMarkdownCell(hook.text)}"`);
    });
    lines.push('');
  }

  lines.push(
    '## 1. Studio & Visual Setup',
    `- **Framing & Lighting:** ${script.studioSetup.framingAndLighting || '(Not specified)'}`,
    `- **B-Roll Needed:** ${script.studioSetup.bRollNeeded || '(Not specified)'}`,
    '',
    '## 2. Second-by-Second Script & Visual Timeline',
    '',
    '| Time Segment | Section | Visual Cue / B-Roll | On-Screen Text | Spoken Script |',
    '| --- | --- | --- | --- | --- |'
  );

  script.timeline.forEach((b) => {
    const cues = [
      escapeMarkdownCell(b.visualCue),
      b.audioOrCutCue ? `SFX/Cut: ${escapeMarkdownCell(b.audioOrCutCue)}` : '',
      b.deliveryNote ? `Delivery: ${escapeMarkdownCell(b.deliveryNote)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    lines.push(
      `| ${escapeMarkdownCell(b.timeSegment)} | ${escapeMarkdownCell(b.section)} | ${cues || '—'} | ${escapeMarkdownCell(b.onScreenText) || '—'} | "${escapeMarkdownCell(b.spokenScript)}" |`
    );
  });

  const spokenBlocks = script.timeline
    .map((b) => (b.spokenScript || '').trim())
    .filter(Boolean);

  if (spokenBlocks.length > 0) {
    lines.push('', '## 3. Clean Teleprompter Read-Through', '');
    spokenBlocks.forEach((block) => {
      lines.push(block, '');
    });
  }

  lines.push(`## Caption for Day ${script.dayNumber}`, '', script.caption || '(No caption yet)', '');

  return lines.join('\n');
}

/**
 * Converts a ScriptBlueprint into a clean, structured JSON document (.json)
 * for backups, archives, or external automation pipelines.
 */
export function scriptToJson(script: ScriptBlueprint): string {
  const words = countSpokenWords(script.timeline);
  const estSeconds = estimateDurationSeconds(words);
  const payload = {
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    dayNumber: script.dayNumber,
    seriesTotal: script.seriesTotal,
    title: script.title,
    subtitle: script.subtitle || null,
    category: script.category || 'Creator Content',
    difficultyLevel: script.creativeBrief?.difficultyLevel || null,
    targetLength: script.targetLength || `~${estSeconds} seconds`,
    estimatedDurationSeconds: estSeconds,
    spokenWordCount: words,
    goal: script.goal || '',
    studioSetup: script.studioSetup,
    textHooks: script.textHooks || [],
    timeline: script.timeline.map((beat, idx) => ({
      order: idx + 1,
      timeSegment: beat.timeSegment,
      section: beat.section,
      spokenScript: beat.spokenScript,
      onScreenText: beat.onScreenText,
      visualCue: beat.visualCue,
      deliveryNote: beat.deliveryNote || null,
      audioOrCutCue: beat.audioOrCutCue || null,
    })),
    caption: script.caption || '',
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

/**
 * Generates a print-ready production PDF (.pdf) Blob using jsPDF + autoTable (lazy-loaded on demand).
 */
export async function generateScriptPdfBlob(script: ScriptBlueprint): Promise<Blob> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  const words = countSpokenWords(script.timeline);
  const estSeconds = estimateDurationSeconds(words);

  // Top obsidian masthead banner
  doc.setFillColor(13, 20, 24);
  doc.rect(0, 0, pageWidth, 84, 'F');
  doc.setFillColor(242, 140, 40);
  doc.rect(0, 81, pageWidth, 3, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(43, 179, 192);
  doc.text(`YOUTUMAX  ·  DAY ${script.dayNumber} OF ${script.seriesTotal}  ·  ${script.category.toUpperCase()}`, margin, 30);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(241, 245, 246);
  const titleLines = doc.splitTextToSize(script.title || 'Untitled Script', contentWidth);
  doc.text(titleLines[0] || 'Untitled Script', margin, 54);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(198, 212, 219);
  const metaSummary = [
    script.subtitle || null,
    `Target: ${script.targetLength || `~${estSeconds}s`}`,
    `${words} spoken words (~${estSeconds}s)`,
  ]
    .filter(Boolean)
    .join('   |   ');
  doc.text(doc.splitTextToSize(metaSummary, contentWidth)[0] || '', margin, 71);

  let cursorY = 104;

  // Episode Goal box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 30);
  doc.text('Episode Goal', margin, cursorY);
  cursorY += 14;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(45, 58, 68);
  const goalLines = doc.splitTextToSize(script.goal || 'No episode goal entered.', contentWidth);
  doc.text(goalLines, margin, cursorY);
  cursorY += goalLines.length * 14 + 14;

  // 1. Studio & Visual Setup Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 30);
  doc.text('1. Studio & Visual Setup', margin, cursorY);
  cursorY += 8;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    head: [['Framing & Lighting', 'B-Roll Needed']],
    body: [
      [
        script.studioSetup.framingAndLighting || '—',
        script.studioSetup.bRollNeeded || '—',
      ],
    ],
    theme: 'grid',
    headStyles: {
      fillColor: [17, 27, 33],
      textColor: [241, 245, 246],
      fontStyle: 'bold',
      fontSize: 9,
    },
    bodyStyles: {
      textColor: [30, 41, 50],
      fontSize: 9,
      cellPadding: 8,
      valign: 'top',
    },
    columnStyles: {
      0: { cellWidth: contentWidth / 2 },
      1: { cellWidth: contentWidth / 2 },
    },
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 60) + 20;

  // 2. Second-by-Second Script & Visual Timeline
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 30);
  doc.text('2. Second-by-Second Script & Visual Timeline', margin, cursorY);
  cursorY += 8;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    head: [['Time', 'Section', 'Visual Cue / B-Roll', 'On-Screen Text', 'Spoken Script']],
    body: script.timeline.map((beat) => [
      beat.timeSegment || '—',
      beat.section || '—',
      beat.visualCue || '—',
      beat.onScreenText || '—',
      beat.spokenScript || '—',
    ]),
    theme: 'striped',
    headStyles: {
      fillColor: [17, 27, 33],
      textColor: [241, 245, 246],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    bodyStyles: {
      textColor: [24, 34, 42],
      fontSize: 8.5,
      cellPadding: 6,
      valign: 'top',
    },
    alternateRowStyles: {
      fillColor: [244, 247, 249],
    },
    columnStyles: {
      0: { cellWidth: 64, fontStyle: 'bold' },
      1: { cellWidth: 74, textColor: [18, 122, 134], fontStyle: 'bold' },
      2: { cellWidth: 136 },
      3: { cellWidth: 92, fontStyle: 'bold', textColor: [180, 92, 12] },
      4: { cellWidth: 'auto' },
    },
  });

  cursorY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? cursorY + 120) + 22;

  // 3. Social Caption (start new page if close to bottom)
  const pageHeight = doc.internal.pageSize.getHeight();
  if (cursorY > pageHeight - 130) {
    doc.addPage();
    cursorY = 48;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 30);
  doc.text('3. Social Caption', margin, cursorY);
  cursorY += 14;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(40, 52, 62);
  const captionLines = doc.splitTextToSize(script.caption || 'No caption written yet.', contentWidth);
  for (const line of captionLines) {
    if (cursorY > pageHeight - 44) {
      doc.addPage();
      cursorY = 48;
    }
    doc.text(line, margin, cursorY);
    cursorY += 13.5;
  }

  return doc.output('blob');
}

/**
 * Generates a real Microsoft Word (.docx) Blob using the `docx` OOXML library (lazy-loaded on demand).
 */
export async function generateScriptDocxBlob(script: ScriptBlueprint): Promise<Blob> {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    HeadingLevel,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import('docx');
  const words = countSpokenWords(script.timeline);
  const estSeconds = estimateDurationSeconds(words);

  const cellBorders = {
    top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
    right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  };

  const makeHeaderCell = (text: string, widthPercent?: number) =>
    new TableCell({
      ...(widthPercent ? { width: { size: widthPercent, type: WidthType.PERCENTAGE } } : {}),
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: '0D1418' },
      borders: cellBorders,
      margins: { top: 100, bottom: 100, left: 120, right: 120 },
      children: [
        new Paragraph({
          children: [
            new TextRun({
              text,
              bold: true,
              color: 'F1F5F6',
              size: 19,
              font: 'Calibri',
            }),
          ],
        }),
      ],
    });

  const makeBodyCell = (
    text: string,
    options?: { bold?: boolean; color?: string; fill?: string; widthPercent?: number }
  ) =>
    new TableCell({
      ...(options?.widthPercent
        ? { width: { size: options.widthPercent, type: WidthType.PERCENTAGE } }
        : {}),
      ...(options?.fill
        ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: options.fill } }
        : {}),
      borders: cellBorders,
      margins: { top: 90, bottom: 90, left: 120, right: 120 },
      children: [
        new Paragraph({
          children: [
            new TextRun({
              text: text || '—',
              bold: options?.bold,
              color: options?.color || '1E293B',
              size: 19,
              font: 'Calibri',
            }),
          ],
        }),
      ],
    });

  const studioTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: [makeHeaderCell('Framing & Lighting', 50), makeHeaderCell('B-Roll Needed', 50)],
      }),
      new TableRow({
        children: [
          makeBodyCell(script.studioSetup.framingAndLighting, { widthPercent: 50 }),
          makeBodyCell(script.studioSetup.bRollNeeded, { widthPercent: 50 }),
        ],
      }),
    ],
  });

  const timelineTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          makeHeaderCell('Time', 12),
          makeHeaderCell('Section', 14),
          makeHeaderCell('Visual Cue / B-Roll', 25),
          makeHeaderCell('On-Screen Text', 17),
          makeHeaderCell('Spoken Script', 32),
        ],
      }),
      ...script.timeline.map((beat, idx) => {
        const fill = idx % 2 === 1 ? 'F8FAFC' : undefined;
        return new TableRow({
          children: [
            makeBodyCell(beat.timeSegment, { bold: true, fill, widthPercent: 12 }),
            makeBodyCell(beat.section, { bold: true, color: '0F766E', fill, widthPercent: 14 }),
            makeBodyCell(beat.visualCue, { fill, widthPercent: 25 }),
            makeBodyCell(beat.onScreenText, { bold: true, color: 'C25E00', fill, widthPercent: 17 }),
            makeBodyCell(beat.spokenScript, { fill, widthPercent: 32 }),
          ],
        });
      }),
    ],
  });

  const captionParagraphs = (script.caption || 'No caption written yet.')
    .split(/\r?\n/)
    .map(
      (line) =>
        new Paragraph({
          spacing: { after: 120 },
          children: [
            new TextRun({
              text: line,
              size: 21,
              color: '1E293B',
              font: 'Calibri',
            }),
          ],
        })
    );

  const doc = new Document({
    creator: 'YouTuMax',
    title: `Day ${script.dayNumber}: ${script.title}`,
    description: script.goal || 'Short-form content production script blueprint',
    sections: [
      {
        properties: {
          page: {
            margin: { top: 900, right: 900, bottom: 900, left: 900 },
          },
        },
        children: [
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: `YOUTUMAX  ·  DAY ${script.dayNumber} OF ${script.seriesTotal}  ·  ${script.category.toUpperCase()}`,
                bold: true,
                color: '0F766E',
                size: 18,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.TITLE,
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: script.title || 'Untitled Script',
                bold: true,
                color: '0D1418',
                size: 40,
                font: 'Calibri',
              }),
            ],
          }),
          ...(script.subtitle
            ? [
                new Paragraph({
                  spacing: { after: 120 },
                  children: [
                    new TextRun({
                      text: script.subtitle,
                      italics: true,
                      color: '475569',
                      size: 24,
                      font: 'Calibri',
                    }),
                  ],
                }),
              ]
            : []),
          new Paragraph({
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: `Target Length: ${script.targetLength || `~${estSeconds} seconds`}   |   Spoken Words: ${words} (~${estSeconds}s)`,
                color: '64748B',
                size: 19,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 120, after: 80 },
            children: [
              new TextRun({
                text: 'Episode Goal',
                bold: true,
                color: '0D1418',
                size: 26,
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 220 },
            children: [
              new TextRun({
                text: script.goal || 'No episode goal specified.',
                size: 21,
                color: '1E293B',
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 160, after: 100 },
            children: [
              new TextRun({
                text: '1. Studio & Visual Setup',
                bold: true,
                color: '0D1418',
                size: 26,
                font: 'Calibri',
              }),
            ],
          }),
          studioTable,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 280, after: 100 },
            children: [
              new TextRun({
                text: '2. Second-by-Second Script & Visual Timeline',
                bold: true,
                color: '0D1418',
                size: 26,
                font: 'Calibri',
              }),
            ],
          }),
          timelineTable,
          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 280, after: 100 },
            children: [
              new TextRun({
                text: '3. Social Caption',
                bold: true,
                color: '0D1418',
                size: 26,
                font: 'Calibri',
              }),
            ],
          }),
          ...captionParagraphs,
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 240 },
            children: [
              new TextRun({
                text: 'Generated in YouTuMax · AI Growth & Content Operating System',
                italics: true,
                color: '94A3B8',
                size: 16,
                font: 'Calibri',
              }),
            ],
          }),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}

/**
 * Triggers a clean browser file download across desktop, iPad, and iPhone Safari.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadScriptAsMarkdown(script: ScriptBlueprint): string {
  const filename = buildSafeScriptFilename(script, 'md');
  const content = scriptToMarkdownDocument(script);
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function downloadScriptAsText(script: ScriptBlueprint): string {
  const filename = buildSafeScriptFilename(script, 'txt');
  const content = scriptToPlainText(script);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export function downloadScriptAsJson(script: ScriptBlueprint): string {
  const filename = buildSafeScriptFilename(script, 'json');
  const content = scriptToJson(script);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function downloadScriptAsPdf(script: ScriptBlueprint): Promise<string> {
  const filename = buildSafeScriptFilename(script, 'pdf');
  const blob = await generateScriptPdfBlob(script);
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function downloadScriptAsWord(script: ScriptBlueprint): Promise<string> {
  const filename = buildSafeScriptFilename(script, 'docx');
  const blob = await generateScriptDocxBlob(script);
  triggerBlobDownload(blob, filename);
  return filename;
}
