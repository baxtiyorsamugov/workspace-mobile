import { request } from './api';

export type WorkspaceNotification = {
  id: string;
  title: string;
  body: string;
  section: string;
  kind: string;
  priority: string;
  entityId: string | null;
  occurredAt: string;
  readAt: string | null;
  resolvedAt: string | null;
  requiresAction: boolean;
};

export function readNotifications(value: unknown): WorkspaceNotification[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): WorkspaceNotification[] => {
    if (typeof item?.id !== 'string' || typeof item.title !== 'string' ||
      typeof item.body !== 'string' || typeof item.section !== 'string' ||
      typeof item.occurredAt !== 'string' || !Number.isFinite(Date.parse(item.occurredAt))) return [];
    return [{
      id: item.id, title: item.title, body: item.body, section: item.section, occurredAt: item.occurredAt,
      kind: typeof item.kind === 'string' ? item.kind : '',
      priority: typeof item.priority === 'string' ? item.priority : 'normal',
      entityId: typeof item.entityId === 'string' ? item.entityId : null,
      readAt: typeof item.readAt === 'string' ? item.readAt : null,
      resolvedAt: typeof item.resolvedAt === 'string' ? item.resolvedAt : null,
      requiresAction: item.requiresAction === true,
    }];
  }).sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
}

export function needsAction(notification: WorkspaceNotification): boolean {
  return notification.requiresAction && notification.resolvedAt === null;
}

export function markNotificationRead(origin: string, token: string, id: string): Promise<WorkspaceNotification> {
  return request(origin, '/notifications/' + encodeURIComponent(id) + '/read', {
    method: 'PATCH', headers: { Authorization: 'Bearer ' + token },
  }, async response => {
    const updated = readNotifications([await response.json()])[0];
    if (updated?.id !== id || !updated.readAt) throw new Error('Invalid Workspace notification response');
    return updated;
  });
}

export function markAllNotificationsRead(origin: string, token: string): Promise<void> {
  return request(origin, '/notifications/read-all', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
  }, async () => {});
}
