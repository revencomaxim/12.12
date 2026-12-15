export type ImageNoteTargetType = 'standalone' | 'script' | 'storyboard' | 'idea';

export type AllowedImageNoteMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export const IMAGE_NOTE_TARGET_TYPES: readonly ImageNoteTargetType[] = [
  'standalone',
  'script',
  'storyboard',
  'idea',
] as const;

export const MAX_IMAGE_NOTE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMAGE_NOTE_TEXT_LENGTH = 4000;
export const MAX_IMAGE_NOTE_TAGS = 15;

/**
 * Exact row shape matching `public.user_image_notes` in Supabase.
 */
export interface UserImageNoteRow {
  id: string;
  user_id: string;
  profile_id: string;
  image_r2_key: string;
  image_url: string;
  mime_type: AllowedImageNoteMimeType;
  file_size_bytes: number | null;
  note_text: string;
  target_type: ImageNoteTargetType;
  target_id: string | null;
  target_label: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface ImageNoteDestinationOption {
  id: string;
  title: string;
}

export interface ImageNoteModalInitialTarget {
  targetType: ImageNoteTargetType;
  targetId?: string | null;
  targetLabel?: string | null;
  initialTab?: 'capture' | 'saved';
}
