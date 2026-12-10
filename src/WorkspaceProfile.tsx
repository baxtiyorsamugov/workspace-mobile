import { SymbolView, type SFSymbol } from 'expo-symbols';
import { useEffect, useEffectEvent, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Profile } from './auth';
import { useWorkspaceTheme, type ThemePreference } from './WorkspaceAppearance';
import { WorkspaceDrawer } from './WorkspaceDrawer';
import { WorkspaceAvatar } from './WorkspaceToolbarActions';
import { colors } from './theme';
import type { AuthorizedRequest } from './workspace';
import { loadExchangeRates, loadReleases, loadSupportStatus, loadWeather, type SupportStatus } from './workspaceExtras';

type Page = 'profile' | 'rates' | 'weather' | 'updates';
const titles: Record<Page, string> = { profile: 'Профиль', rates: 'Курсы валют', weather: 'Погода', updates: 'Обновления Workspace' };
const locales = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const dates = new Intl.DateTimeFormat('ru-RU', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Tashkent' });
const displayed = (value: number | null, suffix = '') => value === null ? '—' : locales.format(value) + suffix;

function Row({ title, detail, icon, onPress }: { title: string; detail?: string; icon: SFSymbol; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail}
    onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <View style={styles.rowIcon}><SymbolView name={icon} size={18} tintColor={colors.link} accessible={false} /></View>
    <View style={styles.copy}>
      <Text style={styles.rowTitle}>{title}</Text>
      {!!detail && <Text style={styles.detail}>{detail}</Text>}
    </View>
    <SymbolView name="chevron.right" size={12} tintColor={colors.muted} accessible={false} />
  </Pressable>;
}

function useResource<T>(request: AuthorizedRequest, load: (origin: string, token: string) => Promise<T>) {
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const read = useEffectEvent(() => request(load));
  useEffect(() => {
    let active = true;
    read().then(value => { if (active) setData(value); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [revision]);
  return { data, failed, refresh: () => { setFailed(false); setData(undefined); setRevision(number => number + 1); } };
}

function Status({ failed, retry }: { failed: boolean; retry: () => void }) {
  return failed ? <View style={styles.card}>
    <Text accessibilityRole="alert" style={styles.detail}>Workspace не вернул данные. Попробуйте обновить.</Text>
    <Row title="Повторить" icon="arrow.clockwise" onPress={retry} />
  </View> : <ActivityIndicator accessibilityLabel="Загрузка" color={colors.link} style={styles.loading} />;
}

function Rates({ request }: { request: AuthorizedRequest }) {
  const { data, failed, refresh } = useResource(request, loadExchangeRates);
  const [currency, setCurrency] = useState('USD');
  const [amount, setAmount] = useState('1');
  if (!data) return <Status failed={failed} retry={refresh} />;
  const selected = data.rates.find(rate => rate.code === currency) ?? data.rates[0];
  const value = amount.trim().replace(',', '.');
  const result = /^\d{1,10}(\.\d{0,4})?$/.test(value) && Number(value) <= 1_000_000_000
    ? Number(value) * selected.rate : null;
  return <>
    <Text style={styles.detail}>ЦБ Узбекистана · {data.date}{data.stale ? ' · сохранённые данные' : ''}</Text>
    <View style={styles.card}>
      <Text style={styles.rowTitle}>Пересчитать {selected.code} в UZS</Text>
      <TextInput accessibilityLabel={'Сумма в ' + selected.code} value={amount} onChangeText={setAmount}
        keyboardType="decimal-pad" style={styles.input} />
      <Text accessibilityLiveRegion="polite" style={styles.heading}>{displayed(result, ' UZS')}</Text>
    </View>
    {data.rates.map(rate => <Pressable key={rate.code} accessibilityRole="button"
      accessibilityState={{ selected: rate.code === selected.code }} onPress={() => setCurrency(rate.code)}
      style={[styles.row, rate.code === selected.code && styles.pressed]}>
      <Text style={[styles.rowTitle, styles.copy]}>{rate.code}</Text>
      <View style={styles.amount}><Text style={styles.rowTitle}>{displayed(rate.rate, ' UZS')}</Text>
        {rate.change !== null && <Text style={styles.detail}>{rate.change > 0 ? '+' : ''}{displayed(rate.change)}</Text>}</View>
    </Pressable>)}
    <Row title="Обновить курсы" icon="arrow.clockwise" onPress={refresh} />
  </>;
}

function WeatherPanel({ request }: { request: AuthorizedRequest }) {
  const { data, failed, refresh } = useResource(request, loadWeather);
  const [placeId, setPlaceId] = useState<string>();
  if (!data) return <Status failed={failed} retry={refresh} />;
  const place = data.places.find(item => item.id === placeId);
  return <>
    <Text style={styles.detail}>Open-Meteo · CAMS{data.stale || data.airStale ? ' · часть данных из кеша' : ''}</Text>
    {place ? <View style={styles.card}>
      <Text style={styles.rowTitle}>{place.region} · {place.city}</Text>
      <Text style={styles.heading}>{displayed(place.temperature, ' °C')}</Text>
      <Text style={styles.detail}>Ощущается как {displayed(place.feelsLike, ' °C')}</Text>
      <Text style={styles.detail}>Ветер {displayed(place.windSpeed, ' м/с')} · влажность {displayed(place.humidity, '%')}</Text>
      <Text style={styles.detail}>Качество воздуха · US AQI {displayed(place.aqi)}</Text>
      <Row title="К списку регионов" icon="list.bullet" onPress={() => setPlaceId(undefined)} />
    </View> : data.places.map(item => <Row key={item.id} title={item.region}
      detail={item.city + ' · ' + displayed(item.temperature, ' °C')} icon="cloud.sun" onPress={() => setPlaceId(item.id)} />)}
    {!data.places.length && <Text style={styles.detail}>Данные по регионам пока недоступны.</Text>}
    <Row title="Обновить погоду" icon="arrow.clockwise" onPress={refresh} />
  </>;
}

function Updates({ request }: { request: AuthorizedRequest }) {
  const { data, failed, refresh } = useResource(request, loadReleases);
  if (!data) return <Status failed={failed} retry={refresh} />;
  return <>
    {!data.length && <Text style={styles.detail}>Опубликованных обновлений пока нет.</Text>}
    {data.map(release => <View key={release.version} style={styles.card}>
      <Text style={styles.detail}>{release.version} · {dates.format(new Date(release.publishedAt))}</Text>
      <Text style={styles.rowTitle}>{release.title}</Text>
      {release.notes.map((note, index) => <Text key={index} style={styles.detail}>• {note}</Text>)}
    </View>)}
  </>;
}

const themes: { key: ThemePreference; title: string; icon: SFSymbol }[] = [
  { key: 'system', title: 'Системная', icon: 'circle.lefthalf.filled' },
  { key: 'light', title: 'Светлая', icon: 'sun.max' },
  { key: 'dark', title: 'Тёмная', icon: 'moon' },
];

export default function WorkspaceProfile({
  visible, profile, initials, jobTitle, adminMode, canAssist, canSupport, canSettings, request,
  signingOut, disabled, signOutError, onClose, onSignOut, onAdminMode, onOpen,
}: {
  visible: boolean; profile: Profile; initials: string; jobTitle?: string; adminMode?: boolean;
  canAssist: boolean; canSupport: boolean; canSettings: boolean; request: AuthorizedRequest; signingOut: boolean;
  disabled: boolean; signOutError: string; onClose: () => void; onSignOut: () => void;
  onAdminMode: (enabled: boolean) => Promise<void>; onOpen: (section: 'assistant' | 'settings' | 'support') => void;
}) {
  const insets = useSafeAreaInsets();
  const theme = useWorkspaceTheme();
  const [page, setPage] = useState<Page>('profile');
  const [support, setSupport] = useState<SupportStatus>();
  const [changing, setChanging] = useState(false);
  const [adminError, setAdminError] = useState('');
  const readSupport = useEffectEvent(() => request(loadSupportStatus));
  useEffect(() => {
    if (!visible || !canSupport) return;
    let active = true;
    readSupport().then(value => { if (active) setSupport(value); }, () => undefined);
    return () => { active = false; };
  }, [visible, canSupport]);

  async function switchAdmin(enabled: boolean) {
    if (changing || disabled) return;
    setChanging(true);
    setAdminError('');
    try { await onAdminMode(enabled); }
    catch { setAdminError('Не удалось обновить административный режим. Проверьте доступ и повторите.'); }
    finally { setChanging(false); }
  }

  return <WorkspaceDrawer visible={visible} side="right" onClose={onClose} onDismiss={() => setPage('profile')}>
    {dismiss => <>
      <View style={[styles.header, { paddingTop: insets.top + 7, paddingRight: insets.right + 12 }]}>
        {page !== 'profile' && <Pressable accessibilityRole="button" accessibilityLabel="К профилю"
          onPress={() => setPage('profile')} style={styles.headerButton}>
          <SymbolView name="chevron.left" size={17} tintColor={colors.link} accessible={false} />
        </Pressable>}
        <Text accessibilityRole="header" style={styles.headerTitle}>{titles[page]}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Закрыть профиль" onPress={() => dismiss()} style={styles.headerButton}>
          <SymbolView name="xmark" size={16} tintColor={colors.navy} accessible={false} />
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.body, { paddingRight: insets.right + 14 }]}>
        {page === 'profile' && <>
          <View style={styles.identity}>
            <WorkspaceAvatar initials={initials} />
            <View style={styles.copy}><Text style={styles.rowTitle}>{profile.name}</Text>
              <Text style={styles.detail}>{jobTitle || profile.username}</Text></View>
          </View>
          {canSettings && <Row title="Профиль и настройки" icon="person.crop.rectangle" onPress={() => dismiss(() => onOpen('settings'))} />}
          {canSupport && <Row title={support?.inbox ? 'Обращения' : 'Обращения к администраторам'}
            detail={support?.unread ? 'Новых ответов · ' + support.unread : undefined} icon="questionmark.bubble"
            onPress={() => dismiss(() => onOpen('support'))} />}
          {adminMode !== undefined && <View style={styles.row}>
            <View style={styles.rowIcon}><SymbolView name="lock.shield" size={18} tintColor={colors.link} accessible={false} /></View>
            <Text style={[styles.rowTitle, styles.copy]}>Режим администратора</Text>
            <Switch accessibilityLabel="Режим администратора" accessibilityState={{ busy: changing }}
              value={adminMode} onValueChange={value => void switchAdmin(value)} disabled={changing || disabled}
              trackColor={{ true: '#138499' }} />
          </View>}
          {!!adminError && <Text accessibilityRole="alert" style={styles.error}>{adminError}</Text>}
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.rowTitle}>Тема</Text>
            <View style={styles.themeOptions}>{themes.map(option => <Pressable
              key={option.key} accessibilityRole="button" accessibilityLabel={option.title}
              accessibilityState={{ selected: theme.preference === option.key }}
              onPress={() => theme.change(option.key)} style={[styles.themeOption, theme.preference === option.key && styles.pressed]}>
              <SymbolView name={option.icon} size={16} tintColor={colors.link} accessible={false} />
              <Text style={styles.themeName}>{option.title}</Text>
            </Pressable>)}</View>
          </View>
          {canAssist && <Row title="ИИ-ассистент" icon="sparkles" onPress={() => dismiss(() => onOpen('assistant'))} />}
          <Row title="Курсы валют" icon="dollarsign.circle" onPress={() => setPage('rates')} />
          <Row title="Погода" icon="cloud.sun" onPress={() => setPage('weather')} />
          <Row title="Обновления Workspace" icon="clock.arrow.circlepath" onPress={() => setPage('updates')} />
        </>}
        {page === 'rates' && <Rates request={request} />}
        {page === 'weather' && <WeatherPanel request={request} />}
        {page === 'updates' && <Updates request={request} />}
      </ScrollView>
      {page === 'profile' && <View style={[styles.footer, { paddingBottom: insets.bottom + 8, paddingRight: insets.right + 14 }]}>
        {!!signOutError && <Text accessibilityRole="alert" style={styles.error}>{signOutError}</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel={signingOut ? 'Выход…' : 'Выйти'}
          accessibilityState={{ disabled, busy: signingOut }} disabled={disabled} onPress={onSignOut} style={styles.signOut}>
          <SymbolView name="rectangle.portrait.and.arrow.right" size={18} tintColor={colors.error} accessible={false} />
          <Text style={styles.error}>{signingOut ? 'Выход…' : 'Выйти'}</Text>
        </Pressable>
      </View>}
    </>}
  </WorkspaceDrawer>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingBottom: 7, backgroundColor: colors.canvas },
  headerTitle: { flex: 1, color: colors.ink, fontSize: 20, fontWeight: '800' },
  headerButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  body: { padding: 14, paddingBottom: 32, gap: 7 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 15, padding: 12, backgroundColor: colors.canvas, marginBottom: 5 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 50, gap: 10, borderRadius: 13, paddingVertical: 6, paddingHorizontal: 8 },
  rowIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selected },
  rowTitle: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  copy: { flex: 1, gap: 2 },
  detail: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  pressed: { backgroundColor: colors.selected },
  themeOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  themeOption: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 48, borderRadius: 10, padding: 4 },
  themeName: { color: colors.navy, fontSize: 11, fontWeight: '600' },
  card: { padding: 10, gap: 6, borderRadius: 13, backgroundColor: colors.canvas },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.line, borderRadius: 9, backgroundColor: colors.surface, color: colors.ink, padding: 8 },
  heading: { color: colors.link, fontSize: 22, fontWeight: '800' },
  amount: { alignItems: 'flex-end' },
  footer: { paddingHorizontal: 14, paddingTop: 5, backgroundColor: colors.canvas, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  signOut: { minHeight: 44, flexDirection: 'row', gap: 8, alignItems: 'center' },
  error: { color: colors.error, fontSize: 14, fontWeight: '600' },
  loading: { marginTop: 22 },
});
