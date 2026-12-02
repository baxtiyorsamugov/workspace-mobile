import { request } from './api';

type ChecklistItem = { id: string; title: string; isCompleted: boolean };
type TaskParticipant = { userId: string; role: string };
export type TaskViewer = { id: string; role?: string; jobTitle?: string };

export const returnReasons = [
  { code: 'corrections_required', label: 'Нужны исправления' },
  { code: 'incomplete_result', label: 'Результат неполный' },
  { code: 'requirements_not_met', label: 'Требования не выполнены' },
  { code: 'other', label: 'Другая причина' },
] as const;

export type ReturnReason = (typeof returnReasons)[number]['code'];
export type TaskAction =
  | { kind: 'start' }
  | { kind: 'check'; itemId: string; isCompleted: boolean }
  | { kind: 'submit'; resultText: string }
  | { kind: 'accept' }
  | { kind: 'return'; reasonCode: ReturnReason; reasonText: string };

export type Task = {
  id: string;
  title: string;
  description: string;
  project: string;
  dueAt: string | null;
  status: string;
  priority: string;
  authorId: string | null;
  assigneeId: string | null;
  participants: TaskParticipant[];
  checklist: ChecklistItem[];
  resultText: string | null;
  latestReturn: { reasonCode: string; reasonText: string | null } | null;
};

export type TaskEvent = {
  id: string;
  kind: string;
  occurredAt: string;
  actorName?: string | null;
  oldDueAt?: string | null;
  dueAt?: string | null;
  oldStatus?: string | null;
  status?: string | null;
  reasonCode?: string | null;
  reason?: string | null;
};

export type TaskHistoryPage = {
  events: TaskEvent[];
  historyComplete: boolean;
  nextOffset: number | null;
};

function isTask(value: unknown): value is Pick<Task, 'id' | 'title' | 'description' | 'project' | 'dueAt' | 'status' | 'priority'> {
  if (!value || typeof value !== 'object') return false;
  const task = value as Record<string, unknown>;
  return typeof task.id === 'string' && typeof task.title === 'string' &&
    typeof task.description === 'string' && typeof task.project === 'string' &&
    typeof task.status === 'string' && typeof task.priority === 'string' &&
    (task.dueAt === null || typeof task.dueAt === 'string');
}

export function readTasks(value: unknown): Task[] {
  if (!Array.isArray(value)) throw new Error('Invalid Workspace task response');
  return value.map(readTask);
}

function readTask(value: unknown): Task {
  if (!isTask(value)) throw new Error('Invalid Workspace task response');
  const { id, title, description, project, status, priority, dueAt } = value;
  const { authorId, assigneeId, participants, checklist, resultText, latestReturn } = value as Partial<Task>;
  return {
    id, title, description, project, status, priority, dueAt,
    authorId: typeof authorId === 'string' ? authorId : null,
    assigneeId: typeof assigneeId === 'string' ? assigneeId : null,
    participants: Array.isArray(participants) ? participants
      .filter(entry => entry && typeof entry.userId === 'string' && typeof entry.role === 'string')
      .map(({ userId, role }) => ({ userId, role })) : [],
    checklist: Array.isArray(checklist) ? checklist
      .filter(entry => entry && typeof entry.id === 'string' &&
        typeof entry.title === 'string' && typeof entry.isCompleted === 'boolean')
      .map(({ id, title, isCompleted }) => ({ id, title, isCompleted })) : [],
    resultText: typeof resultText === 'string' ? resultText : null,
    latestReturn: latestReturn && typeof latestReturn.reasonCode === 'string'
      ? { reasonCode: latestReturn.reasonCode, reasonText: typeof latestReturn.reasonText === 'string'
        ? latestReturn.reasonText : null } : null,
  };
}

export function taskActionAccess(task: Task, viewer: TaskViewer | null) {
  const isAuthor = viewer !== null && task.authorId === viewer.id;
  const isAssignee = viewer !== null && (task.assigneeId === viewer.id ||
    task.participants.some(entry => entry.userId === viewer.id && entry.role === 'co_assignee'));
  // The platform's chairman position grants visibility. Edit rights still come from participation.
  const chairmanPosition = '"yuksalish" harakati raisi, qonunchilik palatasi qo\'mita raisi';
  const canManage = isAuthor || viewer?.role === 'admin' || viewer?.role === 'superadmin' ||
    (viewer?.role === 'manager' && viewer.jobTitle !== undefined &&
      viewer.jobTitle.trim().toLowerCase() !== chairmanPosition);
  const canEdit = isAssignee || canManage;
  return {
    start: canEdit && task.status === 'new',
    check: canEdit,
    submit: isAssignee && ['new', 'in_progress', 'overdue'].includes(task.status),
    accept: isAuthor && task.status === 'awaiting_review',
    return: canManage && task.status === 'awaiting_review',
  };
}

export function applyTaskAction(origin: string, token: string, taskId: string, action: TaskAction): Promise<Task> {
  let path: string;
  let payload: object | undefined;
  switch (action.kind) {
    case 'start':
      path = '/status';
      payload = { status: 'in_progress' };
      break;
    case 'check':
      path = '/checklist/' + encodeURIComponent(action.itemId);
      payload = { isCompleted: action.isCompleted };
      break;
    case 'submit':
      path = '/submit-result';
      payload = { resultText: action.resultText };
      break;
    case 'accept':
      path = '/accept-result';
      break;
    case 'return':
      path = '/return-for-revision';
      payload = { reasonCode: action.reasonCode, reasonText: action.reasonText };
      break;
  }
  return request(origin, '/tasks/' + encodeURIComponent(taskId) + path, {
    method: action.kind === 'check' || action.kind === 'start' ? 'PATCH' : 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
  }, async response => {
    const task = readTask(await response.json());
    if (task.id !== taskId) throw new Error('Invalid Workspace task identifier');
    return task;
  });
}

export function loadTaskHistory(origin: string, token: string, id: string, offset: number): Promise<TaskHistoryPage> {
  return request(origin, '/tasks/' + encodeURIComponent(id) + '/history?offset=' + offset, {
    headers: { Authorization: 'Bearer ' + token },
  }, async (response) => {
    const page = await response.json();
    if (!Array.isArray(page?.events) || typeof page.historyComplete !== 'boolean' ||
        (page.nextOffset != null && (!Number.isInteger(page.nextOffset) || page.nextOffset <= offset))) {
      throw new Error('Invalid Workspace task history response');
    }
    const events: TaskEvent[] = page.events;
    if (!events.every(event => event && typeof event.id === 'string' && typeof event.kind === 'string' &&
        typeof event.occurredAt === 'string')) throw new Error('Invalid Workspace task event');
    return { events, historyComplete: page.historyComplete, nextOffset: page.nextOffset ?? null };
  });
}
