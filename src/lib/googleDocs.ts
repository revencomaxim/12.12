import { GoogleDocExportResult, ScriptBlueprint } from '../types/script';
import {
  buildGoogleDocPopulationRequests,
  buildGoogleDocSkeletonRequests,
  extractTextFromGoogleDoc,
  GoogleDocStructure,
} from '../utils/scriptUtils';

const DOCS_API_BASE = 'https://docs.googleapis.com/v1/documents';

export interface FetchedGoogleDoc {
  documentId: string;
  title: string;
  text: string;
  endIndex: number;
  tableCount: number;
  documentUrl: string;
}

async function parseGoogleError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string; status?: string } };
    if (data?.error?.message) {
      return data.error.message;
    }
  } catch {
    // fall through
  }
  return `Google Docs API returned HTTP ${res.status}`;
}

async function fetchRawGoogleDoc(
  documentId: string,
  accessToken: string
): Promise<GoogleDocStructure> {
  const res = await fetch(`${DOCS_API_BASE}/${encodeURIComponent(documentId)}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    throw new Error(await parseGoogleError(res));
  }

  return (await res.json()) as GoogleDocStructure;
}

async function runBatchUpdate(
  documentId: string,
  accessToken: string,
  requests: Array<Record<string, unknown>>
): Promise<void> {
  if (requests.length === 0) return;

  const updateRes = await fetch(`${DOCS_API_BASE}/${encodeURIComponent(documentId)}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ requests }),
  });

  if (!updateRes.ok) {
    throw new Error(await parseGoogleError(updateRes));
  }
}

export async function fetchGoogleDoc(
  documentId: string,
  accessToken: string
): Promise<FetchedGoogleDoc> {
  const doc = await fetchRawGoogleDoc(documentId, accessToken);

  const contentList = doc.body?.content ?? [];
  const lastElement = contentList[contentList.length - 1];
  const endIndex = Math.max(1, (lastElement?.endIndex ?? 2) - 1);
  const tableCount = contentList.filter((el) => Boolean(el.table)).length;

  return {
    documentId: doc.documentId || documentId,
    title: doc.title || 'Untitled Document',
    text: extractTextFromGoogleDoc(doc),
    endIndex,
    tableCount,
    documentUrl: `https://docs.google.com/document/d/${doc.documentId || documentId}/edit`,
  };
}

export async function createGoogleDocFromScript(
  script: ScriptBlueprint,
  accessToken: string,
  customTitle?: string
): Promise<GoogleDocExportResult> {
  const docTitle =
    customTitle?.trim() ||
    `Day ${script.dayNumber}: ${script.title}${script.subtitle ? ` (${script.subtitle})` : ''}`;

  const createRes = await fetch(DOCS_API_BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title: docTitle }),
  });

  if (!createRes.ok) {
    throw new Error(await parseGoogleError(createRes));
  }

  const created = (await createRes.json()) as { documentId: string; title: string };
  const documentId = created.documentId;

  // Pass 1: Insert clean document margins, headings, and structured tables
  const skeletonRequests = buildGoogleDocSkeletonRequests(script, 1, false);
  await runBatchUpdate(documentId, accessToken, skeletonRequests);

  // Inspect live Google Docs structural indices and populate & style every cell cleanly
  const liveDoc = await fetchRawGoogleDoc(documentId, accessToken);
  const populateRequests = buildGoogleDocPopulationRequests(script, liveDoc, 1, 0);
  await runBatchUpdate(documentId, accessToken, populateRequests);

  return {
    documentId,
    documentUrl: `https://docs.google.com/document/d/${documentId}/edit`,
    title: created.title || docTitle,
    mode: 'created',
  };
}

export async function appendScriptToGoogleDoc(
  documentId: string,
  script: ScriptBlueprint,
  accessToken: string
): Promise<GoogleDocExportResult> {
  const existing = await fetchGoogleDoc(documentId, accessToken);

  // Pass 1: Insert page break + structured headings & tables at the end of the doc
  const skeletonRequests = buildGoogleDocSkeletonRequests(script, existing.endIndex, true);
  await runBatchUpdate(documentId, accessToken, skeletonRequests);

  // Inspect live Google Docs structural indices and populate & style the newly appended tables
  const liveDoc = await fetchRawGoogleDoc(documentId, accessToken);
  const populateRequests = buildGoogleDocPopulationRequests(
    script,
    liveDoc,
    existing.endIndex,
    existing.tableCount
  );
  await runBatchUpdate(documentId, accessToken, populateRequests);

  return {
    documentId,
    documentUrl: existing.documentUrl,
    title: existing.title,
    mode: 'appended',
  };
}

export async function replaceGoogleDocWithScript(
  documentId: string,
  script: ScriptBlueprint,
  accessToken: string
): Promise<GoogleDocExportResult> {
  const rawDoc = await fetchRawGoogleDoc(documentId, accessToken);
  const contentList = rawDoc.body?.content ?? [];
  const lastElement = contentList[contentList.length - 1];
  const bodyEndIndex = lastElement?.endIndex ?? 2;

  const updateRequests: Array<Record<string, unknown>> = [];
  if (bodyEndIndex > 2) {
    updateRequests.push({
      deleteContentRange: {
        range: {
          startIndex: 1,
          endIndex: bodyEndIndex - 1,
        },
      },
    });
  }
  updateRequests.push(...buildGoogleDocSkeletonRequests(script, 1, false));
  await runBatchUpdate(documentId, accessToken, updateRequests);

  const liveDoc = await fetchRawGoogleDoc(documentId, accessToken);
  const populateRequests = buildGoogleDocPopulationRequests(script, liveDoc, 1, 0);
  await runBatchUpdate(documentId, accessToken, populateRequests);

  return {
    documentId,
    documentUrl: `https://docs.google.com/document/d/${documentId}/edit`,
    title: rawDoc.title || `Day ${script.dayNumber}: ${script.title}`,
    mode: 'updated',
  };
}
