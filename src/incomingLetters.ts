import type { CreationPerson } from './CreationFields';

export type IncomingLetterAccess = {
  viewerId: string;
  canEdit: boolean;
  people: ReadonlyMap<string, string>;
  activePeople: readonly CreationPerson[];
};

export type LetterSource = 'workspace' | 'edo';
export type LetterFile = { id: string; name: string; size: number | null };
export type Letter = {
  id: string;
  source: LetterSource;
  title: string;
  number: string;
  sender: string;
  date: string;
  dueAt: string;
  status: string;
  version: number;
  files: LetterFile[];
  notes: string;
  canAssign: boolean;
  requiresFiles: boolean;
  assignees: { id: string; name: string }[];
  taskId?: string;
  canOpenTask?: boolean;
  overdue?: boolean;
  result?: string;
};

export type LetterPage = { items: Letter[]; next: number | null; total: number };

export const letterFilters = {
  workspace: [
    ['all', 'Все письма'], ['unassigned', 'Без поручения'], ['active', 'На исполнении'],
    ['review', 'На проверке'], ['completed', 'Исполненные'], ['overdue', 'Просроченные'],
  ],
  edo: [
    ['all', 'Все письма'], ['unread', 'Не просмотрено'], ['in_progress', 'В работе'],
    ['completed', 'Выполнено'], ['confirmed', 'Подтверждено'],
  ],
} as const;

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function readFiles(value: unknown, source: LetterSource): LetterFile[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(file => {
    const id = text(file?.id);
    const name = text(file?.name).split('/').pop();
    const size = source === 'edo' ? file?.size : file?.byteSize;
    return id && name && integer(size) ? [{ id, name, size: source === 'edo' && !size ? null : size }] : [];
  });
}

function readLetter(source: LetterSource, value: unknown, detailFiles?: unknown): Letter {
  const item = value as Record<string, unknown> | null;
  if (!item || typeof item !== 'object') throw new Error('Invalid incoming letter');
  if (source === 'edo') {
    if (!integer(item.id) || !item.id || !integer(item.version) || !item.version) throw new Error('Invalid EDO letter');
    const statuses: Record<number, string> = { 1: 'in_progress', 2: 'executed', 3: 'confirmed' };
    const assignees = Array.isArray(item.assignments) ? [...item.assignments]
      .sort((first, second) => (first?.queue ?? 0) - (second?.queue ?? 0))
      .flatMap(entry => integer(entry?.user_id)
        ? [{ id: text(entry.employee_id) || 'edo:' + entry.user_id, name: '' }] : []) : [];
    return {
      source, id: String(item.id), version: item.version, number: text(item.in_num) || String(item.id),
      title: text(item.description) || text(item.organization) || 'Входящее письмо',
      sender: text(item.organization), date: text(item.in_date), dueAt: text(item.deadline),
      status: item.status === null ? 'unread' : typeof item.status === 'number' ? statuses[item.status] ?? 'unknown' : 'unknown',
      files: readFiles(item.attachments, source), canAssign: false, requiresFiles: false,
      assignees, notes: text(item.comment), overdue: item.overdue === true, result: text(item.result),
    };
  }
  if (!text(item.id) || !integer(item.revision) || !item.revision) throw new Error('Invalid Workspace letter');
  const execution = item.execution as Record<string, unknown> | null | undefined;
  const assignee = text(execution?.assigneeId);
  return {
    source, id: text(item.id), version: item.revision, number: text(item.number),
    title: text(item.subject) || 'Входящее письмо', sender: text(item.sender),
    date: text(item.receivedAt) || text(item.registeredAt) || text(item.addedAt), dueAt: text(execution?.dueAt),
    status: execution ? text(execution.status) || 'unknown' : 'unassigned',
    files: readFiles(detailFiles, source), canAssign: item.canAssign === true && !execution,
    requiresFiles: item.filesExpected === true,
    assignees: assignee ? [{ id: assignee, name: text(execution?.assigneeName) }] : [],
    taskId: text(execution?.taskId) || undefined, canOpenTask: item.canOpenTask === true, notes: '',
  };
}

export function readLetterDetail(source: LetterSource, id: string, value: unknown): Letter {
  const response = value as { data?: unknown; document?: unknown; files?: unknown } | null;
  const letter = source === 'workspace'
    ? readLetter(source, response?.document, response?.files)
    : readLetter(source, response?.data);
  if (letter.id !== id) throw new Error('Unexpected incoming letter');
  return letter;
}

export function readLetterPage(source: LetterSource, value: unknown): LetterPage {
  const response = value as {
    documents?: unknown; total?: unknown; offset?: unknown; limit?: unknown;
    data?: unknown; meta?: { total?: unknown; page?: unknown; limit?: unknown };
  } | null;
  const documents = source === 'workspace' ? response?.documents : response?.data;
  const page = source === 'workspace' ? response?.offset : response?.meta?.page;
  const limit = source === 'workspace' ? response?.limit : response?.meta?.limit;
  const total = source === 'workspace' ? response?.total : response?.meta?.total;
  if (!Array.isArray(documents) || !integer(page) || !integer(limit) || !limit || !integer(total) ||
      (source === 'edo' && !page)) throw new Error('Invalid incoming letter page');
  const end = source === 'workspace' ? page + limit : page * limit;
  return {
    items: documents.map(item => readLetter(source, item)), total,
    next: end < total && documents.length ? source === 'workspace' ? end : page + 1 : null,
  };
}

export function mayActOnEdo(letter: Letter, viewerId: string, canEdit: boolean) {
  return letter.source === 'edo' && canEdit && Boolean(viewerId) &&
    (letter.status === 'unread' || letter.status === 'in_progress') &&
    letter.assignees.some(person => person.id === viewerId);
}
