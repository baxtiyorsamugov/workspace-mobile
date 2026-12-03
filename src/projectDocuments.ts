import { File, UploadType } from 'expo-file-system';
import { ApiError, request } from './api';
import type { DraftFile } from './CreationFields';

export type ProjectFields = {
  title: string; code: string; description: string; budget: number; currency: 'UZS' | 'USD' | 'EUR';
  startDate: string | null; endDate: string | null;
};

export type ProjectCreation = {
  project: ProjectFields; managerUserId: string; responsibleUserIds: string[]; accessStatus: 'open' | 'closed';
};

export type SourceDocument = { id: string; name: string; size: number };
export type ProjectDraft = {
  id: string; revision: number; state: string; projectId: string | null;
  documents: SourceDocument[]; updatedAt: string;
};

function readDraft(value: unknown): ProjectDraft {
  const row = value as Partial<ProjectDraft> | null;
  if (typeof row?.id !== 'string' || typeof row.revision !== 'number' || !Number.isSafeInteger(row.revision)
    || row.revision < 1 || typeof row.state !== 'string' || !Array.isArray(row.documents)) {
    throw new Error('Invalid project documents response');
  }
  return {
    id: row.id, revision: row.revision, state: row.state,
    projectId: typeof row.projectId === 'string' ? row.projectId : null,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : '',
    documents: row.documents.flatMap(file => typeof file?.id === 'string' && typeof file.name === 'string'
      && typeof file.size === 'number' ? [{ id: file.id, name: file.name, size: file.size }] : []),
  };
}

export function loadProjectDrafts(origin: string, token: string, projectId?: string): Promise<ProjectDraft[]> {
  const path = '/project-imports' + (projectId ? '?projectId=' + encodeURIComponent(projectId) : '');
  return request(origin, path, { headers: { Authorization: 'Bearer ' + token } }, async response => {
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('Invalid project drafts response');
    return rows.map(readDraft);
  });
}

export function startProjectDraft(origin: string, token: string): Promise<ProjectDraft> {
  return request(origin, '/project-imports', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
  }, async response => readDraft(await response.json()));
}

export function loadProjectDraft(origin: string, token: string, id: string): Promise<ProjectDraft> {
  return request(origin, '/project-imports/' + encodeURIComponent(id), {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => readDraft(await response.json()));
}

export async function uploadProjectDocument(origin: string, token: string, draft: ProjectDraft, asset: DraftFile) {
  const file = new File(asset.uri);
  if (!file.exists || file.size !== asset.size) throw new Error('Выбранный файл больше недоступен.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000);
  try {
    const path = '/api/v1/project-imports/' + encodeURIComponent(draft.id) + '/documents?fileName='
      + encodeURIComponent(asset.name) + '&expectedRevision=' + draft.revision;
    const response = await file.createUploadTask(origin + path, {
      httpMethod: 'PUT',
      uploadType: UploadType.BINARY_CONTENT,
      sessionType: 'foreground',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': asset.mimeType, 'Content-Length': String(file.size) },
      signal: controller.signal,
    }).uploadAsync();
    let result: unknown = null;
    try { result = JSON.parse(response.body || 'null'); }
    catch (error) { if (response.status >= 200 && response.status < 300) throw error; }
    if (response.status < 200 || response.status >= 300) {
      const detail = (result as { detail?: unknown } | null)?.detail;
      throw new ApiError(response.status, typeof detail === 'string' ? detail : '');
    }
    const saved = readDraft(result);
    if (saved.id !== draft.id || saved.revision < draft.revision) throw new Error('Invalid saved project draft');
    return saved;
  } finally {
    clearTimeout(timeout);
  }
}

export function publishProjectDraft(origin: string, token: string, draft: ProjectDraft, creation: ProjectCreation) {
  return request(origin, '/project-imports/' + encodeURIComponent(draft.id) + '/publish-manual', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...creation, expectedRevision: draft.revision, reviewed: true }),
  }, async response => {
    const saved = readDraft(await response.json());
    if (saved.id !== draft.id || saved.state !== 'published' || !saved.projectId) throw new Error('Invalid published project');
    return saved.projectId;
  });
}
