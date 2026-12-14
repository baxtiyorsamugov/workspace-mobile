import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Pressable, ScrollView,
  StatusBar, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View,
} from 'react-native';
import { ApiError, apiOrigin } from './api';
import { refreshSession, type Session, signIn, signOut } from './auth';
import type { CalendarEvent } from './calendar';
import type { FeedPost } from './feed';
import type { ChatUpdate } from './messenger';
import { markAllNotificationsRead, markNotificationRead, type WorkspaceNotification } from './notifications';
import type { Payment } from './payments';
import type { RegisterProject } from './projectRegister';
import { clearSavedRefreshToken, loadSavedRefreshToken, saveRefreshToken } from './savedSession';
import type { Task } from './tasks';
import { loadWorkspace, type AuthorizedRequest, type Workspace } from './workspace';
import { useWorkspaceEvents, type WorkspaceSnapshot } from './workspaceEvents';
import type { WorkspaceUpdate } from './workspaceSocket';
import { colors } from './theme';
import { useWorkspaceTheme } from './WorkspaceAppearance';
import { changeAdministratorMode } from './workspaceExtras';
import { clearAbandonedTemporaryDocuments } from './temporaryDocument';
import WorkspaceScreen from './WorkspaceScreen';

const origin = apiOrigin();

export default function App() {
  const { scheme } = useWorkspaceTheme();
  const { width } = useWindowDimensions();
  const logoWidth = Math.min(240, width * 0.74);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [codeExpanded, setCodeExpanded] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(false);
  const [restore, setRestore] = useState<'checking' | 'retry' | 'ready'>(origin ? 'checking' : 'ready');
  const [session, setSession] = useState<Session | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [workspaceError, setWorkspaceError] = useState('');
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [readingDetails, setReadingDetails] = useState(false);
  const [liveUpdate, setLiveUpdate] = useState<WorkspaceSnapshot>();
  const [authority, setAuthority] = useState(0);
  const [message, setMessage] = useState('');
  const [action, setAction] = useState<'signing-in' | 'signing-out' | null>(null);
  const busy = action !== null;
  const pending = useRef(false);
  const persistSession = useRef(false);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);

  async function acceptSession(api: string, next: Session) {
    if (persistSession.current) {
      try {
        await saveRefreshToken(api, next.refreshToken);
      } catch {
        persistSession.current = false;
        await clearSavedRefreshToken().catch(() => undefined);
        setMessage('Не удалось сохранить вход на этом iPhone. После закрытия приложения потребуется войти снова.');
      }
    }
    setSession(next);
  }

  async function clearSession() {
    persistSession.current = false;
    await clearSavedRefreshToken().catch(() => undefined);
    setSession(null);
    setWorkspace(null);
    setLiveUpdate(undefined);
    setWorkspaceError('');
    setKeepSignedIn(false);
  }

  async function restoreSession() {
    if (!origin || pending.current) return;
    pending.current = true;
    setRestore('checking');
    setMessage('');
    try {
      const token = await loadSavedRefreshToken(origin);
      if (token) {
        const restored = await refreshSession(origin, token);
        persistSession.current = true;
        await acceptSession(origin, restored);
        await refreshWorkspace(origin, restored);
      }
      setRestore('ready');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await clearSession();
        setMessage('Сохранённый сеанс завершён. Войдите снова.');
        setRestore('ready');
      } else {
        setRestore('retry');
      }
    } finally {
      pending.current = false;
    }
  }

  async function forgetSavedSignIn() {
    if (pending.current) return;
    pending.current = true;
    setRestore('checking');
    try {
      await clearSavedRefreshToken();
      setMessage('');
      setRestore('ready');
    } catch {
      setMessage('Не удалось удалить сохранённый вход. Попробуйте снова.');
      setRestore('retry');
    } finally {
      pending.current = false;
    }
  }

  const restoreOnLaunch = useEffectEvent(() => { void restoreSession(); });
  useEffect(() => {
    clearAbandonedTemporaryDocuments();
    restoreOnLaunch();
  }, []);

  async function readWithSession<T>(
    api: string, current: Session, load: (origin: string, token: string) => Promise<T>,
  ): Promise<T> {
    try {
      return await load(api, current.accessToken);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
      try {
        const refreshed = await refreshSession(api, current.refreshToken);
        await acceptSession(api, refreshed);
        return await load(api, refreshed.accessToken);
      } catch (refreshError) {
        if (refreshError instanceof ApiError && refreshError.status === 401) {
          await clearSession();
          setMessage('Сеанс истёк. Войдите снова.');
        }
        throw refreshError;
      }
    }
  }

  async function refreshWorkspace(api: string, current: Session, live?: WorkspaceUpdate) {
    if (!live) {
      setLoadingWorkspace(true);
      setWorkspaceError('');
    }
    try {
      setWorkspace(await readWithSession(api, current, loadWorkspace));
      if (live) setLiveUpdate(previous => ({ reset: (previous?.reset ?? 0) + Number(live === 'reset') }));
      setWorkspaceError('');
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setWorkspace({ tasks: null, payments: null, messenger: null, feed: null, aiModules: [], additionalSections: [], notifications: [] });
      } else if (!live && (!(error instanceof ApiError) || error.status !== 401)) {
        setWorkspaceError('Не удалось загрузить рабочее пространство. Проверьте соединение и обновите данные.');
      }
    } finally {
      if (!live) setLoadingWorkspace(false);
    }
  }

  useWorkspaceEvents(origin, session?.accessToken, async kind => {
    if (!origin || !session) return true;
    if (pending.current) return false;
    pending.current = true;
    setReadingDetails(true);
    try {
      await refreshWorkspace(origin, session, kind);
      return true;
    } finally {
      pending.current = false;
      setReadingDetails(false);
    }
  });

  const readDetails: AuthorizedRequest = async (load) => {
    if (!origin || !session) throw new ApiError(401, 'No active session');
    if (pending.current) throw new ApiError(409, 'Workspace request in progress');
    pending.current = true;
    setReadingDetails(true);
    try {
      return await readWithSession(origin, session, load);
    } finally {
      pending.current = false;
      setReadingDetails(false);
    }
  };

  function updateChat(id: string, patch: ChatUpdate) {
    setWorkspace(current => {
      if (!current?.messenger) return current;
      const chat = current.messenger.chats.find(item => item.id === id);
      if (!chat) return current;
      const updated = { ...chat, ...patch };
      const chats = patch.preview === undefined
        ? current.messenger.chats.map(item => item.id === id ? updated : item)
        : [updated, ...current.messenger.chats.filter(item => item.id !== id)];
      const readAt = new Date().toISOString();
      const notifications = patch.unread === 0 ? current.notifications.map(item =>
        item.section === 'messenger' && item.entityId === id && !item.readAt ? { ...item, readAt } : item)
        : current.notifications;
      return { ...current, notifications, messenger: { ...current.messenger, chats } };
    });
  }

  function updateTask(task: Task) {
    setWorkspace(current => current?.tasks
      ? { ...current, tasks: current.tasks.map(item => item.id === task.id ? task : item) } : current);
  }

  function updateCalendar(event: CalendarEvent) {
    setWorkspace(current => {
      if (!current?.calendar?.events) return current;
      const events = current.calendar.events.map(item => item.id === event.id ? event : item);
      return { ...current, calendar: { ...current.calendar, events } };
    });
  }

  function updateRegister(project: RegisterProject) {
    setWorkspace(current => {
      if (!current?.projects?.items) return current;
      const currentItem = current.projects.items.find(item => item.id === project.id);
      if (currentItem && Date.parse(currentItem.updatedAt) > Date.parse(project.updatedAt)) return current;
      const items = currentItem
        ? current.projects.items.map(item => item.id === project.id ? project : item)
        : [project, ...current.projects.items];
      return { ...current, projects: { ...current.projects, items } };
    });
  }

  async function readNotification(item: WorkspaceNotification) {
    if (item.readAt) return;
    const updated = await readDetails((api, token) => markNotificationRead(api, token, item.id));
    setWorkspace(current => current && {
      ...current, notifications: current.notifications.map(note => note.id === updated.id ? updated : note),
    });
  }

  async function readAllNotifications() {
    const ids = new Set(workspace?.notifications.filter(item => !item.readAt).map(item => item.id));
    await readDetails(markAllNotificationsRead);
    const readAt = new Date().toISOString();
    setWorkspace(current => current && {
      ...current, notifications: current.notifications.map(item =>
        ids.has(item.id) && !item.readAt ? { ...item, readAt } : item),
    });
  }

  function updatePayment(payment: Payment) {
    setWorkspace(current => {
      if (!current?.payments) return current;
      const payments = ['approved', 'rejected', 'cancelled'].includes(payment.status ?? '')
        ? current.payments.filter(item => item.id !== payment.id)
        : current.payments.some(item => item.id === payment.id)
          ? current.payments.map(item => item.id === payment.id ? payment : item)
          : [payment, ...current.payments];
      return { ...current, payments };
    });
  }

  function updateFeedPost(post: FeedPost) {
    setWorkspace(current => {
      if (!current?.feed) return current;
      const { posts } = current.feed;
      const index = posts.findIndex(item => item.id === post.id);
      const updated = [...posts];
      if (index >= 0) updated[index] = post;
      else {
        const insertAt = posts.findIndex(item => !item.isPinned);
        updated.splice(insertAt < 0 ? posts.length : insertAt, 0, post);
      }
      return { ...current, feed: { ...current.feed, posts: updated } };
    });
  }

  async function reload() {
    if (!origin || !session || pending.current) return;
    pending.current = true;
    try {
      await refreshWorkspace(origin, session);
    } finally {
      pending.current = false;
    }
  }

  async function setAdminMode(enabled: boolean) {
    if (!origin || !session || pending.current) throw new Error('Workspace request in progress');
    pending.current = true;
    setLoadingWorkspace(true);
    setWorkspaceError('');
    let changed = false;
    try {
      const next = await readWithSession(origin, session, async (api, token) => {
        if (!changed) {
          await changeAdministratorMode(api, token, enabled);
          changed = true;
          setWorkspace(null);
          setLiveUpdate(undefined);
          setAuthority(value => value + 1);
        }
        return loadWorkspace(api, token);
      });
      setWorkspace(next);
    } catch (error) {
      if (!(error instanceof ApiError) || ![401, 403, 409, 422].includes(error.status) || changed) {
        setWorkspace(null);
        setLiveUpdate(undefined);
        if (!changed) setAuthority(value => value + 1);
        setWorkspaceError('Не удалось проверить текущие права. Обновите данные Workspace.');
      }
      throw error;
    } finally {
      pending.current = false;
      setLoadingWorkspace(false);
    }
  }

  async function endSession() {
    if (!origin || !session || pending.current) return;
    pending.current = true;
    setAction('signing-out');
    setMessage('');
    try {
      await signOut(origin, session, next => acceptSession(origin, next));
      await clearSession();
      setMessage('');
    } catch {
      setMessage('Не удалось завершить сеанс. Проверьте соединение и повторите попытку.');
    } finally {
      pending.current = false;
      setAction(null);
    }
  }

  async function submit() {
    if (!origin || pending.current || restore !== 'ready') return;
    setMessage('');
    if (!/^[a-z0-9._-]{3,64}$/i.test(username.trim())) {
      setMessage('Введите логин, используя латинские буквы, цифры, точки, дефисы или подчёркивания.');
      return;
    }
    if ([...password].length < 12) {
      setMessage('Введите пароль длиной от 12 символов.');
      return;
    }
    if ((needsCode || code.length > 0) && !/^\d{6}$/.test(code)) {
      setMessage('Введите шесть цифр из приложения-аутентификатора.');
      return;
    }

    pending.current = true;
    setAction('signing-in');
    Keyboard.dismiss();
    try {
      const signedIn = await signIn(origin, username.trim(), password, code || undefined);
      persistSession.current = keepSignedIn;
      await acceptSession(origin, signedIn);
      setPassword('');
      setCode('');
      setNeedsCode(false);
      setCodeExpanded(false);
      setPasswordVisible(false);
      await refreshWorkspace(origin, signedIn);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        if (error.detail === 'TOTP code required' || error.detail === 'Invalid or already used TOTP code') {
          setNeedsCode(true);
          setCode('');
          setMessage(error.detail === 'TOTP code required'
            ? 'Введите код из приложения-аутентификатора.'
            : 'Код неверный или уже использован. Попробуйте новый.');
        } else {
          setNeedsCode(false);
          setCode('');
          setMessage('Проверьте логин и пароль.');
        }
      } else if (error instanceof ApiError && error.status === 429) {
        setMessage('Слишком много попыток входа. Попробуйте позже.');
      } else {
        setMessage('Не удалось войти. Проверьте соединение и повторите попытку.');
      }
    } finally {
      pending.current = false;
      setAction(null);
    }
  }

  if (origin && session) {
    return (
      <WorkspaceScreen key={authority} profile={session.user} workspace={workspace} loading={loadingWorkspace}
        readingDetails={readingDetails} readDetails={readDetails}
        signingOut={action === 'signing-out'} workspaceError={workspaceError} signOutError={message}
        onRefresh={reload} onSignOut={endSession} onChatUpdate={updateChat} onTaskUpdate={updateTask}
        onPaymentUpdate={updatePayment} onFeedUpdate={updateFeedPost} onCalendarUpdate={updateCalendar} onRegisterUpdate={updateRegister} liveUpdate={liveUpdate}
        onNotificationRead={readNotification} onNotificationsReadAll={readAllNotifications} onAdminMode={setAdminMode} />
    );
  }

  const showCode = needsCode || codeExpanded;
  const submitDisabled = !origin || busy || !username.trim() || !password;

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <LinearGradient pointerEvents="none" colors={scheme === 'dark' ? ['#101E2A', '#182635', '#1E293C'] : ['#EDF8F7', '#DDECF2', '#F6F2FA']}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={styles.lowerWash} />
      <ScrollView contentContainerStyle={styles.content} contentInsetAdjustmentBehavior="always"
        keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
        <View style={styles.brand}>
          <Image source={require('./assets/yuksalish-logo-color.png')} accessible accessibilityLabel="Yuksalish"
            resizeMode="contain" style={[styles.logo, { width: logoWidth, height: logoWidth * 1010 / 3058 }]} />
          <Text style={styles.wordmark}>Workspace</Text>
        </View>

        {restore === 'checking' ? (
          <View style={styles.card}>
            <ActivityIndicator color={colors.navy} />
            <Text accessibilityRole="header" style={styles.title}>Восстанавливаем вход</Text>
          </View>
        ) : restore === 'retry' ? (
          <View style={styles.card}>
            <View style={styles.intro}>
              <Text accessibilityRole="header" style={styles.title}>Не удалось восстановить вход</Text>
              <Text style={styles.secondary}>Проверьте соединение и повторите попытку.</Text>
            </View>
            {!!message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
            <Pressable accessibilityRole="button" onPress={restoreSession} style={styles.button}>
              <Text style={styles.buttonText}>Повторить</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={forgetSavedSignIn} style={styles.disclosure}>
              <Text style={styles.restoreLink}>Удалить сохранённый вход</Text>
            </Pressable>
          </View>
        ) : <View style={styles.card}>
          <View style={styles.intro}>
            <Text accessibilityRole="header" style={styles.title}>Добро пожаловать</Text>
            <Text style={styles.secondary}>Введите корпоративные данные доступа.</Text>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Логин <Text style={styles.required}>*</Text></Text>
            <TextInput accessibilityLabel="Логин" style={styles.input}
              autoCapitalize="none" autoCorrect={false} textContentType="username"
              maxLength={64} editable={!busy} value={username}
              onChangeText={(value) => { setUsername(value); setNeedsCode(false); setCode(''); }}
              returnKeyType="next" onSubmitEditing={() => passwordInput.current?.focus()} />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Пароль <Text style={styles.required}>*</Text></Text>
            <View style={styles.passwordRow}>
              <TextInput ref={passwordInput} accessibilityLabel="Пароль" style={styles.passwordInput}
                secureTextEntry={!passwordVisible} textContentType="password" maxLength={128} editable={!busy}
                value={password} onChangeText={(value) => { setPassword(value); setNeedsCode(false); setCode(''); }}
                returnKeyType="go" onSubmitEditing={submit} />
              <Pressable accessibilityRole="button"
                accessibilityLabel={passwordVisible ? 'Скрыть пароль' : 'Показать пароль'}
                onPress={() => setPasswordVisible(value => !value)} style={styles.visibility}>
                <SymbolView name={passwordVisible ? 'eye.slash' : 'eye'} size={18} tintColor={colors.muted} />
              </Pressable>
            </View>
          </View>

          <View>
            <Pressable accessibilityRole="button" accessibilityLabel="Двухфакторная авторизация"
              accessibilityState={{ expanded: showCode, disabled: needsCode || busy }}
              disabled={needsCode || busy}
              onPress={() => { if (codeExpanded) setCode(''); setCodeExpanded(!codeExpanded); }}
              style={styles.disclosure}>
              <SymbolView name={showCode ? 'chevron.down' : 'chevron.right'} size={11} tintColor={colors.muted} />
              <Text style={styles.disclosureText}>Двухфакторная авторизация</Text>
            </Pressable>
            {showCode && (
              <View style={styles.field}>
                <Text style={styles.label}>Код приложения-аутентификатора</Text>
                <TextInput accessibilityLabel="Код подтверждения" style={styles.input}
                  autoFocus={needsCode} keyboardType="number-pad" textContentType="oneTimeCode"
                  maxLength={6} editable={!busy} value={code} onChangeText={(value) => {
                    const digits = value.replace(/\D/g, '');
                    setCode(digits);
                    if (digits.length === 6) Keyboard.dismiss();
                  }} />
              </View>
            )}
          </View>

          <View style={styles.rememberRow}>
            <Text style={styles.rememberText}>Оставаться в системе на этом iPhone</Text>
            <Switch accessibilityLabel="Оставаться в системе на этом iPhone"
              disabled={busy || !origin} onValueChange={setKeepSignedIn} value={keepSignedIn}
              trackColor={{ false: colors.line, true: colors.link }} />
          </View>
          {(!origin || message) && (
            <Text accessibilityRole="alert" style={styles.error}>
              {origin ? message : 'Адрес сервера Workspace не настроен.'}
            </Text>
          )}
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: submitDisabled, busy }}
            disabled={submitDisabled} onPress={submit}
            style={({ pressed }) => [styles.button, submitDisabled && styles.disabledButton, pressed && styles.pressed]}>
            {busy ? <ActivityIndicator color={colors.navy} /> : (
              <Text style={[styles.buttonText, submitDisabled && styles.disabledButtonText]}>Войти</Text>
            )}
          </Pressable>
        </View>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: 'hidden', backgroundColor: colors.canvas },
  lowerWash: {
    position: 'absolute', left: '-58%', right: '-26%', top: '15%', height: '52%',
    backgroundColor: 'rgba(0, 145, 168, 0.045)', borderTopWidth: 1, borderColor: 'rgba(0, 145, 168, 0.09)',
    borderTopLeftRadius: 150, borderTopRightRadius: 260, transform: [{ rotate: '-5deg' }],
  },
  content: { flexGrow: 1, alignItems: 'center', paddingTop: 26, paddingHorizontal: 16, paddingBottom: 28, gap: 26 },
  brand: { width: '100%', alignItems: 'center', gap: 12 },
  logo: { transform: [{ translateX: -6 }] },
  wordmark: { color: colors.link, fontSize: 16, fontWeight: '700', letterSpacing: 2, textTransform: 'uppercase' },
  card: {
    width: '100%', maxWidth: 430, padding: 18, gap: 18, borderRadius: 22, borderWidth: 1,
    borderColor: colors.line, backgroundColor: colors.surface,
    boxShadow: '0 20px 36px rgba(41, 58, 85, 0.11)',
  },
  intro: { gap: 3 },
  title: { color: colors.navy, fontSize: 26, fontWeight: '700' },
  secondary: { color: colors.muted, fontSize: 14 },
  field: { gap: 6 },
  label: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  required: { color: colors.error },
  input: {
    minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: 14,
    backgroundColor: colors.surface, color: colors.ink, fontSize: 16, paddingHorizontal: 12,
  },
  passwordRow: {
    flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 14,
    backgroundColor: colors.surface,
  },
  passwordInput: { flex: 1, minHeight: 44, color: colors.ink, fontSize: 16, paddingLeft: 12 },
  visibility: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  disclosure: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  disclosureText: { flexShrink: 1, color: colors.muted, fontSize: 13, fontWeight: '500' },
  rememberRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rememberText: { flex: 1, color: colors.ink, fontSize: 14, fontWeight: '500' },
  restoreLink: { color: colors.link, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  error: { color: colors.error, fontSize: 14 },
  button: {
    minHeight: 46, justifyContent: 'center', alignItems: 'center',
    borderRadius: 14, backgroundColor: colors.navy, padding: 10,
  },
  disabledButton: { backgroundColor: colors.canvas },
  pressed: { opacity: 0.78 },
  buttonText: { color: colors.surface, fontSize: 15, fontWeight: '700' },
  disabledButtonText: { color: colors.muted },
});
