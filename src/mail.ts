export const mailFolders = [
  { id: 'inbox', title: 'Входящие', icon: 'tray' },
  { id: 'sent', title: 'Отправленные', icon: 'paperplane' },
  { id: 'starred', title: 'Избранное', icon: 'star' },
  { id: 'all', title: 'Вся почта', icon: 'tray.full' },
] as const;

export type MailFolder = (typeof mailFolders)[number]['id'];
export type MailAccount = {
  configured: boolean;
  accountId: string | null;
  email: string | null;
  reconnectRequired: boolean;
};

export type MailSummary = {
  id: string;
  threadId: string;
  subject: string;
  sender: string;
  recipients: string;
  receivedAt: string;
  snippet: string;
  unread: boolean;
};

export type MailFile = { id: string; fileName: string; sizeBytes: number };
export type MailMessage = MailSummary & { body: string; attachments: MailFile[] };
export type MailPage = { messages: MailSummary[]; next: string | null };
export type MailThread = { messages: MailMessage[]; truncated: boolean };

function providerId(value: unknown, maximum = 200): value is string {
  return typeof value === 'string' && value.length <= maximum && /^[A-Za-z0-9_-]+$/.test(value);
}

const text = (value: unknown) => typeof value === 'string' ? value : '';

export function mailConnectionProblem(status: number, detail: string) {
  if (status === 409 && detail === 'Сначала подключите свой Gmail') return 'disconnected';
  if (status === 401 && detail.startsWith('Подключите Gmail заново:')) return 'expired';
}

function readSummary(value: unknown): MailSummary {
  const mail = value as Record<string, unknown> | null;
  if (!mail || !providerId(mail.id) || !providerId(mail.threadId) || typeof mail.receivedAt !== 'string' ||
      !Number.isFinite(Date.parse(mail.receivedAt))) throw new Error('Invalid mail message');
  return {
    id: mail.id, threadId: mail.threadId, receivedAt: mail.receivedAt,
    subject: text(mail.subject).trim() || 'Без темы', sender: text(mail.sender).trim(),
    recipients: text(mail.recipients).trim(), snippet: text(mail.snippet), unread: mail.unread === true,
  };
}

export function readMailAccount(value: unknown): MailAccount {
  const item = value as Partial<MailAccount> | null;
  if (typeof item?.configured !== 'boolean') throw new Error('Invalid mail connection');
  return {
    configured: item.configured,
    accountId: text(item.accountId) || null,
    email: text(item.email) || null,
    reconnectRequired: item.reconnectRequired === true,
  };
}

export function readMailPage(value: unknown): MailPage {
  const page = value as { messages?: unknown; nextPageToken?: unknown } | null;
  if (!Array.isArray(page?.messages)) throw new Error('Invalid mail page');
  const next = text(page.nextPageToken);
  return { messages: page.messages.map(readSummary), next: next && next.length <= 2048 ? next : null };
}

export function readMailThread(value: unknown, threadId: string): MailThread {
  const thread = value as { messages?: unknown; truncated?: boolean } | null;
  if (!Array.isArray(thread?.messages)) throw new Error('Invalid mail thread');
  const messages = thread.messages.map(item => {
    const summary = readSummary(item);
    if (summary.threadId !== threadId) throw new Error('Unexpected mail thread');
    const attachments: MailFile[] = Array.isArray(item.attachments)
      ? item.attachments.filter((file: Partial<MailFile> | null) => providerId(file?.id, 2048) &&
          typeof file?.fileName === 'string' && file.fileName.trim() &&
          typeof file.sizeBytes === 'number' && Number.isSafeInteger(file.sizeBytes) && file.sizeBytes >= 0)
        .map(({ id, fileName, sizeBytes }: MailFile) => ({ id, fileName, sizeBytes })) : [];
    return { ...summary, body: text(item.body), attachments };
  });
  return { messages, truncated: thread.truncated === true };
}
