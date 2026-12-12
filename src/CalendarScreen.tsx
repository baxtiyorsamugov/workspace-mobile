import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native';
import { ApiError } from './api';
import {
  agendaDays, calendarDay, calendarMonth, calendarTimeZone, shiftCalendarMonth,
  type Attendance, type Calendar, type CalendarEvent, type CalendarFilter,
} from './calendar';
import { applyCalendarAction, type CalendarAction } from './calendarActions';
import { useSectionBack } from './EdgeBack';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';

const monthFormat = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: calendarTimeZone });
const timeFormat = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: calendarTimeZone });
const fullDateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: calendarTimeZone });
const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase('ru') + text.slice(1);

const categories: Readonly<Record<string, { label: string; icon: SFSymbol }>> = {
  meeting: { label: 'Встреча', icon: 'person.2' },
  deadline: { label: 'Срок', icon: 'clock' },
  trip: { label: 'Поездка', icon: 'airplane' },
  task: { label: 'Задача', icon: 'checklist' },
};
const general = { label: 'Событие', icon: 'calendar' } as const;
const filters: readonly { id: CalendarFilter; title: string }[] = [
  { id: 'scheduled', title: 'Все события' },
  { id: 'mine', title: 'Мои' },
  { id: 'cancelled', title: 'Отменённые' },
];
const attendanceLabels: Readonly<Record<Attendance, string>> = {
  pending: 'Ожидает ответа', accepted: 'Участие подтверждено', declined: 'Отказ от участия',
};

function eventTime(event: CalendarEvent, day: number) {
  if (event.allDay) return 'Весь день';
  const startsToday = calendarDay(event.start) === day;
  const endsToday = calendarDay(event.end) === day;
  if (startsToday && endsToday) return timeFormat.format(event.start) + '–' + timeFormat.format(event.end);
  if (startsToday) return 'С ' + timeFormat.format(event.start);
  if (endsToday) return 'До ' + timeFormat.format(event.end);
  return 'Продолжается';
}

function eventPeriod(event: CalendarEvent) {
  const lastDay = event.end - 1;
  if (event.allDay) return calendarDay(event.start) === calendarDay(lastDay)
    ? fullDateFormat.format(event.start) + ' · Весь день'
    : dateFormat.format(event.start) + ' — ' + fullDateFormat.format(lastDay);
  if (calendarDay(event.start) === calendarDay(event.end)) {
    return fullDateFormat.format(event.start) + ' · ' + timeFormat.format(event.start) + '–' + timeFormat.format(event.end);
  }
  return dateFormat.format(event.start) + ', ' + timeFormat.format(event.start) +
    ' — ' + dateFormat.format(event.end) + ', ' + timeFormat.format(event.end);
}

function CalendarIcon({ name }: { name: SFSymbol }) {
  return <View style={styles.iconBadge}><SymbolView name={name} size={18} tintColor={colors.link} accessible={false} /></View>;
}

function AgendaRow({ event, day, open }: { event: CalendarEvent; day: number; open: () => void }) {
  const time = eventTime(event, day);
  const detail = [time, event.location].filter(Boolean).join(' · ');
  const awaiting = event.status === 'scheduled' && event.canRespond && event.attendance === 'pending';
  return <Pressable accessibilityRole="button" accessibilityLabel={event.title}
    accessibilityValue={{ text: awaiting ? detail + ' · Ожидает ответа' : detail }}
    onPress={open} style={({ pressed }) => [styles.row, pressed && styles.selected]}>
    <CalendarIcon name={(categories[event.eventType] ?? general).icon} />
    <View style={styles.copy}>
      <Text style={styles.rowTitle}>{event.title}</Text>
      <Text style={styles.meta}>{detail}</Text>
      {awaiting && <Text style={styles.status}>Ожидает ответа</Text>}
    </View>
    <SymbolView name="chevron.right" size={14} tintColor={colors.muted} accessible={false} />
  </Pressable>;
}

function MonthButton({ next = false, onPress }: { next?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={next ? 'Следующий месяц' : 'Предыдущий месяц'}
    onPress={onPress} style={({ pressed }) => [styles.monthButton, pressed && styles.selected]}>
    <SymbolView name={next ? 'chevron.right' : 'chevron.left'} size={16} tintColor={colors.link} accessible={false} />
  </Pressable>;
}

type Props = {
  calendar: Calendar;
  activeEvent?: CalendarEvent;
  disabled: boolean;
  error: string;
  refreshing: boolean;
  request: AuthorizedRequest;
  onRefresh: () => void;
  onOpen: (id: string) => void;
  onClose: () => void;
  onFull: () => void;
  onUpdate: (event: CalendarEvent) => void;
};

export default function CalendarScreen({
  calendar, activeEvent, disabled, error, refreshing, request, onRefresh, onOpen, onClose, onFull, onUpdate,
}: Props) {
  const today = Date.now();
  const [month, setMonth] = useState(() => calendarMonth(activeEvent?.start ?? today));
  const [filter, setFilter] = useState<CalendarFilter>('scheduled');
  const [todayOnly, setTodayOnly] = useState(false);
  const days = useMemo(() => agendaDays(calendar.events ?? [], month, filter, calendar.viewerId),
    [calendar.events, calendar.viewerId, month, filter]);
  const visibleDays = todayOnly ? days.filter(section => section.day === calendarDay(today)) : days;
  useSectionBack(Boolean(activeEvent), onClose);

  if (activeEvent) return <EventDetail key={activeEvent.id} event={activeEvent} calendar={calendar}
    disabled={disabled} request={request} onUpdate={onUpdate} onRefresh={onRefresh} onClose={onClose} />;

  function changeMonth(amount: number) {
    setTodayOnly(false);
    setMonth(value => shiftCalendarMonth(value, amount));
  }

  return <SectionList sections={visibleDays} stickySectionHeadersEnabled={false}
    contentContainerStyle={styles.content} keyExtractor={event => event.id}
    refreshing={refreshing} onRefresh={disabled ? undefined : onRefresh}
    ListHeaderComponent={<View style={styles.header}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={styles.title}>Календарь</Text>
        <Pressable accessibilityRole="button" onPress={onFull} disabled={disabled}
          style={[styles.action, disabled && styles.disabled]}>
          <Text style={styles.link}>Полный календарь</Text>
        </Pressable>
      </View>
      <View style={styles.month}>
        <MonthButton onPress={() => changeMonth(-1)} />
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.monthTitle}>{capitalize(monthFormat.format(month))}</Text>
        <MonthButton next onPress={() => changeMonth(1)} />
      </View>
      <View style={styles.filters}>
        {filters.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: filter === item.id }}
          onPress={() => setFilter(item.id)} style={[styles.filter, filter === item.id && styles.selected]}>
          <Text style={[styles.filterText, filter === item.id && styles.status]}>{item.title}</Text>
        </Pressable>)}
      </View>
      <View style={styles.titleRow}>
        <Text style={styles.meta}>Время Ташкента</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ selected: todayOnly }} onPress={() => {
          setMonth(calendarMonth(Date.now()));
          setTodayOnly(!todayOnly);
        }} style={styles.action}>
          <Text style={styles.link}>{todayOnly ? 'Показать месяц' : 'Сегодня'}</Text>
        </Pressable>
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </View>}
    renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={styles.day}>{capitalize(dayFormat.format(section.day))}</Text>}
    renderItem={({ item, section }) => <AgendaRow event={item} day={section.day} open={() => onOpen(item.id)} />}
    ListEmptyComponent={<View style={styles.empty}>
      {!refreshing && <Text style={styles.meta}>{calendar.events === null
        ? 'Расписание недоступно. Можно открыть полный календарь.'
        : todayOnly ? 'На сегодня нет событий по этому фильтру.'
        : filter === 'cancelled' ? 'В этом месяце нет отменённых событий.'
        : filter === 'mine' ? 'В этом месяце у вас нет событий.'
        : 'В этом месяце нет событий.'}</Text>}
    </View>} />;
}

function EventDetail({ event, calendar, disabled, request, onUpdate, onRefresh, onClose }: {
  event: CalendarEvent;
  calendar: Calendar;
} & Pick<Props, 'disabled' | 'request' | 'onUpdate' | 'onRefresh' | 'onClose'>) {
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const busy = disabled || sending;
  const category = categories[event.eventType] ?? general;
  const scheduled = event.status === 'scheduled';
  const canRespond = scheduled && calendar.canEdit && event.canRespond;
  const canCancel = scheduled && calendar.canEdit && event.canEdit;
  const organizer = calendar.people.get(event.organizerId);
  const attendees = event.attendees.filter(person => person.userId !== event.organizerId);
  const attendance = event.attendance && event.organizerId !== calendar.viewerId ? attendanceLabels[event.attendance] : undefined;

  async function apply(action: CalendarAction) {
    if (disabled || pending.current) return;
    pending.current = true;
    setSending(true);
    setError('');
    try {
      const updated = await request((origin, token) => applyCalendarAction(origin, token, event.id, action));
      onUpdate(updated);
      onRefresh();
    } catch (failure) {
      if (failure instanceof ApiError && [403, 404, 409].includes(failure.status)) {
        setError(failure.status === 409
          ? 'Действие недоступно. Возможно, событие уже изменилось или это время занято.'
          : 'Действие больше недоступно.');
        onRefresh();
      } else {
        setError('Не удалось сохранить изменение. Проверьте соединение и повторите попытку.');
      }
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  return <ScrollView contentContainerStyle={styles.detail}>
    <Pressable accessibilityRole="button" accessibilityLabel="К календарю" onPress={onClose} style={styles.action}>
      <SymbolView name="chevron.left" size={14} tintColor={colors.link} accessible={false} />
      <Text style={styles.link}>К календарю</Text>
    </Pressable>
    <View style={styles.card}>
      <View style={styles.category}><CalendarIcon name={category.icon} /><Text style={styles.meta}>{category.label}</Text></View>
      <Text accessibilityRole="header" style={styles.title}>{event.title}</Text>
      <Text style={styles.detailBody}>{eventPeriod(event)}</Text>
      {!!event.location && <Text style={styles.detailBody}>{event.location}</Text>}
      {!!organizer && <Text style={styles.meta}>Организатор · {organizer}</Text>}
      {!!event.description && <Text style={styles.detailBody}>{event.description}</Text>}
      {!scheduled && <Text accessibilityLiveRegion="polite" style={styles.status}>Событие отменено</Text>}
    </View>
    {scheduled && (attendance || canRespond) && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.day}>Ваше участие</Text>
      {!!attendance && <Text accessibilityLiveRegion="polite" style={styles.status}>{attendance}</Text>}
      {canRespond && <View style={styles.buttonRow}>
        {event.attendance !== 'accepted' && <Pressable accessibilityRole="button" disabled={busy}
          style={[styles.button, styles.primary, busy && styles.disabled]} onPress={() => void apply('accepted')}>
          <Text style={styles.primaryText}>Подтвердить участие</Text>
        </Pressable>}
        {event.attendance !== 'declined' && <Pressable accessibilityRole="button" disabled={busy}
          style={[styles.button, busy && styles.disabled]} onPress={() => void apply('declined')}>
          <Text style={styles.link}>Отказаться</Text>
        </Pressable>}
      </View>}
    </View>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {attendees.length > 0 && <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.day}>Участники · {attendees.length}</Text>
      {attendees.map(person => {
        const name = person.userId === calendar.viewerId ? 'Вы' : calendar.people.get(person.userId);
        return name ? <View key={person.userId} style={styles.person}>
          <Text style={styles.detailBody}>{name}</Text>
          <Text style={styles.meta}>{attendanceLabels[person.status]}</Text>
        </View> : null;
      })}
    </View>}
    {canCancel && <Pressable accessibilityRole="button" disabled={busy}
      style={[styles.action, busy && styles.disabled]} onPress={() => Alert.alert('Отменить событие?',
        'Событие останется в списке отменённых. Приглашения больше не будут ожидать ответа.', [
          { text: 'Оставить событие', style: 'cancel' },
          { text: 'Отменить событие', style: 'destructive', onPress: () => void apply('cancel') },
        ])}>
      <Text style={styles.error}>Отменить событие</Text>
    </Pressable>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12, paddingBottom: 20 },
  header: { gap: 12, marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 12 },
  title: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  month: { flexDirection: 'row', alignItems: 'center', padding: 4, gap: 8, borderRadius: layout.card, backgroundColor: colors.selected },
  monthButton: {
    width: layout.target, height: layout.target, alignItems: 'center', justifyContent: 'center',
    borderRadius: layout.target / 2, backgroundColor: colors.surface,
  },
  monthTitle: { flex: 1, color: colors.ink, fontSize: 18, fontWeight: '600', textAlign: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: layout.rowGap },
  filter: {
    flexGrow: 1, minHeight: layout.target, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 12, borderRadius: layout.target / 2, backgroundColor: colors.surface,
  },
  filterText: { color: colors.ink, fontSize: 14, textAlign: 'center' },
  selected: { backgroundColor: colors.selected },
  day: { color: colors.ink, fontSize: 18, fontWeight: '600' },
  row: {
    flexDirection: 'row', alignItems: 'center', minHeight: 68, gap: 12,
    marginTop: layout.rowGap, marginBottom: layout.rowGap, padding: 12, borderRadius: layout.card,
    borderColor: colors.line, borderWidth: StyleSheet.hairlineWidth, backgroundColor: colors.surface,
  },
  iconBadge: {
    width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center',
    backgroundColor: colors.selected,
  },
  copy: { flex: 1, gap: 4 },
  rowTitle: { color: colors.ink, fontSize: 16, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 13 },
  status: { color: colors.link, fontSize: 14, fontWeight: '600' },
  action: { minHeight: layout.target, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6 },
  link: { color: colors.link, fontSize: 15, fontWeight: '600' },
  error: { color: colors.error, fontSize: 15 },
  empty: { paddingVertical: 16 },
  detail: { padding: layout.inset, gap: 12 },
  card: {
    padding: layout.inset, gap: 8, borderRadius: layout.card, backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  category: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  detailBody: { color: colors.ink, fontSize: 16 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: layout.rowGap },
  button: {
    minHeight: layout.target, paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center',
    borderRadius: layout.control, backgroundColor: colors.selected,
  },
  primary: { backgroundColor: colors.link },
  primaryText: { color: colors.surface, fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.55 },
  person: { gap: 4, paddingVertical: 4 },
});
