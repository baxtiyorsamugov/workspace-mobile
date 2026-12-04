import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EdgeBackModal } from './EdgeBack';
import FullWorkspaceButton from './FullWorkspaceButton';
import { needsAction, type WorkspaceNotification } from './notifications';
import type { usePushNotifications } from './pushNotifications';
import { colors } from './theme';

const filters = [
  { id: 'all', title: 'Все' },
  { id: 'unread', title: 'Новые' },
  { id: 'action', title: 'Действия' },
] as const;
type Filter = typeof filters[number]['id'];

const categories = {
  tasks: { label: 'Задачи', icon: 'checklist', tint: '#385788', background: '#EAF0FC' },
  payment_requests: { label: 'Оплата', icon: 'creditcard', tint: '#745522', background: '#FAF0DC' },
  messenger: { label: 'Мессенджер', icon: 'bubble.left', tint: colors.link, background: colors.selected },
  ai_referent: { label: 'AI Referent', icon: 'doc.text', tint: '#655188', background: '#F0EAF8' },
  ai_hisobot: { label: 'AI Hisobot', icon: 'chart.bar', tint: '#655188', background: '#F0EAF8' },
  ai_monthly_reports: { label: 'Ойлик ҳисоботлар', icon: 'calendar', tint: '#655188', background: '#F0EAF8' },
} as const;
const other = { label: 'Workspace', icon: 'bell', tint: colors.link, background: colors.selected } as const;
function category(section: string) {
  return Object.hasOwn(categories, section) ? categories[section as keyof typeof categories] : other;
}

const formatTime = new Intl.DateTimeFormat('ru-RU', {
  month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent',
});

type Props = {
  visible: boolean;
  push: ReturnType<typeof usePushNotifications>;
  items: readonly WorkspaceNotification[];
  disabled: boolean;
  refreshing: boolean;
  onClose: () => void;
  onDismiss: () => void;
  onOpenFull: () => void;
  onRefresh: () => void;
  actionLabel: (item: WorkspaceNotification) => string | undefined;
  onRead: (item: WorkspaceNotification) => Promise<void>;
  onReadAll: () => Promise<void>;
  onOpen: (item: WorkspaceNotification) => Promise<void>;
};

export function NotificationBanner({ item, onOpen, onDismiss }: {
  item: WorkspaceNotification; onOpen: () => void; onDismiss: () => void;
}) {
  const theme = category(item.section);
  return (
    <View style={styles.banner}>
      <Pressable accessibilityRole="button" accessibilityLabel={'Новое уведомление: ' + item.title}
        onPress={onOpen} style={styles.bannerBody}>
        <View style={[styles.icon, { backgroundColor: theme.background }]}>
          <SymbolView name={theme.icon} size={19} tintColor={theme.tint} accessible={false} />
        </View>
        <View style={styles.fill} accessibilityLiveRegion="polite">
          <Text style={styles.metadata}>{theme.label}</Text>
          <Text style={styles.itemTitle} numberOfLines={2}>{item.title}</Text>
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Скрыть баннер" onPress={onDismiss} style={styles.smallButton}>
        <SymbolView name="xmark" size={15} tintColor={colors.muted} />
      </Pressable>
    </View>
  );
}

export default function NotificationCenter({
  visible, items, push, disabled, refreshing, onClose, onDismiss, onOpenFull, onRefresh, actionLabel, onRead, onReadAll, onOpen,
}: Props) {
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const largeText = fontScale >= 1.5;
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const unread = items.filter(item => !item.readAt).length;
  const required = items.filter(needsAction).length;
  const counts = { all: items.length, unread, action: required };
  const visibleItems = items.filter(item => filter === 'all' || (filter === 'unread' ? !item.readAt : needsAction(item)));

  async function perform(
    operation: () => Promise<void>,
    failureMessage = 'Не удалось выполнить действие. Попробуйте ещё раз.',
  ) {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try { await operation(); }
    catch { setError(failureMessage); }
    finally { pending.current = false; setBusy(false); }
  }

  return (
    <EdgeBackModal visible={visible} animationType="slide" presentationStyle="pageSheet"
      onRequestClose={onClose} onDismiss={onDismiss}>
      <View accessibilityViewIsModal style={styles.sheet}>
        <View style={styles.header}>
          <View style={styles.headline}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.7} style={styles.title}>Уведомления</Text>
            {!largeText && <FullWorkspaceButton disabled={busy || disabled} onPress={onOpenFull} />}
            <Pressable accessibilityRole="button" accessibilityLabel="Закрыть уведомления" onPress={onClose} style={styles.smallButton}>
              <SymbolView name="xmark" size={18} tintColor={colors.navy} />
            </Pressable>
          </View>
          {largeText && <View style={styles.expandedActions}>
            <FullWorkspaceButton disabled={busy || disabled} onPress={onOpenFull} />
          </View>}
          {push.status !== 'unavailable' && (
            <Pressable accessibilityRole="button" disabled={busy || disabled || push.busy}
              onPress={() => void perform(
                push.toggle, 'Не удалось изменить push-уведомления. Проверьте соединение и повторите попытку.',
              )} style={styles.readAll}>
              <Text style={styles.link}>
                {push.status === 'on' ? 'Отключить push-уведомления'
                  : push.status === 'blocked' ? 'Разрешить уведомления в настройках iPhone'
                    : 'Включить push-уведомления'}
              </Text>
            </Pressable>
          )}
          {unread > 0 && (
            <Pressable accessibilityRole="button" disabled={busy || disabled}
              onPress={() => void perform(onReadAll)} style={styles.readAll}>
              <Text style={styles.link}>Отметить все прочитанными</Text>
            </Pressable>
          )}
          <View style={[styles.tabs, largeText && styles.wrappingTabs]}>
            {filters.map(tab => (
              <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected: filter === tab.id }}
                accessibilityLabel={`${tab.title}, ${counts[tab.id]}`}
                onPress={() => setFilter(tab.id)} style={[styles.tab, largeText && styles.wrappingTab, filter === tab.id && styles.activeTab]}>
                <Text style={[styles.tabText, filter === tab.id && styles.activeTabText]}>{tab.title} {counts[tab.id]}</Text>
              </Pressable>
            ))}
          </View>
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        </View>
        <FlatList
          data={visibleItems}
          keyExtractor={item => item.id}
          refreshing={refreshing}
          onRefresh={onRefresh}
          contentContainerStyle={[styles.feed, { paddingBottom: insets.bottom + 12 }]}
          ListEmptyComponent={<Text style={styles.empty}>{filter === 'unread' ? 'Новых уведомлений нет.'
            : filter === 'action' ? 'Нет уведомлений, требующих действия.' : 'Уведомлений пока нет.'}</Text>}
          renderItem={({ item }) => {
            const theme = category(item.section);
            const label = actionLabel(item);
            return (
              <View style={[styles.card, !item.readAt && styles.unreadCard]}>
                <View style={styles.itemRow}>
                  <View style={[styles.icon, { backgroundColor: theme.background }]}>
                    <SymbolView name={theme.icon} size={20} tintColor={theme.tint} accessible={false} />
                  </View>
                  <View style={styles.fill}>
                    <View style={styles.metadataRow}>
                      <Text style={[styles.metadata, { color: theme.tint }]}>{theme.label}</Text>
                      <Text style={styles.metadata}>{formatTime.format(new Date(item.occurredAt))}</Text>
                    </View>
                    <Text style={styles.itemTitle}>{item.title}</Text>
                    {!!item.body && <Text style={styles.body}>{item.body}</Text>}
                  </View>
                </View>
                <View style={styles.tags}>
                  {needsAction(item) && <Text style={styles.actionTag}>Требует действия</Text>}
                  {!item.readAt && <Text style={styles.unreadTag}>Новое</Text>}
                </View>
                {(label || !item.readAt) && <View style={styles.cardActions}>
                  {label && <Pressable accessibilityRole="button" disabled={busy || disabled}
                    accessibilityLabel={label + ': ' + item.title}
                    onPress={() => void perform(() => onOpen(item))} style={styles.open}>
                    <Text style={styles.openText}>{label}</Text>
                  </Pressable>}
                  {!item.readAt && <Pressable accessibilityRole="button" disabled={busy || disabled}
                    accessibilityLabel={'Отметить прочитанным: ' + item.title}
                    onPress={() => void perform(() => onRead(item))} style={styles.markRead}>
                    <Text style={styles.link}>Отметить прочитанным</Text>
                  </Pressable>}
                </View>}
              </View>
            );
          }}
        />
      </View>
    </EdgeBackModal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  sheet: { flex: 1, backgroundColor: '#EDF4F5' },
  header: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, gap: 6 },
  headline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.navy, fontSize: 25, fontWeight: '700', flexShrink: 1 },
  expandedActions: { alignSelf: 'flex-start' },
  readAll: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { color: colors.link, fontSize: 14, fontWeight: '600' },
  tabs: { flexDirection: 'row', gap: 4, padding: 4, backgroundColor: '#DCEBEC', borderRadius: 12 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  wrappingTabs: { flexWrap: 'wrap' },
  wrappingTab: { flex: 0, flexGrow: 1, paddingHorizontal: 9 },
  activeTab: { backgroundColor: colors.surface },
  tabText: { color: colors.navy, fontSize: 13, textAlign: 'center' },
  activeTabText: { color: colors.link, fontWeight: '700' },
  feed: { paddingHorizontal: 16, gap: 9 },
  card: { padding: 12, gap: 8, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: 15 },
  unreadCard: { borderColor: '#85BEC6', borderLeftWidth: 3 },
  itemRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  icon: { width: 39, height: 39, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  metadataRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 5, marginBottom: 4 },
  metadata: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  itemTitle: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  body: { color: colors.muted, fontSize: 14, lineHeight: 19, marginTop: 4 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginLeft: 49 },
  actionTag: { color: '#704518', backgroundColor: '#FAEED9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, fontSize: 12, fontWeight: '700' },
  unreadTag: { color: colors.link, backgroundColor: colors.selected, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, fontSize: 12, fontWeight: '600' },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginLeft: 49 },
  open: { minHeight: 44, paddingHorizontal: 11, justifyContent: 'center', backgroundColor: colors.link, borderRadius: 10 },
  openText: { color: colors.surface, fontSize: 13, fontWeight: '700' },
  markRead: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  smallButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  empty: { color: colors.muted, fontSize: 15, marginVertical: 14 },
  error: { color: colors.error, fontSize: 14 },
  banner: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 10, marginBottom: 8,
    borderColor: '#85BEC6', borderWidth: 1, borderRadius: 13, backgroundColor: colors.surface },
  bannerBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8 },
});
