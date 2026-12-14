import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Pressable, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WorkspaceBack } from './EdgeBack';
import WorkspaceSidebar from './WorkspaceSidebar';
import WorkspaceDock from './WorkspaceDock';
import WorkspaceHome from './WorkspaceHome';
import WorkspaceProfile from './WorkspaceProfile';
import WorkspaceSearch, { type SearchTarget } from './WorkspaceSearch';
import { WorkdayButton, WorkspaceAvatar, WorkspaceBell } from './WorkspaceToolbarActions';
import { useWorkspaceTheme } from './WorkspaceAppearance';
import WorkspaceWebScreen, { WorkspaceWebContent } from './WorkspaceWebScreen';
import {
  getDockHome, getWorkspaceNavigation, type FullWorkspaceSectionKey, type WorkspaceDestination, type WorkspaceNavigationItem,
} from './workspaceSections';
import { ApiError } from './api';
import BotAccessScreen from './BotAccessScreen';
import type { CalendarEvent } from './calendar';
import CalendarScreen from './CalendarScreen';
import { CreationButton } from './CreationFields';
import type { Profile } from './auth';
import EmployeesScreen from './EmployeesScreen';
import type { FeedPost } from './feed';
import FullWorkspaceButton from './FullWorkspaceButton';
import { FullWorkspaceRecordContext, type FullWorkspaceRecord } from './fullWorkspaceRecord';
import FeedScreen from './FeedScreen';
import GrantsScreen from './GrantsScreen';
import IncomingLettersScreen from './IncomingLettersScreen';
import MailScreen from './MailScreen';
import ZoomScreen from './ZoomScreen';
import type { ChatUpdate } from './messenger';
import MessengerScreen from './MessengerScreen';
import NotificationCenter, { NotificationBanner } from './NotificationCenter';
import { needsAction, type WorkspaceNotification } from './notifications';
import { loadPaymentArchive, type Payment, type PaymentArchive, type PaymentArchivePage } from './payments';
import PaymentCreateForm from './PaymentCreateForm';
import PaymentReview from './PaymentReview';
import { PaymentProgress, TaskProgress, taskStatusLabels } from './ProgressSections';
import ProjectHubScreen from './ProjectHubScreen';
import type { RegisterProject } from './projectRegister';
import ProjectRegisterScreen from './ProjectRegisterScreen';
import type { Task } from './tasks';
import TeamOverviewScreen from './TeamOverviewScreen';
import { colors, layout } from './theme';
import type { AuthorizedRequest, PaymentHistoryContext, Workspace } from './workspace';
import type { WorkspaceSnapshot } from './workspaceEvents';

type Props = {
  profile: Profile;
  workspace: Workspace | null;
  loading: boolean;
  signingOut: boolean;
  readingDetails: boolean;
  readDetails: AuthorizedRequest;
  workspaceError: string;
  signOutError: string;
  onRefresh: () => void;
  onSignOut: () => void;
  onAdminMode: (enabled: boolean) => Promise<void>;
  onChatUpdate: (id: string, patch: ChatUpdate) => void;
  onTaskUpdate: (task: Task) => void;
  onCalendarUpdate: (event: CalendarEvent) => void;
  onRegisterUpdate: (project: RegisterProject) => void;
  onFeedUpdate: (post: FeedPost) => void;
  liveUpdate?: WorkspaceSnapshot;
  onNotificationRead: (item: WorkspaceNotification) => Promise<void>;
  onNotificationsReadAll: () => Promise<void>;
  onPaymentUpdate: (payment: Payment) => void;
};

type RecordsSection = 'tasks' | 'payments';
type Section = WorkspaceDestination['key'];
type PaymentMode = 'active' | PaymentArchive;

const paymentModes: ReadonlyArray<{ key: PaymentMode; title: string }> = [
  { key: 'active', title: 'В работе' },
  { key: 'completed', title: 'Завершённые' },
  { key: 'cancelled', title: 'Отменённые' },
];
type RecordItem = Task | Payment;

const fullNotifications = { key: 'notifications', title: 'Уведомления' } as const;
const fullHome = { key: 'home', title: 'Подробная сводка' } as const;
type WebDestination = { key: FullWorkspaceSectionKey | 'home'; entityId?: string };

const priorityLabels: Readonly<Record<string, string>> = {
  low: 'Низкий',
  normal: 'Обычный',
  high: 'Высокий',
  urgent: 'Срочный',
};

const dueDateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const amountFormat = new Intl.NumberFormat('ru-RU');

function dueLabel(dueAt: Task['dueAt']) {
  const timestamp = dueAt ? Date.parse(dueAt) : NaN;
  return Number.isFinite(timestamp) ? dueDateFormat.format(timestamp) : 'Без срока';
}

function paymentAmount(item: Payment) {
  return amountFormat.format(item.amount) + ' ' + item.currency;
}

function TaskDetails({ task }: { task: Task }) {
  return (
    <View style={styles.card}>
      <Text style={styles.secondary}>{task.project}</Text>
      <Status label={taskStatusLabels[task.status] ?? 'Статус неизвестен'} />
      <Text style={styles.secondary}>Срок · {dueLabel(task.dueAt)}</Text>
      <Text style={styles.secondary}>Приоритет · {priorityLabels[task.priority] ?? 'Не указан'}</Text>
      <Text style={styles.description}>{task.description || 'Описание отсутствует.'}</Text>
    </View>
  );
}

function PaymentDetails({ payment, context, review }: { payment: Payment; context?: PaymentHistoryContext; review: ReactNode }) {
  return (
    <View style={styles.detailStack}>
      <View style={styles.paymentOverview}>
        <Text style={styles.secondary}>К перечислению</Text>
        <Text style={styles.detailAmount}>{paymentAmount(payment)}</Text>
        <Status label={payment.statusLabel} />
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.recordTitle}>Информация по заявке</Text>
        <Text style={styles.fieldLabel}>Назначение</Text>
        <Text style={styles.description}>{payment.purpose || 'Не указано.'}</Text>
      </View>
      {review}
      {!!payment.attachments?.length && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.recordTitle}>Прикреплённые файлы</Text>
        {payment.attachments.map(file => <View key={file.id}>
          <Text style={styles.fieldLabel}>{file.documentRole === 'additional' ? 'Дополнительный' : 'Основной'}</Text>
          <Text style={styles.description}>{file.fileName}</Text>
        </View>)}
      </View>}
      <PaymentProgress payment={payment} context={context} />
    </View>
  );
}

function Status({ label }: { label: string }) {
  return (
    <View style={styles.status}>
      <View style={styles.statusDot} />
      <Text style={styles.statusLabel}>{label}</Text>
    </View>
  );
}

export default function WorkspaceScreen({
  profile, workspace, loading, signingOut, readingDetails, readDetails, workspaceError, signOutError,
  onRefresh, onSignOut, onAdminMode, onChatUpdate, onTaskUpdate, onPaymentUpdate, onFeedUpdate, onCalendarUpdate, onRegisterUpdate,
  liveUpdate, onNotificationRead, onNotificationsReadAll,
}: Props) {
  const insets = useSafeAreaInsets();
  const { fontScale, width } = useWindowDimensions();
  const { scheme } = useWorkspaceTheme();
  const inlineTitle = fontScale < 1.3 && width >= 375;
  const list = useRef<FlatList<RecordItem>>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchTarget = useRef<SearchTarget | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [openingMenuNotifications, setOpeningMenuNotifications] = useState(false);
  const [openingFullNotifications, setOpeningFullNotifications] = useState(false);
  const [returningToNotifications, setReturningToNotifications] = useState(false);
  const [webDestination, setWebDestination] = useState<WebDestination>();
  const [mailRevision, setMailRevision] = useState(0);
  const [zoomRevision, setZoomRevision] = useState(0);
  const fullRecord = useRef<FullWorkspaceRecord | null>(null);
  const [banner, setBanner] = useState<WorkspaceNotification | null>(null);
  const seenNotices = useRef<Set<string> | null>(null);
  const [chatTarget, setChatTarget] = useState<{ id: string | null }>();
  const [calendarEventId, setCalendarEventId] = useState<string | null>(null);
  const [registerProjectId, setRegisterProjectId] = useState<string | null>(null);
  const [zoomMeetingId, setZoomMeetingId] = useState<string | null>(null);
  const [activeKey, setActiveKey] = useState<Section>();
  const [embeddedRevision, setEmbeddedRevision] = useState(0);
  const previousSections = useRef<Section[]>([]);
  const [openedFromTeam, setOpenedFromTeam] = useState(false);
  const [query, setQuery] = useState('');
  const [creatingPayment, setCreatingPayment] = useState(false);
  const [submittedPaymentId, setSubmittedPaymentId] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('active');
  const [archive, setArchive] = useState<PaymentArchivePage | null>(null);
  const [archiveError, setArchiveError] = useState<{ offset: number; message: string } | null>(null);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const archivePending = useRef(false);
  const [selection, setSelection] = useState<
    { section: 'tasks'; id: string } | { section: 'payments'; id: string; summary?: Payment } | null
  >(null);
  const navigation = getWorkspaceNavigation(workspace);
  const available = navigation.flatMap(group => group.items).filter(item => item.kind !== 'notifications');
  const home = getDockHome(workspace);
  const active = available.find(({ key }) => key === (activeKey ?? home)) ?? available[0];
  const embeddedSection = active?.kind === 'ai' || (active?.kind === 'web' && active.key !== 'home')
    ? active : undefined;
  const recordsSection = active?.key === 'tasks' || active?.key === 'payments' ? active.key : undefined;
  const archiveMode = recordsSection === 'payments' && paymentMode !== 'active' ? paymentMode : null;
  const records: readonly RecordItem[] = archiveMode ? archive?.items ?? [] : recordsSection ? workspace?.[recordsSection] ?? [] : [];
  const selected = selection && selection.section === recordsSection
    ? records.find(({ id }) => id === selection.id) ?? (selection.section === 'payments' ? selection.summary : undefined)
    : undefined;
  const search = query.trim().toLocaleLowerCase();
  const visibleRecords = search ? records.filter(item => {
    const fields = 'amount' in item ? [item.number, item.title, item.purpose] : [item.title, item.project];
    return fields.some(field => field.toLocaleLowerCase().includes(search));
  }) : records;
  const registerProject = workspace?.projects?.items?.find(project => project.id === registerProjectId);
  const actionsDisabled = signingOut || loading || readingDetails;
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const notifications = workspace?.notifications;
  const fullSection = active?.kind === 'native' ? { key: active.moduleKey, title: active.title } : undefined;
  const fullWebSection = fullSection && fullSection.key === webDestination?.key ? fullSection
    : workspace && webDestination?.key === 'notifications' ? fullNotifications
    : active?.key === 'home' && webDestination?.key === 'home' ? fullHome : undefined;
  const unread = notifications?.filter(item => !item.readAt).length ?? 0;

  useEffect(() => {
    if (!notifications) return;
    if (!seenNotices.current) {
      seenNotices.current = new Set(notifications.map(item => item.id));
      return;
    }
    const seen = seenNotices.current;
    const next = notifications.find(item => !seen.has(item.id) && !item.readAt &&
      (needsAction(item) || item.priority === 'urgent' || item.priority === 'attention') &&
      !(item.section === 'messenger' && active?.key === 'messenger'));
    for (const item of notifications) seen.add(item.id);
    if (next && !notificationsOpen && !menuOpen && !profileOpen && !searchOpen) setBanner(next);
    else setBanner(current => current && notifications.some(item => item.id === current.id && !item.readAt) ? current : null);
  }, [notifications, notificationsOpen, menuOpen, profileOpen, searchOpen, active?.key]);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 8000);
    return () => clearTimeout(timer);
  }, [banner]);

  function showNotifications() {
    setBanner(null);
    setNotificationsOpen(true);
  }

  function notificationTarget(item: WorkspaceNotification) {
    const id = item.entityId;
    if (item.section === 'tasks' && workspace?.tasks) {
      return { kind: 'tasks', id: id && workspace.tasks.some(task => task.id === id) ? id : null } as const;
    }
    if (item.section === 'payment_requests' && workspace?.payments) {
      return { kind: 'payments', id: id && workspace.payments.some(payment => payment.id === id) ? id : null } as const;
    }
    if (item.section === 'messenger' && workspace?.messenger) {
      return { kind: 'messenger', id: id && workspace.messenger.chats.some(chat => chat.id === id) ? id : null } as const;
    }
    if (item.section === 'calendar' && workspace?.calendar) {
      return { kind: 'calendar', id: id && workspace.calendar.events?.some(event => event.id === id) ? id : null } as const;
    }
    if (item.section === 'projects' && workspace?.projects) {
      return { kind: 'projects', id: id && workspace.projects.items?.some(project => project.id === id) ? id : null } as const;
    }
    if (item.section === 'incoming_letters' && workspace?.incoming_letters) {
      return { kind: 'incoming_letters' } as const;
    }
    if (item.section === 'mail' && workspace?.mail) return { kind: 'mail' } as const;
    if (item.section === 'zoom_meetings' && workspace?.zoom_meetings) return { kind: 'zoom_meetings', id } as const;
    const ai = workspace?.aiModules.find(module => module.key === item.section);
    if (ai) return { kind: 'ai', id: ai.key } as const;
    const other = workspace?.additionalSections.find(section => section.key === item.section);
    if (other) return { kind: 'additional', id: other.key } as const;
  }

  function notificationAction(item: WorkspaceNotification) {
    const target = notificationTarget(item);
    if (target?.kind === 'ai') return 'Открыть модуль';
    if (target?.kind === 'additional') return 'Открыть раздел';
    if (target?.kind === 'tasks') return target.id ? 'Открыть задачу' : 'К задачам';
    if (target?.kind === 'payments') return target.id ? 'Открыть заявку' : 'К заявкам';
    if (target?.kind === 'messenger') return target.id ? 'Открыть чат' : 'К чатам';
    if (target?.kind === 'calendar') return target.id ? 'Открыть событие' : 'К календарю';
    if (target?.kind === 'projects') return target.id ? 'Открыть проект' : 'К списку проектов';
    if (target?.kind === 'incoming_letters') return 'К письмам';
    if (target?.kind === 'mail') return 'К почте';
    if (target?.kind === 'zoom_meetings') return target.id ? 'Открыть конференцию' : 'К конференциям';
  }

  async function openNotification(item: WorkspaceNotification) {
    await onNotificationRead(item);
    const target = notificationTarget(item);
    if (!target) return;
    if (target.kind === 'ai' || target.kind === 'additional') changeSection(target.id);
    else {
      changeSection(target.kind);
      if (target.kind === 'messenger') setChatTarget({ id: target.id });
      if (target.kind === 'tasks' && target.id) setSelection({ section: 'tasks', id: target.id });
      if (target.kind === 'calendar') setCalendarEventId(target.id);
      if (target.kind === 'projects') setRegisterProjectId(target.id);
      if (target.kind === 'zoom_meetings') setZoomMeetingId(target.id);
      if (target.kind === 'payments') {
        setPaymentMode('active');
        if (target.id) setSelection({ section: 'payments', id: target.id });
      }
    }
    setNotificationsOpen(false);
  }

  async function readArchive(mode: PaymentArchive, offset: number) {
    if (archivePending.current) return;
    archivePending.current = true;
    setArchiveError(null);
    setArchiveLoading(true);
    try {
      const page = await readDetails((origin, token) => loadPaymentArchive(origin, token, mode, offset));
      setArchive(previous => {
        if (!offset || !previous) return page;
        return {
          ...page,
          items: [...new Map([...previous.items, ...page.items].map(item => [item.id, item])).values()],
        };
      });
    } catch (error) {
      const denied = error instanceof ApiError && [403, 404].includes(error.status);
      if (denied) setArchive(null);
      setArchiveError({ offset: denied ? 0 : offset, message: denied
        ? 'Архив заявок недоступен.'
        : 'Не удалось загрузить архив. Попробуйте ещё раз.' });
    } finally {
      archivePending.current = false;
      setArchiveLoading(false);
    }
  }

  function changePaymentMode(mode: PaymentMode) {
    if (mode === paymentMode || actionsDisabled || archivePending.current) return;
    setPaymentMode(mode);
    setArchive(null);
    setArchiveError(null);
    setQuery('');
    setSelection(null);
    if (mode !== 'active') void readArchive(mode, 0);
  }

  function refresh() {
    if (archiveMode) void readArchive(archiveMode, 0);
    else if (embeddedSection) setEmbeddedRevision(value => value + 1);
    else onRefresh();
  }

  function changeSection(key: Section, remember = true) {
    if (remember && active && active.key !== key) {
      previousSections.current = [...previousSections.current.slice(-19), active.key];
    }
    list.current?.scrollToOffset({ offset: 0, animated: false });
    setSelection(null);
    setCalendarEventId(null);
    setZoomMeetingId(null);
    setRegisterProjectId(null);
    setOpenedFromTeam(false);
    if (active?.key !== key) setQuery('');
    setActiveKey(key);
    setMenuOpen(false);
  }

  function openSidebarItem(item: WorkspaceNavigationItem) {
    if (item.kind === 'notifications') {
      setOpeningMenuNotifications(true);
      setMenuOpen(false);
      return;
    }
    changeSection(item.key);
    if (item.key === 'messenger') setChatTarget({ id: null });
  }

  function openMessenger() {
    changeSection('messenger');
    setChatTarget({ id: null });
  }

  function finishClosingMenu() {
    if (!openingMenuNotifications) return;
    setOpeningMenuNotifications(false);
    showNotifications();
  }

  function finishClosingSearch() {
    const target = searchTarget.current;
    searchTarget.current = null;
    if (!target) return;
    if (target.kind === 'section') {
      if (target.item.kind === 'notifications') showNotifications();
      else openSidebarItem(target.item);
      return;
    }
    if (target.kind === 'task') {
      if (!workspace?.tasks?.some(item => item.id === target.id)) return;
      changeSection('tasks');
      setSelection({ section: 'tasks', id: target.id });
    } else if (workspace?.messenger?.chats.some(item => item.id === target.id)) {
      changeSection('messenger');
      setChatTarget({ id: target.id });
    }
  }

  function openProfileSection(key: 'assistant' | 'settings' | 'support') {
    setProfileOpen(false);
    if (available.some(section => section.key === key)) changeSection(key);
  }

  function openFullSection() {
    if (!fullSection) return;
    const record = fullRecord.current;
    const entityId = selected?.id ?? (record?.section === fullSection.key ? record.id : undefined);
    setWebDestination({ key: fullSection.key, entityId });
  }

  function closeWebSection() {
    if (fullWebSection?.key === 'notifications') {
      setReturningToNotifications(true);
      return;
    }
    if (fullWebSection?.key === 'mail') setMailRevision(value => value + 1);
    if (fullWebSection?.key === 'zoom_meetings') setZoomRevision(value => value + 1);
    setWebDestination(undefined);
    onRefresh();
  }

  function finishClosingWebSection() {
    if (!returningToNotifications) return;
    setReturningToNotifications(false);
    setWebDestination(undefined);
    setNotificationsOpen(true);
    onRefresh();
  }

  function openFullNotifications() {
    setOpeningFullNotifications(true);
    setNotificationsOpen(false);
  }

  function finishClosingNotifications() {
    if (!openingFullNotifications) return;
    setOpeningFullNotifications(false);
    setWebDestination({ key: fullNotifications.key });
  }

  function closeRecord() {
    if (openedFromTeam && available.some(section => section.key === 'teamOverview')) {
      if (previousSections.current.at(-1) === 'teamOverview') previousSections.current.pop();
      changeSection('teamOverview', false);
    } else {
      setSelection(null);
    }
  }

  function goBack() {
    if (actionsDisabled) return;
    if (selected) {
      closeRecord();
      return;
    }
    if (archiveMode) {
      changePaymentMode('active');
      return;
    }
    while (previousSections.current.length) {
      const previous = previousSections.current.pop();
      if (previous && previous !== active?.key && available.some(section => section.key === previous)) {
        changeSection(previous, false);
        return;
      }
    }
  }

  return (
    <FullWorkspaceRecordContext.Provider value={fullRecord}>
    <WorkspaceBack style={styles.screen} onBack={goBack}>
      <StatusBar barStyle={menuOpen || scheme === 'dark' ? 'light-content' : 'dark-content'} animated />
      <View style={[styles.toolbar, { paddingTop: insets.top + 6 }]}>
        <View style={styles.toolbarLeading}>
          <Pressable accessibilityRole="button" accessibilityLabel="Открыть меню"
            accessibilityState={{ expanded: menuOpen }} onPress={() => setMenuOpen(true)} style={styles.iconButton}>
            <SymbolView name="line.3.horizontal" size={21} tintColor={colors.navy} />
          </Pressable>
          {embeddedSection && inlineTitle && <Text accessibilityRole="header" numberOfLines={2}
            style={styles.toolbarTitle}>{embeddedSection.title}</Text>}
        </View>
        <View style={styles.toolbarActions}>
          <WorkspaceBell unread={unread} latestUnread={notifications?.find(item => !item.readAt)?.id} onOpen={showNotifications} />
          <WorkdayButton ready={Boolean(workspace)} disabled={actionsDisabled} request={readDetails} onChange={onRefresh} />
          <Pressable accessibilityRole="button" accessibilityLabel={profile.name + ', меню профиля'}
            accessibilityState={{ expanded: profileOpen }} onPress={() => setProfileOpen(true)} style={styles.iconButton}>
            <WorkspaceAvatar initials={initials} />
          </Pressable>
        </View>
      </View>
      {embeddedSection && !inlineTitle && <Text accessibilityRole="header" style={styles.separateTitle}>{embeddedSection.title}</Text>}
      {fullSection && !['calendar', 'incoming_letters', 'mail', 'zoom_meetings', 'telegram_access', 'projects'].includes(fullSection.key) && <View style={styles.expandedActions}>
        <FullWorkspaceButton disabled={actionsDisabled} onPress={openFullSection} />
      </View>}
      {banner && !notificationsOpen && !menuOpen && !profileOpen && !searchOpen && (
        <NotificationBanner item={banner} onOpen={showNotifications} onDismiss={() => setBanner(null)} />
      )}
      {creatingPayment && workspace?.paymentCreator && <PaymentCreateForm
        creator={workspace.paymentCreator} request={readDetails} disabled={actionsDisabled}
        onClose={() => setCreatingPayment(false)} onSubmitted={payment => {
          setCreatingPayment(false);
          setSubmittedPaymentId(payment.id);
          setPaymentMode('active');
          setQuery('');
          onPaymentUpdate(payment);
          list.current?.scrollToOffset({ offset: 0, animated: false });
          setSelection({ section: 'payments', id: payment.id, summary: payment });
        }} />}
      <View style={styles.stage}>
      {active?.key === 'home' && workspace ? (
        <WorkspaceHome workspace={workspace} error={workspaceError || signOutError} refreshing={loading}
          busy={actionsDisabled} onRefresh={onRefresh}
          onOpenTask={id => {
            changeSection('tasks');
            setSelection({ section: 'tasks', id });
          }}
          onTasks={() => changeSection('tasks')} onMessenger={openMessenger} onNotifications={showNotifications}
          onNotification={item => {
            if (notificationTarget(item)) void openNotification(item).catch(showNotifications);
            else showNotifications();
          }}
          onFullOverview={() => setWebDestination({ key: 'home' })} />
      ) : active?.key === 'calendar' && workspace?.calendar ? (
        <CalendarScreen calendar={workspace.calendar} activeEvent={workspace.calendar.events?.find(event => event.id === calendarEventId)}
          disabled={actionsDisabled} refreshing={loading} error={workspaceError || signOutError}
          request={readDetails} onRefresh={onRefresh} onOpen={setCalendarEventId} onClose={() => setCalendarEventId(null)}
          onFull={() => setWebDestination({ key: 'calendar' })} onUpdate={onCalendarUpdate} />
      ) : active?.key === 'incoming_letters' && workspace?.incoming_letters ? (
        <IncomingLettersScreen access={workspace.incoming_letters} disabled={actionsDisabled} request={readDetails}
          onFull={() => setWebDestination({ key: 'incoming_letters' })} onUpdate={onRefresh}
          onOpenTask={id => {
            if (!workspace.tasks?.some(task => task.id === id)) {
              onRefresh();
              return false;
            }
            changeSection('tasks');
            setSelection({ section: 'tasks', id });
            return true;
          }} />
      ) : active?.key === 'mail' && workspace?.mail ? (
        <MailScreen key={mailRevision} canEdit={workspace.mail.canEdit} disabled={actionsDisabled} request={readDetails}
          onFull={() => setWebDestination({ key: 'mail' })} />
      ) : active?.key === 'zoom_meetings' && workspace?.zoom_meetings ? (
        <ZoomScreen key={zoomRevision} access={workspace.zoom_meetings} disabled={actionsDisabled} request={readDetails}
          selectedId={zoomMeetingId} onOpen={setZoomMeetingId}
          onFull={() => setWebDestination({ key: 'zoom_meetings' })} onUpdate={onRefresh} />
      ) : active?.key === 'telegram_access' && workspace?.telegram_access ? (
        <BotAccessScreen departments={workspace.telegram_access} disabled={actionsDisabled} request={readDetails} />
      ) : embeddedSection ? (
        <View style={styles.embedded}>
          {!fullWebSection && (
            <WorkspaceWebContent key={embeddedSection.key + ':' + embeddedRevision} section={embeddedSection}
              prepareDisabled={actionsDisabled} request={readDetails} onSignOut={onSignOut} />
          )}
        </View>
      ) : active?.key === 'teamOverview' && workspace?.teamOverview ? (
        <TeamOverviewScreen identity={workspace.teamOverview} tasks={workspace.tasks}
          request={readDetails} disabled={actionsDisabled} workspaceError={workspaceError || signOutError}
          onOpenTask={id => {
            changeSection('tasks');
            setOpenedFromTeam(true);
            setSelection({ section: 'tasks', id });
          }} />
      ) : active?.key === 'projects' && workspace?.projects ? (
        <ProjectRegisterScreen access={workspace.projects}
          activeProject={registerProject}
          disabled={actionsDisabled} refreshing={loading} error={workspaceError || signOutError}
          request={readDetails} onRefresh={onRefresh}
          onOpen={setRegisterProjectId} onClose={() => setRegisterProjectId(null)}
          onFull={() => setWebDestination({ key: 'projects' })} onUpdate={onRegisterUpdate}
          canOpenChat={Boolean(registerProject?.chatId && workspace.messenger?.chats.some(chat => chat.id === registerProject.chatId))}
          onChat={id => {
            if (!workspace.messenger?.chats.some(chat => chat.id === id)) return;
            changeSection('messenger');
            setChatTarget({ id });
          }} />
      ) : active?.key === 'projectAccess' && workspace?.projectAccess ? (
        <ProjectHubScreen access={workspace.projectAccess} disabled={actionsDisabled}
          request={readDetails} workspaceError={workspaceError || signOutError} />
      ) : active?.key === 'messenger' && workspace?.messenger ? (
        <MessengerScreen messenger={workspace.messenger} disabled={actionsDisabled} refreshing={loading}
          request={readDetails} refresh={onRefresh} onChatUpdate={onChatUpdate} error={workspaceError || signOutError}
          liveUpdate={liveUpdate} target={chatTarget} covered={notificationsOpen || menuOpen || profileOpen || searchOpen || Boolean(fullWebSection)} />
      ) : active?.key === 'grants' && workspace?.grants ? (
        <GrantsScreen people={workspace.grants.people} creators={workspace.grants.creators} disabled={actionsDisabled}
          request={readDetails} workspaceError={workspaceError || signOutError} />
      ) : active?.key === 'feed' && workspace?.feed ? (
        <FeedScreen feed={workspace.feed} disabled={actionsDisabled} refreshing={loading}
          request={readDetails} refresh={onRefresh} onUpdate={onFeedUpdate} error={workspaceError || signOutError} />
      ) : active?.key === 'employees' && workspace?.employees ? (
        <EmployeesScreen request={readDetails} disabled={actionsDisabled} />
      ) : <FlatList<RecordItem>
        ref={list}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
        data={selected ? [] : visibleRecords}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets={Boolean(selected && !('amount' in selected))}
        keyExtractor={(item) => ('amount' in item ? 'payment:' : 'task:') + item.id}
        onRefresh={selected || actionsDisabled ? undefined : refresh}
        refreshing={loading || archiveLoading}
        ListHeaderComponent={
          <View style={styles.header}>
            {!menuOpen && !!signOutError && <Text accessibilityRole="alert" style={styles.error}>{signOutError}</Text>}
            <View style={selected ? styles.heading : styles.sectionHeading}>
              {selected && (
                <Pressable accessibilityRole="button" accessibilityLabel={openedFromTeam ? 'К обзору команды' : 'amount' in selected ? 'К заявкам' : 'К задачам'}
                  onPress={closeRecord} style={styles.backAction}>
                  <SymbolView name="chevron.left" size={14} tintColor={colors.link} />
                  <Text style={styles.link}>{openedFromTeam ? 'К обзору команды' : 'amount' in selected ? 'К заявкам' : 'К задачам'}</Text>
                </Pressable>
              )}
              {selected && 'amount' in selected && <Text style={styles.secondary}>{selected.number}</Text>}
              <Text accessibilityRole="header" style={selected ? styles.title : styles.sectionTitle}>
                {selected?.title ?? active?.title ?? 'Рабочее пространство'}
              </Text>
            </View>
            {selected?.id === submittedPaymentId && (
              <Text accessibilityLiveRegion="polite" style={styles.link}>Заявка отправлена на согласование.</Text>
            )}
            {!!workspaceError && <Text accessibilityRole="alert" style={styles.error}>{workspaceError}</Text>}
            {loading && !workspace && <ActivityIndicator accessibilityLabel="Загрузка рабочего пространства" color={colors.navy} />}
            {workspace && !active && <Text style={styles.secondary}>У вашей учётной записи нет доступа к этим разделам.</Text>}
            {!selected && recordsSection && (
              <>
                {recordsSection === 'payments' && !archiveMode && workspace?.paymentCreator && (
                  <CreationButton title="Новая заявка" primary disabled={actionsDisabled} onPress={() => setCreatingPayment(true)} />
                )}
                {recordsSection === 'payments' && (
                  <View style={styles.modeControl}>
                    {paymentModes.map(({ key, title }) => (
                      <Pressable key={key} accessibilityRole="button"
                        accessibilityState={{ selected: paymentMode === key, disabled: actionsDisabled }}
                        disabled={actionsDisabled} onPress={() => changePaymentMode(key)}
                        style={[styles.modeButton, paymentMode === key && styles.modeSelected]}>
                        <Text style={[styles.modeText, paymentMode === key && styles.modeSelectedText]}>{title}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
                {archiveMode && archiveError && (
                  <View style={styles.card}>
                    <Text accessibilityRole="alert" style={styles.error}>{archiveError.message}</Text>
                    <Pressable accessibilityRole="button" disabled={actionsDisabled}
                      onPress={() => void readArchive(archiveMode, archiveError.offset)} style={styles.backAction}>
                      <Text style={styles.link}>Повторить</Text>
                    </Pressable>
                  </View>
                )}
                {archiveMode && archiveLoading && !archive && (
                  <ActivityIndicator color={colors.link} accessibilityLabel="Загрузка архива" />
                )}
                {!archiveMode && !!records.length && (
                  <View style={styles.search}>
                    <SymbolView name="magnifyingglass" size={18} tintColor={colors.muted} accessible={false} />
                    <TextInput accessibilityLabel={recordsSection === 'payments' ? 'Поиск заявок' : 'Поиск задач'}
                      placeholder={recordsSection === 'payments' ? 'Название или номер заявки' : 'Название или проект'}
                      placeholderTextColor={colors.muted}
                      style={styles.searchInput} value={query} onChangeText={setQuery} clearButtonMode="while-editing"
                      returnKeyType="search" />
                  </View>
                )}
                {!archiveMode && !!records.length && !visibleRecords.length && (
                  <Text style={styles.secondary}>По этому запросу ничего не найдено.</Text>
                )}
              </>
            )}
            {!selected && recordsSection && records.length === 0 && (!archiveMode || (archive && !archiveError)) && (
              <Text style={styles.secondary}>
                {recordsSection === 'tasks' ? 'У вас пока нет доступных задач.'
                  : archiveMode ? 'В этом разделе архива пока нет заявок.' : 'Нет доступных активных заявок.'}
              </Text>
            )}
            {selected && ('amount' in selected ? (
              <PaymentReview key={selected.id} summary={selected} canApprove={workspace?.canApprovePayments === true}
                busy={actionsDisabled} request={readDetails} onUpdate={onPaymentUpdate}>
                {(payment, review) => <PaymentDetails payment={payment} context={workspace?.paymentHistory} review={review} />}
              </PaymentReview>
            ) : (
              <>
                <TaskDetails task={selected} />
                <TaskProgress key={selected.id} task={selected} viewer={workspace?.taskViewer ?? null}
                  request={readDetails} busy={actionsDisabled} onUpdate={onTaskUpdate} />
              </>
            ))}
          </View>
        }
        renderItem={({ item }) => {
          if (!recordsSection) return null;
          return (
            <Pressable accessibilityRole="button" onPress={() => {
              list.current?.scrollToOffset({ offset: 0, animated: false });
              setSelection('amount' in item
                ? { section: 'payments', id: item.id, summary: item }
                : { section: 'tasks', id: item.id });
            }} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
              {'amount' in item ? (
                <>
                  <Text style={styles.recordTitle}>{item.title}</Text>
                  <Text style={styles.amount}>{paymentAmount(item)}</Text>
                  <Status label={item.statusLabel} />
                  <Text style={styles.recordNumber}>{item.number}</Text>
                </>
              ) : (
                <>
                  <Text style={styles.taskTitle}>{item.title}</Text>
                  {!!item.project && <Text style={styles.secondary}>{item.project}</Text>}
                  <View style={styles.taskBadgeRow}>
                    <Status label={taskStatusLabels[item.status] ?? 'Статус неизвестен'} />
                    <Text style={styles.secondary}>{priorityLabels[item.priority] ?? 'Приоритет не указан'}</Text>
                  </View>
                  <Text style={styles.taskDate}>{dueLabel(item.dueAt)}</Text>
                </>
              )}
            </Pressable>
          );
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListFooterComponent={!selected && archiveMode && archive?.nextOffset != null && !archiveError ? (
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: actionsDisabled, busy: archiveLoading }}
            disabled={actionsDisabled} onPress={() => void readArchive(archiveMode, archive.nextOffset ?? 0)}
            style={styles.loadMore}>
            <Text style={styles.link}>{archiveLoading ? 'Загрузка…' : 'Загрузить ещё'}</Text>
          </Pressable>
        ) : undefined}
      />}
      </View>
      <WorkspaceDock home={home} homeSelected={Boolean(home && active?.key === home)} messengerSelected={active?.key === 'messenger'}
        messengerEnabled={Boolean(workspace?.messenger)} onHome={() => { if (home) changeSection(home); }}
        onSearch={() => setSearchOpen(true)} onMessenger={openMessenger}
        onProfile={() => setProfileOpen(true)} />
      <WorkspaceSidebar visible={menuOpen} groups={navigation} activeKey={active?.key}
        profile={profile} initials={initials || '•'} unread={unread}
        signingOut={signingOut} signOutDisabled={actionsDisabled} signOutError={signOutError}
        onRefresh={refresh} refreshDisabled={actionsDisabled}
        onOpen={openSidebarItem} onClose={() => setMenuOpen(false)} onDismiss={finishClosingMenu} onSignOut={onSignOut} />
      <WorkspaceProfile visible={profileOpen} profile={profile} initials={initials}
        jobTitle={workspace?.account?.jobTitle} adminMode={workspace?.account?.adminMode}
        canAssist={available.some(item => item.key === 'assistant')} canSettings={available.some(item => item.key === 'settings')}
        canSupport={available.some(item => item.key === 'support')} request={readDetails} disabled={actionsDisabled}
        signingOut={signingOut} signOutError={signOutError} onClose={() => setProfileOpen(false)}
        onSignOut={onSignOut} onAdminMode={onAdminMode} onOpen={openProfileSection} />
      <WorkspaceSearch visible={searchOpen} workspace={workspace} groups={navigation} onClose={() => setSearchOpen(false)}
        onDismiss={finishClosingSearch} onSelect={target => { searchTarget.current = target; setSearchOpen(false); }} />
      {(notificationsOpen || openingFullNotifications || webDestination?.key === 'notifications') && (
        <NotificationCenter visible={notificationsOpen} items={notifications ?? []}
          refreshing={loading} disabled={actionsDisabled} onClose={() => setNotificationsOpen(false)}
          onDismiss={finishClosingNotifications} onOpenFull={openFullNotifications} onRefresh={onRefresh}
          actionLabel={notificationAction} onRead={onNotificationRead} onReadAll={onNotificationsReadAll}
          onOpen={openNotification} />
      )}
      {fullWebSection && <WorkspaceWebScreen key={fullWebSection.key} section={fullWebSection}
        entityId={webDestination?.entityId} visible={!returningToNotifications}
        backLabel={fullWebSection.key === 'home' ? 'На главную' : 'Назад к разделу «' + fullWebSection.title + '»'}
        request={readDetails} onClose={closeWebSection} onDismiss={finishClosingWebSection} onSignOut={onSignOut} />}
    </WorkspaceBack>
    </FullWorkspaceRecordContext.Provider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  toolbar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 3,
    paddingHorizontal: 9, paddingBottom: 5,
  },
  toolbarLeading: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  toolbarTitle: { flex: 1, color: colors.navy, fontSize: 18, fontWeight: '700' },
  separateTitle: { color: colors.navy, fontSize: 18, fontWeight: '700', paddingHorizontal: 17, paddingBottom: 6 },
  expandedActions: { alignSelf: 'flex-start', marginHorizontal: 16 },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  iconButton: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stage: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: layout.inset, paddingTop: 12 },
  embedded: { flex: 1, backgroundColor: colors.canvas },
  header: { gap: layout.rowGap, marginBottom: layout.rowGap },
  heading: { backgroundColor: colors.surface, borderRadius: layout.card, padding: layout.inset, gap: 4 },
  title: { color: colors.ink, fontSize: 24, fontWeight: '600' },
  sectionHeading: { paddingBottom: 8 },
  sectionTitle: { color: colors.ink, fontSize: 28, fontWeight: '600' },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, borderRadius: layout.control, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minHeight: 44, color: colors.navy, fontSize: 16 },
  taskTitle: { color: colors.link, fontSize: 16, fontWeight: '700' },
  taskBadgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  taskDate: { color: colors.navy, fontSize: 14, marginTop: 5 },
  recordTitle: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  recordNumber: { color: colors.muted, fontSize: 12 },
  fieldLabel: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  modeControl: {
    flexDirection: 'row', alignItems: 'stretch', gap: 3, padding: 3,
    backgroundColor: colors.selected, borderRadius: layout.control,
  },
  modeButton: { flex: 1, justifyContent: 'center', minHeight: layout.target, paddingHorizontal: 4, borderRadius: layout.control - 3 },
  modeText: { color: colors.navy, fontSize: 12, textAlign: 'center', fontWeight: '600' },
  modeSelected: { backgroundColor: colors.surface },
  modeSelectedText: { color: colors.link },
  loadMore: { alignSelf: 'center', justifyContent: 'center', minHeight: 44, marginTop: 8, paddingHorizontal: 12 },
  amount: { color: colors.navy, fontSize: 19, fontWeight: '700', fontVariant: ['tabular-nums'] },
  detailAmount: { color: colors.navy, fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  detailStack: { gap: layout.rowGap },
  paymentOverview: { backgroundColor: colors.selected, borderRadius: layout.card, padding: layout.inset, gap: 8 },
  secondary: { color: colors.muted, fontSize: 13 },
  description: { color: colors.ink, fontSize: 15 },
  status: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%',
    gap: 6, backgroundColor: colors.selected, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.turquoise },
  statusLabel: { flexShrink: 1, color: colors.link, fontSize: 12, fontWeight: '600' },
  link: { color: colors.link, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  backAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  disabled: { opacity: 0.55 },
  error: { color: colors.error, fontSize: 15 },
  card: {
    backgroundColor: colors.surface, borderRadius: layout.card, padding: layout.inset, gap: 8,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  pressed: { backgroundColor: colors.selected },
  separator: { height: layout.rowGap },
});
