import {
  VIDEO_CONTENT_ARCHETYPES,
  VIDEO_DELIVERY_FORMATS,
  VIDEO_EDITING_STYLES,
} from './videoTaxonomy';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';

export type BrainPreferenceCategory =
  | 'taboo_word'
  | 'disliked_format'
  | 'disliked_style'
  | 'disliked_archetype'
  | 'memory_rule';

export interface BrainPreferenceProposal {
  id: string;
  category: BrainPreferenceCategory;
  value: string;
  displayLabel: string;
  reason?: string;
}

export interface UpdatedBrainPreferencesPayload {
  tabooWords: string[];
  dislikedFormats: string[];
  dislikedStyles: string[];
  dislikedArchetypes: string[];
  creatorMemoryRules: string[];
  creatorMemory?: CreatorMemoryStore;
}

export const BRAIN_PREFERENCE_CATEGORY_LABELS: Record<BrainPreferenceCategory, string> = {
  taboo_word: 'Taboo Word',
  disliked_format: 'Avoid Format',
  disliked_style: 'Avoid Style',
  disliked_archetype: 'Avoid Archetype',
  memory_rule: 'Creative Rule',
};

const FORMAT_LABEL_MAP = new Map<string, string>(
  VIDEO_DELIVERY_FORMATS.map((f) => [f.id, f.label])
);
const STYLE_LABEL_MAP = new Map<string, string>(
  VIDEO_EDITING_STYLES.map((s) => [s.id, s.label])
);
const ARCHETYPE_LABEL_MAP = new Map<string, string>(
  VIDEO_CONTENT_ARCHETYPES.map((a) => [a.id, a.label])
);

export function getClientVideoFormatLabel(id: string): string {
  return FORMAT_LABEL_MAP.get(id) || id;
}

export function getClientEditingStyleLabel(id: string): string {
  return STYLE_LABEL_MAP.get(id) || id;
}

export function getClientContentArchetypeLabel(id: string): string {
  return ARCHETYPE_LABEL_MAP.get(id) || id;
}
