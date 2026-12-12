import type { Task } from './tasks';
import type { Workspace } from './workspace';

function deadline(task: Task) {
  const time = task.dueAt ? Date.parse(task.dueAt) : NaN;
  return Number.isFinite(time) ? time : Infinity;
}

export function summarizeHome(workspace: Workspace, now: number) {
  const userId = workspace.taskViewer?.id;
  const tasks = workspace.tasks && userId ? workspace.tasks.filter(task =>
    task.status !== 'completed' && task.status !== 'cancelled' &&
    (task.assigneeId === userId || task.participants.some(person => person.userId === userId && person.role === 'co_assignee')),
  ) : null;

  const urgent = (task: Task) => task.status !== 'awaiting_review'
    && (task.status === 'overdue' || deadline(task) < now || task.priority === 'urgent');
  tasks?.sort((first, second) => Number(urgent(second)) - Number(urgent(first))
    || Number(first.status === 'awaiting_review') - Number(second.status === 'awaiting_review')
    || deadline(first) - deadline(second)
    || first.title.localeCompare(second.title, 'ru'));

  const unread = workspace.notifications.filter(item => !item.readAt);
  const messages = workspace.messenger;
  const unreadMessages = messages ? messages.chats.reduce((count, chat) =>
    count + (chat.isMember && !messages.archived.has(chat.id) ? chat.unread : 0), 0) : null;

  return {
    taskCount: tasks?.length ?? null,
    focus: tasks?.[0],
    nextTasks: tasks?.slice(1, 4) ?? [],
    unreadMessages,
    unreadNotices: unread.length,
    important: unread.filter(item => (item.requiresAction && !item.resolvedAt)
      || item.priority === 'urgent' || item.priority === 'attention').slice(0, 3),
  };
}
