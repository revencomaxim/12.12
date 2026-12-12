export type StrategyBoardItemType = 'reel' | 'breakdown' | 'script' | 'note';

export interface StrategyBoardNoteChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface StrategyBoardBeatRow {
  timecode: string;
  cue: string;
}

export interface StrategyBoardScriptRow {
  spoken: string;
  shot: string;
}

export interface StrategyBoardItemPayload {
  creator_handle?: string;
  shortcode?: string;
  permalink?: string;
  thumb_url?: string;
  video_url?: string;
  views?: number | null;
  likes?: number;
  comments?: number;
  engagement_rate?: number;
  outlier_score?: number | null;
  duration_label?: string;
  source_shortcode?: string;
  source_script_id?: string;
  hook_formula?: string;
  beats?: StrategyBoardBeatRow[];
  contrast_mechanism?: string;
  script_rows?: StrategyBoardScriptRow[];
  checklist?: StrategyBoardNoteChecklistItem[];
  status_label?: string;
  [key: string]: unknown;
}

export interface StrategyBoardItem {
  id: string;
  user_id?: string;
  board_id: string;
  item_type: StrategyBoardItemType;
  ref_id: string | null;
  title: string;
  body: string;
  payload: StrategyBoardItemPayload;
  pos_x: number;
  pos_y: number;
  is_selected: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface CreateStrategyBoardItemInput {
  id?: string;
  board_id: string;
  item_type: StrategyBoardItemType;
  ref_id?: string | null;
  title: string;
  body?: string;
  payload?: StrategyBoardItemPayload;
  pos_x?: number;
  pos_y?: number;
  is_selected?: boolean;
}

export function createStarterStrategyBoardItems(
  boardId: string,
  options?: {
    topScriptTitle?: string;
    topScriptId?: string;
    topScriptLines?: StrategyBoardScriptRow[];
    topNoteItems?: StrategyBoardNoteChecklistItem[];
  }
): StrategyBoardItem[] {
  const nowIso = new Date().toISOString();
  const scriptRows: StrategyBoardScriptRow[] =
    options?.topScriptLines && options.topScriptLines.length > 0
      ? options.topScriptLines.slice(0, 2)
      : [
          {
            spoken: '"Most creators lose 70% of viewers before sentence one lands."',
            shot: '35mm CU · Overhead Practical OFF, 2700K Desk Key + Negative Fill',
          },
          {
            spoken: '"Put the visual proof on frame one before explaining why."',
            shot: 'Lock-off A/B · Drop exposure -1.3 stops, push rim +15%',
          },
        ];

  const checklist: StrategyBoardNoteChecklistItem[] =
    options?.topNoteItems && options.topNoteItems.length > 0
      ? options.topNoteItems.slice(0, 3)
      : [
          { id: 'chk-1', text: 'Pull 3 rooftop B-roll LUTs in Resolve', done: true },
          { id: 'chk-2', text: 'Record 0:00–0:03 cold-open mic test', done: false },
          { id: 'chk-3', text: 'Export 9:16 + 4:5 safe-zone crop', done: false },
        ];

  return [
    {
      id: `starter-reel-${boardId}`,
      board_id: boardId,
      item_type: 'reel',
      ref_id: 'starter-reel-ref',
      title: 'Why Cheap Lights Look Like Cinema',
      body: 'Pinned VideoRadar reference Reel for hook pacing and contrast framing.',
      payload: {
        creator_handle: 'creator.reference',
        views: 1_240_000,
        engagement_rate: 12.9,
        outlier_score: 4.8,
        duration_label: '00:34',
      },
      pos_x: 24,
      pos_y: 24,
      is_selected: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: `starter-breakdown-${boardId}`,
      board_id: boardId,
      item_type: 'breakdown',
      ref_id: 'starter-reel-ref',
      title: 'Why Cheap Lights Look Like Cinema',
      body: 'Structural breakdown of frame-1 visual proof and pacing resets.',
      payload: {
        source_shortcode: 'starter-reel-ref',
        hook_formula:
          'Cold-open gear myth debunked in frame one while adjusting a practical tungsten bulb by hand.',
        beats: [
          { timecode: '0:00–0:01', cue: 'Hard shutter snap' },
          { timecode: '0:01–0:02', cue: 'Price tag reveal' },
          { timecode: '0:02–0:03', cue: 'A/B grade whip' },
        ],
        contrast_mechanism:
          'Splits flat overhead LED against a 2700K tungsten key with negative fill.',
      },
      pos_x: 344,
      pos_y: 24,
      is_selected: true,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: `starter-script-${boardId}`,
      board_id: boardId,
      item_type: 'script',
      ref_id: options?.topScriptId || null,
      title: options?.topScriptTitle || 'One-Light Studio Illusion',
      body: 'Shoot-ready opening script beats synced with Script Studio.',
      payload: {
        source_script_id: options?.topScriptId || undefined,
        duration_label: 'EST. 0:28',
        script_rows: scriptRows,
      },
      pos_x: 24,
      pos_y: 380,
      is_selected: false,
      created_at: nowIso,
      updated_at: nowIso,
    },
    {
      id: `starter-note-${boardId}`,
      board_id: boardId,
      item_type: 'note',
      ref_id: null,
      title: 'PRIORITY NOTES & TIMELINE',
      body: 'Upcoming production checklist',
      payload: {
        checklist,
        status_label: 'ON TRACK',
      },
      pos_x: 560,
      pos_y: 380,
      is_selected: false,
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];
}
