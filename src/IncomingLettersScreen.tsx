import { randomUUID } from 'expo-crypto';
import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ActionSheetIOS, ActivityIndicator, Alert, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { ApiError } from './api';
import { CreationButton, Field, PersonChoices } from './CreationFields';
import { closeUnsavedForm, useSectionBack } from './EdgeBack';
import { parseGrantDate } from './grants';
import { letterFilePath, loadLetter, loadLetters, sendLetterAction, type LetterAction } from './incomingLetterApi';
import {
  letterFilters, mayActOnEdo, type IncomingLetterAccess, type Letter, type LetterFile, type LetterPage, type LetterSource,
} from './incomingLetters';
import { downloadWorkspaceDocument } from './messageAttachment';
import { taskStatusLabels } from './ProgressSections';
import { createTemporaryDocument, discardTemporaryDocument, shareTemporaryDocument } from './temporaryDocument';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';

type Props = {
  access: IncomingLetterAccess;
  disabled: boolean;
  request: AuthorizedRequest;
  onFull: () => void;
  onOpenTask: (id: string) => boolean;
  onUpdate: () => void;
};

const sources = [
  { id: 'workspace', label: 'Документооборот' },
  { id: 'edo', label: 'Письма из ЭДО' },
] as const;

const statuses: Readonly<Record<string, string>> = {
  ...taskStatusLabels, unassigned: 'Без поручения', unread: 'Не просмотрено', executed: 'Выполнено', confirmed: 'Подтверждено',
};
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Asia/Tashkent' });
const deadlineFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent' });

function letterDate(source: LetterSource, value: string, deadline = false) {
  if (source === 'edo') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? (deadline ? deadlineFormat : dateFormat).format(time) : '';
}

function errorLabel(failure: unknown, fallback: string) {
  if (failure instanceof ApiError) {
    if (failure.status === 403 || failure.status === 404) return 'Письмо или действие недоступно для вашей учётной записи.';
    if (failure.status === 409) return 'Письмо изменилось. Обновите карточку и проверьте состояние.';
    if (failure.status === 503) return 'Источник писем временно недоступен.';
  }
  return fallback;
}

export default function IncomingLettersScreen(props: Props) {
  const { disabled, request, onFull } = props;
  const [source, setSource] = useState<LetterSource>('workspace');
  const [filter, setFilter] = useState('all');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [id, setId] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [snapshot, setSnapshot] = useState<{ key: string; page: LetterPage }>();
  const [listError, setListError] = useState<{ key: string; text: string }>();
  const attempt = useRef('');
  const pending = useRef(false);
  const key = JSON.stringify([source, filter, query]);
  const page = snapshot?.key === key ? snapshot.page : undefined;
  const error = listError?.key === key ? listError.text : '';
  const filters = letterFilters[source];

  async function fetchPage(cursor?: number) {
    if (pending.current || disabled) return;
    pending.current = true;
    setLoading(true);
    setListError(undefined);
    try {
      const next = await request((origin, token) => loadLetters(origin, token, source, query, filter,
        cursor ?? (source === 'workspace' ? 0 : 1)));
      setSnapshot(previous => previous?.key === key && cursor !== undefined ? {
        key, page: { ...next, items: [...new Map([...previous.page.items, ...next.items].map(item => [item.id, item])).values()] },
      } : { key, page: next });
    } catch (failure) {
      if (failure instanceof ApiError && [403, 404].includes(failure.status)) setSnapshot(undefined);
      setListError({ key, text: errorLabel(failure, 'Не удалось загрузить письма.') });
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  const loadList = useEffectEvent(() => {
    const requested = key + '|' + revision;
    if (!id && !disabled && !pending.current && requested !== attempt.current) {
      attempt.current = requested;
      void fetchPage();
    }
  });
  useEffect(() => { loadList(); }, [disabled, id, key, revision, loading]);

  function refresh() {
    setRevision(value => value + 1);
  }

  function search() {
    Keyboard.dismiss();
    setQuery(input.trim());
  }

  if (id) return <LetterDetail key={source + id} {...props} source={source} id={id}
    onClose={() => { setId(''); refresh(); }}
    onUpdate={() => { if (source === 'workspace') props.onUpdate(); }} />;

  return <FlatList data={page?.items ?? []} keyExtractor={item => item.id}
    refreshing={loading && !!page} onRefresh={refresh} keyboardShouldPersistTaps="handled"
    contentContainerStyle={styles.content}
    ListHeaderComponent={<View style={styles.header}>
      <View style={styles.line}>
        <Text accessibilityRole="header" style={styles.title}>Входящие письма</Text>
        <Pressable accessibilityRole="button" disabled={disabled} onPress={onFull} style={styles.action}>
          <Text style={styles.link}>Полный раздел</Text>
        </Pressable>
      </View>
      <View style={styles.line}>
        {sources.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: source === item.id }}
          onPress={() => {
            if (item.id === source) return;
            setSource(item.id); setFilter('all'); setInput(''); setQuery('');
          }} style={[styles.tab, source === item.id && styles.selected]}>
          <Text style={[styles.tabText, source === item.id && styles.link]}>{item.label}</Text>
        </Pressable>)}
      </View>
      <View style={styles.search}>
        <TextInput accessibilityLabel="Поиск входящих писем" placeholder={source === 'workspace'
          ? 'Номер, тема или отправитель' : 'Номер или слова из описания'}
          placeholderTextColor={colors.muted} value={input} onChangeText={value => {
            setInput(value);
            if (!value.trim()) setQuery('');
          }} maxLength={source === 'workspace' ? 160 : 100} returnKeyType="search"
          onSubmitEditing={search} style={styles.input} />
        <Pressable accessibilityRole="button" accessibilityLabel="Найти письма" onPress={search} style={styles.icon}>
          <SymbolView name="magnifyingglass" size={18} tintColor={colors.link} accessible={false} />
        </Pressable>
      </View>
      <View style={styles.line}>
        <Pressable accessibilityRole="button" accessibilityLabel={'Фильтр: ' + filters.find(item => item[0] === filter)?.[1]}
          onPress={() => ActionSheetIOS.showActionSheetWithOptions({
            title: 'Состояние письма', options: [...filters.map(item => item[1]), 'Отмена'], cancelButtonIndex: filters.length,
          }, index => { if (filters[index]) setFilter(filters[index][0]); })} style={styles.action}>
          <Text style={styles.link}>{filters.find(item => item[0] === filter)?.[1]}</Text>
          <SymbolView name="chevron.down" size={13} tintColor={colors.link} accessible={false} />
        </Pressable>
        {page && <Text style={styles.meta}>Найдено · {page.total}</Text>}
      </View>
      {!!error && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <CreationButton disabled={disabled} title="Повторить загрузку" onPress={refresh} />
      </View>}
    </View>}
    ListEmptyComponent={!error ? page
      ? <Text style={styles.meta}>Писем по выбранным условиям нет.</Text>
      : <ActivityIndicator color={colors.link} accessibilityLabel="Загрузка писем" /> : undefined}
    ListFooterComponent={page?.next != null && !error ? <CreationButton
      title={loading ? 'Загрузка…' : 'Показать ещё'} disabled={disabled || loading}
      onPress={() => { if (page.next !== null) void fetchPage(page.next); }} /> : undefined}
    renderItem={({ item }) => {
      const date = letterDate(item.source, item.date);
      const status = statuses[item.status] ?? 'Статус неизвестен';
      return <Pressable accessibilityRole="button" accessibilityLabel={item.title}
        accessibilityValue={{ text: [item.number, status, item.sender].filter(Boolean).join(' · ') }}
        style={({ pressed }) => [styles.card, styles.item, pressed && styles.selected]} onPress={() => setId(item.id)}>
        <View style={styles.copy}>
          <View style={styles.line}>
            {!!item.number && <Text style={styles.meta}>№ {item.number}</Text>}
            <Text style={styles.link}>{item.overdue ? 'Просрочено' : status}</Text>
          </View>
          <Text style={styles.rowTitle}>{item.title}</Text>
          {!!item.sender && <Text style={styles.meta}>{item.sender}</Text>}
          {!!date && <Text style={styles.meta}>{date}</Text>}
        </View>
        <SymbolView name="chevron.right" size={14} tintColor={colors.muted} accessible={false} />
      </Pressable>;
    }} />;
}

function LetterDetail({ source, id, access, disabled, request, onOpenTask, onUpdate, onClose }: Props & {
  source: LetterSource; id: string; onClose: () => void;
}) {
  const [letter, setLetter] = useState<Letter>();
  const [mode, setMode] = useState<'assign' | 'complete'>();
  const [employeeId, setEmployeeId] = useState('');
  const [coAssignees, setCoAssignees] = useState<string[]>([]);
  const [instruction, setInstruction] = useState('');
  const [deadline, setDeadline] = useState('');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needsRead, setNeedsRead] = useState(false);
  const started = useRef(false);
  const pending = useRef(false);
  const workspace = source === 'workspace';
  const dueAt = parseGrantDate(deadline);
  const validDeadline = dueAt !== null && dueAt.getTime() > Date.now();
  const blocked = disabled || busy || needsRead;
  const assigned = access.activePeople.filter(person => !letter?.assignees.some(item => item.id === person.id));
  const canAct = !!letter && (workspace
    ? letter.canAssign && (!letter.requiresFiles || !!letter.files.length)
    : mayActOnEdo(letter, access.viewerId, access.canEdit));

  async function reload() {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      setLetter(await request((origin, token) => loadLetter(origin, token, source, id)));
      setNeedsRead(false);
    } catch (failure) {
      if (failure instanceof ApiError && [403, 404].includes(failure.status)) setLetter(undefined);
      setError(errorLabel(failure, 'Не удалось открыть письмо.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const loadOnce = useEffectEvent(() => {
    if (!disabled && !started.current) {
      started.current = true;
      void reload();
    }
  });
  useEffect(() => { loadOnce(); }, [disabled]);

  function close() {
    if (!pending.current) closeUnsavedForm(Boolean(mode && (employeeId || instruction.trim() || deadline || result.trim())), onClose);
  }
  useSectionBack(true, close);

  async function save(action: LetterAction) {
    if (!letter || !canAct || blocked || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const operation = randomUUID();
    try {
      const updated = await request((origin, token) => sendLetterAction(origin, token, letter, action, operation));
      setLetter(updated);
      setMode(undefined);
      setEmployeeId('');
      setCoAssignees([]);
      setInstruction('');
      setDeadline('');
      setResult('');
      onUpdate();
    } catch (failure) {
      setNeedsRead(true);
      setError(errorLabel(failure, 'Сервер не подтвердил изменение. Обновите карточку перед повтором.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function attachment(file: LetterFile) {
    if (!letter || disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    let temporary: ReturnType<typeof createTemporaryDocument> | undefined;
    try {
      const document = createTemporaryDocument(file.name);
      temporary = document;
      await request((origin, token) => downloadWorkspaceDocument(origin, token, letterFilePath(letter, file.id), file.size, document.file));
      await shareTemporaryDocument(document.file);
    } catch (failure) {
      setError(errorLabel(failure, 'Не удалось открыть документ.'));
    } finally {
      if (temporary) discardTemporaryDocument(temporary.folder);
      pending.current = false;
      setBusy(false);
    }
  }

  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
    keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
    <Pressable accessibilityRole="button" accessibilityLabel="К письмам" disabled={busy} onPress={close} style={styles.action}>
      <SymbolView name="chevron.left" size={14} tintColor={colors.link} accessible={false} />
      <Text style={styles.link}>К письмам</Text>
    </Pressable>
    {letter ? <>
      <View style={styles.card}>
        <View style={styles.line}>
          {!!letter.number && <Text style={styles.meta}>Входящее № {letter.number}</Text>}
          <Text accessibilityLiveRegion="polite" style={styles.link}>{statuses[letter.status] ?? 'Статус неизвестен'}</Text>
        </View>
        <Text accessibilityRole="header" style={styles.title}>{letter.title}</Text>
        {!!letter.sender && <Text style={styles.body}>{letter.sender}</Text>}
        {!!letter.date && <Text style={styles.meta}>Получено · {letterDate(source, letter.date)}</Text>}
        {!!letter.dueAt && <Text style={styles.meta}>Срок · {letterDate(source, letter.dueAt, true)}</Text>}
        {!!letter.notes && <Text style={styles.body}>{letter.notes}</Text>}
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>Исполнение</Text>
        {letter.assignees.length
          ? letter.assignees.map((person, index) => <Text style={styles.body} key={person.id + index}>
            {person.name || access.people.get(person.id) || 'Исполнитель ЭДО'}
          </Text>)
          : <Text style={styles.meta}>Исполнители пока не назначены.</Text>}
        {!!letter.result && <Text style={styles.body}>{letter.result}</Text>}
        {letter.canOpenTask && letter.taskId && <CreationButton title="Открыть поручение" disabled={blocked} onPress={() => {
          if (letter.taskId && !onOpenTask(letter.taskId)) setError('Поручение ещё загружается. Обновите карточку и попробуйте снова.');
        }} />}
        {canAct && !mode && <CreationButton title={workspace ? 'Назначить исполнение' : 'Добавить исполнителя'}
          disabled={blocked} primary onPress={() => setMode('assign')} />}
        {canAct && !workspace && !mode && <CreationButton title="Завершить исполнение" disabled={blocked} onPress={() => setMode('complete')} />}
        {canAct && mode === 'assign' && <>
          <PersonChoices people={assigned.filter(person => !coAssignees.includes(person.id))} label="Исполнитель"
            selected={employeeId ? [employeeId] : []} onToggle={setEmployeeId} disabled={blocked} />
          {workspace && <>
            <Field testID="incoming-letter-instruction" label="Поручение" placeholder="Что нужно выполнить" multiline value={instruction}
              maxLength={10_000} editable={!blocked} onChangeText={setInstruction} />
            <PersonChoices people={assigned.filter(person => person.id !== employeeId)} label="Соисполнители"
              selected={coAssignees} multiple disabled={blocked} onToggle={person => setCoAssignees(value =>
                value.includes(person) ? value.filter(id => id !== person) : value.length < 50 ? [...value, person] : value)} />
            <Field label="Срок по времени устройства" placeholder="ДД.ММ.ГГГГ ЧЧ:ММ" value={deadline} maxLength={16}
              editable={!blocked} returnKeyType="done" onChangeText={setDeadline} />
            {deadline.length === 16 && !validDeadline &&
              <Text style={styles.error}>Укажите будущие дату и время в формате ДД.ММ.ГГГГ ЧЧ:ММ.</Text>}
          </>}
          <CreationButton title={workspace ? 'Создать поручение' : 'Сохранить назначение'} primary disabled={blocked ||
            !assigned.some(person => person.id === employeeId) || (workspace && (!instruction.trim() || !validDeadline))}
            onPress={() => void save({ kind: 'assign', employeeId, instruction: instruction.trim(),
              coAssignees, dueAt: dueAt?.toISOString() ?? '' })} />
        </>}
        {canAct && mode === 'complete' && <>
          <Field testID="incoming-letter-result" label="Результат" placeholder="Краткий итог, если нужен" value={result} multiline maxLength={255}
            editable={!blocked} onChangeText={setResult} />
          <CreationButton title="Подтвердить завершение" primary disabled={blocked} onPress={() => {
            Keyboard.dismiss();
            Alert.alert('Завершить исполнение?', 'Изменение передастся в ЭДО.', [
              { text: 'Отмена', style: 'cancel' },
              { text: 'Завершить', onPress: () => void save({ kind: 'complete', result: result.trim() }) },
            ]);
          }} />
        </>}
        {mode && <CreationButton title="Закрыть форму" disabled={busy} onPress={() => setMode(undefined)} />}
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>Документы</Text>
        {letter.files.map(file => <Pressable key={file.id} accessibilityRole="button" accessibilityLabel={'Открыть ' + file.name}
          disabled={disabled || busy} style={styles.file} onPress={() => void attachment(file)}>
          <SymbolView name="doc" size={17} tintColor={colors.link} accessible={false} />
          <Text style={[styles.link, styles.copy]}>{file.name}</Text>
          <SymbolView name="square.and.arrow.up" size={17} tintColor={colors.link} accessible={false} />
        </Pressable>)}
        {!letter.files.length && <Text style={styles.meta}>{letter.requiresFiles ? 'Оригиналы ещё не переданы.' : 'У письма нет вложений.'}</Text>}
      </View>
    </> : null}
    {busy && <ActivityIndicator color={colors.link} accessibilityLabel="Загрузка письма" />}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <CreationButton title="Обновить карточку" disabled={disabled || busy} onPress={() => void reload()} />
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12, paddingBottom: 20, gap: layout.rowGap },
  header: { gap: 12, marginBottom: layout.rowGap },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colors.ink, fontSize: 28, fontWeight: '600', flexShrink: 1 },
  heading: { color: colors.ink, fontSize: 20, fontWeight: '600' },
  rowTitle: { color: colors.ink, fontSize: 17, fontWeight: '600' },
  body: { color: colors.ink, fontSize: 16 },
  link: { color: colors.link, fontSize: 14, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 13 },
  tab: {
    flexGrow: 1, minHeight: layout.target, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center',
    backgroundColor: colors.surface, borderRadius: layout.target / 2,
  },
  tabText: { fontSize: 14, color: colors.ink, textAlign: 'center' },
  selected: { backgroundColor: colors.selected },
  search: {
    flexDirection: 'row', alignItems: 'center', paddingLeft: 12, backgroundColor: colors.surface,
    borderRadius: layout.control, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  input: { flex: 1, minHeight: layout.target, fontSize: 16, color: colors.ink },
  icon: { width: layout.target, height: layout.target, alignItems: 'center', justifyContent: 'center' },
  action: { minHeight: layout.target, flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 6 },
  card: { padding: layout.inset, gap: 8, borderRadius: layout.card, backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  file: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: layout.target },
  error: { color: colors.error, fontSize: 15 },
});
