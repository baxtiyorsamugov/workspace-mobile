import { SymbolView, type SFSymbol } from 'expo-symbols';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { summarizeHome } from './homeSummary';
import type { WorkspaceNotification } from './notifications';
import { taskStatusLabels } from './ProgressSections';
import { colors, layout, themedColor } from './theme';
import type { Task } from './tasks';
import type { Workspace } from './workspace';

const number = new Intl.NumberFormat('ru-RU');
const day = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Tashkent' });
const deadline = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent' });

function taskDetail(task: Task) {
  const time = task.dueAt ? Date.parse(task.dueAt) : NaN;
  return [
    taskStatusLabels[task.status] ?? 'Статус неизвестен',
    Number.isFinite(time) ? deadline.format(time) : 'Без срока',
  ].join(' · ');
}

function HomeRow({ title, detail, icon, onPress }: { title: string; detail?: string; icon?: SFSymbol; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail}
    onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    {icon && <View style={styles.rowIcon}><SymbolView name={icon} size={16} tintColor={colors.link} accessible={false} /></View>}
    <View style={styles.copy}>
      <Text style={styles.rowTitle}>{title}</Text>
      {detail && <Text style={styles.meta} numberOfLines={2}>{detail}</Text>}
    </View>
    <SymbolView name="chevron.right" size={14} tintColor={colors.muted} accessible={false} />
  </Pressable>;
}

type Props = {
  workspace: Workspace;
  error: string;
  refreshing: boolean;
  busy: boolean;
  onRefresh: () => void;
  onOpenTask: (id: string) => void;
  onTasks: () => void;
  onMessenger: () => void;
  onNotifications: () => void;
  onNotification: (notification: WorkspaceNotification) => void;
  onFullOverview: () => void;
};

export default function WorkspaceHome({
  workspace, error, refreshing, busy, onRefresh, onOpenTask, onTasks, onMessenger,
  onNotifications, onNotification, onFullOverview,
}: Props) {
  const { width, fontScale } = useWindowDimensions();
  const now = Date.now();
  const summary = summarizeHome(workspace, now);
  const stacked = width < 350 || fontScale >= 1.35;
  const metrics = [
    { label: 'Активные задачи', value: summary.taskCount, action: onTasks },
    { label: 'Сообщения', value: summary.unreadMessages, action: onMessenger, unread: true },
    { label: 'Уведомления', value: summary.unreadNotices, action: onNotifications, unread: true },
  ].filter((metric): metric is Omit<typeof metric, 'value'> & { value: number } => metric.value !== null);
  const date = day.format(now);
  const focus = summary.focus;

  return <ScrollView style={styles.scroll} contentContainerStyle={styles.content}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.link} />}>
    <View style={styles.header}>
      <Text style={styles.meta}>{date.charAt(0).toLocaleUpperCase('ru') + date.slice(1)}</Text>
      <Text accessibilityRole="header" style={styles.title}>Главная</Text>
    </View>
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {focus && <Pressable accessibilityRole="button" accessibilityLabel={focus.title} accessibilityHint={taskDetail(focus)}
      onPress={() => onOpenTask(focus.id)} style={({ pressed }) => [styles.focus, pressed && styles.focusPressed]}>
      <View style={styles.copy}>
        <Text style={styles.focusLabel}>В фокусе</Text>
        <Text style={styles.focusTitle}>{focus.title}</Text>
        <Text style={styles.focusMeta}>{taskDetail(focus)}</Text>
      </View>
      <View style={styles.focusIcon}><SymbolView name="arrow.right" size={18} tintColor={colors.link} accessible={false} /></View>
    </Pressable>}
    <View style={[styles.metrics, stacked && styles.metricsStacked]}>
      {metrics.map(metric => <Pressable key={metric.label}
        accessibilityRole="button"
        accessibilityLabel={metric.label + (metric.unread ? ', непрочитанных ' : ', ') + number.format(metric.value)}
        onPress={metric.action} style={({ pressed }) => [
          styles.metric, stacked && styles.metricStacked, pressed && styles.pressed,
        ]}>
        <Text style={styles.value}>{number.format(metric.value)}</Text>
        <Text style={styles.metricLabel}>{metric.label}</Text>
      </Pressable>)}
    </View>
    {(summary.nextTasks.length > 0 || summary.taskCount === 0) && <View style={styles.group}>
      <View style={styles.groupHeader}>
        <Text accessibilityRole="header" style={styles.groupTitle}>Мои задачи</Text>
        {summary.nextTasks.length > 0 && <Pressable accessibilityRole="button" onPress={onTasks} style={styles.action}>
          <Text style={styles.actionText}>Все задачи</Text>
        </Pressable>}
      </View>
      {summary.nextTasks.length > 0 && <View style={styles.card}>
        {summary.nextTasks.map((task, index) => <View key={task.id} style={index > 0 && styles.divider}>
          <HomeRow title={task.title} detail={taskDetail(task)} icon="checklist" onPress={() => onOpenTask(task.id)} />
        </View>)}
      </View>}
      {summary.taskCount === 0 && <Text style={styles.meta}>Сейчас у вас нет активных задач.</Text>}
    </View>}
    {summary.important.length > 0 && <View style={styles.group}>
      <Text accessibilityRole="header" style={styles.groupTitle}>Важные уведомления</Text>
      <View style={styles.card}>
        {summary.important.map((item, index) => <View key={item.id} style={index > 0 && styles.divider}>
          <HomeRow title={item.title} detail={item.body || undefined} icon="bell" onPress={() => onNotification(item)} />
        </View>)}
      </View>
    </View>}
    <Pressable accessibilityRole="button" accessibilityLabel="Подробная сводка"
      disabled={busy} onPress={onFullOverview} style={styles.action}>
      <Text style={styles.actionText}>Подробная сводка</Text>
      <SymbolView name="arrow.right" size={15} tintColor={colors.link} accessible={false} />
    </Pressable>
  </ScrollView>;
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: layout.inset, paddingTop: 12, paddingBottom: 20, gap: layout.groupGap },
  header: { gap: 4 },
  title: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 13 },
  error: { color: colors.error, fontSize: 15 },
  focus: {
    minHeight: 104, flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, borderRadius: layout.card,
    backgroundColor: themedColor('#174953', '#1D434B'),
  },
  focusPressed: { opacity: 0.86 },
  focusTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '600' },
  focusLabel: { color: '#C1E2E4', fontSize: 13, fontWeight: '500' },
  focusMeta: { color: '#DFEDEF', fontSize: 13 },
  focusIcon: {
    width: layout.target, height: layout.target, borderRadius: layout.target / 2, backgroundColor: colors.surface,
    alignItems: 'center', justifyContent: 'center',
  },
  metrics: { flexDirection: 'row', gap: layout.rowGap },
  metricsStacked: { flexDirection: 'column' },
  metric: {
    flex: 1, minWidth: 0, gap: 4, padding: 12,
    borderRadius: layout.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: colors.surface,
  },
  metricStacked: { flex: 0, flexDirection: 'row', gap: 12, justifyContent: 'flex-start', alignItems: 'center' },
  value: { color: colors.ink, fontSize: 24, fontWeight: '600', fontVariant: ['tabular-nums'] },
  metricLabel: { color: colors.muted, fontSize: 13, flexShrink: 1 },
  group: { gap: layout.rowGap },
  groupHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 12 },
  groupTitle: { color: colors.ink, fontSize: 20, fontWeight: '600' },
  card: { borderRadius: layout.card, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: colors.surface },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  copy: { flex: 1, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64, padding: 12, gap: 12 },
  rowIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.selected, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { color: colors.ink, fontSize: 16, fontWeight: '500' },
  action: { minHeight: layout.target, flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 8 },
  actionText: { color: colors.link, fontSize: 15, fontWeight: '600' },
  pressed: { backgroundColor: colors.selected },
});
