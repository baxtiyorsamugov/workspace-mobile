import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarizeHome } from '../src/homeSummary.ts';

const now = Date.parse('2026-12-12T10:00:00Z');
const task = (id, patch = {}) => ({
  id, title: id, assigneeId: 'me', participants: [], dueAt: null, status: 'in_progress', priority: 'normal', ...patch,
});

test('Home prioritizes actionable tasks assigned to the viewer and preserves the source order', () => {
  const tasks = [
    task('review', { status: 'awaiting_review', dueAt: '2026-12-10T10:00:00Z', priority: 'urgent' }),
    task('completed', { status: 'completed' }),
    task('other', { assigneeId: 'colleague', participants: [{ userId: 'me', role: 'watcher' }] }),
    task('due', { dueAt: '2026-12-13T10:00:00Z' }),
    task('overdue', { assigneeId: 'colleague', participants: [{ userId: 'me', role: 'co_assignee' }], status: 'overdue' }),
    task('cancelled', { status: 'cancelled' }),
  ];
  const originalOrder = tasks.map(item => item.id);
  const summary = summarizeHome({ tasks, taskViewer: { id: 'me' }, notifications: [], messenger: null }, now);

  assert.equal(summary.taskCount, 3);
  assert.equal(summary.focus.id, 'overdue');
  assert.deepEqual(summary.nextTasks.map(item => item.id), ['due', 'review']);
  assert.deepEqual(tasks.map(item => item.id), originalOrder);
});

test('Home counts unread work and omits counters for unavailable modules', () => {
  const notifications = [
    { id: 'read', readAt: '2026-12-12T10:00:00Z', priority: 'urgent' },
    { id: 'action', requiresAction: true },
    { id: 'resolved', requiresAction: true, resolvedAt: '2026-12-12T10:00:00Z' },
    { id: 'attention', priority: 'attention' },
    { id: 'normal', priority: 'normal' },
  ];
  const messenger = {
    chats: [
      { id: 'active', isMember: true, unread: 4 },
      { id: 'archived', isMember: true, unread: 2 },
      { id: 'public', isMember: false, unread: 3 },
    ],
    archived: new Set(['archived']),
  };
  const summary = summarizeHome({ tasks: null, messenger, notifications }, now);

  assert.equal(summary.taskCount, null);
  assert.equal(summary.focus, undefined);
  assert.equal(summary.unreadMessages, 4);
  assert.equal(summary.unreadNotices, 4);
  assert.deepEqual(summary.important.map(item => item.id), ['action', 'attention']);
  assert.equal(summarizeHome({ tasks: [], messenger: null, notifications: [] }, now).unreadMessages, null);
});
