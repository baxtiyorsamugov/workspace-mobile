import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EdgeBackModal, WorkspaceBack } from './EdgeBack';
import WorkspaceSectionCards from './WorkspaceSectionCards';
import WorkspaceWebScreen from './WorkspaceWebScreen';
import WorkspaceSectionsPanel from './WorkspaceSectionsPanel';
import type { EmbeddedWorkspaceKey } from './workspaceSections';
import { ApiError } from './api';
import { CreationButton } from './CreationFields';
import type { Profile } from './auth';
import EmployeesScreen from './EmployeesScreen';
import type { FeedPost } from './feed';
import FullWorkspaceButton from './FullWorkspaceButton';
import { FullWorkspaceRecordContext, type FullWorkspaceRecord } from './fullWorkspaceRecord';
import FeedScreen from './FeedScreen';
import GrantsScreen from './GrantsScreen';
import type { ChatUpdate } from './messenger';
import MessengerScreen from './MessengerScreen';
import NotificationCenter, { NotificationBanner } from './NotificationCenter';
import type { usePushNotifications } from './pushNotifications';
import { needsAction, type WorkspaceNotification } from './notifications';
import { loadPaymentArchive, type Payment, type PaymentArchive, type PaymentArchivePage } from './payments';
import PaymentCreateForm from './PaymentCreateForm';
import PaymentReview from './PaymentReview';
import { PaymentProgress, TaskProgress, taskStatusLabels } from './ProgressSections';
import ProjectHubScreen from './ProjectHubScreen';
import type { Task } from './tasks';
import TeamOverviewScreen from './TeamOverviewScreen';
import { colors } from './theme';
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
  push: ReturnType<typeof usePushNotifications>;
  pushDestination?: string;
  onPushOpened: () => void;
  onRefresh: () => void;
  onSignOut: () => void;
  onChatUpdate: (id: string, patch: ChatUpdate) => void;
  onTaskUpdate: (task: Task) => void;
  onFeedUpdate: (post: FeedPost) => void;
  liveUpdate?: WorkspaceSnapshot;
  onNotificationRead: (item: WorkspaceNotification) => Promise<void>;
  onNotificationsReadAll: () => Promise<void>;
  onPaymentUpdate: (payment: Payment) => void;
};

type RecordsSection = 'tasks' | 'payments';
type Section = typeof sections[number]['key'];
type PaymentMode = 'active' | PaymentArchive;

const paymentModes: ReadonlyArray<{ key: PaymentMode; title: string }> = [
  { key: 'active', title: 'В работе' },
  { key: 'completed', title: 'Завершённые' },
  { key: 'cancelled', title: 'Отменённые' },
];
type RecordItem = Task | Payment;

const sections = [
  { key: 'teamOverview', moduleKey: 'team_overview', title: 'Обзор команды', icon: 'person.2' },
  { key: 'employees', moduleKey: 'employees', title: 'Сотрудники', icon: 'person.crop.rectangle' },
  { key: 'tasks', moduleKey: 'tasks', title: 'Задачи', icon: 'checklist' },
  { key: 'projectAccess', moduleKey: 'project_hub', title: 'Проекты', icon: 'folder' },
  { key: 'payments', moduleKey: 'payment_requests', title: 'Заявки на оплату', icon: 'creditcard' },
  { key: 'messenger', moduleKey: 'messenger', title: 'Мессенджер', icon: 'bubble.left.and.bubble.right' },
  { key: 'grants', moduleKey: 'grants', title: 'Гранты', icon: 'trophy' },
  { key: 'feed', moduleKey: 'feed', title: 'Лента', icon: 'newspaper' },
  { key: 'aiModules', title: 'ИИ-модули', icon: 'sparkles' },
  { key: 'additionalSections', title: 'Ещё разделы', icon: 'square.grid.2x2' },
] as const;

const fullNotifications = { key: 'notifications', title: 'Уведомления' } as const;
type WebDestination = { key: EmbeddedWorkspaceKey; entityId?: string };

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
  push, pushDestination, onPushOpened, onRefresh, onSignOut, onChatUpdate, onTaskUpdate, onPaymentUpdate, onFeedUpdate, liveUpdate, onNotificationRead, onNotificationsReadAll,
}: Props) {
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const inlineFullActions = fontScale < 1.5;
  const list = useRef<FlatList<RecordItem>>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [openingFullNotifications, setOpeningFullNotifications] = useState(false);
  const [returningToNotifications, setReturningToNotifications] = useState(false);
  const [webDestination, setWebDestination] = useState<WebDestination>();
  const fullRecord = useRef<FullWorkspaceRecord | null>(null);
  const [banner, setBanner] = useState<WorkspaceNotification | null>(null);
  const seenNotices = useRef<Set<string> | null>(null);
  const [chatTarget, setChatTarget] = useState<{ id: string | null }>();
  const [activeKey, setActiveKey] = useState<Section>('tasks');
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
  const available = sections.filter(({ key }) => key === 'aiModules' || key === 'additionalSections'
    ? Boolean(workspace?.[key].length) : workspace?.[key] != null);
  const active = available.find(({ key }) => key === activeKey) ?? available[0];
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
  const actionsDisabled = signingOut || loading || readingDetails;
  const initials = profile.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const notifications = workspace?.notifications;
  const activeAiModule = workspace?.aiModules.find(module => module.key === webDestination?.key);
  const additionalWebSection = workspace?.additionalSections.find(section => section.key === webDestination?.key);
  const fullSection = active && 'moduleKey' in active ? { key: active.moduleKey, title: active.title } : undefined;
  const fullWebSection = fullSection && fullSection.key === webDestination?.key ? fullSection
    : workspace && webDestination?.key === 'notifications' ? fullNotifications : undefined;
  const activeWebSection = activeAiModule ?? additionalWebSection ?? fullWebSection;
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
    if (next && !notificationsOpen && !menuOpen) setBanner(next);
    else setBanner(current => current && notifications.some(item => item.id === current.id && !item.readAt) ? current : null);
  }, [notifications, notificationsOpen, menuOpen, active?.key]);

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
  }

  async function openNotification(item: WorkspaceNotification) {
    await onNotificationRead(item);
    const target = notificationTarget(item);
    if (!target) return;
    if (target.kind === 'ai' || target.kind === 'additional') {
      changeSection(target.kind === 'ai' ? 'aiModules' : 'additionalSections');
      setWebDestination({ key: target.id });
    } else {
      changeSection(target.kind);
      if (target.kind === 'messenger') setChatTarget({ id: target.id });
      if (target.kind === 'tasks' && target.id) setSelection({ section: 'tasks', id: target.id });
      if (target.kind === 'payments') {
        setPaymentMode('active');
        if (target.id) setSelection({ section: 'payments', id: target.id });
      }
    }
    setNotificationsOpen(false);
  }

  const openPush = useEffectEvent((id: string) => {
    onPushOpened();
    const item = notifications?.find(note => note.id === id);
    if (!item || !notificationTarget(item)) {
      showNotifications();
      return;
    }
    void openNotification(item).catch(showNotifications);
  });
  useEffect(() => {
    if (pushDestination && !actionsDisabled && !activeWebSection) openPush(pushDestination);
  }, [pushDestination, actionsDisabled, activeWebSection]);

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
    else onRefresh();
  }

  function changeSection(key: Section, remember = true) {
    if (remember && active && active.key !== key) {
      previousSections.current = [...previousSections.current.slice(-19), active.key];
    }
    list.current?.scrollToOffset({ offset: 0, animated: false });
    setSelection(null);
    setOpenedFromTeam(false);
    if (active?.key !== key) setQuery('');
    setActiveKey(key);
    setMenuOpen(false);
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
    setWebDestination(undefined);
    if (fullWebSection) onRefresh();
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
      <StatusBar barStyle="dark-content" />
      <View style={[styles.toolbar, { paddingTop: insets.top + 6 }]}>
        <View style={styles.toolbarLeading}>
          <Pressable accessibilityRole="button" accessibilityLabel="Открыть меню"
            accessibilityState={{ expanded: menuOpen }} onPress={() => setMenuOpen(true)} style={styles.iconButton}>
            <SymbolView name="line.3.horizontal" size={21} tintColor={colors.navy} />
          </Pressable>
          {fullSection && inlineFullActions && <FullWorkspaceButton disabled={actionsDisabled} onPress={openFullSection} />}
        </View>
        <View style={styles.toolbarActions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Обновить"
            accessibilityState={{ disabled: actionsDisabled }} disabled={actionsDisabled} onPress={refresh}
            style={[styles.iconButton, actionsDisabled && styles.disabled]}>
            <SymbolView name="arrow.clockwise" size={20} tintColor={colors.navy} />
          </Pressable>
          <Pressable accessibilityRole="button"
            accessibilityLabel={unread ? 'Уведомления, непрочитанных: ' + unread : 'Уведомления'}
            onPress={showNotifications} style={styles.iconButton}>
            <SymbolView name={unread ? 'bell.fill' : 'bell'} size={21} tintColor={colors.navy} />
            {unread > 0 && <Text accessible={false} style={styles.notificationBadge}>{unread > 99 ? '99+' : unread}</Text>}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={profile.name + ', меню профиля'}
            onPress={() => setMenuOpen(true)} style={styles.iconButton}>
            <Text style={styles.avatar}>{initials || '•'}</Text>
          </Pressable>
        </View>
      </View>
      {fullSection && !inlineFullActions && <View style={styles.expandedActions}>
        <FullWorkspaceButton disabled={actionsDisabled} onPress={openFullSection} />
      </View>}
      {banner && !notificationsOpen && !menuOpen && (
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
      {active?.key === 'teamOverview' && workspace?.teamOverview ? (
        <TeamOverviewScreen identity={workspace.teamOverview} tasks={workspace.tasks}
          request={readDetails} disabled={actionsDisabled} workspaceError={workspaceError || signOutError}
          onOpenTask={id => {
            changeSection('tasks');
            setOpenedFromTeam(true);
            setSelection({ section: 'tasks', id });
          }} />
      ) : active?.key === 'projectAccess' && workspace?.projectAccess ? (
        <ProjectHubScreen access={workspace.projectAccess} disabled={actionsDisabled}
          request={readDetails} workspaceError={workspaceError || signOutError} />
      ) : active?.key === 'messenger' && workspace?.messenger ? (
        <MessengerScreen messenger={workspace.messenger} disabled={actionsDisabled} refreshing={loading}
          request={readDetails} refresh={onRefresh} onChatUpdate={onChatUpdate} error={workspaceError || signOutError}
          liveUpdate={liveUpdate} target={chatTarget} covered={notificationsOpen || menuOpen || Boolean(activeWebSection)} />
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
              {!selected && !!active && <View style={styles.sectionUnderline} />}
            </View>
            {selected?.id === submittedPaymentId && (
              <Text accessibilityLiveRegion="polite" style={styles.link}>Заявка отправлена на согласование.</Text>
            )}
            {!!workspaceError && <Text accessibilityRole="alert" style={styles.error}>{workspaceError}</Text>}
            {loading && !workspace && <ActivityIndicator accessibilityLabel="Загрузка рабочего пространства" color={colors.navy} />}
            {workspace && !active && <Text style={styles.secondary}>У вашей учётной записи нет доступа к этим разделам.</Text>}
            {active?.key === 'aiModules' && workspace && (
              <WorkspaceSectionCards sections={workspace.aiModules} disabled={actionsDisabled} onOpen={module => setWebDestination({ key: module.key })} />
            )}
            {active?.key === 'additionalSections' && workspace && (
              <WorkspaceSectionsPanel sections={workspace.additionalSections} disabled={actionsDisabled}
                onOpen={section => setWebDestination({ key: section.key })} />
            )}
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
      <EdgeBackModal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <View style={[styles.overlay, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <Pressable accessible={false} onPress={() => setMenuOpen(false)} style={StyleSheet.absoluteFill} />
          <LinearGradient accessibilityViewIsModal colors={['#24485E', '#214F60', '#126B72']}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.menu}>
            <View style={styles.menuHeader}>
              <Image source={require('./assets/yuksalish-logo-white.png')} accessible accessibilityLabel="Yuksalish"
                resizeMode="contain" style={styles.menuLogo} />
              <Pressable accessibilityRole="button" accessibilityLabel="Закрыть меню"
                onPress={() => setMenuOpen(false)} style={styles.menuClose}>
                <SymbolView name="xmark" size={17} tintColor="#F1F7FA" />
              </Pressable>
            </View>
            <ScrollView style={styles.menuSections}>
              {available.map(({ key, title, icon }) => (
                <Pressable key={key} accessibilityRole="button" accessibilityLabel={title}
                  accessibilityState={{ selected: active?.key === key }}
                  onPress={() => changeSection(key)} style={[styles.menuItem, active?.key === key && styles.menuSelected]}>
                  <SymbolView name={icon} size={19} tintColor={active?.key === key ? colors.link : "#C6DBE3"} />
                  <Text style={[styles.menuText, active?.key === key && styles.menuSelectedText]}>{title}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <View style={styles.profileLine}>
              <Text style={styles.avatar}>{initials || '•'}</Text>
              <View style={styles.profileIdentity}>
                <Text style={styles.menuText}>{profile.name}</Text>
                <Text style={styles.menuSecondary}>{profile.username}</Text>
              </View>
            </View>
            {!!signOutError && <Text accessibilityRole="alert" style={styles.menuError}>{signOutError}</Text>}
            <Pressable accessibilityRole="button" accessibilityLabel={signingOut ? 'Выход…' : 'Выйти'}
              accessibilityState={{ disabled: actionsDisabled, busy: signingOut }}
              disabled={actionsDisabled} onPress={onSignOut} style={[styles.menuItem, actionsDisabled && styles.disabled]}>
              <SymbolView name="rectangle.portrait.and.arrow.right" size={18} tintColor="#F1F7FA" />
              <Text style={styles.menuText}>{signingOut ? 'Выход…' : 'Выйти'}</Text>
            </Pressable>
          </LinearGradient>
        </View>
      </EdgeBackModal>
      {(notificationsOpen || openingFullNotifications || webDestination?.key === 'notifications') && (
        <NotificationCenter visible={notificationsOpen} items={notifications ?? []}
          refreshing={loading} disabled={actionsDisabled} onClose={() => setNotificationsOpen(false)}
          onDismiss={finishClosingNotifications} onOpenFull={openFullNotifications} onRefresh={onRefresh}
          actionLabel={notificationAction} onRead={onNotificationRead} onReadAll={onNotificationsReadAll}
          onOpen={openNotification} push={push} />
      )}
      {activeWebSection && <WorkspaceWebScreen key={activeWebSection.key} section={activeWebSection}
        entityId={webDestination?.entityId} visible={!returningToNotifications}
        backLabel={activeAiModule ? 'К ИИ-модулям' : additionalWebSection ? 'К разделам Workspace'
          : 'Назад к разделу «' + activeWebSection.title + '»'}
        request={readDetails} onClose={closeWebSection} onDismiss={finishClosingWebSection} onSignOut={onSignOut} />}
    </WorkspaceBack>
    </FullWorkspaceRecordContext.Provider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#E7F1F0' },
  toolbar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingHorizontal: 12, paddingBottom: 8,
  },
  toolbarLeading: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  expandedActions: { alignSelf: 'flex-start', marginHorizontal: 16 },
  toolbarActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconButton: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  notificationBadge: {
    position: 'absolute', top: 0, right: 0, minWidth: 18, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 9,
    color: colors.surface, backgroundColor: colors.link, fontSize: 11, fontWeight: '700', textAlign: 'center',
  },
  content: { flexGrow: 1, paddingHorizontal: 10, paddingTop: 4 },
  header: { gap: 8, marginBottom: 8 },
  heading: { backgroundColor: '#FCFDFD', borderRadius: 16, padding: 12, gap: 6 },
  title: { color: colors.navy, fontSize: 23, fontWeight: '700' },
  sectionHeading: { alignSelf: 'flex-start', gap: 7, paddingHorizontal: 9, paddingTop: 5, paddingBottom: 3 },
  sectionTitle: { color: colors.navy, fontSize: 19, fontWeight: '600' },
  sectionUnderline: { width: '100%', height: 3, backgroundColor: colors.turquoise, borderRadius: 2 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, minHeight: 44,
    borderWidth: 1, borderColor: '#C8DFE2', borderRadius: 24, backgroundColor: colors.surface,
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
    backgroundColor: '#DCEBEC', borderRadius: 12,
  },
  modeButton: { flex: 1, justifyContent: 'center', minHeight: 44, paddingHorizontal: 4, borderRadius: 9 },
  modeText: { color: colors.navy, fontSize: 12, textAlign: 'center', fontWeight: '600' },
  modeSelected: { backgroundColor: colors.surface },
  modeSelectedText: { color: colors.link },
  loadMore: { alignSelf: 'center', justifyContent: 'center', minHeight: 44, marginTop: 8, paddingHorizontal: 12 },
  amount: { color: '#183E59', fontSize: 19, fontWeight: '700', fontVariant: ['tabular-nums'] },
  detailAmount: { color: '#183E59', fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  detailStack: { gap: 8 },
  paymentOverview: { backgroundColor: '#E3F1F3', borderRadius: 14, padding: 14, gap: 6 },
  secondary: { color: colors.muted, fontSize: 13 },
  description: { color: colors.ink, fontSize: 15 },
  status: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%',
    gap: 6, backgroundColor: colors.selected, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.turquoise },
  statusLabel: { flexShrink: 1, color: colors.link, fontSize: 12, fontWeight: '600' },
  link: { color: colors.link, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  backAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  disabled: { opacity: 0.55 },
  error: { color: colors.error, fontSize: 15 },
  card: {
    backgroundColor: '#FCFDFD', borderRadius: 14, padding: 12, gap: 6,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  pressed: { backgroundColor: colors.selected },
  separator: { height: 8 },
  overlay: { flex: 1, paddingHorizontal: 8, backgroundColor: 'rgba(25, 44, 57, 0.32)' },
  menu: { flex: 1, width: '88%', maxWidth: 340, borderRadius: 22, padding: 12, gap: 8 },
  menuHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 8, gap: 12 },
  menuLogo: { width: 168, height: 56, flexShrink: 1 },
  menuClose: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  menuSections: { flex: 1 },
  menuItem: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 12, padding: 10, borderRadius: 12 },
  menuSelected: { backgroundColor: '#E0EEF0' },
  menuSelectedText: { color: colors.navy },
  menuError: { color: '#FFE4E8', fontSize: 13, paddingHorizontal: 10 },
  menuText: { color: '#F1F7FA', fontSize: 15, fontWeight: '600', flexShrink: 1 },
  menuSecondary: { color: '#D3E6EB', fontSize: 13 },
  profileLine: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  avatar: {
    color: colors.navy, backgroundColor: '#CDE8EB', borderRadius: 18,
    width: 36, height: 36, lineHeight: 36, textAlign: 'center', fontWeight: '700', overflow: 'hidden',
  },
  profileIdentity: { flex: 1, gap: 2 },
});
