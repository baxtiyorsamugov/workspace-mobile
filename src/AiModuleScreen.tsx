import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import type { AiModule } from './aiModules';
import { ApiError, request } from './api';
import { downloadScript, useEmbeddedDownloads } from './embeddedDownloads';
import { colors } from './theme';
import type { AuthorizedRequest } from './workspace';

type ModuleLaunch = { origin: string; source: { uri: string; method: 'POST'; headers: { Authorization: string } } };

function urlOrigin(value: string) {
  try { return new URL(value).origin; } catch { return null; }
}

export default function AiModuleScreen({ module, request: authorize, onClose }: {
  module: AiModule; request: AuthorizedRequest; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [attempt, setAttempt] = useState(0);
  const [launch, setLaunch] = useState<ModuleLaunch | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const downloads = useEmbeddedDownloads();

  const prepare = useEffectEvent(() => authorize<ModuleLaunch>(async (origin, token) => {
    await request(origin, '/auth/me', { headers: { Authorization: 'Bearer ' + token } }, async () => undefined);
    return { origin, source: {
      uri: origin + '/api/v1/auth/web/mobile/' + module.key, method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
    } };
  }));

  useEffect(() => {
    let current = true;
    setLaunch(null);
    setError('');
    setNotice('');
    prepare().then(value => { if (current) setLaunch(value); }, failure => {
      if (!current) return;
      setError(failure instanceof ApiError && failure.status === 401
        ? 'Сеанс Workspace завершён. Войдите в приложение снова.'
        : 'Не удалось открыть модуль. Проверьте подключение и попробуйте ещё раз.');
    });
    return () => { current = false; };
  }, [attempt]);

  return <Modal animationType="slide" onRequestClose={onClose}>
    <View accessibilityViewIsModal style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="К ИИ-модулям" onPress={onClose} style={styles.back}>
          <SymbolView name="chevron.left" size={18} tintColor={colors.link} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>{module.title}</Text>
      </View>
      {!!(notice || downloads.error) && !error && <Text accessibilityRole="alert" style={styles.notice}>{notice || downloads.error}</Text>}
      {error ? <View style={styles.status}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" onPress={() => setAttempt(value => value + 1)} style={styles.retry}>
          <Text style={styles.retryText}>Повторить</Text>
        </Pressable>
      </View> : launch ? <WebView key={attempt} source={launch.source}
        originWhitelist={['*']} incognito sharedCookiesEnabled={false} cacheEnabled={false}
        allowsLinkPreview={false} javaScriptCanOpenWindowsAutomatically={false}
        allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
        injectedJavaScriptBeforeContentLoaded={downloadScript} injectedJavaScriptBeforeContentLoadedForMainFrameOnly
        onMessage={({ nativeEvent }) => {
          if (urlOrigin(nativeEvent.url) === launch.origin) void downloads.receive(nativeEvent.data);
        }}
        onShouldStartLoadWithRequest={navigation => {
          if (navigation.url === 'about:blank' || urlOrigin(navigation.url) === launch.origin) return true;
          if (navigation.isTopFrame) setNotice('Ссылка ведёт за пределы Workspace.');
          return false;
        }}
        onHttpError={({ nativeEvent }) => {
          if (nativeEvent.url !== launch.source.uri) return;
          setError(nativeEvent.statusCode === 404 ? 'Обновите сервер Workspace, чтобы открыть ИИ-модуль в приложении.'
            : nativeEvent.statusCode === 403 ? 'Модуль недоступен для вашей учётной записи.'
            : 'Не удалось открыть модуль. Повторите попытку.');
        }}
        onError={() => setError('Не удалось загрузить модуль. Проверьте соединение.')}
        onContentProcessDidTerminate={() => setError('Модуль был закрыт системой. Откройте его снова.')}
        startInLoadingState renderLoading={() => <View style={styles.status}><ActivityIndicator accessibilityLabel="Загрузка модуля" color={colors.link} /></View>}
      /> : <View style={styles.status}><ActivityIndicator accessibilityLabel="Подключение к Workspace" color={colors.link} /></View>}
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, backgroundColor: colors.canvas },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.navy, fontSize: 18, fontWeight: '700', flex: 1 },
  status: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12, padding: 20 },
  notice: { color: colors.error, paddingHorizontal: 14, paddingVertical: 6 },
  error: { color: colors.error, fontSize: 15, textAlign: 'center' },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.selected },
  retryText: { color: colors.link, fontSize: 15, fontWeight: '600' },
});
