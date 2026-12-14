import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo, useRef, useState } from 'react';
import { FlatList, Keyboard, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ApiError } from './api';
import { CreationButton, Field, PersonChoices } from './CreationFields';
import { closeUnsavedForm, useSectionBack } from './EdgeBack';
import {
  allowedProjectStages, currencies, filterRegisterProjects, projectDraft, validateProjectDraft,
  type ProjectDraft, type ProjectRegister, type ProjectStage, type RegisterFilter, type RegisterProject,
} from './projectRegister';
import { projectSaveError, saveRegisterProject } from './projectRegisterApi';
import { colors, layout, themedColor } from './theme';
import type { AuthorizedRequest } from './workspace';

const filters: readonly { id: RegisterFilter; title: string }[] = [
  { id: 'active', title: 'В работе' }, { id: 'completed', title: 'Завершённые' }, { id: 'all', title: 'Все' },
];
const amount = new Intl.NumberFormat('ru-RU');
const days = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const timestamps = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const tint = {
  success: themedColor('#146345', '#A5E5C4'),
  successSurface: themedColor('#E4F4EC', '#203D36'),
  failureSurface: themedColor('#FBEEEE', '#48292E'),
};

function money(value: number, project: RegisterProject) {
  return amount.format(value) + ' ' + project.currency;
}

function period(project: RegisterProject) {
  const start = project.startDate && days.format(Date.parse(project.startDate));
  const end = project.endDate && days.format(Date.parse(project.endDate));
  if (start && end) return start === end ? start : start + ' — ' + end;
  if (start) return 'С ' + start;
  if (end) return 'До ' + end;
  return 'Сроки не заданы';
}

function Badge({ stage, label }: { stage: ProjectStage; label: string }) {
  return <View style={[styles.badge, stage === 'success' && styles.successBadge, stage === 'failure' && styles.failureBadge]}>
    <Text style={[styles.badgeLabel, stage === 'success' && styles.successText, stage === 'failure' && styles.error]}>{label}</Text>
  </View>;
}

function BackLink({ title, disabled, onPress }: { title: string; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={styles.back}>
    <SymbolView name="chevron.left" size={13} tintColor={colors.link} accessible={false} />
    <Text style={styles.link}>{title}</Text>
  </Pressable>;
}

function Choice({ title, selected, disabled, onPress }: {
  title: string; selected: boolean; disabled?: boolean; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.choice, (selected || pressed) && styles.selected]}>
    <Text style={[styles.muted, selected && styles.link]}>{title}</Text>
  </Pressable>;
}

function ProjectRow({ project, manager, label, onPress }: {
  project: RegisterProject; manager: string; label: string; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={project.title}
    accessibilityValue={{ text: [project.code, label, manager].join(', ') }} onPress={onPress}
    style={({ pressed }) => [styles.card, styles.row, pressed && styles.selected]}>
    <View style={styles.icon}><SymbolView name="folder" size={18} tintColor={colors.link} accessible={false} /></View>
    <View style={styles.rowBody}>
      <Text style={styles.muted}>{project.code}</Text>
      <Text style={styles.rowTitle}>{project.title}</Text>
      {!!manager && <Text style={styles.muted}>{manager}</Text>}
      <Badge stage={project.stage} label={label} />
    </View>
    <SymbolView name="chevron.right" size={13} tintColor={colors.muted} accessible={false} />
  </Pressable>;
}

type Props = {
  access: ProjectRegister;
  activeProject?: RegisterProject;
  disabled: boolean;
  refreshing: boolean;
  error: string;
  request: AuthorizedRequest;
  canOpenChat: boolean;
  onChat: (id: string) => void;
  onFull: () => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onUpdate: (project: RegisterProject) => void;
  onRefresh: () => void;
};

export default function ProjectRegisterScreen(props: Props) {
  const { access, activeProject, disabled, refreshing, error, onFull, onOpen, onClose, onUpdate, onRefresh } = props;
  const [filter, setFilter] = useState<RegisterFilter>('active');
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<{ project?: RegisterProject }>();
  const visible = useMemo(() => filterRegisterProjects(access.items ?? [], filter, query, access.people),
    [access.items, access.people, filter, query]);
  const completed = access.items?.filter(project => project.status === 'completed').length ?? 0;
  const total = access.items?.length ?? 0;

  useSectionBack(Boolean(activeProject && !editor), () => { if (!disabled) onClose(); });

  if (editor) return <ProjectEditor {...props} base={editor.project}
    onCancel={() => setEditor(undefined)} onSaved={project => {
      onUpdate(project);
      onOpen(project.id);
      if (editor.project === undefined) {
        setFilter('active');
        setQuery('');
      }
      setEditor(undefined);
    }} />;

  if (activeProject) return <ProjectDetail key={activeProject.id} {...props} project={activeProject}
    onEdit={() => setEditor({ project: activeProject })} onMoved={project => {
      onUpdate(project);
      if ((filter === 'active' && project.status === 'completed') || (filter === 'completed' && project.status !== 'completed')) {
        setFilter('all');
      }
    }} />;

  return <FlatList data={visible} keyExtractor={project => project.id} contentContainerStyle={styles.content}
    keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled"
    refreshing={refreshing} onRefresh={disabled ? undefined : onRefresh}
    ListHeaderComponent={<View style={styles.header}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={styles.title}>Список проектов</Text>
        {access.canCreate && access.items !== null && <Pressable accessibilityRole="button" accessibilityLabel="Создать проект"
          disabled={disabled} onPress={() => { Keyboard.dismiss(); setEditor({}); }} style={[styles.add, disabled && styles.disabled]}>
          <SymbolView name="plus" size={17} tintColor={colors.link} accessible={false} />
        </Pressable>}
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {access.items !== null && <>
        <View style={styles.overview}>
          <ProjectCount count={total - completed} title="В работе" />
          <View style={styles.separator} />
          <ProjectCount count={completed} title="Завершено" />
        </View>
        <View style={styles.search}>
          <SymbolView name="magnifyingglass" size={16} tintColor={colors.muted} accessible={false} />
          <TextInput accessibilityLabel="Поиск проектов" value={query} onChangeText={setQuery}
            placeholder="Название, код или ответственный" placeholderTextColor={colors.muted}
            autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" style={styles.searchInput} />
        </View>
        <View style={styles.choices}>
          {filters.map(item => <Choice key={item.id} title={item.title} selected={filter === item.id}
            onPress={() => setFilter(item.id)} />)}
        </View>
      </>}
    </View>}
    renderItem={({ item }) => <ProjectRow project={item} label={access.labels[item.stage]}
      manager={access.people.get(item.managerUserId) ?? ''} onPress={() => { Keyboard.dismiss(); onOpen(item.id); }} />}
    ListEmptyComponent={<View style={[styles.card, styles.empty]}>
      <Text style={styles.rowTitle}>{access.items === null ? 'Не удалось загрузить проекты'
        : query.trim() ? 'Проекты не найдены' : filter === 'completed' ? 'Нет завершённых проектов'
          : filter === 'active' && total ? 'Нет проектов в работе' : 'Проектов пока нет'}</Text>
      {access.items === null && <CreationButton title="Обновить список" disabled={disabled} onPress={onRefresh} />}
      {access.items !== null && !!query.trim() && <Text style={styles.muted}>Попробуйте изменить запрос или фильтр.</Text>}
    </View>}
    ListFooterComponent={(access.canManageWorkflow || access.items === null)
      ? <CreationButton title={access.canManageWorkflow ? 'Полный раздел · настройки этапов' : 'Полный раздел'}
          disabled={disabled} onPress={onFull} /> : undefined} />;
}

function ProjectCount({ count, title }: { count: number; title: string }) {
  return <View style={styles.count}>
    <Text style={styles.countValue}>{amount.format(count)}</Text>
    <Text style={styles.muted}>{title}</Text>
  </View>;
}

function Fact({ icon, label, value }: { icon: SFSymbol; label: string; value: string }) {
  return <View style={styles.fact}>
    <SymbolView name={icon} size={17} tintColor={colors.link} accessible={false} />
    <View style={styles.flex}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  </View>;
}

function ProjectDetail({ project, access, request, disabled, refreshing, error, canOpenChat, onChat,
  onRefresh, onClose, onEdit, onMoved }: Props & {
  project: RegisterProject; onEdit: () => void; onMoved: (project: RegisterProject) => void;
}) {
  const [target, setTarget] = useState<ProjectStage>();
  const [comment, setComment] = useState('');
  const [moving, setMoving] = useState(false);
  const [failure, setFailure] = useState('');
  const [reviewItems, setReviewItems] = useState<ProjectRegister['items']>();
  const pending = useRef(false);
  const available = allowedProjectStages(project, access);
  const needsRefresh = reviewItems !== undefined && reviewItems === access.items;
  const destination = target && available.includes(target) ? target : undefined;
  const canEdit = access.canEdit && project.canEdit;

  function select(stage: ProjectStage) {
    setTarget(target === stage ? undefined : stage);
    setFailure('');
  }

  async function move() {
    if (disabled || pending.current || needsRefresh || !destination) return;
    if (destination === 'failure' && !comment.trim()) {
      setFailure('Укажите причину завершения проекта с этим результатом.');
      return;
    }
    pending.current = true;
    setMoving(true);
    setFailure('');
    Keyboard.dismiss();
    try {
      const result = await request((origin, token) =>
        saveRegisterProject(origin, token, { kind: 'move', id: project.id, stage: destination, comment }));
      setTarget(undefined);
      setComment('');
      setReviewItems(undefined);
      onMoved(result);
    } catch (reason) {
      setFailure(projectSaveError(reason));
      if (!(reason instanceof ApiError) || reason.status >= 500 || reason.status === 409) setReviewItems(access.items);
    } finally {
      pending.current = false;
      setMoving(false);
    }
  }

  return <ScrollView contentContainerStyle={styles.content} automaticallyAdjustKeyboardInsets
    keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled"
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={disabled ? undefined : onRefresh} tintColor={colors.link} />}>
    <BackLink title="К списку проектов" onPress={onClose} disabled={disabled || moving} />
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    <View style={[styles.card, styles.details]}>
      <Text style={styles.muted}>{project.code}</Text>
      <Text accessibilityRole="header" style={styles.title}>{project.title}</Text>
      <Badge stage={project.stage} label={access.labels[project.stage]} />
      <Fact icon="person.crop.circle" label="Ответственный" value={access.people.get(project.managerUserId) ?? 'Сотрудник'} />
      <Fact icon="calendar" label="Сроки" value={period(project)} />
      {!!project.description && <Text style={styles.body}>{project.description}</Text>}
      {canEdit && <CreationButton title="Редактировать проект" disabled={disabled || moving} onPress={onEdit} />}
      {canOpenChat && project.chatId && <CreationButton title="Открыть чат проекта" disabled={disabled || moving}
        onPress={() => { if (project.chatId) onChat(project.chatId); }} />}
    </View>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.subtitle}>Бюджет</Text>
      <Text style={styles.countValue}>{money(project.budget, project)}</Text>
      <View style={styles.budgetBreakdown}>
        <View style={styles.flex}><Text style={styles.muted}>Потрачено</Text>
          <Text style={styles.factValue}>{money(project.spentBudget, project)}</Text></View>
        <View style={styles.flex}><Text style={styles.muted}>Остаток</Text>
          <Text style={styles.factValue}>{money(project.budget - project.spentBudget, project)}</Text></View>
      </View>
    </View>
    {available.length > 0 && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.subtitle}>Сменить этап</Text>
      <View style={styles.choices}>
        {available.map(stage => <Choice key={stage} title={access.labels[stage]} selected={destination === stage}
          disabled={disabled || moving || needsRefresh} onPress={() => select(stage)} />)}
      </View>
      {destination && <>
        <Field label={destination === 'failure' ? 'Причина' : 'Комментарий'} multiline value={comment}
          onChangeText={setComment} maxLength={4000} editable={!disabled && !moving && !needsRefresh}
          placeholder={destination === 'failure' ? 'Обязательное поле' : 'По желанию'} />
        <CreationButton title={moving ? 'Сохраняю…' : 'Подтвердить этап'} busy={moving}
          disabled={disabled || moving || needsRefresh} onPress={() => void move()} primary />
      </>}
      {!!failure && (target !== project.stage || needsRefresh) && <Text accessibilityRole="alert" style={styles.error}>{failure}</Text>}
      {needsRefresh && <CreationButton title="Обновить список" disabled={disabled} onPress={onRefresh} />}
    </View>}
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.subtitle}>История этапов</Text>
      {project.history.length ? project.history.map(entry => <View key={entry.id} style={styles.history}>
        <View style={styles.dot} />
        <View style={styles.flex}>
          <Text style={styles.factValue}>{entry.fromStage
            ? access.labels[entry.fromStage] + ' → ' + access.labels[entry.toStage] : 'Создание проекта'}</Text>
          <Text style={styles.muted}>{[access.people.get(entry.actorUserId), timestamps.format(Date.parse(entry.createdAt))]
            .filter(Boolean).join(' · ')}</Text>
          {!!entry.comment && <Text style={styles.body}>{entry.comment}</Text>}
        </View>
      </View>) : <Text style={styles.muted}>Записей пока нет.</Text>}
    </View>
  </ScrollView>;
}

function ProjectEditor({ base, access, disabled, request, onCancel, onSaved, onRefresh, onOpen }: Props & {
  base?: RegisterProject; onCancel: () => void; onSaved: (project: RegisterProject) => void;
}) {
  const [initial] = useState(() => projectDraft(base, access.viewerId));
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reviewItems, setReviewItems] = useState<ProjectRegister['items']>();
  const pending = useRef(false);
  const needsRefresh = reviewItems !== undefined && reviewItems === access.items;
  const latest = access.items?.find(project => project.id === base?.id);
  const existing = !base && reviewItems !== undefined && !needsRefresh
    ? access.items?.find(project => project.code.toUpperCase() === draft.code.trim().toUpperCase()) : undefined;
  const allowed = base ? access.canEdit && latest?.canEdit === true : access.canCreate && access.items !== null;
  const originalManager = base && access.people.get(base.managerUserId);
  const people = originalManager && !access.activePeople.some(person => person.id === base.managerUserId)
    ? [...access.activePeople, { id: base.managerUserId, name: originalManager + ' (недоступен)' }] : access.activePeople;
  const changed = Object.keys(initial).some(key => initial[key as keyof ProjectDraft] !== draft[key as keyof ProjectDraft]);
  const close = () => { if (!pending.current) closeUnsavedForm(changed, onCancel); };
  useSectionBack(true, close);

  function set<K extends keyof ProjectDraft>(key: K, value: ProjectDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }));
    setError('');
  }

  async function save() {
    if (!allowed || disabled || pending.current || needsRefresh || existing || (base && !changed)) return;
    let input;
    try {
      input = validateProjectDraft(draft, access.activePeople);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Проверьте поля проекта.');
      return;
    }
    pending.current = true;
    setSaving(true);
    setError('');
    Keyboard.dismiss();
    try {
      const project = await request((origin, token) =>
        saveRegisterProject(origin, token, base ? { kind: 'edit', id: base.id, input } : { kind: 'create', input }));
      onSaved(project);
    } catch (reason) {
      setError(projectSaveError(reason));
      if (!(reason instanceof ApiError) || reason.status >= 500) setReviewItems(access.items);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const locked = disabled || saving || !allowed || needsRefresh;
  return <ScrollView contentContainerStyle={styles.content} automaticallyAdjustKeyboardInsets
    keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
    <BackLink title={base ? 'К проекту' : 'К списку проектов'} onPress={close} disabled={saving} />
    <Text accessibilityRole="header" style={styles.title}>{base ? 'Редактировать проект' : 'Новый проект'}</Text>
    <View style={styles.card}>
      <Field label="Название" value={draft.title} onChangeText={value => set('title', value)} maxLength={240} editable={!locked} />
      <Field label="Код проекта" value={draft.code} onChangeText={value => set('code', value)}
        maxLength={48} autoCapitalize="characters" editable={!locked} />
      <PersonChoices people={people} label="Ответственный" selected={[draft.managerUserId]}
        onToggle={id => set('managerUserId', id)} disabled={locked} />
      <Field label="Описание" multiline value={draft.description} onChangeText={value => set('description', value)}
        maxLength={20_000} editable={!locked} />
    </View>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.subtitle}>Сроки</Text>
      <Field label="Дата начала" value={draft.startDate} onChangeText={value => set('startDate', value)}
        placeholder="ГГГГ-ММ-ДД" keyboardType="numbers-and-punctuation" maxLength={10} editable={!locked} />
      <Field label="Дата окончания" value={draft.endDate} onChangeText={value => set('endDate', value)}
        placeholder="ГГГГ-ММ-ДД" keyboardType="numbers-and-punctuation" maxLength={10} editable={!locked} />
    </View>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.subtitle}>Бюджет</Text>
      <View style={styles.choices}>
        {currencies.map(currency => <Choice key={currency} title={currency} disabled={locked}
          selected={draft.currency === currency} onPress={() => set('currency', currency)} />)}
      </View>
      <Field label="Сумма бюджета" value={draft.budget} keyboardType="number-pad" onChangeText={value => set('budget', value)} editable={!locked} />
      <Field label="Потрачено" value={draft.spentBudget} keyboardType="number-pad"
        onChangeText={value => set('spentBudget', value)} editable={!locked} />
    </View>
    {existing ? <>
      <Text accessibilityRole="alert" style={styles.error}>В списке есть проект с этим кодом. Проверьте его карточку.</Text>
      <CreationButton title="Открыть проект с этим кодом" disabled={disabled} onPress={() => {
        closeUnsavedForm(changed, () => { onCancel(); onOpen(existing.id); });
      }} />
    </> : (!allowed || error) && <Text accessibilityRole="alert" style={styles.error}>
      {allowed ? error : 'Проект недоступен для сохранения.'}
    </Text>}
    {needsRefresh && <CreationButton title="Обновить список" disabled={disabled} onPress={onRefresh} />}
    <CreationButton title={saving ? 'Сохраняю…' : base ? 'Сохранить изменения' : 'Создать проект'} primary
      disabled={locked || Boolean(existing) || Boolean(base && !changed)} busy={saving} onPress={() => void save()} />
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { padding: layout.inset, paddingBottom: 24, gap: 12 },
  header: { gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: colors.ink, fontSize: 29, fontWeight: '700', flexShrink: 1 },
  subtitle: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  overview: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: colors.selected, borderRadius: layout.card, padding: 14, gap: 12 },
  separator: { width: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  count: { flex: 1, gap: 2 },
  countValue: { color: colors.navy, fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
  add: { minWidth: layout.target, minHeight: layout.target, marginLeft: 'auto', borderRadius: 22,
    backgroundColor: colors.selected, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line, backgroundColor: colors.surface, borderRadius: layout.control },
  searchInput: { flex: 1, color: colors.ink, minHeight: 46, paddingVertical: 8, fontSize: 16 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { minHeight: layout.target, borderRadius: 24, paddingHorizontal: 12, justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: colors.surface },
  selected: { borderColor: colors.selected, backgroundColor: colors.selected },
  muted: { color: colors.muted, fontSize: 14, flexShrink: 1 },
  link: { color: colors.link, fontWeight: '700', fontSize: 14 },
  card: { padding: layout.inset, gap: 10, borderRadius: layout.card, backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBody: { flex: 1, gap: 3 },
  rowTitle: { color: colors.ink, fontSize: 17, fontWeight: '700' },
  icon: { backgroundColor: colors.selected, borderRadius: 19, width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  badge: { alignSelf: 'flex-start', borderRadius: 14, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: colors.selected },
  badgeLabel: { color: colors.link, fontSize: 13, fontWeight: '600' },
  successBadge: { backgroundColor: tint.successSurface },
  successText: { color: tint.success },
  failureBadge: { backgroundColor: tint.failureSurface },
  back: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, alignSelf: 'flex-start' },
  empty: { alignItems: 'center' },
  details: { gap: 11 },
  flex: { flex: 1, gap: 2 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  factValue: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  budgetBreakdown: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  body: { color: colors.ink, fontSize: 15 },
  history: { flexDirection: 'row', gap: 10 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.turquoise, marginTop: 6 },
  error: { color: colors.error },
  disabled: { opacity: 0.55 },
});
