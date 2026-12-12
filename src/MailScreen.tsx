import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ActionSheetIOS, ActivityIndicator, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { ApiError } from './api';
import { CreationButton } from './CreationFields';
import { useSectionBack } from './EdgeBack';
import { mailFolders, type MailAccount, type MailFile, type MailFolder, type MailMessage, type MailPage, type MailSummary, type MailThread } from './mail';
import { loadMailAccount, loadMailPage, loadMailThread, MailConnectionIssue, mailFilePath, withMailConnection } from './mailApi';
import { downloadWorkspaceDocument } from './messageAttachment';
import { createTemporaryDocument, discardTemporaryDocument, shareTemporaryDocument } from './temporaryDocument';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';

type Props = {
  disabled: boolean;
  canEdit: boolean;
  request: AuthorizedRequest;
  onFull: () => void;
};

const shortDate = new Intl.DateTimeFormat('ru-RU', { month: 'short', day: 'numeric', timeZone: 'Asia/Tashkent' });
const fullDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent' });

function mailError(failure: unknown, fallback: string) {
  if (failure instanceof ApiError && failure.status === 403) return 'Почта недоступна для этой учётной записи.';
  if (failure instanceof ApiError && failure.status === 429) return 'Gmail ограничил частоту запросов. Попробуйте чуть позже.';
  return fallback;
}

type ConnectionIssueHandler = (issue: MailConnectionIssue) => void;

function Heading({ onFull, disabled }: Pick<Props, 'onFull' | 'disabled'>) {
  return <View style={styles.line}>
    <Text accessibilityRole="header" style={styles.title}>Почта</Text>
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onFull} style={styles.action}>
      <Text style={styles.link}>Полная почта</Text>
    </Pressable>
  </View>;
}

export default function MailScreen({ canEdit, ...props }: Props) {
  const [account, setAccount] = useState<MailAccount>();
  const [error, setError] = useState('');
  const attempted = useRef(false);
  const pending = useRef(false);
  const { disabled, request, onFull } = props;

  async function check() {
    if (disabled || pending.current) return;
    pending.current = true;
    setAccount(undefined);
    setError('');
    try {
      setAccount(await request(loadMailAccount));
    } catch (failure) {
      setError(mailError(failure, 'Не удалось проверить подключение Gmail.'));
    } finally {
      pending.current = false;
    }
  }

  const loadOnce = useEffectEvent(() => {
    if (disabled || attempted.current) return;
    attempted.current = true;
    void check();
  });
  useEffect(() => { loadOnce(); }, [disabled]);

  if (account?.configured && account.accountId && !account.reconnectRequired) {
    return <Mailbox key={account.accountId} {...props} email={account.email} onConnectionIssue={issue =>
      setAccount(previous => previous && (issue.kind === 'expired' ? { ...previous, reconnectRequired: true }
        : { ...previous, accountId: null, email: null }))} />;
  }

  return <ScrollView contentContainerStyle={styles.content}>
    <Heading onFull={onFull} disabled={disabled} />
    {account ? <View style={styles.card}>
      <View style={styles.badge}><SymbolView name="envelope" size={20} tintColor={colors.link} accessible={false} /></View>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{!account.configured ? 'Почта ещё не настроена'
        : account.reconnectRequired ? (canEdit ? 'Восстановите подключение Gmail' : 'Доступ к Gmail истёк')
        : canEdit ? 'Подключите Gmail' : 'Gmail не подключён'}</Text>
      {!!account.email && <Text style={styles.meta}>{account.email}</Text>}
      <Text style={styles.body}>{!account.configured ? 'Подключение Gmail пока недоступно на сервере Workspace.'
        : canEdit ? 'Подключение выполняется через Google в полной почте.' : 'У вашей роли есть доступ к просмотру подключённого ящика.'}</Text>
      {account.configured && canEdit && <CreationButton title="Настроить подключение" primary disabled={disabled} onPress={onFull} />}
      <Pressable accessibilityRole="button" disabled={disabled} onPress={() => void check()} style={styles.action}>
        <Text style={styles.link}>Проверить подключение</Text>
      </Pressable>
    </View> : error ? <View style={styles.card}>
      <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      <CreationButton title="Повторить загрузку" disabled={disabled} onPress={() => void check()} />
    </View> : <ActivityIndicator color={colors.link} accessibilityLabel="Проверка подключения Gmail" />}
  </ScrollView>;
}

function Mailbox({ email, disabled, request, onFull, onConnectionIssue }: Omit<Props, 'canEdit'> & {
  email: string | null; onConnectionIssue: ConnectionIssueHandler;
}) {
  const [folder, setFolder] = useState<MailFolder>('inbox');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<MailSummary>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [snapshot, setSnapshot] = useState<{ key: string; page: MailPage }>();
  const [listError, setListError] = useState<{ key: string; text: string }>();
  const attempted = useRef('');
  const pending = useRef(false);
  const key = JSON.stringify([folder, query]);
  const page = snapshot?.key === key ? snapshot.page : undefined;
  const error = listError?.key === key ? listError.text : '';
  const activeFolder = mailFolders.find(item => item.id === folder) ?? mailFolders[0];

  async function load(cursor?: string) {
    if (disabled || pending.current) return;
    pending.current = true;
    setLoading(true);
    setListError(undefined);
    try {
      const loaded = await request((origin, token) => loadMailPage(origin, token, folder, query, cursor ?? ''));
      setSnapshot(previous => previous?.key === key && cursor ? {
        key, page: {
          messages: [...new Map([...previous.page.messages, ...loaded.messages].map(mail => [mail.id, mail])).values()],
          next: loaded.next === cursor ? null : loaded.next,
        },
      } : { key, page: loaded });
    } catch (failure) {
      if (failure instanceof MailConnectionIssue) onConnectionIssue(failure);
      else {
        if (failure instanceof ApiError && failure.status === 403) setSnapshot(undefined);
        setListError({ key, text: mailError(failure, 'Не удалось загрузить почту.') });
      }
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  const loadRequested = useEffectEvent(() => {
    if (disabled || pending.current) return;
    const current = key + '|' + revision;
    if (!selected && attempted.current !== current) {
      attempted.current = current;
      void load();
    }
  });
  useEffect(() => { loadRequested(); }, [disabled, loading, selected, key, revision]);

  function search() {
    Keyboard.dismiss();
    const trimmed = input.trim();
    if (trimmed === query) setRevision(value => value + 1);
    else setQuery(trimmed);
  }

  if (selected) return <ThreadView key={selected.threadId} {...{ disabled, request, onFull }}
    summary={selected} onClose={() => setSelected(undefined)} onConnectionIssue={onConnectionIssue} />;

  return <FlatList data={page?.messages ?? []} keyExtractor={item => item.id}
    keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={styles.content}
    refreshing={loading && !!page} onRefresh={() => setRevision(value => value + 1)}
    ListHeaderComponent={<View style={styles.header}>
      <View>
        <Heading {...{ disabled, onFull }} />
        {!!email && <Text style={styles.meta}>{email}</Text>}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={'Папка: ' + activeFolder.title}
        style={styles.folder} onPress={() => {
          Keyboard.dismiss();
          ActionSheetIOS.showActionSheetWithOptions({
            title: 'Папка Gmail',
            options: [...mailFolders.map(item => item.title), 'Отмена'],
            cancelButtonIndex: mailFolders.length,
          }, index => { if (mailFolders[index]) setFolder(mailFolders[index].id); });
        }}>
        <SymbolView name={activeFolder.icon} size={18} tintColor={colors.link} accessible={false} />
        <Text style={[styles.link, styles.fill]}>{activeFolder.title}</Text>
        <SymbolView name="chevron.down" size={13} tintColor={colors.link} accessible={false} />
      </Pressable>
      <View style={styles.search}>
        <TextInput accessibilityLabel="Поиск в почте" placeholder="Отправитель, тема или текст" placeholderTextColor={colors.muted}
          value={input} onChangeText={value => { setInput(value); if (!value.trim()) setQuery(''); }}
          autoCapitalize="none" maxLength={300} returnKeyType="search" onSubmitEditing={search} style={styles.input} />
        <Pressable accessibilityRole="button" accessibilityLabel="Найти в почте" onPress={search} style={styles.icon}>
          <SymbolView name="magnifyingglass" size={18} tintColor={colors.link} accessible={false} />
        </Pressable>
      </View>
      {!!error && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <CreationButton title="Повторить загрузку" disabled={disabled} onPress={() => setRevision(value => value + 1)} />
      </View>}
    </View>}
    ListEmptyComponent={error ? undefined : page
      ? <Text style={styles.meta}>{query ? 'Письма по этому запросу не найдены.' : 'В этой папке пока нет писем.'}</Text>
      : <ActivityIndicator color={colors.link} accessibilityLabel="Загрузка почты" />}
    ListFooterComponent={page?.next && !error ? <CreationButton title="Показать ещё" disabled={disabled || loading}
      onPress={() => { if (page.next) void load(page.next); }} /> : undefined}
    renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={item.subject}
      accessibilityValue={{ text: [item.unread ? 'Непрочитано' : '', item.sender, shortDate.format(new Date(item.receivedAt))]
        .filter(Boolean).join(' · ') }}
      style={({ pressed }) => [styles.card, pressed && styles.selected]} onPress={() => setSelected(item)}>
      <View style={styles.line}>
        <View style={styles.senderRow}>
          {item.unread && <View style={styles.unread} />}
          <Text numberOfLines={1} style={[styles.sender, item.unread && styles.unreadSender]}>{item.sender || 'Отправитель не указан'}</Text>
        </View>
        <Text style={styles.meta}>{shortDate.format(new Date(item.receivedAt))}</Text>
      </View>
      <Text style={styles.subject}>{item.subject}</Text>
      {!!item.snippet && <Text numberOfLines={2} style={styles.meta}>{item.snippet}</Text>}
    </Pressable>} />;
}

function ThreadView({ summary, disabled, request, onFull, onClose, onConnectionIssue }: Omit<Props, 'canEdit'> & {
  summary: MailSummary; onClose: () => void; onConnectionIssue: ConnectionIssueHandler;
}) {
  const [thread, setThread] = useState<MailThread>();
  const [active, setActive] = useState(summary.id);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const started = useRef(false);
  const mounted = useRef(true);

  async function load() {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const next = await request((origin, token) => loadMailThread(origin, token, summary.threadId));
      setActive(next.messages.some(item => item.id === summary.id) ? summary.id : next.messages.at(-1)?.id ?? '');
      setThread(next);
    } catch (failure) {
      if (failure instanceof MailConnectionIssue) onConnectionIssue(failure);
      else {
        setThread(undefined);
        setError(mailError(failure, 'Не удалось открыть переписку.'));
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const finishLoading = useEffectEvent(() => {
    if (disabled || pending.current) return;
    if (!started.current) {
      started.current = true;
      void load();
    }
  });
  useEffect(() => { finishLoading(); }, [disabled, busy]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  function close() {
    if (!pending.current) onClose();
  }
  useSectionBack(true, close);

  async function download(message: MailMessage, file: MailFile) {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    let temporary: ReturnType<typeof createTemporaryDocument> | undefined;
    try {
      const document = createTemporaryDocument(file.fileName);
      temporary = document;
      await request((origin, token) => withMailConnection(() =>
        downloadWorkspaceDocument(origin, token, mailFilePath(message.id, file.id), file.sizeBytes, document.file)));
      if (mounted.current) await shareTemporaryDocument(document.file);
    } catch (failure) {
      if (failure instanceof MailConnectionIssue) onConnectionIssue(failure);
      else setError(mailError(failure, 'Не удалось открыть вложение.'));
    } finally {
      if (temporary) discardTemporaryDocument(temporary.folder);
      pending.current = false;
      setBusy(false);
    }
  }

  return <FlatList data={thread?.messages ?? []} keyExtractor={message => message.id}
    contentContainerStyle={styles.content}
    ListHeaderComponent={<View style={styles.header}>
      <View style={styles.line}>
        <Pressable accessibilityRole="button" accessibilityLabel="К почте" disabled={busy} onPress={close} style={styles.action}>
          <SymbolView name="chevron.left" size={14} tintColor={colors.link} accessible={false} />
          <Text style={styles.link}>К почте</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onFull} disabled={disabled || busy} style={styles.action}>
          <Text style={styles.link}>Полная почта</Text>
        </Pressable>
      </View>
      <Text accessibilityRole="header" style={styles.title}>{summary.subject}</Text>
      {thread?.truncated && <Text style={styles.meta}>Показаны последние 30 сообщений.</Text>}
      {!!error && !thread && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <CreationButton title="Повторить загрузку" disabled={disabled || busy} onPress={() => void load()} />
      </View>}
    </View>}
    ListEmptyComponent={busy || (!thread && !error) ? <ActivityIndicator color={colors.link} accessibilityLabel="Загрузка переписки" />
      : thread ? <Text style={styles.meta}>Сообщения в этой переписке недоступны.</Text> : undefined}
    renderItem={({ item }) => {
      const expanded = item.id === active;
      return <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={item.sender || 'Письмо'}
          accessibilityValue={{ text: fullDate.format(new Date(item.receivedAt)) }}
          onPress={() => setActive(expanded ? '' : item.id)} style={styles.messageHeader}>
          <View style={styles.fill}>
            <Text style={styles.sender}>{item.sender || 'Отправитель не указан'}</Text>
            <Text style={styles.meta}>{fullDate.format(new Date(item.receivedAt))}</Text>
          </View>
          <SymbolView name={expanded ? 'chevron.up' : 'chevron.down'} size={14} tintColor={colors.link} accessible={false} />
        </Pressable>
        {expanded ? <View style={styles.messageBody}>
          {!!item.recipients && <Text style={styles.meta}>Кому · {item.recipients}</Text>}
          <Text selectable style={styles.body}>{item.body || 'В этом письме нет текста.'}</Text>
          {item.attachments.map(file => <Pressable key={file.id} accessibilityRole="button"
            accessibilityLabel={'Открыть ' + file.fileName} disabled={disabled || busy} onPress={() => void download(item, file)} style={styles.file}>
            <SymbolView name="doc" size={17} tintColor={colors.link} accessible={false} />
            <Text style={[styles.link, styles.fill]}>{file.fileName}</Text>
            <SymbolView name="square.and.arrow.up" size={17} tintColor={colors.link} accessible={false} />
          </Pressable>)}
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        </View> : !!item.snippet && <Text numberOfLines={1} style={styles.meta}>{item.snippet}</Text>}
      </View>;
    }} />;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingVertical: 12, gap: layout.rowGap },
  header: { gap: 12, marginBottom: layout.rowGap },
  title: { color: colors.ink, fontSize: 28, fontWeight: '600', flexShrink: 1 },
  sectionTitle: { color: colors.ink, fontSize: 20, fontWeight: '600' },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  action: { flexDirection: 'row', alignItems: 'center', minHeight: layout.target, gap: 6 },
  link: { color: colors.link, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 13 },
  error: { color: colors.error, fontSize: 15 },
  folder: {
    flexDirection: 'row', alignItems: 'center', minHeight: layout.target, gap: 10, paddingHorizontal: 12,
    borderRadius: layout.control, backgroundColor: colors.selected,
  },
  search: {
    flexDirection: 'row', alignItems: 'center', paddingLeft: 12, borderRadius: layout.control,
    borderColor: colors.line, borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.surface,
  },
  input: { flex: 1, minHeight: layout.target, fontSize: 16, color: colors.ink },
  icon: { width: layout.target, height: layout.target, alignItems: 'center', justifyContent: 'center' },
  badge: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected },
  card: {
    padding: layout.inset, gap: 6, borderRadius: layout.card, borderColor: colors.line,
    borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.selected },
  senderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  unread: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.turquoise },
  sender: { color: colors.ink, fontSize: 15, fontWeight: '500', flexShrink: 1 },
  unreadSender: { fontWeight: '700' },
  subject: { color: colors.ink, fontSize: 17, fontWeight: '600' },
  fill: { flex: 1, minWidth: 0, gap: 4 },
  messageHeader: { flexDirection: 'row', alignItems: 'center', minHeight: layout.target, gap: 8 },
  messageBody: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: 12, gap: 12 },
  body: { color: colors.ink, fontSize: 16, lineHeight: 23 },
  file: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: layout.target,
    paddingHorizontal: 10, borderRadius: layout.control, backgroundColor: colors.selected,
  },
});
