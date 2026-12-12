import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { closeUnsavedForm, useSectionBack } from './EdgeBack';
import { ApiError } from './api';
import { CreationButton } from './CreationFields';
import ProjectCreateForm from './ProjectCreateForm';
import ProjectSourceFiles from './ProjectSourceFiles';
import { changeProjectItem, loadProjectHub, workStatuses, type ProjectAccess, type ProjectHub,
  type WorkChange, type WorkStatus } from './projects';
import { useFullWorkspaceRecord } from './fullWorkspaceRecord';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';

const dateOnly = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const dateTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const money = new Intl.NumberFormat('ru-RU');
const statuses = Object.keys(workStatuses) as WorkStatus[];

function date(value: string | null) {
  const time = value ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? (value?.length === 10 ? dateOnly : dateTime).format(time) : '—';
}

type Props = { access: ProjectAccess; request: AuthorizedRequest; disabled: boolean; workspaceError: string };
type Destination = WorkStatus | 'publish';

export default function ProjectHubScreen({ access, request, disabled, workspaceError }: Props) {
  const insets = useSafeAreaInsets();
  const pending = useRef(false);
  const loadedAccess = useRef<ProjectAccess | null>(null);
  const loadedCreatedId = useRef('');
  const [hub, setHub] = useState<ProjectHub | null>(null);
  const [busy, setBusy] = useState<'load' | 'save' | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdId, setCreatedId] = useState('');
  const [onlyActive, setOnlyActive] = useState(true);
  const [projectId, setProjectId] = useState('');
  const [streamId, setStreamId] = useState('');
  const [itemId, setItemId] = useState('');
  const [choice, setChoice] = useState<Destination | null>(null);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const project = hub?.projects.find(row => row.id === projectId);
  const stream = hub?.workstreams.find(row => row.id === streamId && row.projectId === project?.id);
  const item = hub?.items.find(row => row.id === itemId && row.workstreamId === stream?.id && row.projectId === project?.id);
  const stop = disabled || busy !== null;
  const workItems = hub?.items.filter(row => row.workstreamId === stream?.id && row.projectId === project?.id) ?? [];
  const directions = hub?.workstreams.filter(row => row.projectId === project?.id) ?? [];
  const canEdit = Boolean(project?.canEdit && project.lifecycleStatus === 'active' && access.canEdit);
  const canComment = Boolean(access.viewerId && project && item && (project.canEdit
    || project.responsibleUserIds.includes(access.viewerId) || item.assigneeUserIds.includes(access.viewerId)));
  const canPublish = Boolean(canEdit && access.canPublish && item?.kind === 'event' && item.status !== 'cancelled'
    && !item.calendarEventId && !item.schedulePending && item.startsAt && item.dueAt);
  const actions = canEdit && item && item.status !== 'cancelled' ? statuses.filter(status => status !== item.status
    && (status !== 'rejected' || item.kind === 'task')) : [];
  const needsReason = choice === 'rejected' || choice === 'cancelled';
  const person = (id: string) => access.people.get(id) ?? 'Сотрудник недоступен';
  const people = (ids: string[]) => ids.map(person).join(', ');
  const content = [styles.content, { paddingBottom: insets.bottom + 20 }];

  async function refresh() {
    if (pending.current) return;
    pending.current = true;
    setBusy('load');
    setError('');
    try {
      const current = await request(loadProjectHub);
      setHub(current);
      if (createdId && current.projects.some(row => row.id === createdId)) {
        setProjectId(createdId);
        setCreatedId('');
      }
      setBlocked(false);
      setChoice(null);
      setReason('');
    } catch (failure) {
      const denied = failure instanceof ApiError && [403, 404].includes(failure.status);
      if (denied) setHub(null);
      setError(denied ? 'Проекты недоступны для вашей учётной записи.' : 'Не удалось обновить проекты. Попробуйте ещё раз.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  const refreshOnOpen = useEffectEvent(() => {
    if (disabled || loadedAccess.current === access) return;
    loadedAccess.current = access;
    void refresh();
  });
  useEffect(() => { refreshOnOpen(); }, [access, disabled]);
  const refreshCreatedProject = useEffectEvent(() => {
    if (!createdId || disabled || loadedCreatedId.current === createdId) return;
    loadedCreatedId.current = createdId;
    void refresh();
  });
  useEffect(() => { refreshCreatedProject(); }, [createdId, disabled]);

  async function save(change: WorkChange) {
    if (!item || pending.current || stop || blocked) return;
    pending.current = true;
    setBusy('save');
    setError('');
    setMessage('');
    try {
      const updated = await request((origin, token) => changeProjectItem(origin, token, item, change));
      setHub(current => current && { ...current, items: current.items.map(row => row.id === updated.id ? updated : row) });
      if (!('status' in change) && !('publish' in change)) setComment('');
      setChoice(null);
      setReason('');
      setMessage('Изменения сохранены.');
    } catch (failure) {
      const status = failure instanceof ApiError ? failure.status : 0;
      setBlocked(status !== 422);
      setError(status === 403 || status === 404 ? 'Действие недоступно. Обновите проект.'
        : status === 409 ? 'Работа изменилась. Обновите проект и проверьте состояние.'
        : status === 422 ? 'Проверьте данные и причину изменения.'
        : 'Workspace не подтвердил действие. Обновите проект и проверьте результат.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  function back() {
    setMessage('');
    setChoice(null);
    setReason('');
    setComment('');
    if (itemId) setItemId('');
    else if (streamId) setStreamId('');
    else setProjectId('');
  }

  useFullWorkspaceRecord('project_hub', project?.id);
  useSectionBack(Boolean(projectId), () => {
    if (busy === 'save') return;
    if (choice) closeUnsavedForm(Boolean(reason), () => {
      setChoice(null);
      setReason('');
    });
    else closeUnsavedForm(Boolean(itemId && comment), back);
  });

  const heading = (title: string, previous?: string) => <View style={styles.header}>
    {!!previous && <Pressable accessibilityRole="button" accessibilityLabel={previous}
      onPress={back} disabled={busy === 'save'} style={styles.action}>
      <SymbolView name="chevron.left" size={14} tintColor={colors.link} />
      <Text style={styles.link}>{previous}</Text>
    </Pressable>}
    <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
    {!!workspaceError && <Text accessibilityRole="alert" style={styles.error}>{workspaceError}</Text>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {!!message && <Text accessibilityLiveRegion="polite" style={styles.link}>{message}</Text>}
    {busy === 'load' && <ActivityIndicator accessibilityLabel="Загрузка проектов" color={colors.link} />}
    {!!error && <Pressable accessibilityRole="button" disabled={stop} onPress={() => void refresh()} style={styles.action}>
      <Text style={styles.link}>Обновить проекты</Text>
    </Pressable>}
  </View>;

  if (projectId) return <ScrollView key={itemId || streamId || projectId}
    contentContainerStyle={content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
    {heading(item?.title ?? stream?.title ?? project?.title ?? 'Проект недоступен',
      itemId ? 'К направлению' : streamId ? 'К проекту' : 'К проектам')}
    {(itemId && !item) || (streamId && !stream) || !project ? <Text style={styles.meta}>Запись недоступна.</Text> : item ? <>
      <View style={styles.card}>
        <Text style={styles.label}>{item.kind === 'task' ? 'Задача' : 'Мероприятие'} · {workStatuses[item.status]}</Text>
        {!!item.description && <Text style={styles.body}>{item.description}</Text>}
        <Text style={styles.meta}>Начало · {date(item.startsAt)}</Text>
        <Text style={styles.meta}>Срок · {date(item.dueAt)}</Text>
        <Text style={styles.meta}>Исполнители · {people(item.assigneeUserIds) || 'Не назначены'}</Text>
        {!!item.calendarEventId && <Text style={styles.link}>Опубликовано в календаре</Text>}
        {item.schedulePending && <Text style={styles.meta}>Ожидает назначения времени</Text>}
      </View>
      {(actions.length > 0 || canPublish) && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>Действия</Text>
        {!choice && actions.map(status => <Pressable key={status} accessibilityRole="button"
          disabled={stop || blocked} onPress={() => { setChoice(status); setReason(''); }} style={styles.action}>
          <Text style={styles.link}>{status === 'rejected' ? 'Отклонить работу' : status === 'cancelled'
            ? 'Отменить работу' : 'Перевести: ' + workStatuses[status]}</Text>
        </Pressable>)}
        {!choice && canPublish && <Pressable accessibilityRole="button" style={styles.action}
          disabled={stop || blocked} onPress={() => setChoice('publish')}>
          <Text style={styles.link}>Опубликовать в календаре</Text>
        </Pressable>}
        {choice && <View style={styles.form}>
          <Text style={styles.label}>{choice === 'publish' ? 'Опубликовать мероприятие в общем календаре?'
            : 'Установить состояние «' + workStatuses[choice] + '»?'}</Text>
          {needsReason && <TextInput accessibilityLabel="Причина изменения" placeholder="Укажите причину"
            placeholderTextColor={colors.muted} value={reason} onChangeText={setReason} maxLength={4000}
            editable={!stop && !blocked} multiline style={styles.input} />}
          <Pressable accessibilityRole="button" disabled={stop || blocked || (needsReason && !reason.trim())}
            accessibilityState={{ disabled: stop || blocked || (needsReason && !reason.trim()), busy: busy === 'save' }}
            onPress={() => void save(choice === 'publish' ? { publish: true } : { status: choice, comment: reason.trim() })}
            style={[styles.primary, (stop || blocked || (needsReason && !reason.trim())) && styles.disabled]}>
            <Text style={styles.primaryText}>Подтвердить</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy === 'save'} onPress={() => setChoice(null)} style={styles.action}>
            <Text style={styles.link}>Отказаться от изменения</Text>
          </Pressable>
        </View>}
      </View>}
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>История работы</Text>
        {!item.actions.length && <Text style={styles.meta}>Событий пока нет.</Text>}
        {item.actions.map((entry, index) => <View key={entry.createdAt + ':' + index} style={styles.history}>
          <Text style={styles.label}>{entry.action === 'comment' ? 'Комментарий'
            : [entry.fromStatus, entry.toStatus].flatMap(value => value ? [workStatuses[value]] : []).join(' → ') || 'Смена состояния'}</Text>
          <Text style={styles.meta}>{person(entry.actorUserId)} · {date(entry.createdAt)}</Text>
          {!!entry.comment && <Text style={styles.body}>{entry.comment}</Text>}
        </View>)}
        {canComment && <>
          <TextInput accessibilityLabel="Комментарий к работе" placeholder="Добавить комментарий"
            placeholderTextColor={colors.muted} value={comment} onChangeText={setComment}
            editable={!stop} maxLength={4000} multiline style={styles.input} />
          <Pressable accessibilityRole="button" disabled={stop || blocked || !comment.trim()}
            onPress={() => void save({ comment: comment.trim() })}
            style={[styles.primary, (stop || blocked || !comment.trim()) && styles.disabled]}>
            <Text style={styles.primaryText}>Отправить комментарий</Text>
          </Pressable>
        </>}
      </View>
    </> : stream ? <>
      <View style={styles.card}>
        <Text style={styles.meta}>{date(stream.startDate)} — {date(stream.endDate)}</Text>
        {!!stream.description && <Text style={styles.body}>{stream.description}</Text>}
      </View>
      <Text accessibilityRole="header" style={styles.title}>Задачи и мероприятия</Text>
      {workItems.map(row =>
        <Pressable key={row.id} accessibilityRole="button" onPress={() => setItemId(row.id)} style={styles.card}>
          <Text style={styles.title}>{row.title}</Text>
          <Text style={styles.meta}>{row.kind === 'task' ? 'Задача' : 'Мероприятие'} · {workStatuses[row.status]}</Text>
          {row.dueAt && <Text style={styles.meta}>Срок · {date(row.dueAt)}</Text>}
        </Pressable>)}
      {!workItems.length &&
        <Text style={styles.meta}>В направлении пока нет работ.</Text>}
    </> : <>
      <View style={styles.card}>
        <Text style={styles.label}>{project.code} · {project.lifecycleStatus === 'active' ? 'Активный' : 'Завершён'}</Text>
        <Text style={styles.meta}>{project.accessStatus === 'open' ? 'Открытый проект' : 'Закрытый проект'}</Text>
        <Text style={styles.meta}>Руководитель · {person(project.managerUserId)}</Text>
        {!!project.responsibleUserIds.length && <Text style={styles.meta}>Ответственные · {people(project.responsibleUserIds)}</Text>}
        <Text style={styles.meta}>Период · {date(project.startDate)} — {date(project.endDate)}</Text>
        <Text style={styles.meta}>Плановый бюджет · {money.format(project.budget)} {project.currency}</Text>
        {!!project.description && <Text style={styles.body}>{project.description}</Text>}
      </View>
      <ProjectSourceFiles key={project.id} projectId={project.id} request={request} disabled={stop} />
      <Text accessibilityRole="header" style={styles.title}>Направления</Text>
      {directions.map(row =>
        <Pressable key={row.id} accessibilityRole="button" onPress={() => setStreamId(row.id)} style={styles.card}>
          <Text style={styles.title}>{row.title}</Text>
          {(row.startDate || row.endDate) && <Text style={styles.meta}>{date(row.startDate)} — {date(row.endDate)}</Text>}
        </Pressable>)}
      {!directions.length && <Text style={styles.meta}>В проекте пока нет направлений.</Text>}
    </>}
  </ScrollView>;

  const term = query.trim().toLocaleLowerCase();
  const visible = hub?.projects.filter(row => (!onlyActive || row.lifecycleStatus === 'active')
    && [row.title, row.code].some(part => part.toLocaleLowerCase().includes(term))) ?? [];
  return <>
    {creating && access.canCreate && <ProjectCreateForm access={access} request={request} disabled={stop}
      onClose={() => setCreating(false)}
      onCreated={(id, row) => {
        setCreating(false);
        setMessage('Проект создан.');
        if (row) {
          setHub(current => current ? { ...current, projects: [row, ...current.projects.filter(value => value.id !== row.id)] }
            : { projects: [row], workstreams: [], items: [] });
          setProjectId(id);
        } else {
          setCreatedId(id);
        }
      }} />}
    <FlatList key="project-list"  data={visible} keyExtractor={row => row.id}
    contentContainerStyle={content} keyboardShouldPersistTaps="handled"
    refreshing={busy === 'load'} onRefresh={stop ? undefined : () => void refresh()}
    ListHeaderComponent={<>
      {heading('Проекты')}
      {access.canCreate && <CreationButton primary title="Новый проект" disabled={stop} onPress={() => setCreating(true)} />}
      <TextInput accessibilityLabel="Поиск проектов" placeholder="Название или код" placeholderTextColor={colors.muted}
        value={query} onChangeText={setQuery} clearButtonMode="while-editing" style={styles.input} />
      <View style={styles.filters}>
        {[true, false].map(active => <Pressable accessibilityRole="button" key={String(active)}
          accessibilityState={{ selected: onlyActive === active }} onPress={() => setOnlyActive(active)}
          style={[styles.filter, onlyActive === active && styles.selected]}>
          <Text style={styles.link}>{active ? 'Активные' : 'Все проекты'}</Text>
        </Pressable>)}
      </View>
    </>}
    ListEmptyComponent={hub ? <Text style={styles.meta}>Подходящих проектов нет.</Text> : undefined}
    renderItem={({ item: row }) => <Pressable accessibilityRole="button" onPress={() => setProjectId(row.id)} style={styles.card}>
      <Text style={styles.label}>{row.code} · {row.lifecycleStatus === 'active' ? 'Активный' : 'Завершён'}</Text>
      <Text style={styles.title}>{row.title}</Text>
      <Text style={styles.meta}>Руководитель · {person(row.managerUserId)}</Text>
    </Pressable>}
  />
  </>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12, gap: layout.rowGap },
  header: { gap: 8, paddingBottom: 8 },
  heading: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  title: { color: colors.navy, fontSize: 18, fontWeight: '700' },
  label: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 14 },
  body: { color: colors.ink, fontSize: 16 },
  card: { padding: layout.inset, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, borderRadius: layout.card, backgroundColor: colors.surface },
  action: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start' },
  link: { color: colors.link, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  form: { gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: colors.line },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingVertical: 8 },
  filter: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: layout.control },
  selected: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.turquoise },
  history: { gap: 4, paddingVertical: 7, borderTopWidth: 1, borderColor: colors.line },
  input: { minHeight: 44, padding: 10, borderWidth: 1, borderColor: colors.line, borderRadius: layout.control,
    color: colors.ink, backgroundColor: colors.surface, fontSize: 16 },
  primary: { minHeight: 44, padding: 10, justifyContent: 'center', borderRadius: layout.control, backgroundColor: colors.navy },
  primaryText: { color: colors.surface, textAlign: 'center', fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  error: { color: colors.error, fontSize: 14 },
});
