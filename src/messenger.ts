import { request } from './api';

export type Chat = {
  id: string;
  title: string;
  kind: string;
  preview: string;
  time: string;
  unread: number;
  canSend: boolean;
  isMember: boolean;
};

export type Messenger = {
  chats: Chat[];
  people: ReadonlyMap<string, string>;
  pinned: readonly string[];
  archived: ReadonlySet<string>;
};

export type ChatUpdate = Partial<Pick<Chat, 'preview' | 'time' | 'unread' | 'canSend'>>;

export type MessageAttachment = { id: string; fileName: string; byteSize: number };

export type Message = {
  id: string;
  authorId: string;
  body: string;
  time: string;
  own: boolean;
  system: boolean;
  readByRecipient: boolean;
  files: MessageAttachment[];
};

export type MessagePage = { messages: Message[]; hasOlder: boolean };
export const messageLengthLimit = 20_000;

export function mergeRecentMessages(previous: MessagePage | null, recent: MessagePage): MessagePage {
  if (!previous || !recent.hasOlder) return recent;
  const ids = new Set(recent.messages.map(message => message.id));
  const firstCommon = previous.messages.findIndex(message => ids.has(message.id));
  if (firstCommon <= 0) return recent;
  return { messages: [...previous.messages.slice(0, firstCommon), ...recent.messages], hasOlder: previous.hasOlder };
}

function stringIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}

export function readMessenger(data: {
  chats?: unknown;
  currentUser?: { id?: string };
  personalPreferences?: { pinnedChatIds?: unknown; archivedChatIds?: unknown };
}, people: ReadonlyMap<string, string>): Messenger {
  const chats: Chat[] = [];
  if (Array.isArray(data.chats)) {
    for (const chat of data.chats) {
      if (typeof chat?.id !== 'string' || typeof chat.title !== 'string' ||
        typeof chat.kind !== 'string' || typeof chat.preview !== 'string' || typeof chat.time !== 'string') continue;
      const members = Array.isArray(chat.members)
        ? stringIds(chat.members.map((member: { userId?: unknown } | null) => member?.userId)) : [];
      const currentUserId = data.currentUser?.id;
      const peerId = chat.kind === 'direct' && currentUserId ? members.find(id => id !== currentUserId) : undefined;
      chats.push({
        id: chat.id,
        title: (peerId && people.get(peerId)) || chat.title,
        kind: chat.kind,
        preview: chat.preview,
        time: chat.time,
        unread: Number.isSafeInteger(chat.unread) && chat.unread > 0 ? chat.unread : 0,
        canSend: chat.permissions?.sendMessages === true,
        isMember: typeof currentUserId === 'string' && members.includes(currentUserId),
      });
    }
  }
  return {
    chats,
    people,
    pinned: stringIds(data.personalPreferences?.pinnedChatIds),
    archived: new Set(stringIds(data.personalPreferences?.archivedChatIds)),
  };
}

function readMessage(value: unknown, chatId: string, files: ReadonlyMap<string, MessageAttachment[]>): Message {
  const message = value as Record<string, unknown> | null | undefined;
  if (typeof message?.id !== 'string' || message.chatId !== chatId ||
    typeof message.authorId !== 'string' || typeof message.body !== 'string' || typeof message.time !== 'string') {
    throw new Error('Invalid Workspace message');
  }
  return {
    id: message.id, authorId: message.authorId, body: message.body, time: message.time,
    own: message.own === true, system: typeof message.systemKind === 'string',
    readByRecipient: message.readByRecipient === true, files: files.get(message.id) ?? [],
  };
}

export function loadMessages(origin: string, token: string, chatId: string, before?: string): Promise<MessagePage> {
  const path = '/chats/' + encodeURIComponent(chatId) + '/messages?limit=15';
  return request(origin, before ? path + '&before=' + encodeURIComponent(before) : path, {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => {
    const page = await response.json();
    if (!Array.isArray(page?.messages) || typeof page.hasOlder !== 'boolean') {
      throw new Error('Invalid Workspace message page');
    }
    const files = new Map<string, MessageAttachment[]>();
    if (Array.isArray(page.attachments)) {
      for (const file of page.attachments) {
        if (file?.ownerType !== 'message' || typeof file.ownerId !== 'string' ||
          typeof file.id !== 'string' || typeof file.fileName !== 'string' ||
          !Number.isSafeInteger(file.byteSize) || file.byteSize < 0) continue;
        const attachments = files.get(file.ownerId) ?? [];
        attachments.push({ id: file.id, fileName: file.fileName, byteSize: file.byteSize });
        files.set(file.ownerId, attachments);
      }
    }
    const messages = page.messages.map((message: unknown) => readMessage(message, chatId, files));
    return { messages, hasOlder: page.hasOlder && messages.length > 0 };
  });
}

export function markChatRead(origin: string, token: string, chatId: string): Promise<void> {
  return request(origin, '/chats/' + encodeURIComponent(chatId) + '/read', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
  }, async () => {});
}

export function sendMessage(origin: string, token: string, chatId: string, body: string): Promise<Message> {
  return request(origin, '/chats/' + encodeURIComponent(chatId) + '/messages', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body }),
  }, async response => readMessage(await response.json(), chatId, new Map()));
}
