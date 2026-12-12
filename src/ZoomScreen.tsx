import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ApiError } from './api';
import { CreationButton, Field, PersonChoices } from './CreationFields';
import { closeUnsavedForm, useSectionBack } from './EdgeBack';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';
import { cancelZoomMeeting, loadZoomAvailability, loadZoomRegistry, saveZoomMeeting } from './zoomApi';
import {
  zoomLocalFields, zoomSchedule, zoomSlotBusy, zoomStartsAt, zoomStatuses,
  type ZoomAccess, type ZoomDraft, type ZoomMeeting, type ZoomRegistry,
} from './zoomMeetings';

type Props = {
  access: ZoomAccess;
  disabled: boolean;
  request: AuthorizedRequest;
  selectedId: string | null;
  onOpen: (id: string | null) => void;
  onFull: () => void;
  onUpdate: () => void;
};

const minute = 60_000;
const day = 86_400_000;

function zoomError(failure: unknown, fallback: string) {
  if (failure instanceof ApiError) {
    if ([403, 404].includes(failure.status)) return 'Конференция или действие недоступны для вашей учётной записи.';
    if ([409, 422].includes(failure.status) && /^[А-ЯЁ]/.test(failure.detail)) return failure.detail;
  }
  return fallback;
}

function Back({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={styles.action}>
    <SymbolView name="chevron.left" size={14} tintColor={colors.link} accessible={false} />
    <Text style={styles.link}>{label}</Text>
  </Pressable>;
}

export default function ZoomScreen({ access, disabled, request, selectedId, onOpen, onFull, onUpdate }: Props) {
  const [registry, setRegistry] = useState<ZoomRegistry>();
  const [scope, setScope] = useState<'upcoming' | 'history'>('upcoming');
  const [form, setForm] = useState<'new' | ZoomMeeting>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [unconfirmedCancellation, setUnconfirmedCancellation] = useState<string>();
  const [openedAt, setOpenedAt] = useState(Date.now);
  const pending = useRef(false);
  const started = useRef(false);
  const selected = registry?.meetings.find(item => item.id === selectedId);
  const needsRead = !!selected && selected.id === unconfirmedCancellation;
  const mayShowForm = form === 'new' ? access.canCreate : !!form && access.canEdit && !!selected?.canEdit;
  const timezone = registry?.timezone ?? 'Asia/Tashkent';
  const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: timezone });
  const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: timezone });

  async function refresh() {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      setRegistry(await request(loadZoomRegistry));
      setOpenedAt(Date.now());
      setUnconfirmedCancellation(undefined);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 403) setRegistry(undefined);
      setError(zoomError(failure, 'Не удалось загрузить конференции.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const refreshOnce = useEffectEvent(() => {
    if (disabled || started.current) return;
    started.current = true;
    void refresh();
  });
  useEffect(() => { refreshOnce(); }, [disabled]);

  function close() {
    if (pending.current) return;
    setError('');
    if (selected?.status === 'cancelled') setScope('history');
    onOpen(null);
  }
  useSectionBack(!!selectedId && !mayShowForm, close);

  function replace(meeting: ZoomMeeting) {
    setRegistry(current => current && { ...current,
      meetings: [...current.meetings.filter(item => item.id !== meeting.id), meeting] });
  }

  async function cancel(meeting: ZoomMeeting) {
    if (disabled || pending.current || needsRead) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      replace(await request((origin, token) => cancelZoomMeeting(origin, token, meeting.id)));
      onUpdate();
    } catch (failure) {
      setUnconfirmedCancellation(meeting.id);
      setError(zoomError(failure, 'Сервер не подтвердил отмену. Обновите расписание перед повтором.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (form && registry && mayShowForm) return <ZoomForm initial={form === 'new' ? undefined : form}
    registry={registry} access={access} request={request} disabled={disabled}
    onFull={onFull} onClose={() => setForm(undefined)} onSaved={meeting => {
      replace(meeting);
      setForm(undefined);
      setScope('upcoming');
      onOpen(meeting.id);
      onUpdate();
    }} />;

  if (selectedId) {
    const canJoin = registry?.configured && selected?.status === 'scheduled' &&
      Date.parse(selected.endsAt) >= Date.now() && selected.joinUrl && !needsRead;
    const canManage = registry?.configured && selected?.status === 'scheduled' && access.canEdit && !needsRead;
    const participants = selected?.participants.map(id => access.people.find(person => person.id === id)?.name)
      .filter((name): name is string => !!name) ?? [];
    return <ScrollView contentContainerStyle={styles.content}>
      <Back label="К конференциям" onPress={close} disabled={busy} />
      {selected ? <>
        <View style={styles.card}>
          <View style={styles.copy}>
            <Text accessibilityLiveRegion="polite" style={styles.link}>{zoomStatuses[selected.status]}</Text>
            <Text accessibilityRole="header" style={styles.title}>{selected.topic}</Text>
          </View>
          <Text style={styles.body}>{date.format(new Date(selected.startsAt))} · {time.format(new Date(selected.startsAt))}</Text>
          <Text style={styles.meta}>{selected.durationMinutes} мин{selected.organizerName ? ' · ' + selected.organizerName : ''}</Text>
          {!!selected.description && <Text style={styles.body}>{selected.description}</Text>}
          {participants.length > 0 && <Text style={styles.meta}>Участники · {participants.join(', ')}</Text>}
          {canJoin && !!selected.passcode && <Text selectable style={styles.meta}>Код входа · {selected.passcode}</Text>}
        </View>
        {canJoin && <CreationButton title="Войти в Zoom" primary disabled={disabled || busy} onPress={() => {
          if (selected.joinUrl) void Linking.openURL(selected.joinUrl).catch(() => setError('Не удалось открыть Zoom.'));
        }} />}
        {canManage && selected.canEdit && <CreationButton title="Изменить конференцию" disabled={disabled || busy}
          onPress={() => { setError(''); setForm(selected); }} />}
        {canManage && selected.canCancel && <Pressable accessibilityRole="button" disabled={disabled || busy} style={styles.action}
          onPress={() => Alert.alert('Отменить конференцию?', 'Приглашение и ссылка на вход станут недоступны.', [
            { text: 'Оставить', style: 'cancel' },
            { text: 'Отменить конференцию', style: 'destructive', onPress: () => void cancel(selected) },
          ])}><Text style={styles.error}>Отменить конференцию</Text></Pressable>}
      </> : registry && !error && <Text style={styles.meta}>Эта конференция сейчас недоступна в расписании.</Text>}
      {!!(error || needsRead) && <Text accessibilityRole="alert" style={styles.error}>
        {error || 'Обновите расписание, чтобы проверить статус отмены.'}
      </Text>}
      {busy || (!registry && !error) ? <ActivityIndicator accessibilityLabel="Загрузка конференции" color={colors.link} />
        : <CreationButton title="Обновить расписание" disabled={disabled} onPress={() => void refresh()} />}
    </ScrollView>;
  }

  const meetings = registry?.configured ? zoomSchedule(registry.meetings, scope, openedAt) : [];
  return <FlatList data={meetings} keyExtractor={item => item.id} contentContainerStyle={styles.content}
    refreshing={busy && !!registry} onRefresh={() => void refresh()}
    ListHeaderComponent={<View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>Zoom-конференции</Text>
      {!!registry?.configured && <View style={styles.line}>
        {access.canCreate && <CreationButton title="Новая конференция" primary disabled={disabled || busy}
          onPress={() => setForm('new')} />}
        <Pressable accessibilityRole="button" disabled={disabled || busy} onPress={onFull} style={styles.action}>
          <Text style={styles.link}>Полный раздел</Text>
        </Pressable>
      </View>}
      {registry?.configured && <View style={styles.line}>
        {(['upcoming', 'history'] as const).map(item => <Pressable key={item} accessibilityRole="button"
          accessibilityState={{ selected: scope === item }} onPress={() => setScope(item)} style={[styles.tab, scope === item && styles.selected]}>
          <Text style={styles.link}>{item === 'upcoming' ? 'Предстоящие' : 'История'}</Text>
        </Pressable>)}
      </View>}
      {registry?.configured && <Text style={styles.meta}>{timezone === 'Asia/Tashkent' ? 'Время Ташкента' : timezone}</Text>}
      {!!error && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <CreationButton title="Повторить загрузку" disabled={disabled || busy} onPress={() => void refresh()} />
      </View>}
    </View>}
    ListEmptyComponent={error ? undefined : !registry ? <ActivityIndicator accessibilityLabel="Загрузка Zoom" color={colors.link} />
      : !registry.configured ? <View style={styles.card}>
        <Text style={styles.body}>Zoom пока не настроен на сервере Workspace.</Text>
        <CreationButton title="Полный раздел" disabled={disabled || busy} onPress={onFull} />
      </View> : <Text style={styles.meta}>{scope === 'upcoming' ? 'Предстоящих конференций нет.' : 'История пока пуста.'}</Text>}
    renderItem={({ item }) => {
      const starts = new Date(item.startsAt);
      return <Pressable accessibilityRole="button" accessibilityLabel={item.topic}
        accessibilityValue={{ text: [date.format(starts), time.format(starts), zoomStatuses[item.status]].join(' · ') }}
        onPress={() => { setError(''); onOpen(item.id); }} style={({ pressed }) => [styles.card, styles.row, pressed && styles.selected]}>
        <View style={styles.badge}><SymbolView name="video" size={18} tintColor={colors.link} accessible={false} /></View>
        <View style={styles.fill}>
          <View style={styles.line}>
            <Text style={styles.meta}>{date.format(starts)} · {time.format(starts)}</Text>
            <Text style={styles.link}>{zoomStatuses[item.status]}</Text>
          </View>
          <Text style={styles.rowTitle}>{item.topic}</Text>
          <Text style={styles.meta}>{item.durationMinutes} мин{item.organizerName ? ' · ' + item.organizerName : ''}</Text>
        </View>
        <SymbolView name="chevron.right" size={14} tintColor={colors.muted} accessible={false} />
      </Pressable>;
    }} />;
}

function ZoomForm({ initial, registry, access, disabled, request, onClose, onFull, onSaved }: {
  initial?: ZoomMeeting;
  registry: ZoomRegistry;
  access: ZoomAccess;
  disabled: boolean;
  request: AuthorizedRequest;
  onClose: () => void;
  onFull: () => void;
  onSaved: (meeting: ZoomMeeting) => void;
}) {
  const [defaults] = useState(() => zoomLocalFields(initial ? Date.parse(initial.startsAt)
    : (Math.ceil(Date.now() / (15 * minute)) + 1) * 15 * minute, registry.timezone));
  const [topic, setTopic] = useState(initial?.topic ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [date, setDate] = useState(defaults.date);
  const [time, setTime] = useState(defaults.time);
  const [duration, setDuration] = useState(String(initial?.durationMinutes ?? 60));
  const [participants, setParticipants] = useState(initial?.participants ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [slot, setSlot] = useState<{ key: string; state: 'free' | 'busy' | 'partial' }>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const pending = useRef(false);
  const start = zoomStartsAt(date.trim(), time.trim(), registry.timezone);
  const now = Date.now();
  const minutes = Number(duration);
  const validTime = start !== null && start > now && start <= now + registry.bookingHorizonDays * day;
  const validDuration = /^\d{1,3}$/.test(duration) && minutes >= 15 && minutes <= 480 && minutes % 15 === 0;
  const key = JSON.stringify([start, minutes]);
  const checked = slot?.key === key ? slot.state : undefined;
  const blocked = disabled || busy || unconfirmed;
  const changed = topic !== (initial?.topic ?? '') || description !== (initial?.description ?? '') ||
    date !== defaults.date || time !== defaults.time || duration !== String(initial?.durationMinutes ?? 60) ||
    participants.join(',') !== (initial?.participants ?? []).join(',');

  function close() {
    if (!pending.current) closeUnsavedForm(changed, onClose);
  }
  useSectionBack(true, close);

  async function checkSlot() {
    if (!validTime || !validDuration || start === null || blocked || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    setSlot(undefined);
    try {
      const end = start + minutes * minute;
      const dates = new Set([zoomLocalFields(start, registry.timezone).day, zoomLocalFields(end - 1, registry.timezone).day]);
      const windows = await request((origin, token) => Promise.all([...dates].map(date => loadZoomAvailability(origin, token, date))));
      setSlot({ key, state: zoomSlotBusy(windows.flatMap(window => window.intervals), start, end, initial?.id)
        ? 'busy' : windows.every(window => window.synced) ? 'free' : 'partial' });
    } catch (failure) {
      setError(zoomError(failure, 'Не удалось проверить занятость. Workspace проверит время при сохранении.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function save() {
    if (blocked || pending.current || !validTime || !validDuration || !topic.trim() || checked === 'busy' || start === null) return;
    pending.current = true;
    setBusy(true);
    setError('');
    const draft: ZoomDraft = { topic: topic.trim(), description: description.trim(), startsAt: new Date(start).toISOString(),
      durationMinutes: minutes, participantIds: participants };
    try {
      onSaved(await request((origin, token) => saveZoomMeeting(origin, token, draft, initial?.id)));
    } catch (failure) {
      if (!(failure instanceof ApiError) || failure.status >= 500) setUnconfirmed(true);
      setError(zoomError(failure, 'Сервер не подтвердил сохранение. Проверьте расписание перед повтором.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function reconcile() {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const schedule = await request(loadZoomRegistry);
      const found = schedule.meetings.find(meeting => (initial ? meeting.id === initial.id : meeting.organizerId === access.viewerId)
        && Date.parse(meeting.startsAt) === start && meeting.topic === topic.trim() && meeting.description === description.trim()
        && meeting.durationMinutes === minutes && meeting.participants.length === participants.length
        && meeting.participants.every(id => participants.includes(id)));
      if (found?.status === 'scheduled') onSaved(found);
      else if (found?.status === 'provisioning') setError('Конференция ещё создаётся. Проверьте расписание чуть позже.');
      else {
        setUnconfirmed(false);
        setError('Сохранение не подтверждено. Проверьте время перед новой попыткой.');
      }
    } catch (failure) {
      setError(zoomError(failure, 'Не удалось проверить расписание.'));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
    keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
    <View style={styles.line}>
      <Back label={initial ? 'К конференции' : 'К конференциям'} onPress={close} disabled={busy} />
      <Pressable accessibilityRole="button" disabled={busy || disabled} style={styles.action}
        onPress={() => closeUnsavedForm(changed, onFull)}>
        <Text style={styles.link}>Полный раздел</Text>
      </Pressable>
    </View>
    <Text accessibilityRole="header" style={styles.title}>{initial ? 'Изменить конференцию' : 'Новая конференция'}</Text>
    <View style={styles.card}>
      <Field label="Название" value={topic} onChangeText={setTopic} maxLength={200} editable={!blocked} />
      <Field label="Описание" value={description} onChangeText={setDescription} maxLength={2000} multiline editable={!blocked} />
      <Text style={styles.meta}>{registry.timezone === 'Asia/Tashkent' ? 'Время Ташкента' : registry.timezone}</Text>
      <Field label="Дата" placeholder="ДД.ММ.ГГГГ" value={date} onChangeText={setDate} maxLength={10} editable={!blocked} />
      <Field label="Время начала" placeholder="ЧЧ:ММ" value={time} onChangeText={setTime} maxLength={5} editable={!blocked} />
      <Field label="Продолжительность, минут" value={duration} onChangeText={setDuration} maxLength={3} editable={!blocked} />
      <Text style={styles.meta}>Шаг начала и длительности — 15 минут. Длительность от 15 до 480 минут.</Text>
      {!validTime && <Text style={styles.error}>Укажите будущее время в пределах {registry.bookingHorizonDays} дней.</Text>}
      <CreationButton title="Проверить занятость" disabled={blocked || !validTime || !validDuration} onPress={() => void checkSlot()} />
      {checked && <Text accessibilityLiveRegion="polite" style={checked === 'busy' ? styles.error : styles.meta}>
        {checked === 'busy' ? 'Это время занято.' : checked === 'free' ? 'По расписанию время свободно.'
          : 'Доступна часть расписания. Workspace перепроверит время при сохранении.'}
      </Text>}
    </View>
    <View style={styles.card}>
      <PersonChoices people={access.people.filter(person => person.id !== access.viewerId)} label="Участники"
        selected={participants} multiple disabled={blocked} onToggle={id => setParticipants(items => items.includes(id)
          ? items.filter(item => item !== id) : items.length < 100 ? [...items, id] : items)} />
    </View>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {unconfirmed ? <CreationButton title="Проверить расписание" disabled={disabled || busy} onPress={() => void reconcile()} />
      : <CreationButton title={initial ? 'Сохранить изменения' : 'Создать конференцию'} primary busy={busy}
        disabled={blocked || !topic.trim() || !validTime || !validDuration || checked === 'busy'} onPress={() => void save()} />}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12, paddingBottom: 20, gap: layout.rowGap },
  header: { gap: 12, marginBottom: layout.rowGap },
  title: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  action: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', minHeight: layout.target, gap: 6 },
  tab: {
    flexGrow: 1, minHeight: layout.target, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center',
    borderRadius: layout.target / 2, backgroundColor: colors.surface,
  },
  selected: { backgroundColor: colors.selected },
  card: {
    padding: layout.inset, gap: 8, borderRadius: layout.card, borderColor: colors.line,
    borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.surface,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected,
  },
  fill: { flex: 1, minWidth: 0, gap: 4 },
  copy: { gap: 4 },
  rowTitle: { color: colors.ink, fontSize: 17, fontWeight: '600' },
  body: { color: colors.ink, fontSize: 16 },
  meta: { color: colors.muted, fontSize: 13 },
  link: { color: colors.link, fontSize: 15, fontWeight: '600' },
  error: { color: colors.error, fontSize: 15 },
});
