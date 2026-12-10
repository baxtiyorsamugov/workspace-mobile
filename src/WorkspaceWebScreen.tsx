import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { EdgeBackModal } from './EdgeBack';
import { ApiError, request } from './api';
import { downloadScript, useEmbeddedDownloads } from './embeddedDownloads';
import { colors } from './theme';
import { useWorkspaceTheme } from './WorkspaceAppearance';
import type { AuthorizedRequest } from './workspace';
import type { EmbeddedWorkspaceKey } from './workspaceSections';

type ModuleLaunch = { origin: string; source: { uri: string; method: 'POST'; headers: { Authorization: string } } };

function appearanceScript(scheme: 'light' | 'dark', home: boolean) {
  return `(function () {
    window.__workspaceNativeScheme = ${JSON.stringify(scheme)};
    function apply() {
      var root = document.documentElement;
      var scheme = window.__workspaceNativeScheme;
      if (root.dataset.colorTheme !== scheme) root.dataset.colorTheme = scheme;
      root.style.colorScheme = scheme;
      root.style.backgroundColor = scheme === 'dark' ? '#101115' : '';
      if (${home} && !document.getElementById('workspace-native-workday')) {
        var style = document.createElement('style');
        style.id = 'workspace-native-workday';
        style.textContent = '.embedded-workday-control { display: none !important; }';
        root.appendChild(style);
      }
      if (!window.__workspaceNativeThemeObserver) {
        window.__workspaceNativeThemeObserver = new MutationObserver(apply);
        window.__workspaceNativeThemeObserver.observe(root, { attributes: true, attributeFilter: ['data-color-theme'] });
      }
    }
    if (document.documentElement) apply();
    else document.addEventListener('DOMContentLoaded', apply, { once: true });
  })(); true;`;
}

function urlOrigin(value: string) {
  try { return new URL(value).origin; } catch { return null; }
}

function externalServiceLink(section: string, value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
    if (section === 'zoom_meetings' || section === 'calendar') {
      return url.hostname === 'zoom.us' || url.hostname.endsWith('.zoom.us');
    }
    return section === 'mail' && url.hostname === 'accounts.google.com' && url.pathname === '/o/oauth2/v2/auth';
  } catch { return false; }
}

type WebContentProps = {
  section: { key: EmbeddedWorkspaceKey; title: string };
  entityId?: string;
  prepareDisabled?: boolean;
  request: AuthorizedRequest;
  onSignOut: () => void;
};

export default function WorkspaceWebScreen({ visible = true, backLabel, onClose, onDismiss, ...content }: WebContentProps & {
  visible?: boolean; backLabel: string; onClose: () => void; onDismiss?: () => void;
}) {
  const insets = useSafeAreaInsets();
  return <EdgeBackModal visible={visible} animationType="slide" onRequestClose={onClose} onDismiss={onDismiss}>
    <View accessibilityViewIsModal style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel={backLabel} onPress={onClose} style={styles.back}>
          <SymbolView name="chevron.left" size={18} tintColor={colors.link} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>{content.section.title}</Text>
      </View>
      <WorkspaceWebContent {...content} />
    </View>
  </EdgeBackModal>;
}

export function WorkspaceWebContent({ section, entityId, prepareDisabled = false, request: authorize, onSignOut }: WebContentProps) {
  const { scheme } = useWorkspaceTheme();
  const webView = useRef<WebView<unknown>>(null);
  const appearance = appearanceScript(scheme, section.key === 'home');
  const [attempt, setAttempt] = useState(0);
  const [startedAttempt, setStartedAttempt] = useState<number>();
  const [popupUrl, setPopupUrl] = useState<string>();
  const [launch, setLaunch] = useState<ModuleLaunch | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const downloads = useEmbeddedDownloads();
  useEffect(() => { webView.current?.injectJavaScript(appearance); }, [appearance]);

  const prepare = useEffectEvent(() => authorize<ModuleLaunch>(async (origin, token) => {
    await request(origin, '/auth/me', { headers: { Authorization: 'Bearer ' + token } }, async () => undefined);
    return { origin, source: {
      uri: origin + '/api/v1/auth/web/mobile/' + section.key +
        (entityId ? '?entityId=' + encodeURIComponent(entityId) : ''),
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
    } };
  }));

  useEffect(() => {
    if (!prepareDisabled) setStartedAttempt(attempt);
  }, [attempt, prepareDisabled]);

  useEffect(() => {
    if (startedAttempt === undefined) return;
    let current = true;
    setLaunch(null);
    setPopupUrl(undefined);
    setError('');
    setNotice('');
    prepare().then(value => { if (current) setLaunch(value); }, failure => {
      if (!current) return;
      setError(failure instanceof ApiError && failure.status === 401
        ? 'Сеанс Workspace завершён. Войдите в приложение снова.'
        : 'Не удалось открыть раздел. Проверьте подключение и попробуйте ещё раз.');
    });
    return () => { current = false; };
  }, [startedAttempt]);

  function openExternal(url: string) {
    if (!externalServiceLink(section.key, url)) return false;
    void Linking.openURL(url).catch(() => setNotice('Не удалось открыть ссылку.'));
    return true;
  }

  return <View style={styles.screen}>
      {!!(notice || downloads.error) && !error && <Text accessibilityRole="alert" style={styles.notice}>{notice || downloads.error}</Text>}
      {error ? <View style={styles.status}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={() => setAttempt(value => value + 1)} style={styles.retry}>
          <Text style={styles.retryText}>Повторить</Text>
        </Pressable>
      </View> : launch ? <WebView key={attempt} ref={webView} source={popupUrl ? { uri: popupUrl } : launch.source}
        originWhitelist={['*']} incognito sharedCookiesEnabled={false} cacheEnabled={false}
        allowsLinkPreview={false} allowsInlineMediaPlayback javaScriptCanOpenWindowsAutomatically={false}
        allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
        injectedJavaScriptBeforeContentLoaded={downloadScript + '\n' + appearance} injectedJavaScriptBeforeContentLoadedForMainFrameOnly
        onLoadEnd={() => webView.current?.injectJavaScript(appearance)}
        onMessage={({ nativeEvent }) => {
          if (urlOrigin(nativeEvent.url) !== launch.origin) return;
          if (section.key === 'settings' && nativeEvent.data === 'workspace:sign-out') {
            const currentSection = new URL(nativeEvent.url).searchParams.get('mobileModule');
            if (currentSection === 'settings') onSignOut();
            return;
          }
          void downloads.receive(nativeEvent.data);
        }}
        onShouldStartLoadWithRequest={navigation => {
          if (navigation.url === 'about:blank' || urlOrigin(navigation.url) === launch.origin) return true;
          if (navigation.isTopFrame &&
              !(navigation.navigationType === 'click' && openExternal(navigation.url))) {
            setNotice('Ссылка ведёт за пределы Workspace.');
          }
          return false;
        }}
        onOpenWindow={({ nativeEvent }) => {
          if (urlOrigin(nativeEvent.targetUrl) === launch.origin) {
            setPopupUrl(nativeEvent.targetUrl);
          } else if (!openExternal(nativeEvent.targetUrl)) {
            setNotice('Ссылка ведёт за пределы Workspace.');
          }
        }}
        onHttpError={({ nativeEvent }) => {
          if (nativeEvent.url !== launch.source.uri) return;
          setError(nativeEvent.statusCode === 404 || nativeEvent.statusCode === 422
            ? 'Для открытия раздела требуется обновлённый сервер Workspace.'
            : nativeEvent.statusCode === 403 ? 'Раздел недоступен для вашей учётной записи.'
            : 'Не удалось открыть раздел. Повторите попытку.');
        }}
        onError={() => setError('Не удалось загрузить раздел. Проверьте соединение.')}
        onContentProcessDidTerminate={() => setError('Раздел был закрыт системой. Откройте его снова.')}
        startInLoadingState renderLoading={() => <View style={[styles.status, StyleSheet.absoluteFill, styles.webLoading]}>
          <ActivityIndicator accessibilityLabel="Загрузка раздела" color={colors.link} />
        </View>}
      /> : <View style={styles.status}><ActivityIndicator accessibilityLabel="Подключение к Workspace" color={colors.link} /></View>}
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, backgroundColor: colors.canvas },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.navy, fontSize: 18, fontWeight: '700', flex: 1 },
  status: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, padding: 20 },
  webLoading: { backgroundColor: colors.canvas },
  notice: { color: colors.error, paddingHorizontal: 14, paddingVertical: 6 },
  error: { color: colors.error, fontSize: 15, textAlign: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.selected },
  retryText: { color: colors.link, fontSize: 15, fontWeight: '600' },
});
