import type {
  ProductionFormat,
  ScriptBlueprint,
  TimelineBeat,
} from '../types/script.ts';
import type {
  ReadyProjectItem,
  ReadyProjectPayload,
  SocialPlatform,
} from '../types/aiBoard.ts';
import { stripChatMarkdown } from './chatToScriptUtils.ts';

export interface ProductionFormatMeta {
  id: ProductionFormat;
  label: string;
  shortLabel: string;
  itemNoun: string;
  description: string;
}

export const PRODUCTION_FORMAT_META: Record<ProductionFormat, ProductionFormatMeta> = {
  cinematic_visual: {
    id: 'cinematic_visual',
    label: 'Cinematic Shot List',
    shortLabel: 'Cinematic Shots',
    itemNoun: 'shots',
    description: 'Visual storytelling, camera framing, lighting, movement & cut/SFX cues — zero forced talking lines.',
  },
  voiceover_broll: {
    id: 'voiceover_broll',
    label: 'Voiceover & B-Roll',
    shortLabel: 'VO + B-Roll',
    itemNoun: 'scenes',
    description: 'Off-camera narration paired with B-roll visuals and audio/SFX cues.',
  },
  talking_head: {
    id: 'talking_head',
    label: 'Talking-Head Script',
    shortLabel: 'Talking Head',
    itemNoun: 'beats',
    description: 'On-camera spoken delivery, visual hooks, B-roll cutaways & on-screen captions.',
  },
  hybrid: {
    id: 'hybrid',
    label: 'Hybrid (Talking Head + B-Roll)',
    shortLabel: 'Hybrid',
    itemNoun: 'beats',
    description: 'On-camera spoken delivery intercut with visual B-roll proofs, framing notes, and pacing cues.',
  },
  text_over_broll: {
    id: 'text_over_broll',
    label: 'Text-Over-B-Roll',
    shortLabel: 'Text + B-Roll',
    itemNoun: 'clips',
    description: 'Silent or music-driven visual clips carrying bold on-screen text hooks.',
  },
  custom_plan: {
    id: 'custom_plan',
    label: 'Custom Plan / Carousel',
    shortLabel: 'Plan / Deck',
    itemNoun: 'blocks',
    description: 'Flexible creative execution blocks, carousel slides, or multi-post campaign plans.',
  },
};

export const ALL_PRODUCTION_FORMATS: ProductionFormat[] = [
  'talking_head',
  'voiceover_broll',
  'hybrid',
  'cinematic_visual',
  'text_over_broll',
  'custom_plan',
];

export type DynamicBeatFieldKey =
  | 'cameraAndFraming'
  | 'actionAndLighting'
  | 'audioOrCutCue'
  | 'visualCue'
  | 'voiceover'
  | 'spokenScript'
  | 'onScreenText'
  | 'notesOrDeliverable';

export interface StudioFormatColumn {
  key: DynamicBeatFieldKey;
  label: string;
  mobileLabel: string;
  minWidthClass: string;
  toneClass: string;
  placeholder: string;
  multilineRows: number;
}

export function getStudioColumnsForFormat(
  format: ProductionFormat = 'talking_head'
): StudioFormatColumn[] {
  switch (format) {
    case 'cinematic_visual':
      return [
        {
          key: 'cameraAndFraming',
          label: 'Camera & Framing',
          mobileLabel: 'Camera & Framing',
          minWidthClass: 'min-w-[185px]',
          toneClass: 'text-[#E5E7EB] font-medium',
          placeholder: 'e.g. CU low-angle · 35mm · slow push-in',
          multilineRows: 2,
        },
        {
          key: 'actionAndLighting',
          label: 'Action & Lighting',
          mobileLabel: 'Action & Lighting',
          minWidthClass: 'min-w-[205px]',
          toneClass: 'text-[#D4D4D8]',
          placeholder: 'Subject motion, practical rim light, contrast',
          multilineRows: 2,
        },
        {
          key: 'audioOrCutCue',
          label: 'Audio / Cut Cue',
          mobileLabel: 'Audio / Cut Cue',
          minWidthClass: 'min-w-[175px]',
          toneClass: 'text-[#38bdf8]',
          placeholder: 'Sound design hit, match-cut trigger',
          multilineRows: 2,
        },
      ];

    case 'voiceover_broll':
      return [
        {
          key: 'visualCue',
          label: 'Visual Shot / B-Roll',
          mobileLabel: 'Visual Shot / B-Roll',
          minWidthClass: 'min-w-[185px]',
          toneClass: 'text-[#D4D4D8]',
          placeholder: 'B-roll footage or screen visual',
          multilineRows: 2,
        },
        {
          key: 'voiceover',
          label: 'Voiceover',
          mobileLabel: 'Voiceover',
          minWidthClass: 'min-w-[215px]',
          toneClass: 'text-[#F4F4F5]',
          placeholder: 'Spoken off-camera narration line',
          multilineRows: 2,
        },
        {
          key: 'audioOrCutCue',
          label: 'Audio / SFX',
          mobileLabel: 'Audio / SFX',
          minWidthClass: 'min-w-[155px]',
          toneClass: 'text-[#38bdf8]',
          placeholder: 'Music swell, whoosh, room tone',
          multilineRows: 2,
        },
      ];

    case 'text_over_broll':
      return [
        {
          key: 'visualCue',
          label: 'Visual Shot',
          mobileLabel: 'Visual Shot',
          minWidthClass: 'min-w-[190px]',
          toneClass: 'text-[#D4D4D8]',
          placeholder: 'Clean background B-roll or POV clip',
          multilineRows: 2,
        },
        {
          key: 'onScreenText',
          label: 'On-Screen Text',
          mobileLabel: 'On-Screen Text',
          minWidthClass: 'min-w-[190px]',
          toneClass: 'font-mono text-[#38bdf8] font-medium',
          placeholder: 'BOLD ON-SCREEN HOOK / CAPTION',
          multilineRows: 2,
        },
        {
          key: 'audioOrCutCue',
          label: 'Audio / Cut Cue',
          mobileLabel: 'Audio / Cut Cue',
          minWidthClass: 'min-w-[155px]',
          toneClass: 'text-[#A1A1AA]',
          placeholder: 'Trending beat drop / cut pace',
          multilineRows: 2,
        },
      ];

    case 'custom_plan':
      return [
        {
          key: 'visualCue',
          label: 'Focus & Execution',
          mobileLabel: 'Focus & Execution',
          minWidthClass: 'min-w-[235px]',
          toneClass: 'text-[#F4F4F5]',
          placeholder: 'Core creative action, slide copy, or scene plan',
          multilineRows: 2,
        },
        {
          key: 'notesOrDeliverable',
          label: 'Notes / Deliverable',
          mobileLabel: 'Notes / Deliverable',
          minWidthClass: 'min-w-[235px]',
          toneClass: 'text-[#D4D4D8]',
          placeholder: 'Assets, CTA, timing, or production checklist',
          multilineRows: 2,
        },
      ];

    case 'hybrid':
      return [
        {
          key: 'spokenScript',
          label: 'Spoken Line',
          mobileLabel: 'Spoken Line',
          minWidthClass: 'min-w-[220px]',
          toneClass: 'text-[#F1F5F6]',
          placeholder: 'Verbatim spoken dialogue line',
          multilineRows: 2,
        },
        {
          key: 'visualCue',
          label: 'Shot / Framing / B-Roll / Lighting',
          mobileLabel: 'Shot / B-Roll / Lighting',
          minWidthClass: 'min-w-[210px]',
          toneClass: 'text-[#C6D4DB]',
          placeholder: 'A-cam framing, cutaway B-roll, lighting, or on-screen text',
          multilineRows: 2,
        },
        {
          key: 'onScreenText',
          label: 'On-Screen Text',
          mobileLabel: 'On-Screen Text',
          minWidthClass: 'min-w-[130px]',
          toneClass: 'font-mono font-medium text-[#38bdf8]',
          placeholder: 'ON-SCREEN TEXT',
          multilineRows: 2,
        },
      ];

    case 'talking_head':
    default:
      return [
        {
          key: 'visualCue',
          label: 'Visual Cue / B-Roll',
          mobileLabel: 'Visual Cue / B-Roll',
          minWidthClass: 'min-w-[165px]',
          toneClass: 'text-[#C6D4DB]',
          placeholder: 'Camera framing or B-roll cutaway',
          multilineRows: 2,
        },
        {
          key: 'onScreenText',
          label: 'On-Screen Text',
          mobileLabel: 'On-Screen Text',
          minWidthClass: 'min-w-[120px]',
          toneClass: 'font-mono font-medium text-[#38bdf8]',
          placeholder: 'ON-SCREEN TEXT',
          multilineRows: 2,
        },
        {
          key: 'spokenScript',
          label: 'Spoken Script',
          mobileLabel: 'Spoken Script',
          minWidthClass: 'min-w-[205px]',
          toneClass: 'text-[#F1F5F6]',
          placeholder: 'Speakable on-camera line',
          multilineRows: 2,
        },
      ];
  }
}

export function readBeatDynamicFieldValue(
  beat: TimelineBeat,
  key: DynamicBeatFieldKey,
  format: ProductionFormat
): string {
  switch (key) {
    case 'cameraAndFraming':
      return beat.cameraAndFraming || beat.visualCue || '';
    case 'actionAndLighting':
      return beat.actionAndLighting || '';
    case 'audioOrCutCue':
      return beat.audioOrCutCue || '';
    case 'voiceover':
      return beat.voiceover || beat.spokenScript || '';
    case 'notesOrDeliverable':
      return beat.notesOrDeliverable || beat.spokenScript || beat.audioOrCutCue || '';
    case 'visualCue':
      if (format === 'cinematic_visual' && !beat.visualCue && beat.cameraAndFraming) {
        return beat.cameraAndFraming;
      }
      return beat.visualCue || '';
    case 'onScreenText':
      return beat.onScreenText || '';
    case 'spokenScript':
      return beat.spokenScript || '';
    default:
      return '';
  }
}

export function buildBeatUpdatePatchForField(
  beat: TimelineBeat,
  key: DynamicBeatFieldKey,
  nextValue: string
): Partial<TimelineBeat> {
  const patch: Partial<TimelineBeat> = { [key]: nextValue };
  // Keep primary searchable/exportable compatibility fields in sync cleanly
  if (key === 'cameraAndFraming') {
    const action = beat.actionAndLighting ? ` — ${beat.actionAndLighting}` : '';
    patch.visualCue = `${nextValue}${action}`.trim();
  } else if (key === 'actionAndLighting') {
    const cam = beat.cameraAndFraming ? `${beat.cameraAndFraming} — ` : '';
    patch.visualCue = `${cam}${nextValue}`.trim();
  } else if (key === 'voiceover') {
    patch.spokenScript = nextValue;
  }
  return patch;
}

export function isSilentOrVisualBlueprintContext(contextText: string): boolean {
  const text = (contextText || '').toLowerCase();
  if (!text) return false;

  const explicitNoDialogue =
    /(?<![\p{L}\p{N}])(no\s+dialogue|zero\s+dialogue|silent|without\s+speaking|no\s+talking|visual[- ]only|wordless|no\s+voiceover|no\s+narration|purely\s+visual|no\s+spoken|kein\s+dialog|ohne\s+sprache|rein\s+visuell|stumm|fără\s+dialog|fara\s+dialog|fără\s+voce|doar\s+vizual|sin\s+diálogo|sin\s+dialogo|sin\s+voz|solo\s+visual|sans\s+dialogue|sans\s+voix|purement\s+visuel|muet|senza\s+dialogo|senza\s+voce|solo\s+visivo|sem\s+diálogo|sem\s+dialogo|sem\s+voz|apenas\s+visual|без\s+диалога|без\s+слов|без\s+озвучки|чисто\s+визуальн\p{L}*|немой)(?![\p{L}\p{N}])/iu.test(
      text
    );

  // Check if visual blueprint has scenes & audio pace indicates ambient/music/no dialogue
  const hasBlueprint = /visual blueprint:|scene-by-scene breakdown:/i.test(text);
  const audioPaceLine = text.match(/audio pace:\s*([^\n]+)/i)?.[1] || '';
  const hasSilentAudioPace =
    /(?<![\p{L}\p{N}])(no\s+dialogue|silent|music\s+only|ambient|sound\s+design|sfx\s+only|instrumental|wordless|asmr|no\s+voice|nur\s+musik|doar\s+muzică|solo\s+música|musique\s+seule|solo\s+musica|apenas\s+música|только\s+музыка|без\s+голоса)(?![\p{L}\p{N}])/iu.test(
      audioPaceLine
    );
  const hasVoiceoverBlock = /beat-timed voiceover:/i.test(text);

  if (explicitNoDialogue || hasSilentAudioPace) {
    return true;
  }
  if (hasBlueprint && !hasVoiceoverBlock) {
    // Blueprints without spoken voiceover or talking-head narration are visual shot sequences by default
    const hasSpokenIndicator =
      /(?<![\p{L}\p{N}])(talking\s+head|monologue|speaks\s+to\s+camera|direct\s+to\s+camera\s+speech|direkt\s+in\s+die\s+kamera|vorbit\s+la\s+cameră|hablando\s+a\s+cámara|face\s+caméra|parlando\s+in\s+camera|falando\s+para\s+a\s+câmera|говорящ\p{L}*\s+голов\p{L}*|монолог)(?![\p{L}\p{N}])/iu.test(
        text
      );
    return !hasSpokenIndicator;
  }
  return false;
}

export function detectProductionFormat(params: {
  manualOverride?: ProductionFormat | 'auto' | null;
  toolMode?: string | null;
  userPrompt?: string;
  assistantDraft?: string;
  connectedContext?: string;
}): ProductionFormat {
  if (params.manualOverride && params.manualOverride !== 'auto') {
    return params.manualOverride;
  }

  const prompt = (params.userPrompt || '').toLowerCase();
  const draft = (params.assistantDraft || '').toLowerCase();
  const context = (params.connectedContext || '').toLowerCase();
  const combined = `${prompt}\n${draft}`;

  if (
    params.toolMode === 'carousel' ||
    /(?<![\p{L}\p{N}])(carousel|karussell|carusel|carrusel|carrousel|carosello|carrossel|карусел\p{L}*|slide\s*1:|слайд\s*1:|7-slide|ig\s+slides)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'custom_plan';
  }
  if (
    /(?<![\p{L}\p{N}])(text[- ]over[- ]b[- ]?roll|silent\s+b-roll\s+with\s+text|text\s+hook\s+over\s+clip|on-screen\s+text\s+only|text\s+über\s+b-?roll|text\s+peste\s+b-?roll|texto\s+sobre\s+b-?roll|texte\s+sur\s+b-?roll|testo\s+su\s+b-?roll|текст\s+поверх\s+b-?roll|только\s+текст\s+на\s+экране)(?![\p{L}\p{N}])/iu.test(
      combined
    )
  ) {
    return 'text_over_broll';
  }
  // Explicit talking-head / monologue / spoken script request ALWAYS takes precedence over incidental "cinematic" wording
  const explicitTalkingHead =
    /(?<![\p{L}\p{N}])(talking[- ]?head|monologue|monolog|monólogo|monologo|монолог|to[- ]camera|speak\s+to\s+camera|direct\s+to\s+camera|direkt\s+in\s+die\s+kamera|vorbit\s+la\s+cameră|hablando\s+a\s+cámara|a\s+cámara|face\s+caméra|parlando\s+in\s+camera|falando\s+para\s+a\s+câmera|говорящ\p{L}*\s+голов\p{L}*|в\s+камеру|rant|storytime|spoken\s+script|spoken\s+word|sit[- ]down)(?![\p{L}\p{N}])/iu.test(
      prompt
    );
  const explicitHybrid =
    /(?<![\p{L}\p{N}])(hybrid|híbrido|hybride|ibrido|гибрид\p{L}*|talking[- ]?head\s*\+\s*b[- ]?roll|a[- ]?cam\s*\+\s*b[- ]?roll|говорящая\s+голова\s*\+\s*b-?roll)(?![\p{L}\p{N}])/iu.test(
      prompt
    );
  if (explicitHybrid) {
    return 'hybrid';
  }
  if (explicitTalkingHead) {
    return 'talking_head';
  }
  if (
    /(?<![\p{L}\p{N}])(voiceover|voice-over|vo\s*\+|narrated\s+b-roll|off-camera\s+narration|off-stimme|sprachaufnahme|voce\s+pe\s+fundal|voz\s+en\s+off|voix\s+off|voce\s+fuori\s+campo|locução|locucao|закадров\p{L}*\s+голос\p{L}*|озвучк\p{L}*)(?![\p{L}\p{N}])/iu.test(
      prompt
    )
  ) {
    return 'voiceover_broll';
  }
  // Only select silent cinematic shot list when explicitly silent / visual-only / shot-list-only (NOT incidental "cinematic")
  if (
    /(?<![\p{L}\p{N}])(shot\s+list|shotlist|visual\s+sequence|visual[- ]only|wordless|no\s+dialogue|zero\s+dialogue|silent\s+film|silent\s+reel|matching\s+these\s+visual\s+cuts|match\s+these\s+cuts|b-roll\s+montage|pure\s+visual|cinematic\s+shot\s+list|drehliste|einstellungsliste|kein\s+dialog|rein\s+visuell|listă\s+de\s+cadre|lista\s+de\s+cadre|fără\s+dialog|lista\s+de\s+planos|lista\s+de\s+tomas|sin\s+diálogo|liste\s+de\s+plans|sans\s+dialogue|lista\s+inquadrature|senza\s+dialogo|lista\s+de\s+takes|sem\s+diálogo|список\s+кадров|раскадровк\p{L}*|без\s+диалога|без\s+слов|визуальн\p{L}*\s+монтаж)(?![\p{L}\p{N}])/iu.test(
      prompt
    )
  ) {
    return 'cinematic_visual';
  }

  // Critical rule: If wired blueprint is silent / visual-only / no dialogue,
  // default to cinematic_visual ONLY if there is no spoken dialogue in the draft or request
  if (isSilentOrVisualBlueprintContext(context)) {
    if (
      /(?<![\p{L}\p{N}])(talking\s+head|speak\s+to\s+camera|spoken\s+lines|add\s+voiceover|voiceover|voix\s+off|voz\s+en\s+off|озвучк\p{L}*|говорящ\p{L}*\s+голов\p{L}*)(?![\p{L}\p{N}])/iu.test(
        prompt
      )
    ) {
      return /(?<![\p{L}\p{N}])(voiceover|voix\s+off|voz\s+en\s+off|озвучк\p{L}*)(?![\p{L}\p{N}])/iu.test(prompt)
        ? 'voiceover_broll'
        : 'talking_head';
    }
    if (!/(?<![\p{L}\p{N}])(spoken|dialogue|say:|hook:|"[^"]{20,}")(?![\p{L}\p{N}])/iu.test(draft)) {
      return 'cinematic_visual';
    }
  }

  if (
    /(?<![\p{L}\p{N}])(voiceover|vo:|voix\s+off|voz\s+en\s+off|озвучк\p{L}*)(?![\p{L}\p{N}])/iu.test(draft) &&
    !/(?<![\p{L}\p{N}])(talking\s+head|spoken\s+script|говорящ\p{L}*\s+голов\p{L}*)(?![\p{L}\p{N}])/iu.test(draft)
  ) {
    return 'voiceover_broll';
  }

  if (
    /(?<![\p{L}\p{N}])(vsl|landing\s+page|campaign\s+plan|story\s+sequence|content\s+calendar|multi-post|redaktionsplan|calendar\s+de\s+conținut|calendario\s+de\s+contenido|calendrier\s+éditorial|calendario\s+editoriale|calendário\s+de\s+conteúdo|контент-?план)(?![\p{L}\p{N}])/iu.test(
      combined
    ) ||
    params.toolMode === 'vsl-page' ||
    params.toolMode === 'landing-page' ||
    params.toolMode === 'presentation'
  ) {
    return 'custom_plan';
  }

  return 'talking_head';
}

export function inferBestProductionFormatForExistingScript(
  script: Pick<ScriptBlueprint, 'productionFormat' | 'timeline'>
): ProductionFormat {
  if (script.productionFormat) return script.productionFormat;
  const timeline = script.timeline || [];
  if (timeline.length === 0) return 'talking_head';

  const hasCinematicFields = timeline.some(
    (b) => Boolean((b.cameraAndFraming || '').trim() || (b.actionAndLighting || '').trim())
  );
  const spokenCount = timeline.filter((b) => (b.spokenScript || '').trim().length > 0).length;
  if (hasCinematicFields && spokenCount === 0) return 'cinematic_visual';
  if (timeline.some((b) => (b.voiceover || '').trim().length > 0)) return 'voiceover_broll';
  return 'talking_head';
}

const VALID_PLATFORMS: SocialPlatform[] = [
  'instagram',
  'tiktok',
  'youtube',
  'linkedin',
  'facebook',
  'x',
];

export function normalizeReadyProjectPayload(
  raw: unknown,
  fallbackFormat: ProductionFormat = 'talking_head'
): ReadyProjectPayload {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawFormat = String(obj.productionFormat || fallbackFormat) as ProductionFormat;
  const productionFormat: ProductionFormat = ALL_PRODUCTION_FORMATS.includes(rawFormat)
    ? rawFormat
    : fallbackFormat;

  const platformsRaw = Array.isArray(obj.platforms) ? obj.platforms : [];
  const platforms = platformsRaw
    .map((p) => String(p || '').toLowerCase().trim() as SocialPlatform)
    .filter((p) => VALID_PLATFORMS.includes(p));
  const safePlatforms: SocialPlatform[] =
    platforms.length > 0 ? Array.from(new Set(platforms)) : ['instagram', 'tiktok', 'youtube'];

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: ReadyProjectItem[] = rawItems
    .map((entry, idx) => {
      if (!entry || typeof entry !== 'object') return null;
      const e = entry as Record<string, unknown>;
      const clean = (val: unknown, maxLen = 420) =>
        typeof val === 'string' ? stripChatMarkdown(val).slice(0, maxLen) : '';
      const item: ReadyProjectItem = {
        id: clean(e.id, 64) || `ready-item-${idx + 1}`,
        timecode: clean(e.timecode, 32) || `0:${String(idx * 4).padStart(2, '0')}–0:${String((idx + 1) * 4).padStart(2, '0')}`,
        label: clean(e.label, 80) || (productionFormat === 'cinematic_visual' ? `Shot ${idx + 1}` : `Beat ${idx + 1}`),
        ...(clean(e.cameraFraming, 240) ? { cameraFraming: clean(e.cameraFraming, 240) } : {}),
        ...(clean(e.actionLighting, 320) ? { actionLighting: clean(e.actionLighting, 320) } : {}),
        ...(clean(e.visual, 360) ? { visual: clean(e.visual, 360) } : {}),
        ...(clean(e.spokenOrVoiceover, 500)
          ? { spokenOrVoiceover: clean(e.spokenOrVoiceover, 500) }
          : {}),
        ...(clean(e.onScreenText, 120) ? { onScreenText: clean(e.onScreenText, 120) } : {}),
        ...(clean(e.audioCue, 220) ? { audioCue: clean(e.audioCue, 220) } : {}),
        ...(clean(e.notes, 320) ? { notes: clean(e.notes, 320) } : {}),
      };
      const hasBody = Boolean(
        item.cameraFraming ||
          item.actionLighting ||
          item.visual ||
          item.spokenOrVoiceover ||
          item.onScreenText ||
          item.audioCue ||
          item.notes
      );
      return hasBody ? item : null;
    })
    .filter((x): x is ReadyProjectItem => x !== null)
    .slice(0, 24);

  const hasValidDeliverable = Boolean(obj.hasValidDeliverable) && items.length >= 2;
  const title = stripChatMarkdown(String(obj.title || '')).slice(0, 110) || 'Untitled Production';
  const summaryLine =
    stripChatMarkdown(String(obj.summaryLine || '')).slice(0, 220) ||
    `${PRODUCTION_FORMAT_META[productionFormat].label} · ${items.length} ${PRODUCTION_FORMAT_META[productionFormat].itemNoun}`;
  const audioDirection = stripChatMarkdown(String(obj.audioDirection || '')).slice(0, 220);
  const totalDurationSec =
    typeof obj.totalDurationSec === 'number' && Number.isFinite(obj.totalDurationSec) && obj.totalDurationSec > 0
      ? Math.round(obj.totalDurationSec)
      : undefined;

  return {
    hasValidDeliverable,
    ...(typeof obj.rejectionReason === 'string' && obj.rejectionReason.trim()
      ? { rejectionReason: stripChatMarkdown(obj.rejectionReason).slice(0, 220) }
      : {}),
    title,
    productionFormat,
    platforms: safePlatforms,
    summaryLine,
    audioDirection,
    ...(totalDurationSec ? { totalDurationSec } : {}),
    ...(typeof obj.cameraGearUsed === 'string' && obj.cameraGearUsed.trim()
      ? { cameraGearUsed: stripChatMarkdown(obj.cameraGearUsed).slice(0, 140) }
      : {}),
    items,
    ...(typeof obj.captionOrNotes === 'string' && obj.captionOrNotes.trim()
      ? { captionOrNotes: stripChatMarkdown(obj.captionOrNotes).slice(0, 1800) }
      : {}),
  };
}

export function buildReadyProjectDisplayText(payload: ReadyProjectPayload): string {
  const lines: string[] = [];
  if (payload.summaryLine) lines.push(payload.summaryLine);
  if (payload.audioDirection) lines.push(`Audio: ${payload.audioDirection}`);
  for (const item of payload.items) {
    const parts = [
      item.cameraFraming,
      item.actionLighting,
      item.visual,
      item.spokenOrVoiceover,
      item.onScreenText ? `Text: ${item.onScreenText}` : '',
      item.audioCue ? `Audio: ${item.audioCue}` : '',
      item.notes,
    ].filter(Boolean);
    lines.push(`[${item.timecode}] ${item.label}: ${parts.join(' · ')}`);
  }
  if (payload.captionOrNotes) {
    lines.push('');
    lines.push(payload.captionOrNotes);
  }
  return lines.join('\n').trim();
}

export function formatReadyPostPillSummary(params: {
  productionFormat?: ProductionFormat;
  itemCount: number;
  totalDurationSec?: number;
}): string {
  const fmt = params.productionFormat || 'talking_head';
  const meta = PRODUCTION_FORMAT_META[fmt] || PRODUCTION_FORMAT_META.talking_head;
  const durPart =
    typeof params.totalDurationSec === 'number' && params.totalDurationSec > 0
      ? ` · ${params.totalDurationSec}s`
      : '';
  return `${meta.label} · ${params.itemCount} ${meta.itemNoun}${durPart}`;
}

export function readyProjectToScriptBlueprint(params: {
  payload: ReadyProjectPayload;
  brandName?: string;
  dayNumber?: number;
  seriesTotal?: number;
  sourceChatNodeId?: string;
}): ScriptBlueprint {
  const { payload, brandName = 'YouTuMax', dayNumber = 1, seriesTotal = 30, sourceChatNodeId } = params;
  const stamp = Date.now();
  const nowIso = new Date().toISOString();
  const fmt = payload.productionFormat;

  const timeline: TimelineBeat[] = payload.items.map((item, idx) => {
    const camFraming = item.cameraFraming || '';
    const actLighting = item.actionLighting || '';
    const combinedVisual =
      item.visual ||
      [camFraming, actLighting].filter(Boolean).join(' — ') ||
      'Match framing & movement.';
    const audioCue = item.audioCue || '';

    if (fmt === 'cinematic_visual') {
      return {
        id: `beat-ready-${stamp}-${idx + 1}`,
        timeSegment: item.timecode,
        section: item.label,
        cameraAndFraming: camFraming || item.visual || '',
        actionAndLighting: actLighting || item.notes || '',
        audioOrCutCue: audioCue,
        visualCue: combinedVisual,
        onScreenText: item.onScreenText || '',
        spokenScript: item.spokenOrVoiceover || '',
      };
    }

    if (fmt === 'voiceover_broll') {
      return {
        id: `beat-ready-${stamp}-${idx + 1}`,
        timeSegment: item.timecode,
        section: item.label,
        visualCue: combinedVisual,
        voiceover: item.spokenOrVoiceover || '',
        audioOrCutCue: audioCue,
        onScreenText: item.onScreenText || '',
        spokenScript: item.spokenOrVoiceover || '',
      };
    }

    if (fmt === 'text_over_broll') {
      return {
        id: `beat-ready-${stamp}-${idx + 1}`,
        timeSegment: item.timecode,
        section: item.label,
        visualCue: combinedVisual,
        onScreenText: item.onScreenText || '',
        audioOrCutCue: audioCue,
        spokenScript: item.spokenOrVoiceover || '',
      };
    }

    if (fmt === 'custom_plan') {
      return {
        id: `beat-ready-${stamp}-${idx + 1}`,
        timeSegment: item.timecode,
        section: item.label,
        visualCue: combinedVisual,
        notesOrDeliverable: item.notes || item.audioCue || item.spokenOrVoiceover || '',
        onScreenText: item.onScreenText || '',
        spokenScript: item.spokenOrVoiceover || '',
      };
    }

    return {
      id: `beat-ready-${stamp}-${idx + 1}`,
      timeSegment: item.timecode,
      section: item.label,
      visualCue: combinedVisual,
      onScreenText: item.onScreenText || '',
      spokenScript: item.spokenOrVoiceover || '',
      ...(audioCue ? { audioOrCutCue: audioCue } : {}),
    };
  });

  const estTotalSec =
    payload.totalDurationSec ||
    Math.max(12, payload.items.length * 4);

  return {
    id: `script-ready-${stamp}`,
    dayNumber,
    seriesTotal,
    title: payload.title,
    subtitle: payload.summaryLine,
    category: brandName,
    targetLength: `~${estTotalSec} seconds`,
    goal: payload.summaryLine,
    productionFormat: fmt,
    ...(payload.audioDirection ? { audioDirection: payload.audioDirection } : {}),
    ...(sourceChatNodeId ? { sourceChatNodeId } : {}),
    studioSetup: {
      framingAndLighting:
        payload.cameraGearUsed
          ? `${payload.cameraGearUsed} — ${payload.items[0]?.actionLighting || payload.items[0]?.cameraFraming || 'Consistent directional key light & framing'}`
          : payload.items[0]?.actionLighting || payload.items[0]?.cameraFraming || 'Clean vertical 9:16 framing.',
      bRollNeeded:
        payload.audioDirection ||
        payload.items.map((i) => i.visual || i.cameraFraming).filter(Boolean).slice(0, 3).join(' · ') ||
        'Cutaways matched to timeline.',
    },
    timeline,
    caption: payload.captionOrNotes || '',
    source: 'generated',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
