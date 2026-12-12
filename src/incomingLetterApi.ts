import { request } from './api';
import { readLetterDetail, readLetterPage, type Letter, type LetterSource } from './incomingLetters';

export type LetterAction =
  | { kind: 'assign'; employeeId: string; instruction: string; dueAt: string; coAssignees: string[] }
  | { kind: 'complete'; result: string };

const registry = (source: LetterSource) => source === 'workspace' ? '/incoming-documents' : '/incoming-letters';
const path = (source: LetterSource, id: string) => registry(source) + '/' + encodeURIComponent(id);

export function loadLetters(origin: string, token: string, source: LetterSource, search: string, filter: string, cursor: number) {
  const params = new URLSearchParams({ q: search, limit: '20' });
  if (source === 'workspace') {
    params.set('category', filter);
    params.set('offset', String(cursor));
  } else {
    if (filter !== 'all') params.set('status', filter);
    params.set('page', String(cursor));
  }
  return request(origin, registry(source) + '?' + params, { headers: { Authorization: 'Bearer ' + token } },
    async response => readLetterPage(source, await response.json()));
}

export function loadLetter(origin: string, token: string, source: LetterSource, id: string) {
  return request(origin, path(source, id), { headers: { Authorization: 'Bearer ' + token } },
    async response => readLetterDetail(source, id, await response.json()));
}

export function letterFilePath(letter: Letter, id: string) {
  return path(letter.source, letter.id) + (letter.source === 'workspace' ? '/files/' : '/attachments/') + encodeURIComponent(id);
}

export function sendLetterAction(origin: string, token: string, letter: Letter, action: LetterAction, operation: string) {
  const workspace = letter.source === 'workspace';
  if (workspace && action.kind !== 'assign') throw new Error('Use the linked Workspace task');
  const endpoint = workspace ? '/execution' : action.kind === 'assign' ? '/assignments' : '/complete';
  const body = action.kind === 'complete' ? { expected_version: letter.version, result: action.result || undefined }
    : workspace ? {
      operationId: operation, expectedRevision: letter.version, instruction: action.instruction, assigneeId: action.employeeId,
      coAssigneeIds: action.coAssignees, fileIds: letter.files.map(file => file.id), dueAt: action.dueAt,
    } : { expected_version: letter.version, employee_id: action.employeeId };
  return request(origin, path(letter.source, letter.id) + endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(workspace ? {} : { 'Idempotency-Key': operation }) },
    body: JSON.stringify(body),
  }, async response => readLetterDetail(letter.source, letter.id, await response.json()), 60_000);
}
