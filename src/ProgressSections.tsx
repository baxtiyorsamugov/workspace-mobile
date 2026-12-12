import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { closeUnsavedForm, EdgeBackModal } from './EdgeBack';
import { ApiError } from './api';
import type { Payment } from './payments';
import {
  applyTaskAction, loadTaskHistory, returnReasons, taskActionAccess,
  type ReturnReason, type Task, type TaskAction, type TaskEvent, type TaskHistoryPage, type TaskViewer,
} from './tasks';
import { colors, layout } from './theme';
import type { AuthorizedRequest, PaymentHistoryContext } from './workspace';

export const taskStatusLabels: Readonly<Record<string, string>> = {
  new: 'Новая',
  in_progress: 'В работе',
  awaiting_review: 'На проверке',
  completed: 'Завершена',
  overdue: 'Просрочена',
  cancelled: 'Отменена',
};

const taskEvents: Readonly<Record<string, string>> = {
  incoming_received: 'Письмо поступило',
  incoming_registered: 'Зарегистрировано в источнике',
  incoming_added: 'Добавлено в Workspace',
  task_created: 'Задача поставлена',
  initial_snapshot: 'Начало достоверного учёта',
  task_status_changed: 'Статус изменён',
  assignee_changed: 'Ответственный изменён',
  task_executors_changed: 'Состав исполнителей изменён',
  deadline_changed: 'Срок изменён',
  deadline_requested: 'Запрошен перенос срока',
  deadline_approved: 'Перенос срока одобрен',
  deadline_rejected: 'Перенос срока отклонён',
  deadline_superseded: 'Запрос переноса утратил актуальность',
  result_submitted_for_review: 'Результат передан на проверку',
  result_accepted: 'Результат принят',
  result_returned_for_revision: 'Возвращено на доработку',
  task_completed: 'Задача закрыта',
  task_reopened: 'Задача возвращена в работу',
  task_cancelled: 'Задача отменена',
  efficiency_excluded: 'Исключена из эффективности',
  efficiency_exclusion_changed: 'Правило учёта эффективности изменено',
};

const taskReasons: Readonly<Record<string, string>> = {
  ...Object.fromEntries(returnReasons.map(({ code, label }) => [code, label])),
  external_dependency: 'Внешняя зависимость',
  requirements_changed: 'Требования изменились',
  cancelled: 'Задача отменена',
  duplicate: 'Дубликат',
  historical_import: 'Исторический импорт',
  author_review_required: 'Отменено утверждение без постановщика',
};

const paymentEvents: Readonly<Record<string, string>> = {
  approve: 'Согласовано',
  reject: 'Отклонено',
  return: 'Возвращено на доработку',
  clarify: 'Запрошено уточнение',
  delegate: 'Передано другому сотруднику',
  resubmit: 'Повторно отправлено',
  edit: 'Заявка изменена',
  cancel: 'Отменено',
  move: 'Перемещено вручную',
};

const format = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tashkent',
});

function date(value?: string | null) {
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? format.format(timestamp) : '';
}

function Activity({ title, byline, children }: { title: string; byline: string; children?: ReactNode }) {
  return (
    <View style={styles.activity}>
      <View style={styles.dot} />
      <View style={styles.activityBody}>
        <Text style={styles.label}>{title}</Text>
        {!!byline && <Text style={styles.secondary}>{byline}</Text>}
        {children}
      </View>
    </View>
  );
}

function TaskActivity({ event }: { event: TaskEvent }) {
  const dueAt = [date(event.oldDueAt), date(event.dueAt)].filter(Boolean).join(' → ');
  const status = [event.oldStatus, event.status]
    .filter((value): value is string => Boolean(value))
    .map(value => taskStatusLabels[value] ?? value)
    .join(' → ');
  const reason = [event.reasonCode ? taskReasons[event.reasonCode] : null, event.reason].filter(Boolean);
  return (
    <Activity title={taskEvents[event.kind] ?? 'Изменение задачи'}
      byline={[date(event.occurredAt), event.actorName].filter(Boolean).join(' · ')}>
      {!!dueAt && <Text style={styles.secondary}>Срок · {dueAt}</Text>}
      {!!status && <Text style={styles.secondary}>{status}</Text>}
      {!!reason.length && <Text style={styles.description}>{reason.join('\n')}</Text>}
    </Activity>
  );
}

export function TaskProgress({ task, viewer, request, busy, onUpdate }: {
  task: Task;
  viewer: TaskViewer | null;
  request: AuthorizedRequest;
  busy: boolean;
  onUpdate: (task: Task) => void;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<TaskHistoryPage | null>(null);
  const [error, setError] = useState<{ text: string; offset: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const fetching = useRef(false);
  const saving = useRef(false);
  const [savingAction, setSavingAction] = useState<TaskAction['kind'] | null>(null);
  const [reloadHistory, setReloadHistory] = useState(false);
  const [failedTask, setFailedTask] = useState<Task | null>(null);
  const [actionError, setActionError] = useState('');
  const [resultDraft, setResultDraft] = useState('');
  const [returnOpen, setReturnOpen] = useState(false);
  const [reason, setReason] = useState<ReturnReason>('corrections_required');
  const [reasonDraft, setReasonDraft] = useState('');
  const reasonInput = useRef<ComponentRef<typeof TextInput>>(null);
  const access = taskActionAccess(task, viewer);
  const actionsDisabled = busy || savingAction !== null || failedTask === task;
  const resultText = resultDraft.trim();
  const reasonText = reasonDraft.trim();
  const visibleActionError = failedTask === null || failedTask === task ? actionError : '';
  const resultTooLong = resultText.length > 20_000 && [...resultText].length > 20_000;
  const reasonTooLong = reasonText.length > 2_000 && [...reasonText].length > 2_000;
  const total = task.checklist.length;
  const done = task.checklist.filter(item => item.isCompleted).length;

  async function load(offset: number) {
    if (fetching.current) return;
    fetching.current = true;
    setLoading(true);
    setError(null);
    try {
      const next = await request((origin, token) => loadTaskHistory(origin, token, task.id, offset));
      setPage(previous => {
        if (!offset || !previous) return next;
        return {
          ...next,
          events: [...new Map([...previous.events, ...next.events].map(event => [event.id, event])).values()],
        };
      });
    } catch (error) {
      const denied = error instanceof ApiError && [403, 404].includes(error.status);
      if (denied) setPage(null);
      setError({ offset: denied ? 0 : offset, text: denied
        ? 'История задачи недоступна.'
        : 'Не удалось загрузить историю. Попробуйте ещё раз.' });
    } finally {
      fetching.current = false;
      setLoading(false);
    }
  }

  const loadLatest = useEffectEvent(() => { void load(0); });
  useEffect(() => {
    if (!open || !reloadHistory || busy || savingAction) return;
    setReloadHistory(false);
    loadLatest();
  }, [open, reloadHistory, busy, savingAction]);

  async function save(action: TaskAction) {
    if (actionsDisabled || saving.current || !access[action.kind]) return;
    saving.current = true;
    setSavingAction(action.kind);
    setActionError('');
    try {
      const updated = await request((origin, token) => applyTaskAction(origin, token, task.id, action));
      onUpdate(updated);
      setPage(null);
      setError(null);
      setReloadHistory(open);
      if (action.kind === 'submit') setResultDraft('');
      if (action.kind === 'return') {
        setReturnOpen(false);
        setReasonDraft('');
      }
    } catch (error) {
      if (!(error instanceof ApiError) || error.status >= 500) {
        setFailedTask(task);
        setActionError('Сервер не подтвердил изменение. Обновите задачи и проверьте результат перед повтором.');
      } else if (error.status === 403 || error.status === 404) {
        setFailedTask(task);
        setActionError('Действие больше недоступно. Обновите задачи, чтобы проверить права и состояние.');
      } else if (error.status === 409) {
        setFailedTask(task);
        setActionError(error.detail.includes('blocking dependencies') ? 'Сначала завершите задачи, которые блокируют результат.'
          : error.detail.includes('subtask') ? 'Сначала завершите открытые подзадачи.'
          : 'Состояние задачи изменилось. Обновите задачи и проверьте доступные действия.');
      } else {
        setActionError('Не удалось сохранить изменение. Введённый текст сохранён.');
      }
    } finally {
      saving.current = false;
      setSavingAction(null);
    }
  }

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>Ход выполнения</Text>
      {!!visibleActionError && <Text accessibilityRole="alert" style={styles.error}>{visibleActionError}</Text>}
      {savingAction && <ActivityIndicator accessibilityLabel="Сохранение задачи" color={colors.link} />}
      {access.start && <ProgressButton primary label="Начать работу" disabled={actionsDisabled}
        onPress={() => void save({ kind: 'start' })} />}
      {total > 0 && (
        <View style={styles.group}>
          <View style={styles.titleLine}>
            <Text style={styles.label}>Чек-лист</Text>
            <Text style={styles.secondary}>Выполнено {done} из {total}</Text>
          </View>
          <View accessibilityRole="progressbar" accessibilityLabel="Чек-лист"
            accessibilityValue={{ min: 0, max: total, now: done }} style={styles.meter}>
            <View style={[styles.meterFill, { width: `${done / total * 100}%` }]} />
          </View>
          {task.checklist.map(item => (
            <Pressable key={item.id} style={styles.checkItem} accessibilityRole="checkbox"
              accessibilityLabel={item.title}
              accessibilityState={{ checked: item.isCompleted, disabled: !access.check || actionsDisabled }}
              disabled={!access.check || actionsDisabled}
              onPress={() => void save({ kind: 'check', itemId: item.id, isCompleted: !item.isCompleted })}>
              <SymbolView name={item.isCompleted ? 'checkmark.circle.fill' : 'circle'}
                tintColor={item.isCompleted ? colors.link : colors.muted} size={18} accessible={false} />
              <Text accessibilityLabel={item.title + (item.isCompleted ? ', выполнено' : ', не выполнено')}
                style={styles.checkText}>{item.title}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!!task.resultText && (
        <View style={styles.group}>
          <Text style={styles.label}>Результат</Text>
          <Text style={styles.description}>{task.resultText}</Text>
        </View>
      )}
      {task.latestReturn && (
        <View style={styles.group}>
          <Text style={styles.label}>Последний возврат на доработку</Text>
          {!!taskReasons[task.latestReturn.reasonCode] && (
            <Text style={styles.secondary}>{taskReasons[task.latestReturn.reasonCode]}</Text>
          )}
          {!!task.latestReturn.reasonText && <Text style={styles.description}>{task.latestReturn.reasonText}</Text>}
        </View>
      )}
      {access.submit && (
        <View style={styles.group}>
          <Text style={styles.label}>Результат работы</Text>
          <TextInput accessibilityLabel="Результат задачи" placeholder="Опишите выполненную работу"
            placeholderTextColor={colors.muted} multiline value={resultDraft} onChangeText={setResultDraft}
            editable={savingAction !== 'submit'} maxLength={40_000} style={styles.taskInput} />
          {resultTooLong && <Text style={styles.error}>Результат может содержать до 20 000 символов.</Text>}
          <ProgressButton primary label="Отправить на проверку"
            disabled={actionsDisabled || !resultText || resultTooLong}
            onPress={() => void save({ kind: 'submit', resultText })} />
        </View>
      )}
      {access.accept && <ProgressButton primary label="Утвердить результат" disabled={actionsDisabled}
        onPress={() => void save({ kind: 'accept' })} />}
      {access.return && <ProgressButton label="Вернуть на доработку" disabled={actionsDisabled}
        onPress={() => setReturnOpen(true)} />}
      <EdgeBackModal visible={returnOpen && access.return} animationType="slide" presentationStyle="pageSheet"
        onRequestClose={() => { if (!saving.current) setReturnOpen(false); }}
        onSwipeBack={() => { if (!saving.current) closeUnsavedForm(Boolean(reasonDraft.trim()), () => setReturnOpen(false)); }}>
        <KeyboardAvoidingView behavior="padding" style={styles.returnSheet}>
          <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets={false}
            contentContainerStyle={styles.returnContent} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={styles.title}>Вернуть на доработку</Text>
            <Text style={styles.secondary}>{task.title}</Text>
            {!!visibleActionError && <Text accessibilityRole="alert" style={styles.error}>{visibleActionError}</Text>}
            <Text style={styles.label}>Причина возврата</Text>
            {returnReasons.map(({ code, label }) => (
              <Pressable key={code} accessibilityRole="radio" accessibilityLabel={label}
                accessibilityState={{ checked: code === reason, disabled: actionsDisabled }}
                disabled={actionsDisabled} onPress={() => {
                  setReason(code);
                  if (code === 'other') reasonInput.current?.focus();
                }} style={styles.action}>
                <SymbolView name={code === reason ? 'circle.inset.filled' : 'circle'} size={16}
                  tintColor={colors.link} accessible={false} />
                <Text style={styles.actionText}>{label}</Text>
              </Pressable>
            ))}
            <TextInput ref={reasonInput} accessibilityLabel="Пояснение к возврату"
              placeholder={reason === 'other' ? 'Укажите причину' : 'Пояснение, если нужно'}
              placeholderTextColor={colors.muted} multiline value={reasonDraft} onChangeText={setReasonDraft}
              editable={savingAction !== 'return'} maxLength={4_000} style={styles.taskInput} />
            {reasonTooLong && <Text style={styles.error}>Пояснение может содержать до 2 000 символов.</Text>}
            <ProgressButton primary label="Подтвердить возврат"
              disabled={actionsDisabled || reasonTooLong || reason === 'other' && !reasonText}
              onPress={() => void save({ kind: 'return', reasonCode: reason, reasonText })} />
            <ProgressButton label="Закрыть форму возврата" disabled={savingAction === 'return'}
              onPress={() => setReturnOpen(false)} />
          </ScrollView>
        </KeyboardAvoidingView>
      </EdgeBackModal>
      <Pressable accessibilityRole="button" accessibilityLabel="Маршрут и история"
        accessibilityState={{ expanded: open, disabled: !open && busy }} disabled={!open && busy}
        onPress={() => {
          setOpen(!open);
          if (!open && !page && !loading) void load(0);
        }}
        style={styles.action}>
        <SymbolView name={open ? 'chevron.down' : 'chevron.right'} size={12} tintColor={colors.link} />
        <Text style={styles.actionText}>Маршрут и история</Text>
      </Pressable>
      {open && (
        <View style={styles.group}>
          {page && !page.historyComplete && (
            <Text style={styles.secondary}>Ранние действия могли не сохраниться. Показаны события, которые зафиксировал сервер.</Text>
          )}
          {page?.events.map(event => <TaskActivity key={event.id} event={event} />)}
          {page && !page.events.length && <Text style={styles.secondary}>Событий пока нет.</Text>}
          {loading && <ActivityIndicator accessibilityLabel="Загрузка истории" color={colors.link} />}
          {error && (
            <>
              <Text accessibilityRole="alert" style={styles.error}>{error.text}</Text>
              <ProgressButton label="Повторить" disabled={busy || loading} onPress={() => void load(error.offset)} />
            </>
          )}
          {page?.nextOffset != null && !error && (
            <ProgressButton label="Показать более ранние события" disabled={busy || loading}
              onPress={() => void load(page.nextOffset ?? 0)} />
          )}
          {page && <ProgressButton label="Обновить историю" disabled={busy || loading} onPress={() => void load(0)} />}
        </View>
      )}
    </View>
  );
}

function ProgressButton({ label, disabled, onPress, primary = false }: {
  label: string; disabled: boolean; onPress: () => void; primary?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} style={[styles.action, primary && styles.primaryAction, disabled && styles.disabled]}>
      <Text style={[styles.actionText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>
  );
}

export function PaymentProgress({ payment, context }: { payment: Payment; context?: PaymentHistoryContext }) {
  const stages = payment.activeStages;
  const labels = payment.workflowId ? context?.routeLabels.get(payment.workflowId) : undefined;
  const currentLabels = new Map(stages.map(stage => [stage.key, stage.label]));
  const [open, setOpen] = useState(false);
  const requester = payment.requesterId ? context?.people.get(payment.requesterId) : undefined;
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>Ход согласования</Text>
      {stages.length > 0 ? (
        <View style={styles.group}>
          <Text style={styles.label}>{stages.length === 1 ? 'Активный этап' : 'Параллельные этапы'}</Text>
          {stages.map(stage => (
            <View key={stage.key} style={styles.stage}>
              <View style={styles.dot} />
              <Text style={styles.stageText}>{stage.label}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.secondary}>{payment.stageLabel || payment.statusLabel}</Text>
      )}
      <Pressable accessibilityRole="button" accessibilityLabel="История согласования"
        accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.action}>
        <SymbolView name={open ? 'chevron.down' : 'chevron.right'} size={12} tintColor={colors.link} />
        <Text style={styles.actionText}>История согласования</Text>
      </Pressable>
      {open && (
        <View style={styles.group}>
          {payment.createdAt && <Activity title="Заявка создана"
            byline={[date(payment.createdAt), requester].filter(Boolean).join(' · ')} />}
          {payment.actions.map((event, index) => (
            <Activity key={event.createdAt + ':' + event.nodeKey + ':' + index}
              title={paymentEvents[event.action] ?? 'Действие по заявке'}
              byline={[date(event.createdAt), context?.people.get(event.actorUserId), labels?.get(event.nodeKey) ??
                currentLabels.get(event.nodeKey)].filter(Boolean).join(' · ')}>
              {!!event.comment && <Text style={styles.description}>{event.comment}</Text>}
            </Activity>
          ))}
          {!payment.createdAt && !payment.actions.length && <Text style={styles.secondary}>Событий пока нет.</Text>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface, borderRadius: layout.card, padding: layout.inset, gap: 12,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line,
  },
  group: { gap: 8 },
  title: { color: colors.navy, fontSize: 17, fontWeight: '700' },
  titleLine: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 },
  label: { color: colors.navy, fontSize: 14, fontWeight: '600' },
  secondary: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  description: { color: colors.ink, fontSize: 15 },
  meter: { height: 7, overflow: 'hidden', borderRadius: 4, backgroundColor: colors.selected },
  meterFill: { height: '100%', backgroundColor: colors.turquoise },
  checkItem: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 4 },
  checkText: { flex: 1, color: colors.ink, fontSize: 14 },
  activity: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5 },
  activityBody: { flex: 1, gap: 3 },
  dot: { marginTop: 5, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.turquoise },
  stage: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: layout.control,
    backgroundColor: colors.selected, paddingHorizontal: 8, paddingVertical: 6 },
  stageText: { flex: 1, fontSize: 14, color: colors.link, fontWeight: '600' },
  action: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  actionText: { color: colors.link, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  primaryAction: { borderRadius: layout.control, backgroundColor: colors.link, paddingHorizontal: 12, paddingVertical: 6 },
  primaryText: { color: colors.surface },
  returnSheet: { flex: 1, backgroundColor: colors.surface },
  returnContent: { padding: 22, gap: 8 },
  taskInput: {
    minHeight: 80, maxHeight: 160, borderWidth: 1, borderColor: colors.line, borderRadius: layout.control,
    padding: 10, backgroundColor: colors.canvas, fontSize: 16, color: colors.ink, textAlignVertical: 'top',
  },
  disabled: { opacity: 0.55 },
  error: { color: colors.error, fontSize: 14 },
});
