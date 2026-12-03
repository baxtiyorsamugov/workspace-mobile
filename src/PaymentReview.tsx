import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { closeUnsavedForm, EdgeBackModal } from './EdgeBack';
import { ApiError } from './api';
import { loadPaymentDetail, paymentDecisions, submitPaymentDecision, type Payment, type PaymentDecision } from './payments';
import { colors } from './theme';
import type { AuthorizedRequest } from './workspace';

type Props = {
  summary: Payment;
  canApprove: boolean;
  busy: boolean;
  request: AuthorizedRequest;
  onUpdate: (payment: Payment) => void;
  children: (payment: Payment, review: ReactNode) => ReactNode;
};
type Decision = { nodeKey: string; label: string; action: PaymentDecision; comment: string };
const actions = Object.keys(paymentDecisions) as PaymentDecision[];

export default function PaymentReview({ summary, canApprove, busy, request, onUpdate, children }: Props) {
  const [detail, setDetail] = useState<Payment | null>(null);
  const [denied, setDenied] = useState(false);
  const [approvalDenied, setApprovalDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [decision, setDecision] = useState<Decision | null>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  const started = useRef(false);

  async function load() {
    if (pending.current) return;
    pending.current = true;
    setLoading(true);
    try {
      const updated = await request((origin, token) => loadPaymentDetail(origin, token, summary.id));
      if (!mounted.current) return;
      setDetail(updated);
      setDenied(false);
      setError('');
      if (!updated.activeStages.some(stage => stage.canAct && stage.key === decision?.nodeKey) || updated.status !== 'running') {
        setDecision(null);
      }
    } catch (failure) {
      if (!mounted.current) return;
      setDetail(null);
      const inaccessible = failure instanceof ApiError && [403, 404].includes(failure.status);
      setDenied(inaccessible);
      setError(inaccessible ? 'Эта заявка больше недоступна.' : 'Не удалось загрузить актуальное состояние заявки.');
    } finally {
      pending.current = false;
      if (mounted.current) setLoading(false);
    }
  }

  const initialLoad = useEffectEvent(() => { void load(); });
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (busy || started.current) return;
    started.current = true;
    initialLoad();
  }, [busy]);

  const payment = detail ?? summary;
  const stages = canApprove && !approvalDenied && detail?.status === 'running'
    ? detail.activeStages.filter(stage => stage.canAct) : [];
  const comment = decision?.comment.trim() ?? '';
  const config = decision && paymentDecisions[decision.action];
  const tooLong = comment.length > 4000 && [...comment].length > 4000;

  async function save() {
    if (!decision || !config || busy || pending.current || tooLong || config.reasonRequired && !comment ||
      !stages.some(stage => stage.key === decision.nodeKey)) return;
    pending.current = true;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const saved = await request((origin, token) => submitPaymentDecision(
        origin, token, summary.id, decision.action, decision.nodeKey, comment,
      ));
      const updated = { ...saved, attachments: detail?.attachments ?? summary.attachments };
      onUpdate(updated);
      if (mounted.current) {
        setDetail(updated);
        setDecision(null);
        setMessage('Решение сохранено.');
      }
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof ApiError && failure.status === 422) {
        setError('Проверьте комментарий и повторите попытку.');
      } else {
        setDetail(null);
        const lost = failure instanceof ApiError && failure.status === 404;
        const forbidden = failure instanceof ApiError && failure.status === 403;
        if (forbidden) setApprovalDenied(true);
        setDenied(lost);
        setError(lost ? 'Эта заявка больше недоступна.'
          : forbidden ? 'Сервер отклонил решение из-за прав доступа. Обновите заявку.'
          : 'Решение не подтверждено. Обновите заявку и проверьте этап перед повтором.');
      }
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  const disabled = busy || loading || saving;
  const review = (
    <View style={styles.card}>
      <View style={styles.stack}>
        <Text accessibilityRole="header" style={styles.heading}>Решения по заявке</Text>
        {!!message && <Text accessibilityLiveRegion="polite" style={styles.link}>{message}</Text>}
        {loading && <ActivityIndicator accessibilityLabel="Загрузка актуальных этапов" color={colors.link} />}
        {!decision && !!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        {detail && !stages.length && <Text style={styles.secondary}>Для вас нет этапов, ожидающих решения.</Text>}
      </View>
      {stages.map(stage => (
        <View key={stage.key} style={styles.stage}>
          <Text style={styles.heading}>{stage.label}</Text>
          <View style={styles.buttons}>
            {actions.map(action => (
              <Action key={action} title={paymentDecisions[action].label} primary={action === 'approve'}
                label={stage.label + ' · ' + paymentDecisions[action].label} disabled={disabled}
                onPress={() => {
                  setError('');
                  setDecision({ nodeKey: stage.key, label: stage.label, action, comment: '' });
                }} />
            ))}
          </View>
        </View>
      ))}
      <Action title="Обновить этапы" disabled={disabled} onPress={() => void load()} />
    </View>
  );
  return (
    <View style={styles.stack}>
      {!denied && children(payment, review)}
      {denied && !decision && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {decision && config && (
        <EdgeBackModal visible presentationStyle="pageSheet" animationType="slide"
          onRequestClose={() => { if (!saving) setDecision(null); }}
          onSwipeBack={() => { if (!pending.current && !saving) closeUnsavedForm(Boolean(comment), () => setDecision(null)); }}>
          <KeyboardAvoidingView behavior="padding" style={styles.sheet}>
            <ScrollView accessibilityViewIsModal keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
              <Text accessibilityRole="header" style={styles.title}>{config.label}</Text>
              <Text style={styles.heading}>Заявка № {payment.number}</Text>
              <Text style={styles.secondary}>{payment.title}</Text>
              <Text style={styles.secondary}>Этап · {decision.label}</Text>
              <Text style={styles.secondary}>{payment.amount.toLocaleString('ru-RU')} {payment.currency}</Text>
              <Text style={styles.heading}>{config.reasonRequired ? 'Причина' : 'Комментарий (необязательно)'}</Text>
              <TextInput accessibilityLabel="Комментарий к решению" autoFocus={config.reasonRequired} multiline maxLength={8000}
                editable={!saving && !denied} value={decision.comment}
                onChangeText={value => setDecision(current => current && { ...current, comment: value })}
                style={styles.input} />
              {tooLong && <Text style={styles.error}>Максимум 4 000 символов.</Text>}
              {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
              {!detail && !denied && <Action title="Обновить заявку" disabled={disabled} onPress={() => void load()} />}
              <Action title={saving ? 'Сохранение…' : config.confirm} primary
                disabled={disabled || tooLong || config.reasonRequired && !comment || !stages.some(stage => stage.key === decision.nodeKey)}
                onPress={() => void save()} />
              <Action title="Закрыть форму" disabled={saving} onPress={() => setDecision(null)} />
            </ScrollView>
          </KeyboardAvoidingView>
        </EdgeBackModal>
      )}
    </View>
  );
}

function Action({ title, label, disabled, primary, onPress }: {
  title: string; label?: string; disabled: boolean; primary?: boolean; onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? title}
      accessibilityState={{ disabled }} disabled={disabled}
      onPress={onPress} style={[styles.button, primary && styles.primary, disabled && styles.disabled]}>
      <Text style={[styles.link, primary && styles.primaryText]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 8 },
  card: { gap: 8, backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 12 },
  heading: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  title: { color: colors.navy, fontSize: 23, fontWeight: '700' },
  secondary: { color: colors.muted, fontSize: 14 },
  stage: { backgroundColor: colors.canvas, padding: 10, borderRadius: 10, gap: 6 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  button: { minHeight: 44, maxWidth: '100%', paddingHorizontal: 9, paddingVertical: 5, alignSelf: 'flex-start',
    justifyContent: 'center', borderRadius: 9 },
  link: { color: colors.link, fontSize: 14, fontWeight: '600' },
  primary: { backgroundColor: colors.link },
  primaryText: { color: colors.surface },
  disabled: { opacity: 0.5 },
  sheet: { flex: 1, backgroundColor: colors.surface },
  form: { padding: 20, gap: 10 },
  input: { minHeight: 86, borderColor: colors.line, borderWidth: 1, borderRadius: 10,
    padding: 10, fontSize: 16, color: colors.ink, textAlignVertical: 'top', backgroundColor: colors.canvas },
  error: { color: colors.error, fontSize: 14 },
});
