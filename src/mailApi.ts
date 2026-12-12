import { ApiError, request } from './api';
import { mailConnectionProblem, readMailAccount, readMailPage, readMailThread, type MailFolder } from './mail';

function mailboxOptions(token: string): RequestInit {
  return { headers: { Authorization: 'Bearer ' + token }, redirect: 'error', cache: 'no-store' };
}

export class MailConnectionIssue extends Error {
  constructor(public readonly kind: 'disconnected' | 'expired') {
    super('Gmail connection requires attention');
  }
}

// A provider error must reach the mail screen before Workspace handles its own 401s.
export async function withMailConnection<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (failure) {
    if (failure instanceof ApiError) {
      const issue = mailConnectionProblem(failure.status, failure.detail);
      if (issue) throw new MailConnectionIssue(issue);
    }
    throw failure;
  }
}

export function loadMailAccount(origin: string, token: string) {
  return request(origin, '/mail/connection', mailboxOptions(token), async response => readMailAccount(await response.json()));
}

export function loadMailPage(origin: string, token: string, folder: MailFolder, query: string, page: string) {
  return withMailConnection(() => request(origin, '/mail/messages/search', {
    ...mailboxOptions(token),
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ folder, query, page }),
  }, async response => readMailPage(await response.json()), 30_000));
}

export function loadMailThread(origin: string, token: string, id: string) {
  return withMailConnection(() => request(origin, '/mail/threads/' + encodeURIComponent(id), mailboxOptions(token),
    async response => readMailThread(await response.json(), id), 30_000));
}

export function mailFilePath(messageId: string, attachmentId: string) {
  return '/mail/messages/' + encodeURIComponent(messageId) + '/files/' + encodeURIComponent(attachmentId);
}
