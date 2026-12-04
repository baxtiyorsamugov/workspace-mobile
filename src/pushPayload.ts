const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function pushNotificationId(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('workspaceNotificationId' in data)) return;
  const id = data.workspaceNotificationId;
  return typeof id === 'string' && uuid.test(id) ? id.toLowerCase() : undefined;
}
