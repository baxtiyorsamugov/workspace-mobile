import type { CreationPerson } from './CreationFields';

export const stages = ['start', 'preparation', 'approval', 'success', 'failure'] as const;
export type ProjectStage = typeof stages[number];
export const currencies = ['UZS', 'USD', 'EUR'] as const;
type Currency = typeof currencies[number];
type ProjectStatus = 'new' | 'in_progress' | 'completed';

export const stageLabels: Readonly<Record<ProjectStage, string>> = {
  start: 'Начало', preparation: 'Подготовка', approval: 'Согласование', success: 'Успех', failure: 'Провал',
};

const transitions: Readonly<Record<ProjectStage, readonly ProjectStage[]>> = {
  start: ['preparation'],
  preparation: ['start', 'approval'],
  approval: ['preparation', 'success', 'failure'],
  success: ['approval'],
  failure: ['approval'],
};

type ProjectHistory = {
  id: string;
  actorUserId: string;
  fromStage: ProjectStage | null;
  toStage: ProjectStage;
  comment: string | null;
  createdAt: string;
};

export type ProjectInput = {
  code: string;
  title: string;
  description: string;
  managerUserId: string;
  startDate: string | null;
  endDate: string | null;
  budget: number;
  spentBudget: number;
  currency: Currency;
};

export type RegisterProject = ProjectInput & {
  id: string;
  status: ProjectStatus;
  stage: ProjectStage;
  updatedAt: string;
  canEdit: boolean;
  canMove: boolean;
  chatId: string | null;
  history: readonly ProjectHistory[];
};

export type ProjectRegister = {
  items: readonly RegisterProject[] | null;
  people: ReadonlyMap<string, string>;
  activePeople: readonly CreationPerson[];
  labels: Readonly<Record<ProjectStage, string>>;
  viewerId: string;
  canCreate: boolean;
  canEdit: boolean;
  isAdministrator: boolean;
  canManageWorkflow: boolean;
};

export type RegisterFilter = 'active' | 'completed' | 'all';

function isStage(value: unknown): value is ProjectStage {
  return stages.some(stage => stage === value);
}

export function readProjectLabels(workflow: unknown): ProjectRegister['labels'] {
  if (!workflow || typeof workflow !== 'object' || !('nodes' in workflow) || !Array.isArray(workflow.nodes)) return stageLabels;
  const labels = { ...stageLabels };
  for (const node of workflow.nodes) {
    const id: unknown = node?.id;
    if (isStage(id) && typeof node.label === 'string' && node.label.trim()) labels[id] = node.label.trim();
  }
  return labels;
}

function readHistory(value: unknown): ProjectHistory[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is ProjectHistory =>
    typeof row?.id === 'string' && typeof row.actorUserId === 'string' &&
    (row.fromStage === null || isStage(row.fromStage)) && isStage(row.toStage) &&
    (row.comment === null || typeof row.comment === 'string') && typeof row.createdAt === 'string' &&
    Number.isFinite(Date.parse(row.createdAt))
  ).sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

export function readRegisterProject(value: unknown): RegisterProject | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<RegisterProject>;
  if (typeof row.id !== 'string' || !row.id || typeof row.code !== 'string' ||
      typeof row.title !== 'string' || typeof row.managerUserId !== 'string' || !isStage(row.stage) ||
      !currencies.some(currency => row.currency === currency) ||
      !['new', 'in_progress', 'completed'].some(status => row.status === status) ||
      typeof row.budget !== 'number' || typeof row.spentBudget !== 'number' ||
      !Number.isInteger(row.budget) || !Number.isInteger(row.spentBudget) ||
      typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))) return null;
  return {
    ...row as RegisterProject,
    description: typeof row.description === 'string' ? row.description : '',
    startDate: isProjectDate(row.startDate) ? row.startDate : null,
    endDate: isProjectDate(row.endDate) ? row.endDate : null,
    canEdit: row.canEdit === true, canMove: row.canMove === true,
    chatId: typeof row.chatId === 'string' ? row.chatId : null,
    history: readHistory(row.history),
  };
}

export function readRegisterProjects(value: unknown): RegisterProject[] | null {
  if (!Array.isArray(value)) return null;
  const projects = value.map(readRegisterProject);
  return projects.every(project => project !== null) ? projects : null;
}

export function allowedProjectStages(project: RegisterProject, access: ProjectRegister): readonly ProjectStage[] {
  if (!access.canEdit || !project.canMove) return [];
  return access.isAdministrator ? stages.filter(stage => stage !== project.stage) : transitions[project.stage];
}

function normalized(value: string) {
  return value.trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
}

export function filterRegisterProjects(
  items: readonly RegisterProject[], filter: RegisterFilter, query: string, people: ReadonlyMap<string, string>,
) {
  const terms = normalized(query).split(/\s+/).filter(Boolean);
  return items.filter(project => {
    if (filter !== 'all' && (filter === 'completed') !== (project.status === 'completed')) return false;
    if (!terms.length) return true;
    const text = normalized([project.code, project.title, project.description, people.get(project.managerUserId)].join(' '));
    return terms.every(term => text.includes(term));
  }).sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

function isProjectDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export type ProjectDraft = Omit<ProjectInput, 'startDate' | 'endDate' | 'budget' | 'spentBudget'> & {
  startDate: string; endDate: string; budget: string; spentBudget: string;
};

export function projectDraft(project: RegisterProject | undefined, viewerId: string): ProjectDraft {
  return {
    code: project?.code ?? '', title: project?.title ?? '', description: project?.description ?? '',
    managerUserId: project?.managerUserId ?? viewerId, currency: project?.currency ?? 'UZS',
    startDate: project?.startDate ?? '', endDate: project?.endDate ?? '',
    budget: project ? String(project.budget) : '', spentBudget: project ? String(project.spentBudget) : '',
  };
}

export function validateProjectDraft(draft: ProjectDraft, activePeople: readonly CreationPerson[]): ProjectInput {
  const code = draft.code.trim();
  const title = draft.title.trim();
  if (!code || code.length > 48) throw new Error('Введите код проекта до 48 символов.');
  if (!title || title.length > 240) throw new Error('Введите название проекта до 240 символов.');
  if (draft.description.length > 20_000) throw new Error('Описание может содержать до 20 000 символов.');
  if (!activePeople.some(person => person.id === draft.managerUserId)) throw new Error('Выберите действующего ответственного.');
  const startDate = draft.startDate.trim();
  const endDate = draft.endDate.trim();
  if ((startDate && !isProjectDate(startDate)) || (endDate && !isProjectDate(endDate))) {
    throw new Error('Введите даты в формате ГГГГ-ММ-ДД.');
  }
  if (startDate && endDate && endDate < startDate) throw new Error('Дата окончания должна быть не раньше даты начала.');
  const parseAmount = (value: string) => {
    const digits = value.trim();
    if (!/^\d*$/.test(digits) || !Number.isSafeInteger(Number(digits))) {
      throw new Error('Введите целые неотрицательные суммы без разделителей.');
    }
    return Number(digits);
  };
  const budget = parseAmount(draft.budget);
  const spentBudget = parseAmount(draft.spentBudget);
  if (spentBudget > budget) throw new Error('Расходы не могут превышать бюджет.');
  return { code, title, description: draft.description.trim(), managerUserId: draft.managerUserId,
    startDate: startDate || null, endDate: endDate || null, budget, spentBudget, currency: draft.currency };
}
