import { request } from './api';
import type { CreationPerson } from './CreationFields';
import type { ProjectCreation } from './projectDocuments';

export const workStatuses = {
  planned: 'Запланировано',
  active: 'В работе',
  completed: 'Завершено',
  rejected: 'Отклонено',
  cancelled: 'Отменено',
} as const;

export type WorkStatus = keyof typeof workStatuses;

export type ProjectAccess = {
  viewerId: string;
  canEdit: boolean;
  canPublish: boolean;
  canCreate: boolean;
  canAssignManager: boolean;
  activePeople: readonly CreationPerson[];
  people: ReadonlyMap<string, string>;
};

type Named = { id: string; title: string; description: string };

export type Project = Named & {
  code: string;
  managerUserId: string;
  responsibleUserIds: string[];
  lifecycleStatus: 'active' | 'completed';
  accessStatus: 'open' | 'closed';
  startDate: string | null;
  endDate: string | null;
  budget: number;
  currency: string;
  canEdit: boolean;
  createdByUserId: string | null;
};

export type Workstream = Named & {
  projectId: string;
  startDate: string | null;
  endDate: string | null;
};

type WorkAction = {
  actorUserId: string;
  action: 'status' | 'comment';
  fromStatus: WorkStatus | null;
  toStatus: WorkStatus | null;
  comment: string | null;
  createdAt: string;
};

export type ProjectItem = Named & {
  projectId: string;
  workstreamId: string;
  kind: 'task' | 'event';
  status: WorkStatus;
  startsAt: string | null;
  dueAt: string | null;
  schedulePending: boolean;
  calendarEventId: string | null;
  assigneeUserIds: string[];
  actions: WorkAction[];
};

export type ProjectHub = { projects: Project[]; workstreams: Workstream[]; items: ProjectItem[] };

export type WorkChange = { status: WorkStatus; comment: string } | { comment: string } | { publish: true };

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
}

function status(value: unknown): WorkStatus | null {
  return typeof value === 'string' && Object.hasOwn(workStatuses, value) ? value as WorkStatus : null;
}

function rows<T>(value: unknown, parse: (entry: unknown) => T | null): T[] {
  if (!Array.isArray(value)) throw new Error('Invalid project collection');
  return value.map(parse).filter((entry): entry is T => entry !== null);
}

function readProject(value: unknown): Project | null {
  const p = value as Partial<Project> | null;
  if (typeof p?.id !== 'string' || typeof p.title !== 'string' || typeof p.code !== 'string'
    || typeof p.managerUserId !== 'string' || (p.lifecycleStatus !== 'active' && p.lifecycleStatus !== 'completed')
    || (p.accessStatus !== 'open' && p.accessStatus !== 'closed')
    || typeof p.budget !== 'number' || !Number.isSafeInteger(p.budget) || typeof p.currency !== 'string') return null;
  return {
    id: p.id, title: p.title, code: p.code, managerUserId: p.managerUserId,
    budget: p.budget, currency: p.currency, lifecycleStatus: p.lifecycleStatus, accessStatus: p.accessStatus,
    description: stringOrNull(p.description) ?? '', canEdit: p.canEdit === true,
    responsibleUserIds: strings(p.responsibleUserIds),
    createdByUserId: stringOrNull(p.createdByUserId),
    startDate: stringOrNull(p.startDate), endDate: stringOrNull(p.endDate),
  };
}

function readWorkstream(value: unknown): Workstream | null {
  const row = value as Partial<Workstream> | null;
  if (typeof row?.id !== 'string' || typeof row.title !== 'string' || typeof row.projectId !== 'string') return null;
  return {
    id: row.id, projectId: row.projectId, title: row.title, description: stringOrNull(row.description) ?? '',
    startDate: stringOrNull(row.startDate), endDate: stringOrNull(row.endDate),
  };
}

function readAction(value: unknown): WorkAction | null {
  const row = value as Partial<WorkAction> | null;
  if (typeof row?.actorUserId !== 'string' || typeof row.createdAt !== 'string'
    || (row.action !== 'status' && row.action !== 'comment')) return null;
  return {
    actorUserId: row.actorUserId, createdAt: row.createdAt, action: row.action,
    comment: stringOrNull(row.comment), fromStatus: status(row.fromStatus), toStatus: status(row.toStatus),
  };
}

function readProjectItem(value: unknown): ProjectItem | null {
  const row = value as Partial<ProjectItem> | null;
  if (typeof row?.id !== 'string' || typeof row.title !== 'string' || typeof row.projectId !== 'string'
    || typeof row.workstreamId !== 'string' || (row.kind !== 'task' && row.kind !== 'event')) return null;
  const workStatus = status(row.status);
  if (!workStatus) return null;
  return {
    id: row.id, title: row.title, projectId: row.projectId, workstreamId: row.workstreamId,
    kind: row.kind, status: workStatus, description: stringOrNull(row.description) ?? '',
    dueAt: stringOrNull(row.dueAt), startsAt: stringOrNull(row.startsAt),
    calendarEventId: stringOrNull(row.calendarEventId), schedulePending: row.schedulePending === true,
    assigneeUserIds: strings(row.assigneeUserIds), actions: Array.isArray(row.actions) ? rows(row.actions, readAction) : [],
  };
}

export function loadProjectHub(origin: string, token: string): Promise<ProjectHub> {
  return request(origin, '/project-hub', {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => {
    const data = await response.json();
    return {
      projects: rows(data?.projects, readProject),
      workstreams: rows(data?.workstreams, readWorkstream),
      items: rows(data?.items, readProjectItem),
    };
  });
}

export function changeProjectItem(origin: string, token: string, current: ProjectItem, change: WorkChange) {
  const itemPath = '/project-hub/projects/' + encodeURIComponent(current.projectId) +
    '/items/' + encodeURIComponent(current.id);
  const path = 'publish' in change ? '/publish' : 'status' in change ? '/status' : '/comments';
  const payload = 'publish' in change ? undefined : 'status' in change
    ? { ...change, expectedStatus: current.status } : change;
  return request(origin, itemPath + path, {
    method: 'status' in change ? 'PATCH' : 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
  }, async response => {
    const saved = readProjectItem(await response.json());
    if (!saved || saved.id !== current.id || saved.projectId !== current.projectId) {
      throw new Error('Invalid project work response');
    }
    return saved;
  });
}

export function createProject(origin: string, token: string, creation: ProjectCreation) {
  const { project, ...participants } = creation;
  return request(origin, '/project-hub/projects', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...project, ...participants }),
  }, async response => {
    const saved = readProject(await response.json());
    if (!saved) throw new Error('Invalid created project');
    return saved;
  });
}
