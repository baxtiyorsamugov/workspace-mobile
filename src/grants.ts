import { request } from './api';
import type { DraftFile } from './CreationFields';
import { uploadGrantFiles } from './grantUpload';

export const grantStatuses = {
  launch_review: 'Разрешение запуска',
  launch_revision: 'Уточнение запуска',
  launch_rejected: 'Запуск отклонён',
  in_progress: 'В работе',
  needs_revision: 'На доработке',
  author_review: 'Проверка постановщика',
  leader_review: 'Проверка руководителя',
  chair_review: 'Проверка председателя',
  completed: 'Завершена',
} as const;

export const grantActions = {
  approve_launch: { label: 'Разрешить запуск' },
  return_launch: { label: 'Вернуть запуск на уточнение', field: 'Причина возврата' },
  reject_launch: { label: 'Отклонить запуск', field: 'Причина отклонения' },
  submit_launch: { label: 'Повторно запросить запуск' },
  submit: { label: 'Сдать результат', field: 'Результат' },
  approve: { label: 'Принять результат' },
  return: { label: 'Вернуть на доработку', field: 'Причина возврата' },
  extend_deadline: { label: 'Продлить срок', field: 'Причина продления', date: true, deadline: true },
  request_deadline: { label: 'Запросить продление', field: 'Причина продления', date: true, deadline: true },
  approve_deadline: { label: 'Одобрить продление', request: true, deadline: true },
  reject_deadline: { label: 'Отклонить продление', field: 'Причина отклонения', request: true, deadline: true },
  comment: { label: 'Добавить комментарий', field: 'Комментарий' },
} satisfies Record<string, { label: string; field?: string; date?: true; deadline?: true; request?: true }>;

export type GrantAction = keyof typeof grantActions;
export type GrantStatus = keyof typeof grantStatuses;

export type GrantWrite = {
  action: GrantAction | 'check';
  text?: string;
  itemId?: string;
  completed?: boolean;
  dueAt?: string;
  requestId?: string;
};

export type Grant = {
  id: string;
  title: string;
  status: GrantStatus;
  revision: number;
  allowedActions: string[];
  dueAt: string;
  assigneeId: string;
};

type ChecklistItem = { id: string; title: string; completed: boolean };
type GrantEvent = { id: string; action: string; actorUserId: string; text: string; createdAt: string; dueAt: string | null };
type Deadline = { id: string; requestedByUserId: string; dueAt: string; reason: string };

export type GrantDetail = Grant & {
  description: string;
  authorUserId: string | null;
  initiatorUserId: string;
  leaderUserId: string;
  chairUserId: string;
  coAssigneeIds: string[];
  resultText: string;
  checklist: ChecklistItem[];
  events: GrantEvent[];
  pendingDeadlineRequest: Deadline | null;
  attachments: { id: string; fileName: string }[];
};

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function readGrant(value: unknown): Grant | null {
  const grant = value as Partial<Grant> | null;
  if (typeof grant?.id !== 'string' || typeof grant.title !== 'string'
    || typeof grant.assigneeId !== 'string' || typeof grant.dueAt !== 'string'
    || typeof grant.status !== 'string' || !Object.hasOwn(grantStatuses, grant.status)
    || typeof grant.revision !== 'number' || !Number.isSafeInteger(grant.revision) || grant.revision < 1) return null;
  return {
    id: grant.id, title: grant.title, status: grant.status, revision: grant.revision,
    dueAt: grant.dueAt, assigneeId: grant.assigneeId, allowedActions: strings(grant.allowedActions),
  };
}

function readChecklist(value: unknown): ChecklistItem[] {
  if (!Array.isArray(value)) throw new Error('Invalid grant checklist');
  return value.flatMap((entry: unknown) => {
    const item = entry as Partial<ChecklistItem> | null;
    if (typeof item?.id !== 'string' || typeof item.title !== 'string' || typeof item.completed !== 'boolean') {
      throw new Error('Invalid grant checklist item');
    }
    return [{ id: item.id, title: item.title, completed: item.completed }];
  });
}

function readEvents(value: unknown): GrantEvent[] {
  if (!Array.isArray(value)) throw new Error('Invalid grant history');
  return value.flatMap((entry: unknown) => {
    const event = entry as Partial<GrantEvent> | null;
    return typeof event?.id === 'string' && typeof event.action === 'string' && typeof event.actorUserId === 'string'
      && typeof event.text === 'string' && typeof event.createdAt === 'string'
      ? [{ id: event.id, action: event.action, actorUserId: event.actorUserId,
        text: event.text, createdAt: event.createdAt, dueAt: typeof event.dueAt === 'string' ? event.dueAt : null }] : [];
  });
}

function readDeadline(value: unknown): Deadline | null {
  const row = value as Partial<Deadline> | null;
  return typeof row?.id === 'string' && typeof row.requestedByUserId === 'string'
    && typeof row.dueAt === 'string' && typeof row.reason === 'string'
    ? { id: row.id, requestedByUserId: row.requestedByUserId, dueAt: row.dueAt, reason: row.reason } : null;
}

function readDetail(value: unknown, id: string): GrantDetail {
  const grant = readGrant(value);
  const detail = value as Partial<GrantDetail> | null;
  if (!grant || grant.id !== id || typeof detail?.description !== 'string' || typeof detail.resultText !== 'string'
    || typeof detail.initiatorUserId !== 'string' || typeof detail.leaderUserId !== 'string'
    || typeof detail.chairUserId !== 'string') throw new Error('Invalid grant detail');
  return {
    ...grant, description: detail.description, resultText: detail.resultText, initiatorUserId: detail.initiatorUserId,
    leaderUserId: detail.leaderUserId, chairUserId: detail.chairUserId,
    authorUserId: typeof detail.authorUserId === 'string' ? detail.authorUserId : null,
    coAssigneeIds: strings(detail.coAssigneeIds), checklist: readChecklist(detail.checklist), events: readEvents(detail.events),
    pendingDeadlineRequest: readDeadline(detail.pendingDeadlineRequest),
    attachments: Array.isArray(detail.attachments) ? detail.attachments.flatMap(file =>
      typeof file?.id === 'string' && typeof file.fileName === 'string' ? [{ id: file.id, fileName: file.fileName }] : []) : [],
  };
}

export function loadGrants(origin: string, token: string): Promise<Grant[]> {
  return request(origin, '/grants', {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => {
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid grants list');
    return data.map(readGrant).filter((grant): grant is Grant => grant !== null);
  });
}

export function loadGrant(origin: string, token: string, id: string): Promise<GrantDetail> {
  return request(origin, '/grants/' + encodeURIComponent(id), {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => readDetail(await response.json(), id));
}

export function actOnGrant(origin: string, token: string, grant: Grant, change: GrantWrite): Promise<GrantDetail> {
  return request(origin, '/grants/' + encodeURIComponent(grant.id) + '/actions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...change, expectedRevision: grant.revision }),
  }, async response => {
    const result = readDetail(await response.json(), grant.id);
    if (result.revision <= grant.revision) throw new Error('Invalid grant action revision');
    return result;
  });
}

export function parseGrantDate(value: string): Date | null {
  const match = /^([0-9]{2})\.([0-9]{2})\.([0-9]{4}) ([0-9]{2}):([0-9]{2})$/.exec(value.trim());
  if (!match) return null;
  const [, day, month, year, hour, minute] = match.map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    && date.getHours() === hour && date.getMinutes() === minute ? date : null;
}

export type GrantCreation = {
  requestId: string;
  title: string;
  description: string;
  dueAt: string;
  assigneeId: string;
  coAssigneeIds: string[];
  checklist: string[];
};

export type GrantRoute = { leaderUserId: string | null; chairUserId: string | null };

export function loadGrantRoute(origin: string, token: string): Promise<GrantRoute> {
  return request(origin, '/grants/settings', {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => {
    const result = await response.json();
    return {
      leaderUserId: typeof result?.leaderUserId === 'string' ? result.leaderUserId : null,
      chairUserId: typeof result?.chairUserId === 'string' ? result.chairUserId : null,
    };
  });
}

export async function createGrant(origin: string, token: string, payload: GrantCreation, files: readonly DraftFile[]) {
  if (files.length) return readDetail(await uploadGrantFiles(origin, token, payload, files), payload.requestId);
  return request(origin, '/grants', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, async response => readDetail(await response.json(), payload.requestId));
}
