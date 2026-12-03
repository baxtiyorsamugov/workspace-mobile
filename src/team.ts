import { request } from './api';
import type { Task } from './tasks';

export const workdayLabels = {
  working: 'Работает',
  finished: 'Завершил рабочий день',
  approved_absence: 'Согласованное отсутствие',
  not_started: 'Не начал рабочий день',
  weekend_off: 'Выходной',
} as const;

type WorkdayStatus = keyof typeof workdayLabels;

export type TeamMember = {
  userId: string;
  name: string;
  jobTitle: string | null;
  status: WorkdayStatus;
  absenceKind: string | null;
};

export type TeamWorkday = { asOf: string; workingCount: number; members: TeamMember[] };

export function loadTeamWorkday(origin: string, token: string): Promise<TeamWorkday> {
  return request(origin, '/workday/team', {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => {
    const data = await response.json() as Partial<TeamWorkday> | null;
    if (typeof data?.asOf !== 'string' || !Number.isFinite(Date.parse(data.asOf)) ||
      typeof data.workingCount !== 'number' || !Number.isSafeInteger(data.workingCount) ||
      data.workingCount < 0 || !Array.isArray(data.members)) {
      throw new Error('Invalid team workday response');
    }
    const members = data.members.map(member => {
      if (typeof member?.userId !== 'string' || typeof member.name !== 'string' ||
        typeof member.status !== 'string' || !Object.hasOwn(workdayLabels, member.status)) {
        throw new Error('Invalid team member');
      }
      return {
        userId: member.userId, name: member.name, status: member.status,
        jobTitle: typeof member.jobTitle === 'string' ? member.jobTitle : null,
        absenceKind: typeof member.absenceKind === 'string' ? member.absenceKind : null,
      };
    });
    return { asOf: data.asOf, workingCount: data.workingCount, members };
  });
}

const activeStatuses = new Set(['new', 'in_progress', 'awaiting_review', 'overdue']);

export function teamTasks(tasks: readonly Task[], members: readonly TeamMember[], userId: string, now: number) {
  const active = tasks.filter(task => activeStatuses.has(task.status));
  const assigned = new Map<string, Task[]>();
  const overdue: Task[] = [];
  const teamIds = new Set(members.map(member => member.userId));
  for (const task of active) {
    if (!task.assigneeId || !teamIds.has(task.assigneeId)) continue;
    const rows = assigned.get(task.assigneeId) ?? [];
    rows.push(task);
    assigned.set(task.assigneeId, rows);
    const deadline = task.dueAt ? Date.parse(task.dueAt) : NaN;
    if (Number.isFinite(deadline) ? deadline < now : task.status === 'overdue') overdue.push(task);
  }
  const ownReview = active.filter(task => task.authorId === userId && task.status === 'awaiting_review');
  return { assigned, overdue, ownReview };
}
