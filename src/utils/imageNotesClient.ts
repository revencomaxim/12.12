import { getActiveAuthToken } from './aiClientUtils';
import type { ImageNoteTargetType, UserImageNoteRow } from '../types/imageNotes';

async function requireAuthBearerHeader(): Promise<string> {
  const token = await getActiveAuthToken();
  if (!token || !token.trim()) {
    throw new Error('Sign in to access and save your Image Notes.');
  }
  return `Bearer ${token.trim()}`;
}

export async function fetchImageNotes(params: {
  profileId: string;
  targetType?: ImageNoteTargetType;
  targetId?: string;
  signal?: AbortSignal;
}): Promise<UserImageNoteRow[]> {
  const profileId = String(params.profileId || '').trim();
  if (!profileId) return [];

  const authHeader = await requireAuthBearerHeader();
  const qs = new URLSearchParams({ profileId });
  if (params.targetType) qs.set('targetType', params.targetType);
  if (params.targetId) qs.set('targetId', params.targetId);

  const res = await fetch(`/api/image-notes?${qs.toString()}`, {
    method: 'GET',
    headers: {
      Authorization: authHeader,
    },
    signal: params.signal,
  });

  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    notes?: UserImageNoteRow[];
    error?: string;
  } | null;

  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Failed to load image notes (HTTP ${res.status}).`);
  }
  return Array.isArray(data.notes) ? data.notes : [];
}

export async function createImageNote(params: {
  file: File | Blob;
  filename?: string;
  profileId: string;
  noteText: string;
  targetType: ImageNoteTargetType;
  targetId?: string | null;
  targetLabel?: string | null;
  tags?: string[];
}): Promise<UserImageNoteRow> {
  const authHeader = await requireAuthBearerHeader();
  const form = new FormData();
  const safeName =
    params.filename ||
    (params.file instanceof File && params.file.name ? params.file.name : 'capture.jpg');
  form.append('image', params.file, safeName);
  form.append('profileId', params.profileId);
  form.append('noteText', params.noteText);
  form.append('targetType', params.targetType);
  if (params.targetId) form.append('targetId', params.targetId);
  if (params.targetLabel) form.append('targetLabel', params.targetLabel);
  if (params.tags && params.tags.length > 0) {
    form.append('tags', JSON.stringify(params.tags));
  }

  const res = await fetch('/api/image-notes', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
    },
    body: form,
  });

  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    note?: UserImageNoteRow;
    error?: string;
  } | null;

  if (!res.ok || !data?.ok || !data.note) {
    throw new Error(data?.error || `Failed to save image note (HTTP ${res.status}).`);
  }
  return data.note;
}

export async function updateImageNote(
  noteId: string,
  patch: {
    noteText?: string;
    targetType?: ImageNoteTargetType;
    targetId?: string | null;
    targetLabel?: string | null;
    tags?: string[];
  }
): Promise<UserImageNoteRow> {
  const authHeader = await requireAuthBearerHeader();
  const res = await fetch(`/api/image-notes/${encodeURIComponent(noteId)}`, {
    method: 'PATCH',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(patch),
  });

  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    note?: UserImageNoteRow;
    error?: string;
  } | null;

  if (!res.ok || !data?.ok || !data.note) {
    throw new Error(data?.error || `Failed to update image note (HTTP ${res.status}).`);
  }
  return data.note;
}

export async function deleteImageNote(noteId: string): Promise<void> {
  const authHeader = await requireAuthBearerHeader();
  const res = await fetch(`/api/image-notes/${encodeURIComponent(noteId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: authHeader,
    },
  });

  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
  } | null;

  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Failed to delete image note (HTTP ${res.status}).`);
  }
}

export async function fetchImageNoteBlobUrl(
  noteId: string,
  signal?: AbortSignal
): Promise<string> {
  const authHeader = await requireAuthBearerHeader();
  const res = await fetch(`/api/image-notes/${encodeURIComponent(noteId)}/image`, {
    method: 'GET',
    headers: {
      Authorization: authHeader,
    },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch image (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
