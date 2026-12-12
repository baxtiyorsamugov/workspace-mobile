import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { closeUnsavedForm, useSectionBack } from './EdgeBack';
import { ApiError } from './api';
import { CreationButton, type CreationPerson } from './CreationFields';
import GrantCreateForm from './GrantCreateForm';
import { actOnGrant, grantActions, grantStatuses, loadGrant, loadGrants, parseGrantDate,
  type Grant, type GrantAction, type GrantDetail, type GrantWrite } from './grants';
import { useFullWorkspaceRecord } from './fullWorkspaceRecord';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';

type Props = { people: ReadonlyMap<string, string>; creators: readonly CreationPerson[] | null; request: AuthorizedRequest; disabled: boolean; workspaceError: string };
type ActionDisplay = { label: string; field?: string; date?: true; deadline?: true; request?: true };

const actionKeys = Object.keys(grantActions) as GrantAction[];
const reviewKeys = ['approve', 'return', 'approve_launch', 'return_launch', 'reject_launch', 'approve_deadline', 'reject_deadline'];
const historyLabels: Readonly<Record<string, string>> = {
  created: 'Заявка создана', edited: 'Данные обновлены', check: 'Изменён чек-лист', comment: 'Комментарий',
  submit: 'Результат передан на проверку', approve: 'Результат принят', return: 'Возвращено на доработку',
  submit_launch: 'Запуск запрошен повторно', approve_launch: 'Запуск разрешён',
  return_launch: 'Запуск возвращён на уточнение', reject_launch: 'Запуск отклонён',
  extend_deadline: 'Срок продлён', request_deadline: 'Запрошено продление',
  approve_deadline: 'Продление одобрено', reject_deadline: 'Продление отклонено',
  reviewers_changed: 'Согласующие изменены', file_uploaded: 'Прикреплён файл',
};
const formatter = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });

function date(at: string) {
  const timestamp = Date.parse(at);
  return Number.isFinite(timestamp) ? formatter.format(timestamp) : 'Срок не указан';
}

export default function GrantsScreen({ people, creators, request, disabled, workspaceError }: Props) {
  const insets = useSafeAreaInsets();
  const pending = useRef(false);
  const loadedPeople = useRef<ReadonlyMap<string, string> | null>(null);
  const [rows, setRows] = useState<Grant[] | null>(null);
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<GrantDetail | null>(null);
  const [busy, setBusy] = useState<'read' | 'write' | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [query, setQuery] = useState('');
  const [onlyReview, setOnlyReview] = useState(false);
  const [choice, setChoice] = useState<GrantAction | null>(null);
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [draftAction, setDraftAction] = useState<GrantAction | null>(null);
  const active = detail?.id === selected ? detail : null;
  const stop = disabled || busy !== null;
  const editable = !stop && !blocked;
  const form: ActionDisplay | null = choice ? grantActions[choice] : null;
  const proposed = parseGrantDate(due);
  const deadline = active?.pendingDeadlineRequest;
  const expiredDeadline = Boolean(deadline && Date.parse(deadline.dueAt) <= Date.now());
  const allChecked = active?.checklist.every(item => item.completed) ?? false;
  const person = (id: string) => people.get(id) ?? 'Сотрудник недоступен';
  const content = [styles.content, { paddingBottom: insets.bottom + 20 }];

  function clearForm() {
    setChoice(null);
    setDraftAction(null);
    setText('');
    setDue('');
  }

  function stage(current: GrantDetail) {
    setDetail(current);
    setRows(previous => previous?.map(row => row.id === current.id ? current : row) ?? previous);
  }

  async function read(id: string, list: boolean) {
    if (pending.current) return;
    pending.current = true;
    setBusy('read');
    setError('');
    try {
      const refreshed = await request(async (origin, token) => {
        const grants = list ? await loadGrants(origin, token) : null;
        try {
          const current = id ? await loadGrant(origin, token, id) : null;
          return { grants, current, detailDenied: false };
        } catch (failure) {
          if (failure instanceof ApiError && [403, 404].includes(failure.status)) {
            return { grants, current: null, detailDenied: true };
          }
          throw failure;
        }
      });
      if (refreshed.grants) setRows(refreshed.grants);
      if (refreshed.current) stage(refreshed.current);
      setChoice(null);
      setBlocked(refreshed.detailDenied);
      if (refreshed.detailDenied) {
        setDetail(null);
        setRows(previous => previous?.filter(row => row.id !== id) ?? previous);
        setError('Заявка больше недоступна.');
      }
    } catch (failure) {
      const denied = failure instanceof ApiError && [403, 404].includes(failure.status);
      setBlocked(true);
      if (denied) {
        setDetail(null);
        if (list) setRows(null);
        else setRows(previous => previous?.filter(row => row.id !== id) ?? previous);
      }
      setError(denied ? (id ? 'Заявка больше недоступна.' : 'Раздел «Гранты» недоступен.')
        : 'Не удалось обновить данные. Попробуйте ещё раз.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  const refreshOnOpen = useEffectEvent(() => {
    if (disabled || loadedPeople.current === people) return;
    loadedPeople.current = people;
    void read(selected, true);
  });
  useEffect(() => { refreshOnOpen(); }, [people, disabled]);

  function open(id: string) {
    if (stop || pending.current) return;
    setSelected(id);
    setDetail(null);
    setSuccess('');
    clearForm();
    void read(id, false);
  }

  async function submit(change: GrantWrite) {
    if (!active || !editable || pending.current || !active.allowedActions.includes(change.action)) return;
    pending.current = true;
    setBusy('write');
    setError('');
    setSuccess('');
    try {
      const updated = await request((origin, token) => actOnGrant(origin, token, active, change));
      stage(updated);
      if (change.action !== 'check') clearForm();
      setSuccess('Изменения сохранены.');
    } catch (failure) {
      const response = failure instanceof ApiError ? failure : null;
      const status = response?.status ?? 0;
      setBlocked(status !== 422);
      setError(status === 403 || status === 404 ? 'Действие недоступно. Обновите карточку.'
        : status === 409 ? (response?.detail || 'Заявка изменилась.') + ' Обновите карточку перед новым решением.'
        : status === 422 ? response?.detail || 'Проверьте введённые данные.'
        : 'Workspace не подтвердил действие. Обновите карточку и проверьте результат.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  function selectAction(action: GrantAction) {
    if (!editable) return;
    if (draftAction !== action) {
      setText('');
      setDue('');
      setDraftAction(action);
    }
    setChoice(action);
    setSuccess('');
  }

  const actions = actionKeys.filter(action => active?.allowedActions.includes(action)
    && (!('request' in grantActions[action]) || deadline));
  const formDisabled = !editable || !active || !choice || !actions.includes(choice) || !form
    || (form.field && text.trim().length < (form.deadline ? 3 : 1))
    || (form.date && (!proposed || proposed.getTime() <= Math.max(Date.now(), Date.parse(active.dueAt))))
    || (form.request && !deadline) || (choice === 'approve_deadline' && expiredDeadline)
    || (choice === 'submit' && !allChecked);

  function confirm() {
    if (formDisabled || !choice || !form) return;
    void submit({
      action: choice, text: text.trim(),
      dueAt: form.date && proposed ? proposed.toISOString() : undefined,
      requestId: form.request ? deadline?.id : undefined,
    });
  }

  function back() {
    setSelected('');
    setDetail(null);
    setError('');
    setSuccess('');
    setBlocked(false);
    clearForm();
  }

  useFullWorkspaceRecord('grants', active?.id);
  useSectionBack(Boolean(selected), () => {
    if (busy) return;
    if (choice) closeUnsavedForm(Boolean(text || due), clearForm);
    else back();
  });

  const header = (title: string) => <View style={styles.header}>
    {!!selected && <Pressable accessibilityRole="button" accessibilityLabel="К грантам" disabled={busy !== null} onPress={back} style={styles.action}>
      <SymbolView name="chevron.left" size={14} tintColor={colors.link} />
      <Text style={styles.link}>К грантам</Text>
    </Pressable>}
    <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
    {!!workspaceError && <Text accessibilityRole="alert" style={styles.error}>{workspaceError}</Text>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {!!error && <Pressable accessibilityRole="button" disabled={stop}
      onPress={() => void read(selected, !selected)} style={styles.action}>
      <Text style={styles.link}>{selected ? 'Обновить карточку' : 'Обновить гранты'}</Text>
    </Pressable>}
    {!!success && <Text accessibilityLiveRegion="polite" style={styles.link}>{success}</Text>}
    {busy && <ActivityIndicator color={colors.link} accessibilityLabel={busy === 'read' ? 'Загрузка грантов' : 'Сохранение'} />}
  </View>;

  if (selected) return <ScrollView key={selected} contentContainerStyle={content}
    keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
    {header(active?.title ?? rows?.find(row => row.id === selected)?.title ?? 'Заявка на грант')}
    {active && <>
      <View style={styles.card}>
        <Text style={styles.status}>{grantStatuses[active.status]}</Text>
        <Text style={styles.label}>Срок · {date(active.dueAt)}</Text>
        <Text style={styles.meta}>Инициатор · {person(active.initiatorUserId)}</Text>
        {!!active.authorUserId && <Text style={styles.meta}>Постановщик · {person(active.authorUserId)}</Text>}
        <Text style={styles.meta}>Ответственный · {person(active.assigneeId)}</Text>
        {!!active.coAssigneeIds.length &&
          <Text style={styles.meta}>Соисполнители · {active.coAssigneeIds.map(person).join(', ')}</Text>}
        <Text style={styles.meta}>Руководитель · {person(active.leaderUserId)}</Text>
        <Text style={styles.meta}>Председатель · {person(active.chairUserId)}</Text>
        {!!active.description && <Text style={styles.body}>{active.description}</Text>}
      </View>
      {!!active.attachments.length && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Прикреплённые файлы</Text>
        {active.attachments.map(file => <Text key={file.id} style={styles.body}>{file.fileName}</Text>)}
      </View>}
      {!!active.resultText && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Результат</Text>
        <Text style={styles.body}>{active.resultText}</Text>
      </View>}
      {!!active.checklist.length && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Чек-лист</Text>
        {active.checklist.map(item => <Pressable key={item.id} accessibilityRole="checkbox"
          accessibilityLabel={item.title} accessibilityState={{ checked: item.completed, disabled: !editable || !active.allowedActions.includes('check') }}
          disabled={!editable || !active.allowedActions.includes('check')}
          onPress={() => void submit({ action: 'check', itemId: item.id, completed: !item.completed })} style={styles.action}>
          <SymbolView size={20} name={item.completed ? 'checkmark.circle.fill' : 'circle'} tintColor={colors.link} />
          <Text style={styles.body}>{item.title}</Text>
        </Pressable>)}
      </View>}
      {!!deadline && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Запрос на продление</Text>
        <Text style={styles.label}>{date(deadline.dueAt)}</Text>
        <Text style={styles.meta}>{person(deadline.requestedByUserId)}</Text>
        <Text style={styles.body}>{deadline.reason}</Text>
        {expiredDeadline && <Text style={styles.meta}>Предложенный срок уже прошёл.</Text>}
      </View>}
      {!!actions.length && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Действия</Text>
        {!form && actions.map(action => <Pressable key={action} accessibilityRole="button"
          disabled={!editable || (action === 'submit' && !allChecked) || (action === 'approve_deadline' && expiredDeadline)}
          onPress={() => selectAction(action)} style={styles.action}>
          <Text style={styles.link}>{grantActions[action].label}</Text>
        </Pressable>)}
        {actions.includes('submit') && !allChecked && <Text style={styles.meta}>Перед сдачей отметьте все пункты чек-листа.</Text>}
        {form && <View style={styles.form}>
          <Text accessibilityRole="header" style={styles.label}>{form.label}</Text>
          {form.date && <>
            <Text style={styles.meta}>Новый срок по местному времени устройства</Text>
            <TextInput accessibilityLabel="Новый срок" value={due} onChangeText={setDue} placeholder="ДД.ММ.ГГГГ ЧЧ:ММ"
              placeholderTextColor={colors.muted} maxLength={16} autoCorrect={false} editable={editable} style={styles.input} />
          </>}
          {form.field && <>
            <Text style={styles.label}>{form.field}</Text>
            <TextInput accessibilityLabel={form.field} value={text} onChangeText={setText}
              maxLength={12000} multiline editable={editable} style={[styles.input, styles.multiline]} />
          </>}
          <Pressable accessibilityRole="button" disabled={Boolean(formDisabled)} onPress={confirm}
            accessibilityState={{ disabled: Boolean(formDisabled), busy: busy === 'write' }}
            style={[styles.primary, formDisabled && styles.disabled]}>
            <Text style={styles.primaryText}>Подтвердить действие</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy === 'write'} onPress={clearForm} style={styles.action}>
            <Text style={styles.link}>Закрыть форму</Text>
          </Pressable>
        </View>}
      </View>}
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>История</Text>
        {!active.events.length && <Text style={styles.meta}>Событий пока нет.</Text>}
        {active.events.slice().reverse().map(event => <View key={event.id} style={styles.history}>
          <Text style={styles.label}>{historyLabels[event.action] ?? 'Запись истории'}</Text>
          <Text style={styles.meta}>{person(event.actorUserId)} · {date(event.createdAt)}</Text>
          {!!event.dueAt && <Text style={styles.meta}>Срок · {date(event.dueAt)}</Text>}
          {!!event.text && <Text style={styles.body}>{event.text}</Text>}
        </View>)}
      </View>
    </>}
  </ScrollView>;

  const term = query.trim().toLocaleLowerCase();
  const visible = rows?.filter(row => row.title.toLocaleLowerCase().includes(term)
    && (!onlyReview || row.allowedActions.some(action => reviewKeys.includes(action)))) ?? [];
  return <>
    {creating && creators && <GrantCreateForm people={creators} request={request} disabled={stop}
      onClose={() => setCreating(false)}
      onCreated={grant => {
        setCreating(false);
        setSelected(grant.id);
        setDetail(grant);
        setRows(previous => [grant, ...(previous ?? []).filter(row => row.id !== grant.id)]);
        setError('');
        setBlocked(false);
        setSuccess('Заявка отправлена на разрешение запуска.');
      }} />}
    <FlatList key="grant-list" data={visible} keyExtractor={grant => grant.id}
    contentContainerStyle={content} keyboardShouldPersistTaps="handled"
    refreshing={busy === 'read'} onRefresh={stop ? undefined : () => void read('', true)}
    ListHeaderComponent={<>
      {header('Гранты')}
      {!!creators && <CreationButton title="Новый грант" primary disabled={stop} onPress={() => setCreating(true)} />}
      <TextInput accessibilityLabel="Поиск грантов" placeholder="Название заявки" placeholderTextColor={colors.muted}
        value={query} onChangeText={setQuery} clearButtonMode="while-editing" style={styles.input} />
      <View style={styles.filters}>
        {[false, true].map(review => <Pressable key={String(review)} accessibilityRole="button"
          accessibilityState={{ selected: onlyReview === review }} onPress={() => setOnlyReview(review)}
          style={[styles.filter, onlyReview === review && styles.selected]}>
          <Text style={styles.link}>{review ? 'Ждут моего решения' : 'Все'}</Text>
        </Pressable>)}
      </View>
    </>}
    ListEmptyComponent={rows ? <Text style={styles.meta}>Подходящих грантов нет.</Text> : undefined}
    renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => open(item.id)} disabled={stop} style={styles.card}>
      <Text style={styles.title}>{item.title}</Text>
      <Text style={styles.status}>{grantStatuses[item.status]}</Text>
      <Text style={styles.meta}>Срок · {date(item.dueAt)}</Text>
      <Text style={styles.meta}>Ответственный · {person(item.assigneeId)}</Text>
    </Pressable>}
  />
  </>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12, gap: layout.rowGap },
  header: { paddingBottom: 8, gap: 8 },
  heading: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  card: { padding: layout.inset, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, borderRadius: layout.card, backgroundColor: colors.surface },
  title: { color: colors.navy, fontSize: 18, fontWeight: '700' },
  label: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  status: { color: colors.link, backgroundColor: colors.selected, alignSelf: 'flex-start',
    paddingHorizontal: 8, paddingVertical: 4, borderRadius: 20, fontSize: 14, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 14 },
  body: { color: colors.ink, fontSize: 16, flexShrink: 1 },
  link: { color: colors.link, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  action: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start' },
  form: { gap: 8, paddingTop: 9, borderTopWidth: 1, borderColor: colors.line },
  history: { gap: 4, paddingVertical: 7, borderTopWidth: 1, borderColor: colors.line },
  input: { minHeight: 44, borderRadius: layout.control, padding: 12, color: colors.ink,
    backgroundColor: colors.surface, fontSize: 16, borderWidth: 1, borderColor: colors.line },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  primary: { minHeight: 44, padding: 10, justifyContent: 'center', borderRadius: layout.control, backgroundColor: colors.navy },
  primaryText: { color: colors.surface, textAlign: 'center', fontSize: 15, fontWeight: '700' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingVertical: 8 },
  filter: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: layout.control },
  selected: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.turquoise },
  disabled: { opacity: 0.5 },
  error: { color: colors.error, fontSize: 14 },
});
