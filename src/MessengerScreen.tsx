import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSectionBack } from './EdgeBack';
import { ApiError } from './api';
import { downloadChatAttachment } from './messageAttachment';
import {
  loadMessages, markChatRead, mergeRecentMessages, messageLengthLimit, sendMessage,
  type Chat, type ChatUpdate, type Message, type MessageAttachment, type MessagePage, type Messenger,
} from './messenger';
import { useFullWorkspaceRecord } from './fullWorkspaceRecord';
import { colors, layout } from './theme';
import { createTemporaryDocument, discardTemporaryDocument, shareTemporaryDocument } from './temporaryDocument';
import type { AuthorizedRequest } from './workspace';
import type { WorkspaceSnapshot } from './workspaceEvents';
import type { WorkspaceUpdate } from './workspaceSocket';

type Props = {
  messenger: Messenger;
  disabled: boolean;
  refreshing: boolean;
  request: AuthorizedRequest;
  refresh: () => void;
  onChatUpdate: (id: string, patch: ChatUpdate) => void;
  error: string;
  liveUpdate?: WorkspaceSnapshot;
  target?: { id: string | null };
  covered: boolean;
};

function MessageBubble({ message, author, onAttachment, activeAttachment, disabled }: {
  message: Message; author?: string; onAttachment: (attachment: MessageAttachment) => void;
  activeAttachment?: string; disabled: boolean;
}) {
  if (message.system) return <Text style={styles.systemMessage}>{message.body}</Text>;
  return (
    <View style={[styles.bubble, message.own && styles.ownBubble]}>
      {!message.own && <Text style={styles.author}>{author ?? 'Сотрудник'}</Text>}
      {!!message.body && <Text selectable style={styles.body}>{message.body}</Text>}
      {message.files.map(file => (
        <Pressable key={file.id} accessibilityRole="button" accessibilityLabel={'Открыть файл ' + file.fileName}
          accessibilityState={{ busy: activeAttachment === file.id, disabled }}
          disabled={disabled} onPress={() => onAttachment(file)}
          style={({ pressed }) => [styles.attachment, pressed && styles.pressed]}>
          {activeAttachment === file.id ? <ActivityIndicator color={colors.link} /> :
            <SymbolView name="arrow.down.document" size={17} tintColor={colors.link} />}
          <Text style={styles.attachmentName}>{file.fileName}</Text>
        </Pressable>
      ))}
      <View style={styles.messageFooter}>
        <Text style={styles.time}>{message.time}</Text>
        {message.own && <SymbolView name={message.readByRecipient ? 'checkmark.circle' : 'checkmark'} size={13}
          tintColor={colors.link} accessible accessibilityLabel={message.readByRecipient ? 'Прочитано' : 'Отправлено'} />}
      </View>
    </View>
  );
}

type ConversationProps = Pick<Props, 'disabled' | 'request' | 'onChatUpdate' | 'liveUpdate' | 'covered'> & {
  chat: Chat;
  people: Messenger['people'];
  draft: string;
  setDraft: (draft: string) => void;
  close: () => void;
};

function Conversation({ chat, people, draft, setDraft, close, disabled, request, onChatUpdate, liveUpdate, covered }: ConversationProps) {
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<Message>>(null);
  const atLatest = useRef(true);
  const mounted = useRef(false);
  const pending = useRef(false);
  const [timeline, setTimeline] = useState<MessagePage | null>(null);
  const [busy, setBusy] = useState<'latest' | 'older' | 'send' | 'live' | 'attachment' | null>('latest');
  const appliedUpdate = useRef(liveUpdate);
  const [historyError, setHistoryError] = useState('');
  const [activeAttachment, setActiveAttachment] = useState<string>();
  const [attachmentError, setAttachmentError] = useState('');
  const [sendError, setSendError] = useState('');
  const [accessLost, setAccessLost] = useState(false);
  const [confirmHistoryBeforeResend, setConfirmHistoryBeforeResend] = useState(false);
  const body = draft.trim();
  const tooLong = body.length > messageLengthLimit && [...body].length > messageLengthLimit;

  async function read(before?: string, live?: WorkspaceUpdate) {
    if (pending.current) return;
    pending.current = true;
    setBusy(live ? 'live' : before ? 'older' : 'latest');
    if (!live) setHistoryError('');
    try {
      const page = await request(async (origin, token) => {
        const result = await loadMessages(origin, token, chat.id, before);
        if (!before && !covered && mounted.current && chat.isMember && (!live || atLatest.current) &&
          (chat.unread > 0 || (!live && result.messages.some(message => !message.own)))) {
          try {
            await markChatRead(origin, token, chat.id);
            if (mounted.current) onChatUpdate(chat.id, { unread: 0 });
          } catch (error) {
            if (error instanceof ApiError && error.status === 401) throw error;
          }
        }
        return result;
      });
      if (!mounted.current) return;
      setAccessLost(false);
      setHistoryError('');
      if (before) {
        setTimeline(current => {
          if (!current) return page;
          const known = new Set(current.messages.map(message => message.id));
          const additions = page.messages.filter(message => !known.has(message.id));
          return { messages: [...additions, ...current.messages], hasOlder: page.hasOlder && additions.length > 0 };
        });
      } else if (live) {
        setTimeline(current => live === 'reset' ? page : mergeRecentMessages(current, page));
      } else {
        setTimeline(page);
        setConfirmHistoryBeforeResend(false);
        if (confirmHistoryBeforeResend) {
          setSendError('Переписка обновлена. Проверьте результат перед повторной отправкой.');
        }
        list.current?.scrollToOffset({ offset: 0, animated: false });
      }
    } catch (error) {
      if (!mounted.current) return;
      const denied = error instanceof ApiError && (error.status === 403 || !before && error.status === 404);
      if (denied) {
        setTimeline(null);
        setAccessLost(true);
      }
      if (!live || denied) {
        setHistoryError(denied ? 'Чат больше недоступен.' : before
          ? 'Не удалось загрузить ранние сообщения. Попробуйте ещё раз или обновите переписку.'
          : 'Не удалось загрузить переписку. Попробуйте ещё раз.');
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(null);
    }
  }

  const readOnOpen = useEffectEvent(() => { void read(); });
  useEffect(() => {
    mounted.current = true;
    readOnOpen();
    return () => { mounted.current = false; };
  }, []);

  const readLive = useEffectEvent((kind: WorkspaceUpdate) => { void read(undefined, kind); });
  useEffect(() => {
    if (!liveUpdate || liveUpdate === appliedUpdate.current || busy || disabled || covered) return;
    const kind = liveUpdate.reset !== (appliedUpdate.current?.reset ?? 0) ? 'reset' : 'latest';
    appliedUpdate.current = liveUpdate;
    readLive(kind);
  }, [liveUpdate, busy, disabled, covered]);

  async function submit() {
    if (!timeline || !body || tooLong || !chat.canSend || accessLost || disabled ||
      confirmHistoryBeforeResend || pending.current) return;
    pending.current = true;
    setBusy('send');
    setSendError('');
    try {
      const sent = await request((origin, token) => sendMessage(origin, token, chat.id, body));
      setDraft('');
      onChatUpdate(chat.id, { preview: sent.body, time: sent.time });
      if (mounted.current) {
        setTimeline(current => current && {
          ...current,
          messages: [...current.messages.filter(message => message.id !== sent.id), sent],
        });
        list.current?.scrollToOffset({ offset: 0, animated: true });
      }
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.status === 403) {
        onChatUpdate(chat.id, { canSend: false });
        setSendError('Теперь в этом чате можно только читать сообщения.');
      } else if (error instanceof ApiError && error.status === 404) {
        setTimeline(null);
        setAccessLost(true);
        setHistoryError('Чат больше недоступен.');
      } else if (!(error instanceof ApiError) || error.status >= 500) {
        setConfirmHistoryBeforeResend(true);
        setSendError('Отправка не подтверждена. Обновите переписку и проверьте, появилось ли сообщение.');
      } else {
        setSendError('Не удалось отправить сообщение. Текст остался в поле ввода.');
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(null);
    }
  }

  async function openAttachment(attachment: MessageAttachment) {
    if (disabled || pending.current || accessLost) return;
    pending.current = true;
    setBusy('attachment');
    setActiveAttachment(attachment.id);
    setAttachmentError('');
    let document: ReturnType<typeof createTemporaryDocument> | undefined;
    try {
      const temporary = createTemporaryDocument(attachment.fileName);
      document = temporary;
      await request((origin, token) => downloadChatAttachment(origin, token, attachment, temporary.file));
      if (mounted.current) await shareTemporaryDocument(temporary.file);
    } catch (error) {
      if (mounted.current) {
        setAttachmentError(error instanceof ApiError && [403, 404].includes(error.status)
          ? 'Файл больше недоступен. Обновите переписку.'
          : 'Не удалось открыть файл. Проверьте соединение и повторите попытку.');
      }
    } finally {
      if (document) discardTemporaryDocument(document.folder);
      pending.current = false;
      if (mounted.current) {
        setActiveAttachment(undefined);
        setBusy(null);
      }
    }
  }

  const messages = timeline?.messages ?? [];
  const actionsDisabled = disabled || busy !== null;
  const sendDisabled = actionsDisabled || !timeline || !body || tooLong || confirmHistoryBeforeResend;

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      <View style={styles.conversationHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel="К чатам" onPress={close} style={styles.iconButton}>
          <SymbolView name="chevron.left" size={18} tintColor={colors.link} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.title, styles.fill]}>{chat.title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Обновить переписку"
          disabled={actionsDisabled} onPress={() => void read()} style={[styles.iconButton, actionsDisabled && styles.disabled]}>
          <SymbolView name="arrow.clockwise" size={19} tintColor={colors.link} />
        </Pressable>
      </View>
      {!!attachmentError && <Text accessibilityRole="alert" style={styles.noticeError}>{attachmentError}</Text>}
      {!!historyError && <Text accessibilityRole="alert" style={styles.noticeError}>{historyError}</Text>}
      {busy === 'latest' && <ActivityIndicator accessibilityLabel="Загрузка переписки" color={colors.link} />}
      {timeline && messages.length === 0 && <Text style={styles.notice}>Сообщений пока нет.</Text>}
      <FlatList
        ref={list}
        inverted
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 36 }}
        scrollEventThrottle={100}
        onScroll={({ nativeEvent }) => {
          const wasLatest = atLatest.current;
          atLatest.current = Math.abs(nativeEvent.contentOffset.y) <= 36;
          if (!wasLatest && atLatest.current && !covered && !disabled && !busy && chat.unread > 0) {
            void read(undefined, 'latest');
          }
        }}
        data={[...messages].reverse()}
        keyExtractor={message => message.id}
        renderItem={({ item }) => <MessageBubble message={item} author={people.get(item.authorId)}
          onAttachment={file => void openAttachment(file)} activeAttachment={activeAttachment}
          disabled={actionsDisabled} />}
        contentContainerStyle={styles.timeline}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        ListFooterComponent={timeline?.hasOlder ? (
          <Pressable accessibilityRole="button" disabled={actionsDisabled}
            onPress={() => void read(messages[0]?.id)} style={styles.older}>
            <Text style={styles.link}>{busy === 'older' ? 'Загрузка…' : 'Загрузить ранние сообщения'}</Text>
          </Pressable>
        ) : undefined}
      />
      {!accessLost && (
        <View style={[styles.composer, { paddingBottom: insets.bottom + 6 }]}>
          {!!sendError && <Text accessibilityRole="alert" style={styles.error}>{sendError}</Text>}
          {tooLong && <Text accessibilityRole="alert" style={styles.error}>В сообщении может быть до 20 000 символов.</Text>}
          {chat.canSend ? (
            <View style={styles.composerRow}>
              <TextInput accessibilityLabel="Новое сообщение" placeholder="Сообщение" placeholderTextColor={colors.muted}
                multiline value={draft} onChangeText={setDraft} editable={busy !== 'send'}
                maxLength={messageLengthLimit * 2} style={styles.input} />
              <Pressable accessibilityRole="button" accessibilityLabel="Отправить сообщение"
                accessibilityState={{ disabled: sendDisabled, busy: busy === 'send' }} disabled={sendDisabled}
                onPress={() => void submit()} style={[styles.send, sendDisabled && styles.disabled]}>
                <SymbolView name="arrow.up" size={20} tintColor={colors.surface} />
              </Pressable>
            </View>
          ) : <Text style={styles.secondary}>В этом чате можно только читать сообщения.</Text>}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

export default function MessengerScreen({
  messenger, disabled, refreshing, request, refresh, onChatUpdate, error, liveUpdate, target, covered,
}: Props) {
  const insets = useSafeAreaInsets();
  const [chatId, setChatId] = useState<string | null>(target?.id ?? null);
  const [appliedTarget, setAppliedTarget] = useState(target);
  if (target !== appliedTarget) {
    setAppliedTarget(target);
    if (target) setChatId(target.id);
  }
  const [query, setQuery] = useState('');
  const [showArchive, setShowArchive] = useState(false);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string>>(() => new Map());
  const { chats, people, pinned, archived } = messenger;
  const chat = chats.find(item => item.id === chatId);
  const archivedCount = chats.filter(item => archived.has(item.id)).length;
  const search = query.trim().toLocaleLowerCase();
  const showingArchive = showArchive && archivedCount > 0;
  const pinOrder = new Map(pinned.map((id, index) => [id, index]));
  const visible = chats.filter(item => archived.has(item.id) === showingArchive &&
    item.title.toLocaleLowerCase().includes(search))
    .sort((a, b) => (pinOrder.get(a.id) ?? pinned.length) - (pinOrder.get(b.id) ?? pinned.length));

  const close = () => setChatId(null);
  useFullWorkspaceRecord('messenger', chat?.id);
  useSectionBack(Boolean(chat || showingArchive), () => {
    if (chat) close();
    else setShowArchive(false);
  });

  if (chat) {
    return <Conversation key={chat.id} chat={chat} people={people} request={request} disabled={disabled}
      liveUpdate={liveUpdate} covered={covered}
      close={close} onChatUpdate={onChatUpdate} draft={drafts.get(chat.id) ?? ''}
      setDraft={value => setDrafts(previous => {
        const next = new Map(previous);
        if (value) next.set(chat.id, value);
        else next.delete(chat.id);
        return next;
      })} />;
  }

  return (
    <FlatList
      style={styles.fill}
      contentContainerStyle={[styles.catalog, { paddingBottom: insets.bottom + 12 }]}
      data={visible}
      keyExtractor={item => item.id}
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      refreshing={refreshing}
      onRefresh={refresh}
      ListHeaderComponent={(
        <View style={styles.catalogHeader}>
          <Text accessibilityRole="header" style={styles.title}>Мессенджер</Text>
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
          {chats.length > 0 && (
            <View style={styles.search}>
              <SymbolView name="magnifyingglass" size={17} tintColor={colors.muted} accessible={false} />
              <TextInput accessibilityLabel="Поиск чатов" placeholder="Найти чат" placeholderTextColor={colors.muted}
                value={query} onChangeText={setQuery} clearButtonMode="while-editing" style={styles.searchInput} />
            </View>
          )}
          {archivedCount > 0 && (
            <View style={styles.tabs}>
              {([false, true] as const).map(value => (
                <Pressable key={String(value)} accessibilityRole="tab" accessibilityState={{ selected: value === showingArchive }}
                  onPress={() => { setShowArchive(value); setQuery(''); }}
                  style={[styles.tab, value === showingArchive && styles.activeTab]}>
                  <Text style={styles.link}>{value ? 'Архив' : 'Чаты'}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}
      ListEmptyComponent={<Text style={styles.notice}>{search ? 'По этому запросу чаты не найдены.' : 'У вас пока нет доступных чатов.'}</Text>}
      renderItem={({ item }) => {
        const initials = item.title.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
        return (
          <Pressable accessibilityRole="button" accessibilityLabel={item.title}
            accessibilityHint={item.unread > 0 ? 'Непрочитанных: ' + item.unread : undefined}
            disabled={disabled} onPress={() => setChatId(item.id)}
            style={({ pressed }) => [styles.chat, pressed && styles.pressed]}>
            <View style={styles.avatar}>
              {item.kind === 'direct' ? <Text style={styles.author}>{initials || '•'}</Text>
                : <SymbolView name="person.2" size={19} tintColor={colors.link} accessible={false} />}
            </View>
            <View style={styles.fill}>
              <Text style={styles.chatTitle} numberOfLines={2}>{item.title}</Text>
              <Text style={styles.secondary} numberOfLines={1}>{item.preview}</Text>
            </View>
            <View style={styles.chatMetadata}>
              {!!item.time && <Text style={styles.time}>{item.time}</Text>}
              {item.unread > 0 && <Text style={styles.badge}>{item.unread > 99 ? '99+' : item.unread}</Text>}
            </View>
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  catalog: { paddingHorizontal: layout.inset },
  catalogHeader: { gap: 12, marginBottom: 12, paddingTop: 12 },
  title: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12,
    backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, borderRadius: layout.control,
  },
  searchInput: { flex: 1, minHeight: 44, fontSize: 16, color: colors.ink },
  tabs: { flexDirection: 'row', gap: 4, backgroundColor: colors.selected, borderRadius: layout.control, padding: 4 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: layout.target, borderRadius: layout.control - 4 },
  activeTab: { backgroundColor: colors.surface },
  chat: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, padding: 12, marginBottom: layout.rowGap,
    backgroundColor: colors.surface, borderRadius: layout.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  pressed: { backgroundColor: colors.selected },
  avatar: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.selected,
  },
  chatTitle: { color: colors.ink, fontSize: 16, fontWeight: '700', marginBottom: 3 },
  chatMetadata: { alignItems: 'flex-end', gap: 4, flexShrink: 1 },
  badge: {
    color: colors.surface, backgroundColor: colors.link, fontSize: 12, fontWeight: '700',
    minWidth: 23, textAlign: 'center', paddingHorizontal: 5, paddingVertical: 3, borderRadius: 12,
  },
  time: { color: colors.muted, fontSize: 11, fontVariant: ['tabular-nums'] },
  conversationHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 5, marginHorizontal: layout.inset, paddingVertical: 4,
    backgroundColor: colors.surface, borderRadius: layout.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  notice: { color: colors.muted, fontSize: 14, padding: 12 },
  noticeError: { color: colors.error, fontSize: 14, padding: 12 },
  error: { color: colors.error, fontSize: 14 },
  timeline: { paddingHorizontal: layout.inset, paddingVertical: 12, gap: layout.rowGap },
  bubble: {
    alignSelf: 'flex-start', maxWidth: '87%', borderRadius: layout.card, padding: 12, gap: 3,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line,
  },
  ownBubble: { alignSelf: 'flex-end', backgroundColor: colors.selected, borderColor: colors.line },
  author: { color: colors.link, fontSize: 13, fontWeight: '700' },
  secondary: { color: colors.muted, fontSize: 13 },
  body: { color: colors.ink, fontSize: 16, lineHeight: 21 },
  attachment: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginTop: 4,
    paddingHorizontal: 9, paddingVertical: 6, borderWidth: 1, borderColor: colors.line, borderRadius: 10,
    backgroundColor: colors.surface,
  },
  attachmentName: { flexShrink: 1, color: colors.link, fontSize: 14, fontWeight: '600' },
  messageFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  systemMessage: { textAlign: 'center', padding: 8, color: colors.muted, fontSize: 13 },
  older: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  link: { color: colors.link, fontSize: 14, fontWeight: '600' },
  composer: { borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: 10, gap: 6 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: {
    flex: 1, fontSize: 16, color: colors.ink, minHeight: 44, maxHeight: 132, paddingVertical: 11,
    paddingHorizontal: 12, borderRadius: layout.control, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas,
  },
  send: {
    width: layout.target, height: layout.target, borderRadius: layout.target / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.link,
  },
  disabled: { opacity: 0.5 },
});
