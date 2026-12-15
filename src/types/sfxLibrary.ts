export const SFX_CATEGORIES = [
  { id: 'whooshes', label: 'Whooshes & Sweeps', description: 'Airy transitions, whip pans, and motion swooshes' },
  { id: 'impacts', label: 'Impacts & Hits', description: 'Sub drops, bass hits, slams, and punch transients' },
  { id: 'risers', label: 'Risers & Builds', description: 'Tension builds, reverse cymbals, and pre-drop swells' },
  { id: 'ui_clicks', label: 'UI & Pop Clicks', description: 'Crisp taps, pops, notifications, and text-pop accents' },
  { id: 'foley', label: 'Foley & Real World', description: 'Camera shutters, typing, doors, footsteps, paper flips' },
  { id: 'glitches', label: 'Glitch & Analog', description: 'Static bursts, tape stops, digital stutters, vinyl cracks' },
  { id: 'ambience', label: 'Ambience & Beds', description: 'Room tone, soft rain, airy pads, and subtle drones' },
  { id: 'cinematic', label: 'Cinematic Swells', description: 'Dramatic booms, brass swells, and story-arc stingers' },
  { id: 'accents', label: 'Bells & Chimes', description: 'Positive dings, chimes, sparkles, and reveal accents' },
  { id: 'transitions', label: 'Transitions & Cuts', description: 'Scratch cuts, reverse hits, and rapid scene bridges' },
] as const;

export type SfxCategoryId = (typeof SFX_CATEGORIES)[number]['id'];

export const SFX_CATEGORY_ID_SET = new Set<string>(SFX_CATEGORIES.map((c) => c.id));

export type SfxLicenseType = 'cc0' | 'original';

export interface SfxLibraryRow {
  id: string;
  slug: string;
  title: string;
  category: SfxCategoryId;
  subcategory?: string | null;
  tags: string[];
  mood?: string | null;
  duration_ms: number | null;
  file_format?: string | null;
  file_size_bytes?: number | null;
  r2_key: string;
  public_url: string;
  waveform_peaks?: number[] | null;
  license_type: SfxLicenseType;
  source_name: string;
  source_url?: string | null;
  attribution_text?: string | null;
  download_count?: number | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  /** Optional client-side convenience aliases */
  audio_url?: string | null;
  audioUrl?: string | null;
  file_ext?: string | null;
  mime_type?: string | null;
  is_favorited?: boolean;
}

export type SfxImportJobStatus =
  | 'queued'
  | 'downloading'
  | 'extracting'
  | 'uploading'
  | 'completed'
  | 'failed';

export interface SfxImportBatchProgress {
  currentPackIndex: number;
  totalPacks: number;
  currentPackLabel: string;
  completedPacks: string[];
  failedPacks: Array<{ label: string; error: string }>;
}

export interface SfxImportJob {
  id: string;
  status: SfxImportJobStatus;
  label: string;
  sourceName: string;
  licenseType: SfxLicenseType;
  totalFiles: number;
  processedFiles: number;
  uploadedCount: number;
  skippedCount: number;
  failedCount: number;
  currentFile?: string;
  error?: string;
  lastError?: string;
  sampleErrors: string[];
  startedAt: string;
  finishedAt?: string;
  triggeredBy?: 'auto_bootstrap' | 'admin_manual';
  batch?: SfxImportBatchProgress;
}

export interface SfxBootstrapStatus {
  active: boolean;
  jobId?: string;
  label?: string;
  status?: SfxImportJobStatus;
  processedFiles?: number;
  totalFiles?: number;
  uploadedCount?: number;
  skippedCount?: number;
  failedCount?: number;
  currentFile?: string;
  error?: string;
  lastError?: string;
  sampleErrors?: string[];
  batch?: {
    currentPackIndex: number;
    totalPacks: number;
    currentPackLabel: string;
    completedPacks?: string[];
    failedPacks?: Array<{ label: string; error: string }>;
  };
}

export interface CuratedSfxPackPreset {
  id: string;
  label: string;
  description: string;
  sourceName: string;
  sourceSlug: string;
  licenseType: SfxLicenseType;
  zipUrl: string;
  fallbackZipUrl?: string;
  repoUrl: string;
  approxCountLabel: string;
  approxSizeLabel: string;
  pathPrefix?: string;
}

export interface CuratedSfxPackPresetStatus extends CuratedSfxPackPreset {
  importedCount: number;
  isImported: boolean;
}

export type SfxCatalogItem = SfxLibraryRow;

export interface MatchedSfxCueGroup {
  cue: string;
  items: SfxCatalogItem[];
}

export interface SfxMatchResponse {
  cuesDetected: string[];
  matches: MatchedSfxCueGroup[];
  recommendedPack: SfxCatalogItem[];
}

