import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, AppState, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ApiError } from './api';
import { colors, themedColor } from './theme';
import { workdayLabels } from './team';
import { useReducedEffect } from './WorkspaceAppearance';
import type { AuthorizedRequest } from './workspace';
import { changeWorkday, loadMyWorkday, type MyWorkday } from './workspaceExtras';

export function WorkspaceBell({ unread, latestUnread, onOpen }: { unread: number; latestUnread?: string; onOpen: () => void }) {
  const reduced = useReducedEffect('motion');
  const [motion] = useState(() => new Animated.Value(0));
  const hasUnread = unread > 0;
  useEffect(() => {
    if (!hasUnread || reduced) return;
    const shake = Animated.sequence([1, -1, 0.65, -0.4, 0].map(toValue =>
      Animated.timing(motion, { toValue, duration: 95, useNativeDriver: true })));
    shake.start();
    return () => { shake.stop(); motion.setValue(0); };
  }, [hasUnread, latestUnread, motion, reduced]);

  return <Pressable accessibilityRole="button"
    accessibilityLabel={hasUnread ? 'Уведомления, непрочитанных: ' + unread : 'Уведомления'}
    onPress={onOpen} style={styles.iconButton}>
    <Animated.View style={{ transform: [{ rotate: motion.interpolate({ inputRange: [-1, 1], outputRange: ['-15deg', '15deg'] }) }] }}>
      <SymbolView name="bell" size={22} tintColor={colors.navy} accessible={false} />
    </Animated.View>
    {hasUnread && <View style={styles.bellDot} accessible={false} />}
  </Pressable>;
}

export function WorkspaceAvatar({ initials }: { initials: string }) {
  return <View style={styles.avatar}>
    {initials ? <Text style={styles.initials} maxFontSizeMultiplier={1.25}>{initials}</Text>
      : <SymbolView name="person.crop.circle.fill" size={24} tintColor={colors.link} accessible={false} />}
  </View>;
}

export function WorkdayButton({ ready, disabled, request, onChange }: {
  ready: boolean; disabled: boolean; request: AuthorizedRequest; onChange: () => void;
}) {
  const { fontScale, width } = useWindowDimensions();
  const [data, setData] = useState<MyWorkday>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  async function readStatus() {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    try {
      const next = await request(loadMyWorkday);
      if (mounted.current) { setData(next); setError(false); }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) return true;
      if (mounted.current) setError(true);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
    return false;
  }
  const refresh = useEffectEvent(readStatus);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    let initial: ReturnType<typeof setTimeout>;
    function loadInitial() {
      void refresh().then(retry => { if (retry && active) initial = setTimeout(loadInitial, 500); });
    }
    initial = setTimeout(loadInitial, 500);
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 60_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { active = false; clearTimeout(initial); clearInterval(timer); subscription.remove(); };
  }, [ready]);

  async function change() {
    if (pending.current || disabled) return;
    if (!data || error) {
      // The state is read again after a request with an uncertain outcome.
      await readStatus();
      return;
    }
    if (data.status === 'approved_absence') return;
    pending.current = true;
    setBusy(true);
    try {
      const next = await request((origin, token) => changeWorkday(origin, token, data.status === 'working'));
      if (mounted.current) { setData(next); setError(false); onChange(); }
    } catch {
      if (mounted.current) {
        setError(true);
        Alert.alert('Рабочий день', 'Подтверждение от Workspace не получено. Обновите рабочий статус перед повтором.');
      }
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const active = data?.status === 'working';
  const absence = data?.status === 'approved_absence';
  const label = error ? 'Обновить рабочий статус' : !data ? 'Рабочий день' : active ? 'Завершить работу'
    : absence ? 'Отсутствие оформлено' : data.status === 'finished' ? 'Начать снова' : 'Начать работу';
  const compact = width < 375 || fontScale >= 1.3;
  const short = error ? 'Повторить' : active ? 'Завершить' : absence ? 'Отсутствие' : !data ? 'Работа'
    : data.status === 'finished' ? 'Снова' : 'Начать';
  const inactive = !ready || disabled || busy || Boolean(absence && !error);
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityHint={data ? 'График ' + data.startsAt.slice(0, 5) + '–' + data.endsAt.slice(0, 5) + '. ' + workdayLabels[data.status] : undefined}
    accessibilityState={{ disabled: inactive, busy }} disabled={inactive} onPress={() => void change()}
    style={({ pressed }) => [styles.workday, active && styles.working, (pressed || inactive) && styles.dim]}>
    {busy ? <ActivityIndicator size="small" color={colors.link} /> : <SymbolView
      name={active ? 'stop.fill' : error ? 'arrow.clockwise' : !data || absence ? 'clock' : 'play.fill'}
      size={13} tintColor={colors.link} accessible={false} />}
    <Text style={styles.workdayLabel} maxFontSizeMultiplier={1.45}>{compact ? short : label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  bellDot: {
    position: 'absolute', right: 9, top: 8, width: 9, height: 9, borderRadius: 5,
    backgroundColor: '#E05166', borderWidth: 1, borderColor: colors.canvas,
  },
  avatar: { width: 37, height: 37, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected },
  initials: { color: colors.link, fontSize: 13, fontWeight: '800' },
  workday: {
    minHeight: 44, borderRadius: 22, paddingHorizontal: 9, paddingVertical: 3, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: colors.selected,
  },
  working: { backgroundColor: themedColor('#D9F4E8', '#234D43') },
  workdayLabel: { fontSize: 11, fontWeight: '800', color: colors.link, textAlign: 'center' },
  dim: { opacity: 0.7 },
});
