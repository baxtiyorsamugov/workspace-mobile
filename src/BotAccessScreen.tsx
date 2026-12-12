import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS, ActivityIndicator, Alert, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { ApiError } from './api';
import { CreationButton, Field } from './CreationFields';
import { closeUnsavedForm, useSectionBack } from './EdgeBack';
import {
  botAccessUpdate, botChanges, botDepartmentRegion, botDraft, botDraftError, hisobotRegions,
  type BotDepartment, type BotDraft, type BotPerson, type BotRegistry,
} from './botAccess';
import { loadBotAccess, saveBotAccess } from './botAccessApi';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';
import { searchText } from './workspaceSections';

const scopes = [
  { id: 'all', label: 'Все' },
  { id: 'central', label: 'Центральный аппарат' },
  { id: 'regional', label: 'Регионы' },
] as const;

const scopeLabels = { central: 'Центральный аппарат', hudud: 'Территориальное подразделение' } as const;
const duplicateTelegramId = 'Telegram ID уже относится к другому сотруднику.';

type Props = {
  departments: ReadonlyMap<string, BotDepartment>;
  request: AuthorizedRequest;
  disabled: boolean;
};

function message(failure: unknown, fallback: string) {
  if (failure instanceof ApiError) {
    if (failure.status === 403) return 'Управление ботами доступно в режиме администратора.';
    if (failure.status === 404) return 'Активный сотрудник больше недоступен.';
    if (failure.status === 409 && failure.detail === duplicateTelegramId) return duplicateTelegramId;
    if ([409, 422].includes(failure.status) && /^[А-ЯЁ]/.test(failure.detail)) return failure.detail;
  }
  return fallback;
}

function idStatus(person: BotPerson) {
  return person.verified ? 'ID подтверждён' : person.telegramId ? 'ID требует подтверждения' : 'ID не указан';
}

function activeBotCount(person: BotPerson, botRegistry: BotRegistry) {
  return botRegistry.bots.filter(bot => bot.connected && person.botKeys.includes(bot.key)).length;
}

function personInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}

export default function BotAccessScreen({ departments, request, disabled }: Props) {
  const [registry, setRegistry] = useState<BotRegistry>();
  const [selectedId, setSelectedId] = useState('');
  const [scope, setScope] = useState<(typeof scopes)[number]['id']>('all');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const started = useRef(false);
  const search = searchText(query);
  const people = useMemo(() => registry?.people.filter(person => {
    const department = departments.get(person.departmentId);
    return (scope === 'all' || (department?.scope ?? 'central') === scope) &&
      [person.fullName, person.username, person.jobTitle, department?.name ?? ''].some(value => searchText(value).includes(search));
  }) ?? [], [registry, departments, search, scope]);
  const selected = registry?.people.find(person => person.userId === selectedId);

  function deny() {
    setSelectedId('');
    setRegistry(undefined);
    setError('Управление ботами доступно в режиме администратора.');
  }

  async function refresh() {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      setRegistry(await request(loadBotAccess));
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 403) deny();
      else setError(message(failure, 'Не удалось загрузить доступ к ботам.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const loadOnce = useEffectEvent(() => {
    if (disabled || started.current) return;
    started.current = true;
    void refresh();
  });
  useEffect(() => { loadOnce(); }, [disabled]);

  if (selected && registry) return <AccessEditor key={selected.userId} person={selected} registry={registry}
    departments={departments} request={request} disabled={disabled} onClose={() => setSelectedId('')}
    onDenied={deny} onRead={setRegistry} onSaved={person => setRegistry(current => current && {
      ...current, people: current.people.map(item => item.userId === person.userId ? person : item),
    })} />;

  return <FlatList data={people} keyExtractor={person => person.userId}
    keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={styles.content}
    onRefresh={() => void refresh()} refreshing={busy && !!registry}
    ListHeaderComponent={<View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>Доступ к ботам</Text>
      {!!registry && <View style={styles.summary}>
        <View style={styles.numberCard}><Text style={styles.number}>{registry.people.length}</Text><Text style={styles.meta}>Сотрудники</Text></View>
        <View style={styles.numberCard}><Text style={styles.number}>{registry.people.filter(person => person.verified).length}</Text>
          <Text style={styles.meta}>Подтверждённые ID</Text></View>
      </View>}
      <View style={styles.search}>
        <SymbolView name="magnifyingglass" size={17} tintColor={colors.link} accessible={false} />
        <TextInput accessibilityLabel="Поиск сотрудников для Telegram" placeholder="Имя, логин или подразделение"
          placeholderTextColor={colors.muted} value={query} onChangeText={setQuery} autoCorrect={false}
          returnKeyType="search" clearButtonMode="while-editing" style={styles.input} />
      </View>
      <View style={styles.filters}>
        {scopes.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: scope === item.id }}
          onPress={() => setScope(item.id)} style={[styles.filter, scope === item.id && styles.selected]}>
          <Text style={styles.link}>{item.label}</Text>
        </Pressable>)}
      </View>
      {!!error && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <CreationButton title="Повторить загрузку" disabled={disabled || busy} onPress={() => void refresh()} />
      </View>}
    </View>}
    ListEmptyComponent={error ? undefined : registry ? <Text style={styles.meta}>Сотрудники не найдены.</Text>
      : <ActivityIndicator accessibilityLabel="Загрузка доступа к ботам" color={colors.link} />}
    renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={item.fullName}
      accessibilityValue={{ text: idStatus(item) + ' · Подключённые боты: ' + (registry ? activeBotCount(item, registry) : 0) }}
      onPress={() => setSelectedId(item.userId)} style={({ pressed }) => [styles.card, styles.personRow, pressed && styles.selected]}>
      <View style={styles.avatar}><Text style={styles.link}>{personInitials(item.fullName)}</Text></View>
      <View style={styles.fill}>
        <Text style={styles.name}>{item.fullName}</Text>
        {!!item.jobTitle && <Text style={styles.meta}>{item.jobTitle}</Text>}
        <Text style={item.verified ? styles.link : styles.meta}>{idStatus(item)}</Text>
      </View>
      <SymbolView name="chevron.right" size={14} tintColor={colors.muted} accessible={false} />
    </Pressable>} />;
}

function AccessEditor({ person, registry, departments, request, disabled, onClose, onDenied, onRead, onSaved }: Props & {
  person: BotPerson;
  registry: BotRegistry;
  onClose: () => void;
  onDenied: () => void;
  onRead: (registry: BotRegistry) => void;
  onSaved: (person: BotPerson) => void;
}) {
  const [draft, setDraft] = useState(() => botDraft(person));
  const [busy, setBusy] = useState(false);
  const [needsRead, setNeedsRead] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pending = useRef(false);
  const update = botAccessUpdate(person, draft, departments);
  const issue = botDraftError(update);
  const editingAllowed = !disabled && !busy && !needsRead;
  const modified = botChanges({ ...person, verified: true }, update);
  const canSave = editingAllowed && !issue && botChanges(person, update);
  const department = departments.get(person.departmentId);
  const assignedRegion = botDepartmentRegion(department, departments);

  function edit(patch: Partial<BotDraft>) {
    setDraft(current => ({ ...current, ...patch }));
    setNotice('');
    setError('');
  }

  function toggleBot(key: string, enabled: boolean) {
    setDraft(current => ({ ...current, botKeys: enabled
      ? [...new Set([...current.botKeys, key])] : current.botKeys.filter(item => item !== key) }));
    setNotice('');
    setError('');
  }

  function close() {
    if (!pending.current) closeUnsavedForm(modified, onClose);
  }
  useSectionBack(true, close);

  async function submit() {
    if (!canSave || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const saved = await request((origin, token) => saveBotAccess(origin, token, person.userId, update));
      onSaved(saved);
      setDraft(botDraft(saved));
      setNotice(saved.telegramId ? 'Настройки доступа сохранены.' : 'Привязка и доступ к ботам удалены.');
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 403) onDenied();
      else {
        const duplicate = failure instanceof ApiError && failure.status === 409 && failure.detail === duplicateTelegramId;
        if (!duplicate && (!(failure instanceof ApiError) || [404, 409].includes(failure.status) || failure.status >= 500)) {
          setNeedsRead(true);
        }
        setError(message(failure, 'Сервер не подтвердил сохранение. Загрузите актуальные настройки перед повтором.'));
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function confirmSave() {
    Keyboard.dismiss();
    if ((person.telegramId && person.telegramId !== update.telegramId) || person.botKeys.some(key => !update.botKeys.includes(key))) {
      Alert.alert('Изменить доступ?', 'Изменения вступят в силу сразу после сохранения.', [
        { text: 'Продолжить редактирование', style: 'cancel' },
        { text: 'Подтвердить изменения', onPress: () => void submit() },
      ]);
    } else void submit();
  }

  async function readLatest() {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const next = await request(loadBotAccess);
      onRead(next);
      const current = next.people.find(item => item.userId === person.userId);
      if (!current) onClose();
      else {
        setDraft(botDraft(current));
        setNeedsRead(false);
        setNotice('Открыты актуальные настройки.');
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 403) onDenied();
      else setError(message(failure, 'Не удалось обновить настройки.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
    keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
    <Pressable accessibilityRole="button" accessibilityLabel="К списку сотрудников" disabled={busy} onPress={close} style={styles.action}>
      <SymbolView name="chevron.left" size={14} tintColor={colors.link} accessible={false} />
      <Text style={styles.link}>К списку сотрудников</Text>
    </Pressable>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>{person.fullName}</Text>
      <Text style={styles.meta}>@{person.username}{department ? ' · ' + department.name : ''}</Text>
      {!!person.jobTitle && <Text style={styles.meta}>{person.jobTitle}</Text>}
    </View>
    <View style={styles.card}>
      <Field label="Telegram ID" value={draft.telegramId} onChangeText={telegramId => edit({ telegramId })}
        editable={editingAllowed} maxLength={16} keyboardType="number-pad" autoComplete="off" />
      <Text style={styles.meta}>{idStatus(person)}</Text>
      {!!(person.telegramId || draft.telegramId) && <Pressable accessibilityRole="button" disabled={!editingAllowed}
        onPress={() => edit({ telegramId: '', botKeys: [] })} style={styles.action}>
        <Text style={styles.error}>Удалить привязку</Text>
      </Pressable>}
    </View>
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>Боты</Text>
      {registry.bots.map((bot, index) => {
        const enabled = draft.botKeys.includes(bot.key);
        return <View key={bot.key} style={[styles.switchRow, index > 0 && styles.divider]}>
          <View style={styles.fill}>
            <Text style={styles.body}>{bot.label}</Text>
            <Text style={styles.meta}>{bot.connected ? 'Интеграция подключена' : 'Ожидает интеграции'}</Text>
          </View>
          <Switch accessibilityLabel={bot.label} accessibilityHint={bot.connected ? undefined : 'Интеграция ещё не подключена'}
            disabled={!editingAllowed} value={enabled} onValueChange={value => toggleBot(bot.key, value)}
            trackColor={{ true: colors.turquoise }} />
        </View>;
      })}
      {draft.botKeys.includes('workspace_notifications') && <Text style={styles.meta}>
        Для уведомлений сотруднику нужно открыть бот AI Hisobot и нажать «Старт».
      </Text>}
    </View>
    {update.hisobotScope && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>AI Hisobot</Text>
      {department ? <><Text style={styles.body}>{scopeLabels[update.hisobotScope]}</Text>
        <Text style={styles.meta}>Контур определён подразделением</Text></> : <Pressable accessibilityRole="button"
        accessibilityLabel={'Контур отчётности: ' + scopeLabels[update.hisobotScope]} disabled={!editingAllowed}
        onPress={() => ActionSheetIOS.showActionSheetWithOptions({
          title: 'Контур отчётности',
          options: [scopeLabels.central, scopeLabels.hudud, 'Отмена'], cancelButtonIndex: 2,
        }, index => { if (index < 2) edit({ hisobotScope: index === 0 ? 'central' : 'hudud' }); })}
        style={styles.action}><Text style={styles.link}>{scopeLabels[update.hisobotScope]}</Text>
        <SymbolView name="chevron.down" size={13} tintColor={colors.link} accessible={false} /></Pressable>}
      {update.hisobotScope === 'hudud' && (assignedRegion ? <Text style={styles.body}>{assignedRegion}</Text>
        : <Pressable accessibilityRole="button" accessibilityLabel={'Регион: ' + (update.hisobotRegion || 'Выбрать')}
          disabled={!editingAllowed} onPress={() => ActionSheetIOS.showActionSheetWithOptions({
            title: 'Регион', options: [...hisobotRegions, 'Отмена'], cancelButtonIndex: hisobotRegions.length,
          }, index => { if (hisobotRegions[index]) edit({ hisobotRegion: hisobotRegions[index] }); })}
          style={styles.action}><Text style={styles.link}>{update.hisobotRegion || 'Выбрать регион'}</Text>
          <SymbolView name="chevron.down" size={13} tintColor={colors.link} accessible={false} /></Pressable>)}
      <View style={[styles.switchRow, styles.divider]}>
        <Text style={[styles.body, styles.fill]}>Сдаёт ежедневный отчёт</Text>
        <Switch accessibilityLabel="Сдаёт ежедневный отчёт" value={draft.hisobotReportRequired}
          disabled={!editingAllowed} trackColor={{ true: colors.turquoise }} onValueChange={value => edit({ hisobotReportRequired: value })} />
      </View>
      <View style={[styles.switchRow, styles.divider]}>
        <Text style={[styles.body, styles.fill]}>Видит все отчёты</Text>
        <Switch accessibilityLabel="Видит все отчёты" value={draft.hisobotManager}
          disabled={!editingAllowed} trackColor={{ true: colors.turquoise }} onValueChange={value => edit({ hisobotManager: value })} />
      </View>
    </View>}
    {!!(error || (modified && issue)) && <Text accessibilityRole="alert" style={styles.error}>{error || issue}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.link}>{notice}</Text>}
    {needsRead ? <CreationButton title="Загрузить актуальные настройки" disabled={disabled || busy} onPress={() => void readLatest()} />
      : <CreationButton title="Сохранить доступ" primary disabled={!canSave} busy={busy} onPress={confirmSave} />}
    {busy && <ActivityIndicator color={colors.link} accessibilityLabel="Обновление доступа" />}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12, paddingBottom: 20, gap: layout.rowGap },
  header: { gap: 12, marginBottom: layout.rowGap },
  title: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  heading: { color: colors.ink, fontSize: 20, fontWeight: '600' },
  body: { color: colors.ink, fontSize: 16 },
  name: { color: colors.ink, fontSize: 17, fontWeight: '600' },
  link: { color: colors.link, fontSize: 14, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 13 },
  error: { color: colors.error, fontSize: 15 },
  summary: { flexDirection: 'row', gap: layout.rowGap },
  numberCard: { flex: 1, minWidth: 0, padding: 12, gap: 4, backgroundColor: colors.surface, borderRadius: layout.card },
  number: { color: colors.ink, fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12,
    borderRadius: layout.control, borderColor: colors.line, borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.surface,
  },
  input: { flex: 1, minHeight: layout.target, color: colors.ink, fontSize: 16 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: layout.rowGap },
  filter: {
    flexGrow: 1, paddingHorizontal: 12, minHeight: layout.target, alignItems: 'center', justifyContent: 'center',
    borderRadius: layout.target / 2, backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.selected },
  card: {
    padding: layout.inset, gap: 8, borderRadius: layout.card, borderColor: colors.line,
    borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.surface,
  },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 4 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  action: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: layout.target, gap: 8 },
  avatar: {
    width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.selected,
  },
  fill: { flex: 1, minWidth: 0, gap: 4 },
});
