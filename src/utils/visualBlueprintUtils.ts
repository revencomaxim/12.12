import type { VisualBlueprintBoardData } from '../types/aiBoard.ts';
import type {
  RemixedVoiceoverLine,
  VideoAnalysisResult,
  VideoShotBreakdown,
  VisualBlueprintCritique,
  VisualBlueprintScene,
  VisualBlueprintSetupGroup,
  VisualBlueprintSummary,
} from '../types/script.ts';

export const VISUAL_BLUEPRINT_PROMPT_VERSION = 'visual_blueprint_v2' as const;

export const VISUAL_BLUEPRINT_SETUP_GROUPS: readonly VisualBlueprintSetupGroup[] = [
  'Tripod / Locked',
  'Handheld / Gimbal',
  'Slider / Smooth Move',
  'Detail / Macro B-Roll',
  'POV / Top-Down',
] as const;

export const SETUP_GROUP_META: Record<
  VisualBlueprintSetupGroup,
  { color: string; bg: string; border: string; shortLabel: string }
> = {
  'Tripod / Locked': {
    color: '#2BB3C0',
    bg: 'rgba(43, 179, 192, 0.22)',
    border: 'rgba(43, 179, 192, 0.55)',
    shortLabel: 'Tripod',
  },
  'Handheld / Gimbal': {
    color: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.22)',
    border: 'rgba(56, 189, 248, 0.55)',
    shortLabel: 'Handheld',
  },
  'Slider / Smooth Move': {
    color: '#34D399',
    bg: 'rgba(52, 211, 153, 0.20)',
    border: 'rgba(52, 211, 153, 0.55)',
    shortLabel: 'Slider',
  },
  'Detail / Macro B-Roll': {
    color: '#A855F7',
    bg: 'rgba(168, 85, 247, 0.22)',
    border: 'rgba(168, 85, 247, 0.55)',
    shortLabel: 'Macro / B-Roll',
  },
  'POV / Top-Down': {
    color: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.22)',
    border: 'rgba(56, 189, 248, 0.55)',
    shortLabel: 'POV / Top',
  },
};

/**
 * Selects optimal video sampling FPS for Visual Blueprint analysis.
 * - Clips <= 30s on `vertex_power` (or High Detail ON): 3 fps
 * - Clips 31–60s on `vertex_power` (or High Detail ON): 2 fps
 * - Longer clips or Lean mode with High Detail OFF: 1 fps
 */
export function selectVideoSamplingFps(params: {
  durationSec?: number | null;
  routingProfile?: 'vertex_power' | 'lean';
  highDetail?: boolean;
}): 1 | 2 | 3 {
  const dur = Number(params.durationSec || 0);
  const boost = params.routingProfile === 'vertex_power' || params.highDetail === true;
  if (!boost) return 1;
  if (dur <= 0 || dur <= 30) return 3;
  if (dur <= 60) return 2;
  return 1;
}

export interface VisualBlueprintCacheKeyParams {
  videoHash: string;
  fileSizeBytes: number;
  actualDurationSec: number;
  routingProfile: 'vertex_power' | 'lean';
  highDetail?: boolean;
  targetSeconds?: number;
  brandNotes?: string;
  creatorKey?: string;
  uiLanguage?: string;
}

/**
 * Builds a collision-proof normalized cache input payload for Visual Blueprint analysis.
 * Strictly binds to content SHA-256 bytes, exact byte length, rounded actualDurationSec (1 decimal),
 * schema version (`visual_blueprint_v2`), and active routingProfile — NEVER filename.
 */
export function buildVisualBlueprintCacheKeyInput(
  params: VisualBlueprintCacheKeyParams
): Record<string, unknown> {
  const roundedDuration =
    typeof params.actualDurationSec === 'number' &&
    Number.isFinite(params.actualDurationSec) &&
    params.actualDurationSec > 0
      ? Number(params.actualDurationSec.toFixed(1))
      : 0;
  return {
    schemaVersion: VISUAL_BLUEPRINT_PROMPT_VERSION,
    videoHash: String(params.videoHash || '').trim().toLowerCase(),
    fileSizeBytes: Math.max(0, Math.round(Number(params.fileSizeBytes || 0))),
    actualDurationSec: roundedDuration,
    routingProfile: params.routingProfile === 'vertex_power' ? 'vertex_power' : 'lean',
    highDetail: Boolean(params.highDetail),
    targetSeconds: Number(params.targetSeconds || 45),
    brandNotes: String(params.brandNotes || '').trim(),
    creatorKey: String(params.creatorKey || 'default').trim(),
    ...(params.uiLanguage && params.uiLanguage !== 'en'
      ? { uiLanguage: String(params.uiLanguage).trim().toLowerCase() }
      : {}),
  };
}

/**
 * Normalizes on-screen text to exact quoted text ONLY, or `null` when absent/placeholder.
 */
export function cleanOnScreenText(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw)
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();
  if (!trimmed) return null;
  if (
    /^(none|n\/a|na|null|nil|no\s+text|no\s+on-?screen\s+text|none\s+visible|no\s+caption|no\s+overlay|-+|—+)$/i.test(
      trimmed
    )
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Derives a crisp 2–4 word scene title when upgrading legacy v1 blueprints that lack `sceneTitle`.
 */
export function deriveShortSceneTitle(
  scene: Partial<VisualBlueprintScene>,
  fallbackIndex = 1
): string {
  const explicit = String(scene?.sceneTitle || '').trim();
  if (explicit) {
    const words = explicit.split(/\s+/).filter(Boolean);
    return words.slice(0, 5).join(' ');
  }
  const source = String(scene?.whatHappens || scene?.actionAndSubject || '').trim();
  if (source) {
    const cleaned = source
      .replace(/[^\w\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 0);
    if (cleaned.length >= 2) {
      return cleaned
        .slice(0, 4)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
  }
  const shot = String(scene?.shotSize || '').trim();
  if (shot) return `${shot} Shot ${fallbackIndex}`;
  return `Scene ${fallbackIndex}`;
}

export interface BlueprintTimestampValidationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Validates that a candidate Gemini Visual Blueprint respects the hard duration lock:
 * - `summary.totalDurationSec` matches `actualDurationSec` within ±0.5s
 * - every scene satisfies `0 <= startSec < endSec <= actualDurationSec + 0.3`
 */
export function validateVisualBlueprintTimestamps(
  candidate: Record<string, any> | null | undefined,
  actualDurationSec?: number | null
): BlueprintTimestampValidationResult {
  const scenes = Array.isArray(candidate?.scenes) ? candidate.scenes : [];
  if (scenes.length === 0) {
    return { ok: false, reason: 'Blueprint returned 0 scenes.' };
  }
  const targetDur =
    typeof actualDurationSec === 'number' &&
    Number.isFinite(actualDurationSec) &&
    actualDurationSec > 0
      ? Number(actualDurationSec.toFixed(2))
      : 0;

  if (targetDur > 0) {
    const summaryObj =
      candidate?.blueprintSummary && typeof candidate.blueprintSummary === 'object'
        ? candidate.blueprintSummary
        : candidate?.summary && typeof candidate.summary === 'object'
          ? candidate.summary
          : null;
    const reportedDur = Number(summaryObj?.totalDurationSec);
    if (Number.isFinite(reportedDur) && Math.abs(reportedDur - targetDur) > 0.5) {
      return {
        ok: false,
        reason: `blueprintSummary.totalDurationSec (${reportedDur}s) differs from actualDurationSec (${targetDur}s) by more than 0.5s.`,
      };
    }
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const start = Number(sc?.startSec);
      const end = Number(sc?.endSec);
      if (!Number.isFinite(start) || !Number.isFinite(end)) {
        return { ok: false, reason: `Scene ${i + 1} has non-numeric startSec/endSec.` };
      }
      if (start < 0 || start >= end) {
        return {
          ok: false,
          reason: `Scene ${i + 1} has invalid range (${start}s–${end}s).`,
        };
      }
      if (end > targetDur + 0.3) {
        return {
          ok: false,
          reason: `Scene ${i + 1} endSec (${end}s) exceeds actual video duration (${targetDur}s).`,
        };
      }
    }
  } else {
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const start = Number(sc?.startSec);
      const end = Number(sc?.endSec);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end) {
        return { ok: false, reason: `Scene ${i + 1} has invalid timestamps.` };
      }
    }
  }

  return { ok: true };
}

/**
 * Deterministically repairs/clamps scene timestamps so every scene obeys
 * `0 <= startSec < endSec <= actualDurationSec`. Drops hallucinated trailing
 * scenes starting at or beyond the actual duration.
 */
export function repairVisualBlueprintTimestamps(
  scenes: VisualBlueprintScene[],
  actualDurationSec?: number | null
): VisualBlueprintScene[] {
  if (!Array.isArray(scenes) || scenes.length === 0) return [];
  const cap =
    typeof actualDurationSec === 'number' &&
    Number.isFinite(actualDurationSec) &&
    actualDurationSec > 0.2
      ? Number(actualDurationSec.toFixed(2))
      : null;

  const sorted = [...scenes].sort((a, b) => a.startSec - b.startSec);
  const repaired: VisualBlueprintScene[] = [];

  for (const sc of sorted) {
    let start = Math.max(0, Number.isFinite(sc.startSec) ? sc.startSec : 0);
    let end = Number.isFinite(sc.endSec) ? sc.endSec : start + Math.max(0.3, sc.durationSec || 1);

    if (cap !== null) {
      if (start >= cap - 0.05) {
        // Drop scenes hallucinated completely beyond actual video end
        continue;
      }
      if (end > cap) {
        end = cap;
      }
      if (end <= start) {
        end = Math.min(cap, start + 0.2);
      }
      if (end <= start) {
        continue;
      }
    } else if (end <= start) {
      end = start + 0.3;
    }

    const startRounded = Number(start.toFixed(2));
    const endRounded = Number(end.toFixed(2));
    const durationSec = Number(Math.max(0.1, endRounded - startRounded).toFixed(2));
    const keyframeSec = clampKeyframeSec(
      sc.keyframeSec,
      startRounded,
      endRounded,
      cap ?? undefined
    );

    repaired.push({
      ...sc,
      startSec: startRounded,
      endSec: endRounded,
      durationSec,
      keyframeSec,
    });
  }

  // Fallback: if all scenes were somehow out of range, keep the first clamped to [0, cap]
  if (repaired.length === 0 && sorted.length > 0 && cap !== null) {
    const first = sorted[0];
    repaired.push({
      ...first,
      startSec: 0,
      endSec: cap,
      durationSec: Number(cap.toFixed(2)),
      keyframeSec: clampKeyframeSec(undefined, 0, cap, cap),
    });
  }

  return repaired.map((sc, idx) => ({ ...sc, sceneNumber: idx + 1 }));
}

export function normalizeSetupGroup(
  raw: unknown,
  movementHint = '',
  shotSizeHint = ''
): VisualBlueprintSetupGroup {
  const combined = `${String(raw || '')} ${movementHint} ${shotSizeHint}`.toLowerCase();
  if (/pov|top.?down|overhead|first.?person|flatlay/i.test(combined)) {
    return 'POV / Top-Down';
  }
  if (/macro|detail|insert|b.?roll|cutaway|close.?up/i.test(combined)) {
    if (/detail|macro|insert|b.?roll|product/i.test(String(raw || '') + ' ' + shotSizeHint)) {
      return 'Detail / Macro B-Roll';
    }
  }
  if (/slider|dolly|push.?in|pull.?out|smooth move|track/i.test(combined)) {
    return 'Slider / Smooth Move';
  }
  if (/handheld|gimbal|orbit|whip|tracking|walk|follow/i.test(combined)) {
    return 'Handheld / Gimbal';
  }
  if (/tripod|locked|static|talking/i.test(combined)) {
    return 'Tripod / Locked';
  }
  const exact = VISUAL_BLUEPRINT_SETUP_GROUPS.find(
    (g) => g.toLowerCase() === String(raw || '').trim().toLowerCase()
  );
  return exact ?? 'Tripod / Locked';
}

export function formatTimestampMMSS(rawSec: number): string {
  const safe = Number.isFinite(rawSec) && rawSec >= 0 ? rawSec : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  const minStr = String(mins).padStart(2, '0');
  const secStr = secs.toFixed(1).padStart(4, '0');
  return `${minStr}:${secStr}`;
}

export function formatSceneRangeBadge(
  startSec: number,
  endSec: number,
  durationSec?: number
): string {
  const dur =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : Math.max(0.2, endSec - startSec);
  return `${formatTimestampMMSS(startSec)} – ${formatTimestampMMSS(endSec)} · ${dur.toFixed(1)}s`;
}

export function clampKeyframeSec(
  keyframeSec: number | undefined,
  startSec: number,
  endSec: number,
  totalDurationSec?: number
): number {
  const midpoint = startSec + Math.max(0.1, endSec - startSec) * 0.45;
  let candidate =
    typeof keyframeSec === 'number' && Number.isFinite(keyframeSec) && keyframeSec >= 0
      ? keyframeSec
      : midpoint;
  if (candidate < startSec || candidate > endSec) {
    candidate = midpoint;
  }
  const safeMax =
    typeof totalDurationSec === 'number' && Number.isFinite(totalDurationSec) && totalDurationSec > 0.2
      ? Math.max(0.05, totalDurationSec - 0.05)
      : Math.max(0.05, candidate);
  return Number(Math.max(0.05, Math.min(safeMax, candidate)).toFixed(2));
}

function parseTimestampPair(label: string, fallbackStart: number): { start: number; end: number } {
  const matches = Array.from(String(label || '').matchAll(/(\d{1,2}):(\d{2}(?:\.\d+)?)|(\d+(?:\.\d+)?)s/gi));
  const parseMatch = (m: RegExpMatchArray): number => {
    if (m[1] !== undefined && m[2] !== undefined) {
      return Number(m[1]) * 60 + Number(m[2]);
    }
    return Number(m[3] || 0);
  };
  if (matches.length >= 2) {
    const start = Math.max(0, parseMatch(matches[0]));
    const end = Math.max(start + 0.4, parseMatch(matches[1]));
    return { start, end };
  }
  if (matches.length === 1) {
    const start = Math.max(0, parseMatch(matches[0]));
    return { start, end: start + 2.0 };
  }
  return { start: fallbackStart, end: fallbackStart + 2.0 };
}

function parseEstimatedDurationSeconds(raw: unknown): number {
  const s = String(raw || '').trim();
  const mmss = s.match(/(\d+):(\d{1,2})/);
  if (mmss) return Math.max(1, Number(mmss[1]) * 60 + Number(mmss[2]));
  const num = s.match(/(\d+(?:\.\d+)?)/);
  if (num) return Math.max(1, Number(num[1]));
  return 0;
}

export function buildBlueprintSummaryFromScenes(
  scenes: VisualBlueprintScene[],
  partial?: Partial<VisualBlueprintSummary> | null,
  pacingAndEditing?: VideoAnalysisResult['pacingAndEditing'] | null,
  actualDurationSecOverride?: number | null
): VisualBlueprintSummary {
  const lastEnd = scenes.length > 0 ? scenes[scenes.length - 1].endSec : 0;
  const lockedDuration =
    typeof actualDurationSecOverride === 'number' &&
    Number.isFinite(actualDurationSecOverride) &&
    actualDurationSecOverride > 0
      ? actualDurationSecOverride
      : null;

  const totalDurationSec = Number(
    (lockedDuration ??
      (partial?.totalDurationSec && partial.totalDurationSec > 0
        ? partial.totalDurationSec
        : lastEnd || 15)
    ).toFixed(1)
  );
  const totalCuts =
    lockedDuration !== null
      ? scenes.length
      : typeof partial?.totalCuts === 'number' && partial.totalCuts > 0
        ? Math.round(partial.totalCuts)
        : scenes.length;
  const avg =
    lockedDuration !== null && scenes.length > 0
      ? Number((totalDurationSec / scenes.length).toFixed(2))
      : typeof partial?.averageShotLengthSec === 'number' && partial.averageShotLengthSec > 0
        ? Number(partial.averageShotLengthSec.toFixed(2))
        : scenes.length > 0
          ? Number((totalDurationSec / scenes.length).toFixed(2))
          : 2.0;
  const computedHookCuts = scenes.filter((sc) => sc.startSec < 3.0).length;
  const hookCutsFirst3Sec =
    lockedDuration !== null && scenes.length > 0
      ? Math.max(1, computedHookCuts)
      : typeof partial?.hookCutsFirst3Sec === 'number' && partial.hookCutsFirst3Sec > 0
        ? Math.round(partial.hookCutsFirst3Sec)
        : Math.max(1, computedHookCuts);

  const visualStyle =
    String(partial?.visualStyle || '').trim() ||
    String(partial?.colorAndMoodOverview || '').trim() ||
    String(pacingAndEditing?.cameraAndLighting || '').trim() ||
    'Crisp subject separation with intentional contrast.';
  const audioPace =
    String(partial?.audioPace || '').trim() ||
    String(partial?.audioStrategy || '').trim() ||
    String(pacingAndEditing?.soundDesignAndMusic || '').trim() ||
    'Beat-driven cuts with vocal presence and clean transitions.';

  return {
    totalDurationSec,
    totalCuts,
    averageShotLengthSec: avg,
    hookCutsFirst3Sec,
    pacingStyle:
      String(partial?.pacingStyle || '').trim() ||
      (avg <= 1.4
        ? 'Hyper-Fast Pattern Interrupt'
        : avg <= 2.4
          ? 'Snappy Short-Form Rhythm'
          : 'Measured Cinematic Build'),
    visualStyle,
    audioPace,
    colorAndMoodOverview: visualStyle,
    audioStrategy: audioPace,
  };
}

export function normalizeVisualBlueprintResult(
  raw: Record<string, any>,
  actualDurationSecOverride?: number | null
): VideoAnalysisResult {
  const rawScenes = Array.isArray(raw?.scenes) ? raw.scenes : [];
  const rawShots = Array.isArray(raw?.shotByShot) ? (raw.shotByShot as VideoShotBreakdown[]) : [];

  const hardDurationLock =
    typeof actualDurationSecOverride === 'number' &&
    Number.isFinite(actualDurationSecOverride) &&
    actualDurationSecOverride > 0
      ? Number(actualDurationSecOverride.toFixed(2))
      : typeof raw?.actualDurationSec === 'number' &&
          Number.isFinite(raw.actualDurationSec) &&
          raw.actualDurationSec > 0
        ? Number(raw.actualDurationSec.toFixed(2))
        : null;

  let scenes: VisualBlueprintScene[] = [];
  if (rawScenes.length > 0) {
    let cursor = 0;
    scenes = rawScenes
      .map((s: any, idx: number): VisualBlueprintScene => {
        const start =
          typeof s?.startSec === 'number' && Number.isFinite(s.startSec) && s.startSec >= 0
            ? Number(s.startSec)
            : cursor;
        const rawEnd =
          typeof s?.endSec === 'number' && Number.isFinite(s.endSec) && s.endSec > start
            ? Number(s.endSec)
            : start + (typeof s?.durationSec === 'number' && s.durationSec > 0 ? Number(s.durationSec) : 2.0);
        const end = Math.max(start + 0.2, rawEnd);
        const durationSec = Number(
          (typeof s?.durationSec === 'number' && s.durationSec > 0 ? s.durationSec : end - start).toFixed(2)
        );
        cursor = end;
        const shotSize = String(s?.shotSize || 'Medium').trim() || 'Medium';
        const cameraMovement = String(s?.cameraMovement || 'Static Tripod').trim() || 'Static Tripod';

        // Cross-populate v2 <-> v1 concise & legacy fields seamlessly
        const whatHappens =
          String(s?.whatHappens || '').trim() ||
          String(s?.actionAndSubject || '').trim() ||
          'Visual beat action';
        const lightingAndColor =
          String(s?.lightingAndColor || '').trim() ||
          String(s?.lightingAndFraming || '').trim() ||
          'Balanced contrast against clean backdrop';
        const cutAndAudio =
          String(s?.cutAndAudio || '').trim() ||
          String(s?.cutAndAudioTrigger || '').trim() ||
          'Hard cut on beat';
        const soloTip =
          String(s?.soloTip || '').trim() ||
          String(s?.soloCreatorTip || '').trim() ||
          'Lock focus & use framing markers solo.';
        const cleanedText = cleanOnScreenText(s?.onScreenText);
        const sceneTitle = deriveShortSceneTitle(
          { sceneTitle: s?.sceneTitle, whatHappens, actionAndSubject: whatHappens, shotSize },
          idx + 1
        );

        return {
          sceneNumber: Number.isFinite(Number(s?.sceneNumber)) ? Math.max(1, Math.round(Number(s.sceneNumber))) : idx + 1,
          sceneTitle,
          startSec: Number(start.toFixed(2)),
          endSec: Number(end.toFixed(2)),
          durationSec,
          keyframeSec: clampKeyframeSec(
            typeof s?.keyframeSec === 'number' ? s.keyframeSec : undefined,
            start,
            end,
            hardDurationLock ?? undefined
          ),
          shotSize,
          cameraAngle: String(s?.cameraAngle || 'Eye-Level').trim() || 'Eye-Level',
          lensAndDepth: String(s?.lensAndDepth || 'Standard ~35mm / Balanced depth').trim(),
          cameraMovement,
          whatHappens,
          lightingAndColor,
          cutAndAudio,
          soloTip,
          lightingAndFraming: lightingAndColor,
          actionAndSubject: whatHappens,
          onScreenText: cleanedText,
          cutAndAudioTrigger: cutAndAudio,
          soloCreatorTip: soloTip,
          setupGroup: normalizeSetupGroup(s?.setupGroup, cameraMovement, shotSize),
          ...(typeof s?.thumbnailId === 'string' && s.thumbnailId ? { thumbnailId: s.thumbnailId } : {}),
          ...(typeof s?.customImageId === 'string' && s.customImageId ? { customImageId: s.customImageId } : {}),
          ...(typeof s?.thumbnailDataUrl === 'string' && s.thumbnailDataUrl.startsWith('data:image/')
            ? { thumbnailDataUrl: s.thumbnailDataUrl }
            : {}),
          ...(typeof s?.customImageDataUrl === 'string' && s.customImageDataUrl.startsWith('data:image/')
            ? { customImageDataUrl: s.customImageDataUrl }
            : {}),
          ...(typeof s?.yourRecreation === 'string' && s.yourRecreation.trim()
            ? { yourRecreation: s.yourRecreation.trim() }
            : {}),
        };
      })
      .sort((a, b) => a.startSec - b.startSec)
      .map((sc, i) => ({ ...sc, sceneNumber: i + 1 }));
  } else if (rawShots.length > 0) {
    let cursor = 0;
    scenes = rawShots.map((shot, idx): VisualBlueprintScene => {
      const { start, end } = parseTimestampPair(shot.timestamp, cursor);
      cursor = end;
      const durationSec = Number(Math.max(0.4, end - start).toFixed(2));
      const whatHappens = shot.visualDetail || shot.retentionPurpose || 'Visual beat';
      const lightingAndColor = shot.visualDetail || 'Balanced framing';
      const cutAndAudio = shot.retentionPurpose || 'Hard cut';
      const soloTip = 'Recreate cleanly on tripod or quick handheld take.';
      return {
        sceneNumber: idx + 1,
        sceneTitle: deriveShortSceneTitle({ whatHappens, shotSize: shot.shotType }, idx + 1),
        startSec: Number(start.toFixed(2)),
        endSec: Number(end.toFixed(2)),
        durationSec,
        keyframeSec: clampKeyframeSec(undefined, start, end, hardDurationLock ?? undefined),
        shotSize: shot.shotType || 'Medium',
        cameraAngle: 'Eye-Level',
        lensAndDepth: 'Standard ~35mm',
        cameraMovement: 'Static / Subtle Move',
        whatHappens,
        lightingAndColor,
        cutAndAudio,
        soloTip,
        lightingAndFraming: lightingAndColor,
        actionAndSubject: whatHappens,
        onScreenText: cleanOnScreenText(shot.audioAndText),
        cutAndAudioTrigger: cutAndAudio,
        soloCreatorTip: soloTip,
        setupGroup: normalizeSetupGroup('', shot.shotType, shot.visualDetail),
      };
    });
  }

  if (hardDurationLock !== null && scenes.length > 0) {
    scenes = repairVisualBlueprintTimestamps(scenes, hardDurationLock);
  }

  const normalizedShotByShot: VideoShotBreakdown[] =
    rawShots.length > 0
      ? rawShots
      : scenes.map((sc) => ({
          timestamp: `${formatTimestampMMSS(sc.startSec)}–${formatTimestampMMSS(sc.endSec)}`,
          shotType: `${sc.shotSize} · ${sc.cameraAngle}`,
          visualDetail: `${sc.whatHappens || sc.actionAndSubject} (${sc.lightingAndColor || sc.lightingAndFraming})`,
          audioAndText: `${sc.onScreenText ? `Text: "${sc.onScreenText}" · ` : ''}${sc.cutAndAudio || sc.cutAndAudioTrigger}`,
          retentionPurpose: sc.soloTip || sc.soloCreatorTip,
        }));

  const rawCritique = raw?.critique && typeof raw.critique === 'object' ? raw.critique : null;
  const rawRetention = Array.isArray(raw?.pacingAndEditing?.retentionTriggers)
    ? (raw.pacingAndEditing.retentionTriggers as string[])
    : [];
  const rawChecklist = Array.isArray(raw?.brandAdaptationChecklist)
    ? (raw.brandAdaptationChecklist as Array<{ elementFromVideo: string; howToApplyToRevencoFilm: string }>)
    : [];

  const critique: VisualBlueprintCritique = {
    whatsWorking:
      Array.isArray(rawCritique?.whatsWorking) && rawCritique.whatsWorking.length > 0
        ? rawCritique.whatsWorking.map((x: unknown) => String(x || '').trim()).filter(Boolean)
        : [
            String(raw?.overallScoreWhyItWorked || '').trim(),
            ...rawRetention.slice(0, 3),
          ].filter(Boolean),
    whatsNotWorking:
      Array.isArray(rawCritique?.whatsNotWorking) && rawCritique.whatsNotWorking.length > 0
        ? rawCritique.whatsNotWorking.map((x: unknown) => String(x || '').trim()).filter(Boolean)
        : [],
    top3FixActions:
      Array.isArray(rawCritique?.top3FixActions) && rawCritique.top3FixActions.length > 0
        ? rawCritique.top3FixActions.map((x: unknown) => String(x || '').trim()).filter(Boolean)
        : rawChecklist
            .slice(0, 3)
            .map((c) => c.howToApplyToRevencoFilm)
            .filter(Boolean),
  };

  const summarySourceObj =
    raw?.blueprintSummary && typeof raw.blueprintSummary === 'object'
      ? raw.blueprintSummary
      : raw?.summary && typeof raw.summary === 'object'
        ? raw.summary
        : null;

  const blueprintSummary = buildBlueprintSummaryFromScenes(
    scenes,
    summarySourceObj,
    raw?.pacingAndEditing,
    hardDurationLock
  );

  const summaryString =
    typeof raw?.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim()
      : `${blueprintSummary.totalCuts} cuts over ${blueprintSummary.totalDurationSec}s (${blueprintSummary.averageShotLengthSec}s avg) · ${blueprintSummary.pacingStyle}`;

  const videoDurationSec =
    hardDurationLock ??
    (typeof raw?.videoDurationSec === 'number' && raw.videoDurationSec > 0
      ? raw.videoDurationSec
      : blueprintSummary.totalDurationSec || parseEstimatedDurationSeconds(raw?.estimatedDuration));

  return {
    id: String(raw?.id || `vid-${Date.now()}`),
    fileName: String(raw?.fileName || 'Reference Video'),
    analyzedAt: String(raw?.analyzedAt || new Date().toISOString()),
    summary: summaryString,
    estimatedDuration:
      hardDurationLock !== null
        ? `${blueprintSummary.totalDurationSec}s`
        : String(raw?.estimatedDuration || '').trim() || `${Math.round(videoDurationSec || 15)}s`,
    overallScoreWhyItWorked:
      String(raw?.overallScoreWhyItWorked || '').trim() ||
      critique.whatsWorking[0] ||
      blueprintSummary.pacingStyle,
    hookDeconstruction: raw?.hookDeconstruction ?? {
      visualHook: scenes[0]?.whatHappens || scenes[0]?.actionAndSubject || 'Opening pattern interrupt frame',
      spokenHook: scenes[0]?.onScreenText || '',
      onScreenTextStyle: scenes[0]?.onScreenText || 'Clean bold subtitle hook',
      audioAndSfxHook: scenes[0]?.cutAndAudio || scenes[0]?.cutAndAudioTrigger || 'Beat drop opener',
    },
    pacingAndEditing: raw?.pacingAndEditing ?? {
      averageCutCadence: `${blueprintSummary.averageShotLengthSec}s avg cut`,
      bRollRatio: `${scenes.filter((s) => /detail|macro|pov/i.test(s.setupGroup)).length}/${Math.max(1, scenes.length)} cutaway shots`,
      cameraAndLighting: blueprintSummary.visualStyle || blueprintSummary.colorAndMoodOverview,
      soundDesignAndMusic: blueprintSummary.audioPace || blueprintSummary.audioStrategy,
      retentionTriggers: critique.whatsWorking.slice(0, 5),
    },
    shotByShot: normalizedShotByShot,
    brandAdaptationChecklist: rawChecklist,
    adaptedIdeas: Array.isArray(raw?.adaptedIdeas) ? raw.adaptedIdeas : [],
    blueprintSummary,
    critique,
    scenes,
    videoDurationSec,
    ...(typeof raw?.remixedConcept === 'string' ? { remixedConcept: raw.remixedConcept } : {}),
    ...(Array.isArray(raw?.remixedVoiceover)
      ? { remixedVoiceover: raw.remixedVoiceover as RemixedVoiceoverLine[] }
      : {}),
    ...(typeof raw?.videoHash === 'string' ? { videoHash: raw.videoHash } : {}),
    ...(typeof raw?.mediaResolution === 'string' ? { mediaResolution: raw.mediaResolution } : {}),
    ...(typeof raw?.cached === 'boolean' ? { cached: raw.cached } : {}),
    ...(typeof raw?.aiCalls === 'number' ? { aiCalls: raw.aiCalls } : {}),
  };
}

export interface SetupGroupedShotBatch {
  setupGroup: VisualBlueprintSetupGroup;
  color: string;
  scenes: VisualBlueprintScene[];
}

/**
 * Smart solo-creator grouping: organizes scenes by physical camera setup
 * while preserving each scene's original chronological `sceneNumber` and timestamps.
 */
export function groupBlueprintScenesBySetup(
  scenes: VisualBlueprintScene[]
): SetupGroupedShotBatch[] {
  const byGroup = new Map<VisualBlueprintSetupGroup, VisualBlueprintScene[]>();
  for (const sc of scenes) {
    const group = normalizeSetupGroup(sc.setupGroup, sc.cameraMovement, sc.shotSize);
    const list = byGroup.get(group) || [];
    list.push(sc);
    byGroup.set(group, list);
  }
  const ordered: SetupGroupedShotBatch[] = [];
  for (const group of VISUAL_BLUEPRINT_SETUP_GROUPS) {
    const list = byGroup.get(group);
    if (list && list.length > 0) {
      ordered.push({
        setupGroup: group,
        color: SETUP_GROUP_META[group].color,
        scenes: [...list].sort((a, b) => a.sceneNumber - b.sceneNumber),
      });
    }
  }
  return ordered;
}

/**
 * Strips any base64 `thumbnailDataUrl`, `customImageDataUrl`, or `data:image/` strings
 * from a blueprint object before sending to Gemini prompts or `@Blueprint:` Copilot mentions.
 */
export function stripBase64FromBlueprintForPrompt(
  input: VideoAnalysisResult | VisualBlueprintBoardData | Record<string, any>
): Record<string, unknown> {
  const scenes = Array.isArray(input?.scenes)
    ? input.scenes.map((sc: any) => {
        const {
          thumbnailDataUrl: _thumb,
          customImageDataUrl: _custom,
          imageDataUrl: _img,
          ...rest
        } = sc || {};
        return rest;
      })
    : [];

  return {
    title:
      (input as VisualBlueprintBoardData)?.videoTitle ||
      (input as VideoAnalysisResult)?.fileName ||
      'Reference Video Blueprint',
    blueprintSummary: input?.blueprintSummary ?? null,
    critique: (input as any)?.critique ?? null,
    remixedConcept: (input as any)?.remixedConcept ?? undefined,
    remixedVoiceover: Array.isArray((input as any)?.remixedVoiceover)
      ? (input as any).remixedVoiceover
      : undefined,
    scenes,
  };
}

export function formatVisualBlueprintForCopilotMention(
  data: VisualBlueprintBoardData
): string {
  const stripped = stripBase64FromBlueprintForPrompt(data) as {
    title: string;
    blueprintSummary?: VisualBlueprintSummary;
    scenes?: VisualBlueprintScene[];
    remixedConcept?: string;
    remixedVoiceover?: RemixedVoiceoverLine[];
  };
  const sum = stripped.blueprintSummary;
  const lines: string[] = [
    `VISUAL BLUEPRINT: ${stripped.title}`,
    sum
      ? `PACING STATS: ${sum.totalCuts} cuts · ${sum.totalDurationSec}s total · ${sum.averageShotLengthSec}s avg cut · ${sum.hookCutsFirst3Sec} hook cuts (<3s) · ${sum.pacingStyle}`
      : '',
    sum?.visualStyle || sum?.colorAndMoodOverview
      ? `LOOK & LIGHTING: ${sum.visualStyle || sum.colorAndMoodOverview}`
      : '',
    sum?.audioPace || sum?.audioStrategy
      ? `AUDIO PACE: ${sum.audioPace || sum.audioStrategy}`
      : '',
    stripped.remixedConcept ? `REMIX CONCEPT: ${stripped.remixedConcept}` : '',
    'SCENE-BY-SCENE BREAKDOWN:',
  ];

  for (const sc of (stripped.scenes || []).slice(0, 36)) {
    const title = sc.sceneTitle ? `${sc.sceneTitle} · ` : '';
    const action = sc.whatHappens || sc.actionAndSubject;
    const look = sc.lightingAndColor || sc.lightingAndFraming;
    const cutAudio = sc.cutAndAudio || sc.cutAndAudioTrigger;
    const textPart = cleanOnScreenText(sc.onScreenText);
    lines.push(
      `Scene ${sc.sceneNumber} (${formatSceneRangeBadge(sc.startSec, sc.endSec, sc.durationSec)}) [${sc.setupGroup}]: ${title}${sc.shotSize}, ${sc.cameraAngle}, ${sc.lensAndDepth}, ${sc.cameraMovement} | Look: ${look} | Action: ${action}${textPart ? ` | Text: "${textPart}"` : ''} | Cut/Audio: ${cutAudio}${sc.yourRecreation ? ` | YOUR RECREATION: ${sc.yourRecreation}` : ''}`
    );
  }

  if (stripped.remixedVoiceover && stripped.remixedVoiceover.length > 0) {
    lines.push('BEAT-TIMED VOICEOVER:');
    for (const vo of stripped.remixedVoiceover.slice(0, 36)) {
      lines.push(
        `Scene ${vo.sceneNumber} (${formatTimestampMMSS(vo.startSec)}–${formatTimestampMMSS(vo.endSec)}): "${vo.spokenLine}"`
      );
    }
  }

  return lines.filter(Boolean).join('\n');
}

/**
 * Computes normalized mean RGB pixel difference in [0, 1] between two equal-length RGBA buffers.
 * Pure helper used by the $0 client-side Visual Cut Scanner and unit tests.
 */
export function computeFrameRgbDifference(
  prevRgba: ArrayLike<number>,
  nextRgba: ArrayLike<number>
): number {
  const len = Math.min(prevRgba.length, nextRgba.length);
  if (len < 4) return 0;
  let sumDiff = 0;
  let pixels = 0;
  for (let i = 0; i + 2 < len; i += 4) {
    const dr = Math.abs(prevRgba[i] - nextRgba[i]);
    const dg = Math.abs(prevRgba[i + 1] - nextRgba[i + 1]);
    const db = Math.abs(prevRgba[i + 2] - nextRgba[i + 2]);
    sumDiff += (dr + dg + db) / (3 * 255);
    pixels += 1;
  }
  return pixels > 0 ? sumDiff / pixels : 0;
}

export interface FrameDiffSample {
  timeSec: number;
  diff: number;
}

export interface CutSpikeDetectorOptions {
  /** Minimum absolute RGB diff (0..1) required to trigger a cut candidate (default 0.14). */
  minDiffThreshold?: number;
  /** Minimum gap in seconds between consecutive detected cut timestamps (default 0.35s). */
  minGapSec?: number;
  /** Maximum number of cut anchors to return (default 48). */
  maxCuts?: number;
}

/**
 * Detects hard cuts, sudden angle switches, and lighting jumps from consecutive frame RGB diffs.
 * Combines an absolute floor with an adaptive median + MAD spike threshold so smooth camera pans
 * are ignored while sharp edits stand out cleanly.
 */
export function detectCutSpikesFromDiffs(
  samples: FrameDiffSample[],
  options?: CutSpikeDetectorOptions
): number[] {
  if (!Array.isArray(samples) || samples.length === 0) return [];
  const minDiffThreshold = options?.minDiffThreshold ?? 0.14;
  const minGapSec = options?.minGapSec ?? 0.35;
  const maxCuts = options?.maxCuts ?? 48;

  const valid = samples
    .filter((s) => Number.isFinite(s.timeSec) && s.timeSec > 0 && Number.isFinite(s.diff) && s.diff >= 0)
    .sort((a, b) => a.timeSec - b.timeSec);
  if (valid.length === 0) return [];

  const diffsSorted = valid.map((s) => s.diff).sort((a, b) => a - b);
  const median = diffsSorted[Math.floor(diffsSorted.length / 2)] || 0;
  const absDevs = diffsSorted.map((d) => Math.abs(d - median)).sort((a, b) => a - b);
  const mad = absDevs[Math.floor(absDevs.length / 2)] || 0;

  // Adaptive threshold: catches sharp spikes above baseline motion while respecting floor
  const adaptiveThreshold = Math.max(
    minDiffThreshold,
    Math.min(0.45, median + Math.max(0.08, mad * 3.5))
  );

  // Pick local peaks that exceed the adaptive threshold
  const peaks: FrameDiffSample[] = [];
  for (let i = 0; i < valid.length; i++) {
    const cur = valid[i];
    if (cur.diff < adaptiveThreshold) continue;
    const prevDiff = i > 0 ? valid[i - 1].diff : 0;
    const nextDiff = i < valid.length - 1 ? valid[i + 1].diff : 0;
    const isLocalPeak = cur.diff >= prevDiff && cur.diff >= nextDiff;
    if (!isLocalPeak && cur.diff < adaptiveThreshold * 1.35) continue;

    const last = peaks[peaks.length - 1];
    if (last && cur.timeSec - last.timeSec < minGapSec) {
      if (cur.diff > last.diff) {
        peaks[peaks.length - 1] = cur;
      }
    } else {
      peaks.push(cur);
    }
  }

  // If too many peaks on a chaotic strobe clip, keep the strongest `maxCuts` sorted chronologically
  const selected =
    peaks.length > maxCuts
      ? [...peaks]
          .sort((a, b) => b.diff - a.diff)
          .slice(0, maxCuts)
          .sort((a, b) => a.timeSec - b.timeSec)
      : peaks;

  return selected.map((p) => Number(p.timeSec.toFixed(2)));
}

export interface BrowserVisualCutScanResult {
  actualDurationSec: number;
  detectedCutTimestamps: number[];
  sampleIntervalSec: number;
  sampledFrames: number;
}

/**
 * Fast $0 client-side Visual Cut Scanner using an off-screen `<video>` + tiny `64x36` `<canvas>`.
 * Samples every 0.25s (4 fps) for clips <= 45s or 0.5s for longer clips, detects RGB pixel-difference
 * spikes, and strictly cleans up video decoders and object URLs in `finally`.
 */
export async function scanVideoVisualCutsInBrowser(
  file: File,
  onProgress?: (pct: number) => void
): Promise<BrowserVisualCutScanResult> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return {
      actualDurationSec: 0,
      detectedCutTimestamps: [],
      sampleIntervalSec: 0.25,
      sampledFrames: 0,
    };
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.top = '-9999px';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  document.body.appendChild(video);

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 36;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const startedAt = Date.now();
  const maxScanWallMs = 12000;

  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('error', onErr);
      };
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Unable to load video for cut scanning.'));
      };
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error('Cut scanner load timeout.'));
      }, 10000);
      video.addEventListener('loadeddata', onLoaded);
      video.addEventListener('error', onErr);
      video.src = objectUrl;
      video.load();
    });

    const actualDurationSec =
      Number.isFinite(video.duration) && video.duration > 0
        ? Number(video.duration.toFixed(2))
        : 0;
    if (!actualDurationSec || !ctx) {
      return {
        actualDurationSec,
        detectedCutTimestamps: [],
        sampleIntervalSec: 0.25,
        sampledFrames: 0,
      };
    }

    const sampleIntervalSec = actualDurationSec <= 45 ? 0.25 : 0.5;
    const totalSteps = Math.max(2, Math.floor((actualDurationSec - 0.05) / sampleIntervalSec) + 1);
    const diffs: FrameDiffSample[] = [];
    let prevPixels: Uint8ClampedArray | null = null;
    let sampledFrames = 0;

    for (let step = 0; step < totalSteps; step++) {
      if (Date.now() - startedAt > maxScanWallMs) {
        break;
      }
      const targetTime = Math.min(
        Math.max(0.02, step * sampleIntervalSec),
        Math.max(0.02, actualDurationSec - 0.05)
      );

      if (Math.abs(video.currentTime - targetTime) >= 0.015) {
        await new Promise<void>((resolve) => {
          const cleanup = () => {
            window.clearTimeout(t);
            video.removeEventListener('seeked', onSeeked);
            video.removeEventListener('error', onSeeked);
          };
          const onSeeked = () => {
            cleanup();
            resolve();
          };
          const t = window.setTimeout(onSeeked, 900);
          video.addEventListener('seeked', onSeeked);
          video.addEventListener('error', onSeeked);
          video.currentTime = targetTime;
        });
      }

      if (video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, 64, 36);
        const frameData = ctx.getImageData(0, 0, 64, 36).data;
        sampledFrames += 1;
        if (prevPixels) {
          const diff = computeFrameRgbDifference(prevPixels, frameData);
          diffs.push({ timeSec: Number(targetTime.toFixed(2)), diff });
        }
        prevPixels = new Uint8ClampedArray(frameData);
      }

      if (onProgress && (step % 4 === 0 || step === totalSteps - 1)) {
        onProgress(Math.min(100, Math.round(((step + 1) / totalSteps) * 100)));
      }
    }

    const detectedCutTimestamps = detectCutSpikesFromDiffs(diffs);
    return {
      actualDurationSec,
      detectedCutTimestamps,
      sampleIntervalSec,
      sampledFrames,
    };
  } catch {
    return {
      actualDurationSec:
        Number.isFinite(video.duration) && video.duration > 0
          ? Number(video.duration.toFixed(2))
          : 0,
      detectedCutTimestamps: [],
      sampleIntervalSec: 0.25,
      sampledFrames: 0,
    };
  } finally {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    } catch {
      // ignore cleanup errors
    }
    URL.revokeObjectURL(objectUrl);
  }
}

export interface BrowserFrameExtractOptions {
  file?: File | null;
  srcUrl?: string | null;
  scenes: VisualBlueprintScene[];
  targetWidth?: number;
  jpegQuality?: number;
  onProgress?: (completed: number, total: number) => void;
}

/**
 * $0 Client-Side Visual Frame Grabber using hidden HTML5 `<video>` + `<canvas>`.
 * Sequentially seeks to each scene's clamped `keyframeSec` and extracts ~480px JPEG thumbnails.
 */
export async function extractSceneThumbnailsInBrowser(
  options: BrowserFrameExtractOptions
): Promise<VisualBlueprintScene[]> {
  const { file, srcUrl, scenes, targetWidth = 480, jpegQuality = 0.78, onProgress } = options;
  if (!scenes.length || typeof document === 'undefined') {
    return scenes;
  }

  let objectUrl: string | null = null;
  let videoUrl = '';
  if (file) {
    objectUrl = URL.createObjectURL(file);
    videoUrl = objectUrl;
  } else if (srcUrl && srcUrl.trim()) {
    videoUrl = srcUrl.trim();
  }

  if (!videoUrl) return scenes;

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  if (!objectUrl && /^https?:/i.test(videoUrl)) {
    video.crossOrigin = 'anonymous';
  }
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.top = '-9999px';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  document.body.appendChild(video);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');

  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener('loadeddata', onLoaded);
        video.removeEventListener('error', onErr);
      };
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('Unable to decode video stream locally for frame extraction.'));
      };
      const timer = window.setTimeout(() => {
        cleanup();
        reject(new Error('Video frame load timeout.'));
      }, 15000);
      video.addEventListener('loadeddata', onLoaded);
      video.addEventListener('error', onErr);
      video.src = videoUrl;
      video.load();
    });

    // Prime Safari / iOS video decoder pipeline with a muted play -> pause
    try {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.then === 'function') {
        await playPromise.catch(() => undefined);
      }
      video.pause();
    } catch {
      // Ignore autoplay restrictions
    }

    const totalDuration =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
    const natW = video.videoWidth || 480;
    const natH = video.videoHeight || 854;
    const outW = Math.min(targetWidth, Math.max(240, natW));
    const outH = Math.max(120, Math.round((outW * natH) / Math.max(1, natW)));
    canvas.width = outW;
    canvas.height = outH;

    const rVfcVideo = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (id: number) => void;
    };

    const waitForDecodedFrame = async () => {
      if (typeof rVfcVideo.requestVideoFrameCallback === 'function') {
        await new Promise<void>((resolve) => {
          let done = false;
          let cbId: number | null = null;
          const finish = () => {
            if (done) return;
            done = true;
            window.clearTimeout(fallbackTimer);
            if (cbId !== null && typeof rVfcVideo.cancelVideoFrameCallback === 'function') {
              try {
                rVfcVideo.cancelVideoFrameCallback(cbId);
              } catch {
                // ignore
              }
            }
            resolve();
          };
          const fallbackTimer = window.setTimeout(finish, 120);
          try {
            cbId = rVfcVideo.requestVideoFrameCallback!(() => finish());
          } catch {
            window.clearTimeout(fallbackTimer);
            window.setTimeout(resolve, 28);
          }
        });
      } else {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 28));
      }
    };

    const updated: VisualBlueprintScene[] = [];
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const seekSec = clampKeyframeSec(sc.keyframeSec, sc.startSec, sc.endSec, totalDuration);

      let thumb = sc.thumbnailDataUrl;
      try {
        if (Math.abs(video.currentTime - seekSec) >= 0.02) {
          await new Promise<void>((resolve, reject) => {
            const cleanup = () => {
              window.clearTimeout(t);
              video.removeEventListener('seeked', handleSeeked);
              video.removeEventListener('error', handleError);
            };
            const handleSeeked = () => {
              cleanup();
              resolve();
            };
            const handleError = () => {
              cleanup();
              reject(new Error('Seek failed'));
            };
            const t = window.setTimeout(() => {
              cleanup();
              resolve();
            }, 2500);
            video.addEventListener('seeked', handleSeeked);
            video.addEventListener('error', handleError);
            video.currentTime = seekSec;
          });
        }

        await waitForDecodedFrame();
        if (ctx && video.readyState >= 2) {
          ctx.drawImage(video, 0, 0, outW, outH);
          thumb = canvas.toDataURL('image/jpeg', jpegQuality);
        }
      } catch {
        // Keep existing thumbnail or leave blank gracefully if cross-origin/tainted
      }

      updated.push({
        ...sc,
        keyframeSec: seekSec,
        ...(thumb ? { thumbnailDataUrl: thumb } : {}),
      });
      onProgress?.(i + 1, scenes.length);
    }

    return updated;
  } catch {
    return scenes;
  } finally {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    } catch {
      // ignore cleanup errors
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
