import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from './api';
import { taskStatusLabels } from './ProgressSections';
import { loadTeamWorkday, teamTasks, workdayLabels, type TeamMember, type TeamWorkday } from './team';
import type { Task } from './tasks';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';

type Props = {
  identity: { userId: string }; tasks: readonly Task[] | null; request: AuthorizedRequest;
  disabled: boolean; workspaceError: string; onOpenTask: (id: string) => void;
};

type Queue = 'overdue' | 'review';
const calendarDate = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Tashkent' });
const checkTime = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' });
const taskDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
const pageSize = 8;

function due(value: string | null) {
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? taskDate.format(timestamp) : 'Без срока';
}

function memberStatus(member: TeamMember) {
  if (member.status === 'approved_absence') {
    if (member.absenceKind === 'vacation') return 'В отпуске';
    if (member.absenceKind === 'trip') return 'В командировке';
  }
  return workdayLabels[member.status];
}

function Metric({ label, value, icon, selected, onPress, warning = false }: {
  label: string; value: number; icon: SFSymbol; selected: boolean; onPress: () => void; warning?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label + ', ' + value}
    accessibilityState={{ selected }} onPress={onPress} style={[styles.metric, selected && styles.metricSelected]}>
    <SymbolView name={icon} size={19} tintColor={warning ? colors.error : colors.link} />
    <Text style={[styles.metricValue, warning && styles.warning]}>{value}</Text>
    <Text style={styles.metricLabel}>{label}</Text>
  </Pressable>;
}

export default function TeamOverviewScreen({ identity, tasks, request, disabled, workspaceError, onOpenTask }: Props) {
  const insets = useSafeAreaInsets();
  const pending = useRef(false);
  const loadedIdentity = useRef<Props['identity'] | null>(null);
  const [workday, setWorkday] = useState<TeamWorkday | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [queue, setQueue] = useState<Queue>('overdue');
  const [taskLimit, setTaskLimit] = useState(pageSize);
  const [memberLimit, setMemberLimit] = useState(pageSize);
  const [expandedMember, setExpandedMember] = useState('');
  const [now, setNow] = useState(Date.now);
  const figures = useMemo(() => workday && tasks ? teamTasks(tasks, workday.members, identity.userId, now) : null,
    [workday, tasks, identity.userId, now]);
  const members = useMemo(() => workday?.members.slice().sort((a, b) =>
    (figures?.assigned.get(b.userId)?.length ?? 0) - (figures?.assigned.get(a.userId)?.length ?? 0)
    || a.name.localeCompare(b.name, 'ru')) ?? [], [workday, figures]);
  const visibleTasks = (queue === 'overdue' ? figures?.overdue : figures?.ownReview) ?? [];

  async function reload() {
    if (pending.current) return;
    pending.current = true;
    setRefreshing(true);
    setError('');
    try {
      setWorkday(await request(loadTeamWorkday));
      setNow(Date.now());
    } catch (failure) {
      const denied = failure instanceof ApiError && failure.status === 403;
      if (denied) setWorkday(null);
      setError(denied ? 'Обзор команды недоступен для вашей учётной записи.'
        : 'Не удалось обновить обзор команды. Повторите загрузку.');
    } finally {
      pending.current = false;
      setRefreshing(false);
    }
  }

  const loadWhenReady = useEffectEvent(() => {
    if (disabled || loadedIdentity.current === identity) return;
    loadedIdentity.current = identity;
    void reload();
  });
  useEffect(() => { loadWhenReady(); }, [disabled, identity]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  function selectQueue(next: Queue) {
    setQueue(next);
    setTaskLimit(pageSize);
  }

  function taskRow(task: Task) {
    return <Pressable key={task.id} accessibilityRole="button" disabled={disabled}
      onPress={() => onOpenTask(task.id)} style={styles.taskRow}>
      <View style={styles.flex}>
        <Text style={styles.taskTitle}>{task.title}</Text>
        <Text style={styles.meta}>{taskStatusLabels[task.status] ?? 'Статус неизвестен'} · {due(task.dueAt)}</Text>
      </View>
      <SymbolView name="chevron.right" size={14} tintColor={colors.link} />
    </Pressable>;
  }

  return <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
    refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.link}
      enabled={!disabled} onRefresh={() => { if (!disabled) void reload(); }} />}>
    <LinearGradient colors={['#243C58', '#1A515F', '#136973']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
      <Text accessibilityRole="header" style={styles.heroTitle}>Обзор команды</Text>
      {workday && <>
        <Text style={styles.heroDate}>{calendarDate.format(Date.parse(workday.asOf))}</Text>
        <View style={styles.heroSummary}>
          <View style={styles.heroFigure}><Text style={styles.heroValue}>{workday.workingCount}</Text>
            <Text style={styles.heroCaption}>Сейчас работают</Text></View>
          <View style={styles.heroFigure}><Text style={styles.heroValue}>{workday.members.length}</Text>
            <Text style={styles.heroCaption}>В доступной команде</Text></View>
        </View>
        <Text style={styles.heroDate}>Данные на {checkTime.format(Date.parse(workday.asOf))} по Ташкенту</Text>
      </>}
    </LinearGradient>
    {!!workspaceError && <Text accessibilityRole="alert" style={styles.error}>{workspaceError}</Text>}
    {!!error && <View style={styles.card}>
      <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      <Pressable accessibilityRole="button" disabled={disabled || refreshing} onPress={() => void reload()} style={styles.action}>
        <Text style={styles.link}>Повторить загрузку</Text>
      </Pressable>
    </View>}
    {refreshing && !workday && <ActivityIndicator color={colors.link} accessibilityLabel="Загружаю обзор команды" />}
    {workday && <>
      {figures && <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.title}>Требует внимания</Text>
        <View style={styles.metrics}>
          <Metric label="Срок истёк" value={figures.overdue.length} icon="clock"
            warning={figures.overdue.length > 0} selected={queue === 'overdue'} onPress={() => selectQueue('overdue')} />
          <Metric label="На моей проверке" value={figures.ownReview.length} icon="checkmark.circle"
            selected={queue === 'review'} onPress={() => selectQueue('review')} />
        </View>
        {visibleTasks.length ? <View style={styles.card}>
          {visibleTasks.slice(0, taskLimit).map(taskRow)}
          {visibleTasks.length > taskLimit && <Pressable accessibilityRole="button" style={styles.action}
            onPress={() => setTaskLimit(taskLimit + pageSize)}><Text style={styles.link}>Показать ещё задачи</Text></Pressable>}
        </View> : <Text style={styles.meta}>{queue === 'overdue' ? 'У команды нет задач с истёкшим сроком.'
          : 'Нет результатов, ожидающих вашей проверки.'}</Text>}
      </View>}
      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.title}>{figures ? 'Текущая нагрузка' : 'Рабочий день'}</Text>
        {!members.length && <Text style={styles.meta}>В доступной команде пока нет сотрудников.</Text>}
        {members.slice(0, memberLimit).map(member => {
          const assigned = figures?.assigned.get(member.userId) ?? [];
          const hasAssignments = assigned.length > 0;
          const expanded = expandedMember === member.userId;
          const initials = member.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
          const summary = <View style={styles.memberRow}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{initials}</Text></View>
            <View style={styles.flex}>
              <Text style={styles.taskTitle}>{member.name}</Text>
              {!!member.jobTitle && <Text style={styles.meta}>{member.jobTitle}</Text>}
              <Text style={styles.presence}>{memberStatus(member)}</Text>
            </View>
            {figures && <View style={styles.load}><Text style={styles.loadValue}>{assigned.length}</Text>
              <Text style={styles.meta}>Активные</Text></View>}
            {hasAssignments && <SymbolView name={expanded ? 'chevron.up' : 'chevron.down'} size={13} tintColor={colors.link} />}
          </View>;
          return <View key={member.userId} style={styles.card}>
            {hasAssignments ? <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
              accessibilityLabel={member.name + ', активные задачи: ' + assigned.length + ', ' + memberStatus(member)}
              onPress={() => setExpandedMember(expanded ? '' : member.userId)}>{summary}</Pressable> : summary}
            {expanded && assigned.map(taskRow)}
          </View>;
        })}
        {members.length > memberLimit && <Pressable accessibilityRole="button" style={styles.action}
          onPress={() => setMemberLimit(memberLimit + pageSize)}><Text style={styles.link}>Показать ещё сотрудников</Text></Pressable>}
      </View>
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12, gap: layout.groupGap },
  hero: { padding: layout.inset, gap: 8, borderRadius: layout.card },
  heroTitle: { color: '#FFFFFF', fontSize: 28, fontWeight: '600' },
  heroDate: { color: '#D2E8ED', fontSize: 14 },
  heroSummary: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 7, marginBottom: 4 },
  heroFigure: { flex: 1, minWidth: 108, padding: 12, borderRadius: layout.control,
    backgroundColor: 'rgba(255,255,255,0.12)' },
  heroValue: { color: '#FFFFFF', fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  heroCaption: { color: '#E2F5F8', fontSize: 14, fontWeight: '500' },
  section: { gap: layout.rowGap },
  title: { fontSize: 20, fontWeight: '600', color: colors.ink },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: layout.rowGap },
  metric: { flex: 1, minWidth: 128, minHeight: 104, padding: 12, gap: 4, borderRadius: layout.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: colors.surface },
  metricSelected: { borderColor: colors.turquoise, backgroundColor: colors.selected },
  metricValue: { color: colors.navy, fontSize: 25, fontWeight: '700', fontVariant: ['tabular-nums'] },
  metricLabel: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  warning: { color: colors.error },
  card: { backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, borderRadius: layout.card, paddingHorizontal: layout.inset },
  memberRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9 },
  avatar: { width: 37, height: 37, borderRadius: 19, backgroundColor: colors.selected,
    alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.link, fontSize: 13, fontWeight: '700' },
  flex: { flex: 1, gap: 2 },
  load: { gap: 2, alignItems: 'flex-end', flexShrink: 1 },
  loadValue: { color: colors.navy, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  taskRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  taskTitle: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 13 },
  presence: { color: colors.link, fontSize: 13, fontWeight: '600' },
  action: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: colors.link, fontSize: 15, fontWeight: '600' },
  error: { color: colors.error, fontSize: 14, paddingVertical: 8 },
});
