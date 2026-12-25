import type { ScriptBlueprint } from '../types/script.ts';
import { foldForMatch } from './textFoldUtils.ts';
import { normalizeUiLanguage, type UiLanguage } from '../i18n/supportedLanguages.ts';

export interface ChatTurnLike {
  id?: string;
  role: 'user' | 'assistant';
  text: string;
}

export interface ResolvedChatScriptSource {
  sourceText: string;
  titleHint: string;
  conversationContext: string;
  usedPriorDraft: boolean;
}

function clampText(value: string, maxLen: number): string {
  const s = (value || '').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

/**
 * Removes raw markdown syntax (**, ###, backticks, blockquote >) so chat artifacts
 * never leak into Script Studio spoken lines, on-screen text, or visual cues.
 */
export function stripChatMarkdown(raw: string): string {
  return (raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s*/gm, '')
    .replace(/\*\*\*([^*]+)\*\*\*/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/**
 * Strips leading/trailing quotation marks around spoken lines.
 */
function stripWrappingQuotes(raw: string): string {
  let s = stripChatMarkdown(raw).trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith('“') && s.endsWith('”')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

/**
 * Detects system/meta confirmation bubbles (such as the `/done` Ready Post confirmation
 * or initial board welcome cards) so they are NEVER parsed as video scripts.
 */
export function isMetaConfirmationMessage(text: string): boolean {
  const clean = foldForMatch(stripChatMarkdown(text || '')).toLowerCase();
  if (!clean) return true;

  const metaPatterns: RegExp[] = [
    /^ready post created\b/,
    /i spawned a ready post card right beside this chat/,
    /^dedicated board created:/,
    /guided board ready\b/,
    /^analyzing .*script studio/,
    /^finalized\s*&\s*sent to script studio\b/,
    /^sent .*to script studio/,
    /^script created in script studio/,
    /^i['’]ve sent your finalized draft/,
    /^got it[!.]?\s*(let me know|anything else)?$/,
  ];

  if (metaPatterns.some((re) => re.test(clean))) {
    return true;
  }

  // Very short confirmation bubbles with no real script content (8 languages)
  if (
    clean.length < 48 &&
    /^(?:done|ok|okay|sure|saved|created|updated|sent|fertig|gespeichert|gata|salvat|listo|guardado|termine|enregistre|fatto|salvato|pronto|salvo|готово|сохранено|отправлено)(?![\p{L}\p{N}])/iu.test(
      clean
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Detects `/done`, `"I'm done"`, and explicit send-to-script chat commands.
 */
export function detectDoneToScriptCommand(raw: string): {
  isDone: boolean;
  customNote: string;
} {
  const trimmed = (raw || '').trim();
  const normalized = foldForMatch(trimmed)
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[.!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (normalized === '/done') {
    return { isDone: true, customNote: '' };
  }
  if (normalized.startsWith('/done ')) {
    return { isDone: true, customNote: trimmed.slice(6).trim() };
  }

  const exactDonePhrases = new Set([
    "i'm done",
    'im done',
    'i am done',
    "we're done",
    'were done',
    'we are done',
    'done',
    'done, create ready post',
    'done create ready post',
    'done, send to script',
    'done send to script',
    "i'm done, send to script",
    "i'm done, take this to script",
    "i'm done take this to script",
    'take this to script',
    'send this to script',
    'move this to script',
    'turn this into a script',
    'save this to script',
    'send to script studio',
    'take to script studio',
    // German
    'fertig',
    'ich bin fertig',
    'wir sind fertig',
    'ans skript senden',
    'ins skript senden',
    // Romanian (folded)
    'gata',
    'sunt gata',
    'am terminat',
    'trimite in script',
    'trimite la script',
    // Spanish (folded)
    'listo',
    'lista',
    'estoy listo',
    'estoy lista',
    'termine',
    'he terminado',
    'enviar al guion',
    'enviar a guion',
    // French (folded)
    "j'ai fini",
    "j'ai termine",
    "c'est bon",
    'envoyer vers le script',
    // Italian
    'fatto',
    'ho finito',
    'invia allo script',
    // Portuguese
    'pronto',
    'pronta',
    'estou pronto',
    'estou pronta',
    'terminei',
    'enviar para o roteiro',
    // Russian
    'готово',
    'я закончил',
    'я закончила',
    'мы закончили',
    'отправить в сценарий',
    'отправь в сценарий',
    'перенести в сценарий',
  ]);

  if (exactDonePhrases.has(normalized)) {
    return { isDone: true, customNote: '' };
  }

  // Catch natural phrasings across all 8 languages ("I'm done, take that to script", "Готово, отправь в сценарий", "Fertig, ins Skript")
  if (
    /^(?:i[' ]?m done|i am done|we[' ]?re done|we are done|done|fertig|ich bin fertig|gata|sunt gata|am terminat|listo|estoy list[oa]|termine|j'ai fini|j'ai termine|fatto|ho finito|pronto|estou pront[oa]|terminei|готово|я закончил[а]?)(?![\p{L}\p{N}])/iu.test(
      normalized
    ) &&
    normalized.length <= 80 &&
    /(?<![\p{L}\p{N}])(?:script|ready\s+post|studio|done|finish|finalize|save|send|take|skript|speichern|senden|salveaza|trimite|guion|guardar|enviar|enregistrer|envoyer|salva|invia|roteiro|salve|сценарий|скрипт|готово|сохрани|отправь|перенеси)(?![\p{L}\p{N}])/iu.test(
      normalized
    )
  ) {
    return { isDone: true, customNote: '' };
  }

  return { isDone: false, customNote: '' };
}

/**
 * Extracts a clean, human-readable title hint from a chat draft, skipping
 * generic boilerplate lines like "Ready Post Created", "Shoot & Pacing Specs", or intro chatter.
 */
export function extractCleanScriptTitleHint(content: string, fallbackTitle = 'AI Script Draft'): string {
  const lines = (content || '')
    .split('\n')
    .map((line) => stripChatMarkdown(line))
    .filter((line) => line.length >= 4);

  const genericSkip = /^(ready post|shoot\s*&\s*pacing specs|pacing specs|runtime\s*&\s*framing|retention rhythm|ending|on-screen text|visual action|visual cue|spoken script|here['’]?s|this \d+-second|sure[,!]|great[,!]|i spawned|below is)/i;

  // Prefer a clean Beat 1 / Hook title if the draft has a titled hook heading
  for (const line of lines) {
    const numberedHook = line.match(/^(?:\d+\.\s*)?(?:hook|beat\s*1)\s*[—–:-]\s*(.+?)(?:\s*\(\d+:\d+.*\))?$/i);
    if (numberedHook && numberedHook[1] && numberedHook[1].trim().length >= 5) {
      return clampText(numberedHook[1].trim(), 90);
    }
  }

  // Otherwise pick the first descriptive non-boilerplate heading/line
  for (const line of lines) {
    if (genericSkip.test(line)) continue;
    if (/^\d+\.\s*$/.test(line)) continue;
    if (line.length >= 6 && line.length <= 105) {
      return clampText(line.replace(/\s*\(\d+:\d+\s*[–-]\s*\d+:\d+\)\s*$/, '').trim(), 90);
    }
  }

  // Fallback: first sentence of content
  const firstSentence = stripChatMarkdown(content).split(/(?<=[.!?])\s+/)[0] || '';
  if (firstSentence.length >= 6) {
    return clampText(firstSentence, 90);
  }

  return clampText(stripChatMarkdown(fallbackTitle) || 'AI Script Draft', 90);
}

/**
 * Resolves the real draft text + recent conversation context when clicking "To Script"
 * or typing "/done" / "I'm done". Never accidentally uses a confirmation bubble.
 */
export function resolveScriptSourceFromMessages(params: {
  messages: ChatTurnLike[];
  clickedMessageId?: string;
  clickedMessageText?: string;
  customNote?: string;
  fallbackTitle?: string;
}): ResolvedChatScriptSource {
  const { messages, clickedMessageId, clickedMessageText, customNote = '', fallbackTitle } = params;

  const clickedIdx = clickedMessageId
    ? messages.findIndex((m) => m.id === clickedMessageId)
    : -1;
  const candidateText =
    (clickedMessageText ?? (clickedIdx >= 0 ? messages[clickedIdx]?.text : '') ?? '').trim();

  let sourceText = '';
  let usedPriorDraft = false;

  if (candidateText && !isMetaConfirmationMessage(candidateText)) {
    sourceText = candidateText;
  } else {
    // Search backwards (before clicked message if present, else from end) for the latest real draft
    const searchSlice = clickedIdx >= 0 ? messages.slice(0, clickedIdx) : messages;
    const substantiveAssistants = [...searchSlice]
      .reverse()
      .filter((m) => m.role === 'assistant' && !isMetaConfirmationMessage(m.text) && m.text.trim().length > 20);

    // Prefer a message that looks like an actual drafted script/outline (longer or structured)
    const bestAssistant =
      substantiveAssistants.find(
        (m) =>
          /on-screen text|visual action|visual cue|0:\d\d|hook|beat\s*1|###/i.test(m.text) ||
          m.text.trim().length >= 140
      ) || substantiveAssistants[0];

    if (bestAssistant) {
      sourceText = bestAssistant.text.trim();
      usedPriorDraft = true;
    } else {
      // Fall back to latest substantive user message if the user pasted their own draft
      const latestUser = [...searchSlice]
        .reverse()
        .find((m) => m.role === 'user' && !detectDoneToScriptCommand(m.text).isDone && m.text.trim().length > 15);
      sourceText = latestUser?.text.trim() || candidateText;
      usedPriorDraft = Boolean(latestUser);
    }
  }

  if (customNote.trim()) {
    sourceText = sourceText
      ? `Creator final note: ${customNote.trim()}\n\n${sourceText}`
      : customNote.trim();
  }

  // Build compact recent conversation context so the AI understands revisions/constraints
  const contextWindow = (clickedIdx >= 0 ? messages.slice(Math.max(0, clickedIdx - 6), clickedIdx + 1) : messages.slice(-6))
    .filter((m) => !isMetaConfirmationMessage(m.text) && m.text.trim().length > 0)
    .map((m) => `${m.role === 'user' ? 'CREATOR' : 'AI'}: ${m.text.trim().slice(0, 750)}`)
    .join('\n\n')
    .slice(0, 3200);

  const titleHint = extractCleanScriptTitleHint(sourceText, fallbackTitle);

  return {
    sourceText,
    titleHint,
    conversationContext: contextWindow,
    usedPriorDraft,
  };
}

interface ParsedBeatDraft {
  section: string;
  timeSegment: string;
  onScreenText: string;
  visualCue: string;
  spokenScript: string;
}

const LOCALIZED_DEFAULT_CAPTION_STRINGS: Readonly<
  Record<UiLanguage, { breakdownHeading: string; saveCta: string; defaultVisualCue: string }>
> = {
  en: {
    breakdownHeading: "Here's the breakdown:",
    saveCta: 'Save this post to revisit later.',
    defaultVisualCue: 'Clean talking-head anchor with a visual cut matching the spoken beat.',
  },
  de: {
    breakdownHeading: 'Hier ist die Übersicht:',
    saveCta: 'Speichere diesen Beitrag für später.',
    defaultVisualCue: 'Klarer Talking-Head-Anker mit visuellem Schnitt passend zum gesprochenen Beat.',
  },
  ro: {
    breakdownHeading: 'Iată structura pe scurt:',
    saveCta: 'Salvează această postare ca să revii la ea mai târziu.',
    defaultVisualCue: 'Cadru clar la cameră cu o tăietură vizuală sincronizată cu ideea vorbită.',
  },
  es: {
    breakdownHeading: 'Aquí tienes el desglose:',
    saveCta: 'Guarda esta publicación para volver a verla después.',
    defaultVisualCue: 'Plano directo a cámara con un corte visual alineado al ritmo hablado.',
  },
  fr: {
    breakdownHeading: 'Voici le récapitulatif :',
    saveCta: 'Enregistre ce post pour y revenir plus tard.',
    defaultVisualCue: 'Plan face caméra net avec une coupe visuelle synchronisée sur le passage parlé.',
  },
  it: {
    breakdownHeading: 'Ecco il riepilogo:',
    saveCta: 'Salva questo post per rivederlo più tardi.',
    defaultVisualCue: 'Inquadratura diretta in camera con stacco visivo sincronizzato al parlato.',
  },
  pt: {
    breakdownHeading: 'Aqui está o resumo:',
    saveCta: 'Salve este post para consultar depois.',
    defaultVisualCue: 'Enquadramento direto para a câmera com corte visual acompanhando a fala.',
  },
  ru: {
    breakdownHeading: 'Короткий разбор по шагам:',
    saveCta: 'Сохраните этот пост, чтобы вернуться к нему позже.',
    defaultVisualCue: 'Чистый кадр на камеру с визуальной перебивкой в такт фразе.',
  },
};

function detectMarkdownScriptLanguage(
  rawText: string,
  uiLanguage?: UiLanguage | string | null
): UiLanguage {
  if (uiLanguage) return normalizeUiLanguage(uiLanguage);
  const folded = foldForMatch(rawText);
  if (/[\u0400-\u04FF]/.test(folded)) return 'ru';
  if (/(?<![\p{L}\p{N}])(?:einstieg|bildschirmtext|gesprochen|abschluss|szene)(?![\p{L}\p{N}])/iu.test(folded)) return 'de';
  if (/(?<![\p{L}\p{N}])(?:text\s+pe\s+ecran|actiune\s+vizuala|vorbire|incheiere)(?![\p{L}\p{N}])/iu.test(folded)) return 'ro';
  if (/(?<![\p{L}\p{N}])(?:gancho|texto\s+en\s+pantalla|accion\s+visual|cierre)(?![\p{L}\p{N}])/iu.test(folded)) return 'es';
  if (/(?<![\p{L}\p{N}])(?:accroche|texte\s+a\s+l'ecran|action\s+visuelle|conclusion)(?![\p{L}\p{N}])/iu.test(folded)) return 'fr';
  if (/(?<![\p{L}\p{N}])(?:gancio|testo\s+su\s+schermo|azione\s+visiva|chiusura)(?![\p{L}\p{N}])/iu.test(folded)) return 'it';
  if (/(?<![\p{L}\p{N}])(?:texto\s+na\s+tela|acao\s+visual|fechamento|roteiro)(?![\p{L}\p{N}])/iu.test(folded)) return 'pt';
  return 'en';
}

/**
 * Parses structured markdown scripts (like numbered beats with On-Screen Text, Visual Action,
 * and quoted spoken lines) cleanly into a real ScriptBlueprint without any placeholders.
 */
export function parseStructuredScriptFromMarkdown(params: {
  title?: string;
  content: string;
  brandName?: string;
  dayNumber?: number;
  seriesTotal?: number;
  uiLanguage?: UiLanguage | string | null;
}): ScriptBlueprint | null {
  const raw = (params.content || '').replace(/\r\n/g, '\n').trim();
  if (!raw || isMetaConfirmationMessage(raw)) return null;

  const resolvedLang = detectMarkdownScriptLanguage(raw, params.uiLanguage);
  const captionStrings = LOCALIZED_DEFAULT_CAPTION_STRINGS[resolvedLang] || LOCALIZED_DEFAULT_CAPTION_STRINGS.en;

  // Extract Shoot & Pacing Specs if present
  let framingAndLighting = '';
  let bRollNeeded = '';
  let targetLength = '';
  const hasExplicitZeroCta =
    /(?<![\p{L}\p{N}])(?:zero\s+cta|no\s+cta|no\s+prompt|pure\s+value[,—\s-]*no|kein\s+cta|ohne\s+cta|fara\s+cta|sin\s+cta|sans\s+cta|senza\s+cta|sem\s+cta|без\s+cta|без\s+призыва\s+к\s+действию)(?![\p{L}\p{N}])/iu.test(
      foldForMatch(raw)
    );

  const runtimeMatch = raw.match(/\*{0,2}Runtime\s*(?:&|and)?\s*Framing:?\*{0,2}\s*([^\n]+)/i);
  if (runtimeMatch?.[1]) {
    framingAndLighting = stripChatMarkdown(runtimeMatch[1]);
    const secMatch = framingAndLighting.match(/~?(\d{1,3})\s*(?:s|sec|seconds)\b|0:(\d{2})/i);
    if (secMatch) {
      const secs = Number(secMatch[1] || secMatch[2]);
      if (secs >= 10 && secs <= 300) targetLength = `~${secs} seconds`;
    }
  }
  const rhythmMatch = raw.match(/\*{0,2}Retention Rhythm:?\*{0,2}\s*([^\n]+)/i);
  if (rhythmMatch?.[1]) {
    bRollNeeded = stripChatMarkdown(rhythmMatch[1]);
  }

  // Extract explicit Caption section if present at bottom (8 languages)
  let extractedCaption = '';
  let bodyForBeats = raw;
  const captionSplit = raw.split(
    /(?:^|\n)#{1,4}\s*(?:Social\s+Caption|Caption|Описание|Подпись|Descriere|Descripción|Légende|Didascalia|Legenda)[^\n]*\n/iu
  );
  if (captionSplit.length > 1) {
    bodyForBeats = captionSplit[0];
    extractedCaption = stripChatMarkdown(captionSplit.slice(1).join('\n'));
  }

  // Split into structured beat headings across all 8 languages via line scan + foldForMatch
  const beatHeadingLineRe =
    /^(?:#{1,4}\s*|\*{2}\s*)?(?:(?:beat|бит|шаг|paso|etape|passo|schritt)\s+)?(?:(\d+)[.):\s]+)?((?:hook|visual\s+hook|body|main\s+part|shape|agitate|setup|problem|step\s*\d+|point\s*\d+|proof|demo|escalation|twist|secret\s+sauce|payoff|ending|cta|outro|scene\s*\d+|part\s*\d+|einstieg|aufhanger|hauptteil|kern|beweis|loesung|losung|abschluss|szene\s*\d+|cuprins|corp|dovada|problema|solutie|incheiere|gancho|cuerpo|desarrollo|prueba|solucion|cierre|escena\s*\d+|accroche|corps|developpement|preuve|conclusion|gancio|corpo|sviluppo|prova|chiusura|scena\s*\d+|desenvolvimento|fechamento|cena\s*\d+|хук|зацепка|основная\s+часть|тело|суть|развитие|проблема|доказательство|демо|шаг\s*\d+|пункт\s*\d+|развязка|финал|концовка|призыв|сцена\s*\d+|кадр\s*\d+|часть\s*\d+)[^\n]{0,95}?)(?:\s*\(\s*(\d+:\d+\s*[–—-]\s*\d+:\d+)\s*\))?\*{0,2}\s*$/iu;

  const matches: Array<{ index: number; fullLen: number; section: string; timeSegment: string }> = [];
  const rawLinesWithOffsets: Array<{ text: string; start: number; end: number }> = [];
  let cursor = 0;
  for (const part of bodyForBeats.split('\n')) {
    rawLinesWithOffsets.push({ text: part, start: cursor, end: cursor + part.length });
    cursor += part.length + 1;
  }

  for (const lineObj of rawLinesWithOffsets) {
    const foldedLine = foldForMatch(lineObj.text.trim());
    if (!foldedLine) continue;
    const hm = foldedLine.match(beatHeadingLineRe);
    if (!hm) continue;
    // Extract display section from original (non-folded) line so Cyrillic & diacritics remain intact
    const originalTrim = lineObj.text.trim();
    const cleanedOriginal = stripChatMarkdown(originalTrim)
      .replace(/^(?:(?:beat|бит|шаг|paso|étape|etape|passo|schritt)\s+)?(?:\d+[.):\s]+)/iu, '')
      .replace(/\s*\(\s*\d+:\d+\s*[–—-]\s*\d+:\d+\s*\)\s*$/, '')
      .trim();
    if (/^(?:ending|abschluss|incheiere|cierre|conclusion|chiusura|fechamento|концовка)\s*:/iu.test(foldForMatch(cleanedOriginal))) {
      continue;
    }
    const timeMatchOriginal = originalTrim.match(/\(\s*(\d+:\d+\s*[–—-]\s*\d+:\d+)\s*\)/);
    const rawTime = (timeMatchOriginal?.[1] || hm[3] || '').replace(/\s*[-—–]\s*/, '–').trim();
    matches.push({
      index: lineObj.start,
      fullLen: lineObj.text.length,
      section: cleanedOriginal || stripChatMarkdown(hm[2] || '').trim(),
      timeSegment: rawTime,
    });
  }

  if (matches.length < 2) {
    return null;
  }

  const parsedBeats: ParsedBeatDraft[] = [];
  let runningSeconds = 0;

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const startPos = cur.index + cur.fullLen;
    const endPos = i + 1 < matches.length ? matches[i + 1].index : bodyForBeats.length;
    const block = bodyForBeats.slice(startPos, endPos).replace(/^---+$/gm, '').trim();
    if (!block) continue;

    let onScreenText = '';
    let visualCue = '';
    const spokenLines: string[] = [];

    const blockLines = block.split('\n');
    for (const rawLine of blockLines) {
      const line = rawLine.trim();
      if (!line || /^---+$/.test(line)) continue;

      const colonIdx = line.indexOf(':');
      if (colonIdx > 0 && colonIdx < 48) {
        const rawKey = line
          .slice(0, colonIdx)
          .replace(/^(?:[-*•]\s*)?/, '')
          .replace(/\*{1,2}/g, '')
          .trim();
        const foldedKey = foldForMatch(rawKey).toLowerCase();
        // Strip leading bold markers like `**On-Screen Text:** VALUE` cleanly so `**` never leaks into values
        const afterColon = line.slice(colonIdx + 1).replace(/^\*{1,2}\s*/, '').trim();

        if (
          /^(?:on[- ]?screen\s+text|text\s+overlay|ost|bildschirmtext|text\s+im\s+bild|text\s+pe\s+ecran|texto\s+en\s+pantalla|texte\s+a\s+l'ecran|testo\s+su\s+schermo|texto\s+na\s+tela|текст\s+на\s+экране|титр\p{L}*)$/iu.test(
            foldedKey
          )
        ) {
          onScreenText = stripWrappingQuotes(stripChatMarkdown(afterColon)).toUpperCase();
          continue;
        }

        if (
          /^(?:visual\s+action|visual\s+cue|visual|b[- ]?roll|camera|shot|bild|bildaktion|kamera|vizual|actiune\s+vizuala|cadru|accion\s+visual|visuel|action\s+visuelle|azione\s+visiva|inquadratura|acao\s+visual|визуал|визуальное\s+действие|картинка|видеоряд|кадр|съемка)$/iu.test(
            foldedKey
          )
        ) {
          const cleanVis = stripChatMarkdown(afterColon);
          if (cleanVis) {
            visualCue = visualCue ? `${visualCue} ${cleanVis}` : cleanVis;
          }
          continue;
        }

        if (
          /^(?:spoken(?:\s+script|\s+line)?|voiceover|vo|audio|line|script|gesprochen|text|sprechen|vorbire|replica|hablado|voz|guion|parle|voix|parlato|fala|falado|речь|озвучка|голос|текст|слова|говорим)$/iu.test(
            foldedKey
          )
        ) {
          const cleaned = stripWrappingQuotes(stripChatMarkdown(afterColon));
          if (cleaned) spokenLines.push(cleaned);
          continue;
        }

        if (/^(?:runtime|retention\s+rhythm|ending|pacing)$/i.test(foldedKey)) {
          continue;
        }
      }

      if (line.startsWith('>') || /^[“"«'].*[”"»']$/.test(line)) {
        const cleaned = stripWrappingQuotes(line);
        if (cleaned) spokenLines.push(cleaned);
        continue;
      }

      const cleanedOther = stripWrappingQuotes(line);
      if (cleanedOther) {
        spokenLines.push(cleanedOther);
      }
    }

    const spokenScript = spokenLines.join(' ').replace(/\s{2,}/g, ' ').trim();
    if (!spokenScript && !visualCue && !onScreenText) continue;

    // Estimate realistic duration (~2.5 words/sec, min 3s) if no timestamp was given
    const wordCount = spokenScript.split(/\s+/).filter(Boolean).length;
    const estDuration = Math.max(3, Math.round(wordCount / 2.5));
    const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const timeSegment = cur.timeSegment || `${fmt(runningSeconds)}–${fmt(runningSeconds + estDuration)}`;

    // Advance runningSeconds using parsed end time when available
    const timeEndMatch = timeSegment.match(/[–-]\s*(\d+):(\d+)/);
    if (timeEndMatch) {
      runningSeconds = Number(timeEndMatch[1]) * 60 + Number(timeEndMatch[2]);
    } else {
      runningSeconds += estDuration;
    }

    const derivedOst =
      onScreenText ||
      clampText(
        (spokenScript || cur.section)
          .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 4)
          .join(' ')
          .toUpperCase(),
        48
      );

    parsedBeats.push({
      section: clampText(cur.section, 64),
      timeSegment,
      onScreenText: clampText(derivedOst, 52),
      visualCue: clampText(visualCue || captionStrings.defaultVisualCue, 420),
      spokenScript: clampText(spokenScript || cur.section, 900),
    });
  }

  if (parsedBeats.length < 2) {
    return null;
  }

  const nowIso = new Date().toISOString();
  const stamp = Date.now();
  const resolvedTitle =
    params.title && !isMetaConfirmationMessage(params.title) && !/^shoot\s*&\s*pacing specs/i.test(params.title.trim())
      ? clampText(stripChatMarkdown(params.title), 140)
      : extractCleanScriptTitleHint(raw);

  const timeline: ScriptBlueprint['timeline'] = parsedBeats.map((b, idx) => ({
    id: `beat-${stamp}-${idx + 1}`,
    timeSegment: b.timeSegment,
    section: b.section,
    visualCue: b.visualCue,
    onScreenText: b.onScreenText,
    spokenScript: b.spokenScript,
  }));

  const finalTargetLength = targetLength || `~${Math.max(15, runningSeconds)} seconds`;
  const brandSlug = (params.brandName || 'youtumax').toLowerCase().replace(/[^a-z0-9]/g, '') || 'creator';
  const defaultCaptionPoints = parsedBeats
    .slice(0, 4)
    .map((b, i) => `${['1.', '2.', '3.', '4.'][i] || '•'} ${b.section}: ${clampText(b.spokenScript, 110)}`)
    .join('\n');
  const defaultCaption = hasExplicitZeroCta
    ? `${resolvedTitle}\n\n${defaultCaptionPoints}\n\n#${brandSlug} #contentcreator`
    : `${resolvedTitle}\n\n${captionStrings.breakdownHeading}\n\n${defaultCaptionPoints}\n\n${captionStrings.saveCta}\n\n#${brandSlug} #contentcreator`;

  return {
    id: `script-board-${stamp}`,
    dayNumber: params.dayNumber ?? 1,
    seriesTotal: params.seriesTotal ?? 30,
    title: resolvedTitle,
    subtitle: `Structured from ${params.brandName || 'YouTuMax'} Chat`,
    category: params.brandName || 'Creator',
    targetLength: finalTargetLength,
    goal: clampText(parsedBeats[0]?.spokenScript || resolvedTitle, 320),
    studioSetup: {
      framingAndLighting:
        framingAndLighting || 'Clean vertical 9:16 framing with directional key light and strong subject separation.',
      bRollNeeded:
        bRollNeeded || 'Visual proof cutaways and angle changes matched to every beat transition.',
    },
    timeline,
    caption: clampText(extractedCaption || defaultCaption, 1800),
    source: 'generated',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
