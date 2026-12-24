export interface TeleprompterMatchResult {
  matchedWordCount: number;
  progressRatio: number; // 0..1
  shouldAdvanceBeat: boolean;
  didRewind: boolean;
  voiceCommand: 'check_frame' | 'next_beat' | 'prev_beat' | 'restart_beat' | null;
}

export function normalizeTeleprompterWords(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
}

/**
 * Detects hands-free voice director commands spoken during Filming Mode (8 launch languages).
 */
export function detectFilmingVoiceCommand(
  transcript: string
): TeleprompterMatchResult['voiceCommand'] {
  const lower = String(transcript || '').toLowerCase();
  if (
    /(?<![\p{L}\p{N}])(?:check my frame|check frame|check framing|director check|проверь кадр|кадр проверь|bild prüfen|verifică cadrul|revisa el encuadre|vérifie mon cadre|controlla l'inquadratura|verifica o enquadramento)(?![\p{L}\p{N}])/u.test(
      lower
    )
  ) {
    return 'check_frame';
  }
  if (
    /(?<![\p{L}\p{N}])(?:next beat|next line|skip beat|следующий бит|следующая строка|дальше|nächster beat|nächste zeile|următorul beat|siguiente beat|beat suivant|beat successivo|próximo beat)(?![\p{L}\p{N}])/u.test(
      lower
    )
  ) {
    return 'next_beat';
  }
  if (
    /(?<![\p{L}\p{N}])(?:previous beat|go back|last beat|предыдущий бит|назад|vorheriger beat|zurück|beat anterior|beat précédent|beat precedente|voltar)(?![\p{L}\p{N}])/u.test(
      lower
    )
  ) {
    return 'prev_beat';
  }
  if (
    /(?<![\p{L}\p{N}])(?:take two|restart beat|reset line|from the top|дубль два|сначала|заново|nochmal|von vorn|de la capăt|otra toma|depuis le début|da capo|recomeçar)(?![\p{L}\p{N}])/u.test(
      lower
    )
  ) {
    return 'restart_beat';
  }
  return null;
}

/**
 * Voice-tracked teleprompter cursor matcher:
 * - Advances smoothly through beat words as spoken words arrive
 * - Tolerates skipped filler words or minor speech-to-text errors (lookahead window of 5 words)
 * - Detects intentional sentence restart (saying the first 2 words of the beat again after progressing >45%) and rewinds cleanly
 */
export function matchSpokenTeleprompterProgress(
  beatText: string,
  recentTranscript: string,
  currentWordIndex: number
): TeleprompterMatchResult {
  const voiceCommand = detectFilmingVoiceCommand(recentTranscript);
  const targetWords = normalizeTeleprompterWords(beatText);
  if (targetWords.length === 0) {
    return {
      matchedWordCount: 0,
      progressRatio: 0,
      shouldAdvanceBeat: false,
      didRewind: false,
      voiceCommand,
    };
  }

  if (voiceCommand === 'restart_beat') {
    return {
      matchedWordCount: 0,
      progressRatio: 0,
      shouldAdvanceBeat: false,
      didRewind: true,
      voiceCommand,
    };
  }

  const spokenWords = normalizeTeleprompterWords(recentTranscript);
  if (spokenWords.length === 0) {
    return {
      matchedWordCount: currentWordIndex,
      progressRatio: Math.min(1, currentWordIndex / targetWords.length),
      shouldAdvanceBeat: false,
      didRewind: false,
      voiceCommand,
    };
  }

  // Check if speaker intentionally restarted the line from the opening words
  const tailWords = spokenWords.slice(-6);
  if (
    currentWordIndex >= Math.max(3, Math.floor(targetWords.length * 0.45)) &&
    targetWords.length >= 4 &&
    tailWords.length >= 2
  ) {
    const start0 = targetWords[0];
    const start1 = targetWords[1];
    for (let i = 0; i < tailWords.length - 1; i++) {
      if (tailWords[i] === start0 && tailWords[i + 1] === start1) {
        return {
          matchedWordCount: 2,
          progressRatio: Math.min(1, 2 / targetWords.length),
          shouldAdvanceBeat: false,
          didRewind: true,
          voiceCommand,
        };
      }
    }
  }

  // Sequential lookahead matching from currentWordIndex
  let cursor = Math.max(0, Math.min(currentWordIndex, targetWords.length));
  const recentWindow = spokenWords.slice(-14);

  for (const spoken of recentWindow) {
    if (cursor >= targetWords.length) break;
    const lookaheadEnd = Math.min(targetWords.length, cursor + 5);
    for (let j = cursor; j < lookaheadEnd; j++) {
      const target = targetWords[j];
      const exact = spoken === target;
      const prefix =
        spoken.length >= 4 &&
        target.length >= 4 &&
        (spoken.startsWith(target.slice(0, 4)) || target.startsWith(spoken.slice(0, 4)));
      if (exact || prefix) {
        cursor = j + 1;
        break;
      }
    }
  }

  const progressRatio = Number(Math.min(1, cursor / targetWords.length).toFixed(3));
  const shouldAdvanceBeat =
    voiceCommand === 'next_beat' ||
    (targetWords.length >= 3 ? progressRatio >= 0.88 : cursor >= targetWords.length);

  return {
    matchedWordCount: cursor,
    progressRatio,
    shouldAdvanceBeat,
    didRewind: false,
    voiceCommand,
  };
}
