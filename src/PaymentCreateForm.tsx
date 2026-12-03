import { randomUUID } from 'expo-crypto';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { closeUnsavedForm, EdgeBackModal } from './EdgeBack';
import { ApiError } from './api';
import { CreationButton, creationStyles as styles, Field, FileChoices, PersonChoices, useDraftFiles } from './CreationFields';
import { loadPaymentTargets, parsePaymentDeadline, paymentCategories, paymentCurrencies, submitNewPayment,
  type Choice, type NewPayment, type PaymentCreator, type PaymentTargets } from './paymentCreation';
import type { PaymentDraftFile } from './paymentUpload';
import { loadPaymentDetail, type Payment } from './payments';
import type { AuthorizedRequest } from './workspace';

const amountFormat = new Intl.NumberFormat('ru-RU');
const dateFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const bytesPerMiB = 1024 * 1024;
const maxFiles = 20;
const maxTotalMiB = 80;
const validFileName = (name: string) => name.length <= 255 && name.trim().length > 0;
const none: PaymentTargets = { projects: [], workstreams: [], items: [], budgetArticles: [] };

type Props = {
  creator: PaymentCreator; request: AuthorizedRequest; disabled: boolean;
  onSubmitted: (payment: Payment) => void; onClose: () => void;
};

function SelectField({ label, choices, value, onChange, unset, disabled }: {
  label: string; choices: readonly Choice[]; value: string; onChange: (id: string) => void;
  unset?: string; disabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const title = choices.find(row => row.id === value)?.title ?? unset ?? 'Выбрать';
  const matching = choices.filter(row => row.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const pick = (id: string) => { onChange(id); setExpanded(false); setQuery(''); };
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={label + '. ' + title}
      accessibilityState={{ expanded, disabled }} disabled={disabled}
      onPress={() => setExpanded(open => !open)} style={styles.input}>
      <Text style={styles.meta}>{title}</Text>
    </Pressable>
    {expanded && !disabled && <>
      {choices.length > 12 && <Field label={'Поиск · ' + label} value={query} onChangeText={setQuery} />}
      {!!unset && <CreationButton title={unset} onPress={() => pick('')} />}
      {matching.slice(0, 12).map(choice => <Pressable key={choice.id} accessibilityRole="button"
        accessibilityState={{ selected: value === choice.id }} onPress={() => pick(choice.id)}
        style={[styles.option, value === choice.id && styles.selected]}>
        <Text style={styles.label}>{choice.title}</Text>
      </Pressable>)}
      {!matching.length && <Text style={styles.meta}>Доступных вариантов нет.</Text>}
      {matching.length > 12 && <Text style={styles.meta}>Уточните поиск.</Text>}
    </>}
  </View>;
}

export default function PaymentCreateForm({ creator, request, disabled, onSubmitted, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const pending = useRef(false);
  const [title, setTitle] = useState('');
  const [amountText, setAmountText] = useState('');
  const [currency, setCurrency] = useState<NewPayment['currency']>('UZS');
  const [purpose, setPurpose] = useState('');
  const [category, setCategory] = useState<NewPayment['paymentPurpose']>(null);
  const [responsible, setResponsible] = useState(creator.viewerId);
  const [priority, setPriority] = useState<NewPayment['requestPriority']>('normal');
  const [deadlineText, setDeadline] = useState('');
  const [comment, setComment] = useState('');
  const [sourceAccount, setSource] = useState('');
  const [destinationAccount, setDestination] = useState('');
  const [project, setProject] = useState('');
  const [stream, setStream] = useState('');
  const [item, setItem] = useState('');
  const [budgetArticle, setArticle] = useState('');
  const [eventId, setEvent] = useState('');
  const [targets, setTargets] = useState<PaymentTargets>(none);
  const [targetError, setTargetError] = useState('');
  const [busy, setBusy] = useState<'targets' | 'send' | 'check' | null>(null);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<NewPayment | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const primary = useDraftFiles(maxFiles, maxTotalMiB, validFileName);
  const additional = useDraftFiles(maxFiles, maxTotalMiB, validFileName);
  const files: PaymentDraftFile[] = [
    ...primary.files.map(file => ({ ...file, role: 'primary' as const })),
    ...additional.files.map(file => ({ ...file, role: 'additional' as const })),
  ];
  const totalValid = files.length <= maxFiles
    && files.reduce((size, file) => size + file.size, 0) <= maxTotalMiB * bytesPerMiB;
  const digits = amountText.replace(/\s/g, '');
  const amount = /^\d+$/.test(digits) ? Number(digits) : NaN;
  const deadline = parsePaymentDeadline(deadlineText);
  const events = creator.events.filter(row => Date.parse(row.endsAt) > Date.now());
  const event = events.find(row => row.id === eventId);
  const lockedProject = category === 'Мероприятия' && Boolean(event?.projectId);
  const workstreams = targets.workstreams.filter(row => row.projectId === project);
  const works = targets.items.filter(row => row.projectId === project && row.workstreamId === stream);
  const articles = targets.budgetArticles.filter(row => row.projectId === project);
  const validProject = !project || (targets.projects.some(row => row.id === project)
    && workstreams.some(row => row.id === stream) && (!item || works.some(row => row.id === item))
    && (!budgetArticle || articles.some(row => row.id === budgetArticle)));
  const valid = Boolean(title.trim() && Number.isSafeInteger(amount) && amount > 0 && totalValid
    && (!deadlineText.trim() || deadline) && validProject && (category !== 'Мероприятия' || event));
  const stop = disabled || busy !== null || primary.choosing || additional.choosing;

  async function refreshTargets() {
    if (pending.current) return;
    pending.current = true;
    setBusy('targets');
    setTargetError('');
    try {
      setTargets(await request(loadPaymentTargets));
    } catch {
      setTargetError('Не удалось загрузить список проектов.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  const loadOnOpen = useEffectEvent(() => { void refreshTargets(); });
  useEffect(() => { loadOnOpen(); }, []);

  function selectProject(id: string, nextStream = '', nextItem = '') {
    setProject(id);
    setStream(nextStream);
    setItem(nextItem);
    setArticle('');
  }

  function selectEvent(id: string) {
    setEvent(id);
    const selected = events.find(row => row.id === id);
    if (selected?.projectId) selectProject(selected.projectId, selected.workstreamId ?? '', selected.projectItemId ?? '');
  }

  function close() {
    if (pending.current || primary.choosing || additional.choosing) return;
    if (!uncertain) {
      onClose();
      return;
    }
    Alert.alert('Закрыть форму?', 'Workspace мог получить заявку. Проверьте очередь перед новой отправкой.', [
      { text: 'Остаться', style: 'cancel' }, { text: 'Закрыть форму', onPress: onClose },
    ]);
  }

  function review() {
    if (!valid || stop || pending.current) return;
    setError('');
    setConfirmation({
      requestId: randomUUID(), title: title.trim(), amount, currency, purpose: purpose.trim(), paymentPurpose: category,
      responsibleUserId: responsible === creator.viewerId ? null : responsible,
      requestPriority: priority, deadline: deadline?.toISOString() ?? null, comment: comment.trim(),
      projectId: project || null, workstreamId: stream || null, projectItemId: item || null,
      budgetArticleId: budgetArticle || null, calendarEventId: category === 'Мероприятия' ? eventId : null,
      sourceAccount: sourceAccount.trim(), destinationAccount: destinationAccount.trim(),
    });
  }

  async function submit() {
    if (!confirmation || stop || pending.current) return;
    if (!uncertain && !valid) return;
    pending.current = true;
    setBusy('send');
    setError('');
    try {
      onSubmitted(await request((origin, token) => submitNewPayment(origin, token, confirmation, files)));
    } catch (failure) {
      const response = failure instanceof ApiError ? failure : null;
      const ambiguous = !response || response.status >= 500 || response.status === 401;
      if (ambiguous) setUncertain(true);
      setError(ambiguous ? 'Сервер не подтвердил отправку. Проверьте заявку или повторите ту же отправку.'
        : response.status === 413 ? 'Файлы превышают допустимый размер на сервере.'
        : response.status === 404 || response.status === 405 ? 'Для отправки требуется обновлённый сервер Workspace.'
        : response.status === 403 ? 'У вашей роли нет права отправить эту заявку.'
        : response.detail || 'Workspace отклонил данные. Проверьте заявку.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  async function check() {
    if (!confirmation || stop || pending.current) return;
    pending.current = true;
    setBusy('check');
    setError('');
    try {
      onSubmitted(await request((origin, token) => loadPaymentDetail(origin, token, confirmation.requestId)));
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 404
        ? 'Заявка ещё не видна в Workspace. Можно повторить ту же отправку.'
        : 'Не удалось проверить заявку. Попробуйте ещё раз.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  function edit() {
    setConfirmation(null);
    setError('');
  }

  function swipeBack() {
    if (pending.current || primary.choosing || additional.choosing) return;
    if (uncertain) close();
    else if (confirmation) edit();
    else closeUnsavedForm(Boolean(title || amountText || purpose || category || comment || deadlineText ||
      sourceAccount || destinationAccount || project || eventId || files.length ||
      currency !== 'UZS' || priority !== 'normal' || responsible !== creator.viewerId), onClose);
  }

  return <EdgeBackModal animationType="slide" presentationStyle="pageSheet" onRequestClose={close} onSwipeBack={swipeBack}>
    <ScrollView key={confirmation ? 'confirm' : 'form'} style={styles.surface}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
      {confirmation ? <>
        <Text accessibilityRole="header" style={styles.title}>Отправка на согласование</Text>
        <View style={styles.card}>
          <Text style={styles.subtitle}>{confirmation.title}</Text>
          <Text style={styles.label}>{amountFormat.format(confirmation.amount)} {confirmation.currency}</Text>
          {!!confirmation.purpose && <Text style={styles.meta}>{confirmation.purpose}</Text>}
          {!!confirmation.paymentPurpose && <Text style={styles.meta}>{confirmation.paymentPurpose}</Text>}
          {!!project && <Text style={styles.meta}>{targets.projects.find(row => row.id === project)?.title}</Text>}
          {!!confirmation.deadline && <Text style={styles.meta}>Срок · {dateFormat.format(Date.parse(confirmation.deadline))}</Text>}
        </View>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.subtitle}>Приложенные файлы · {files.length}</Text>
          {files.map(file => <Text key={file.role + ':' + file.uri} style={styles.meta}>
            {file.role === 'primary' ? 'Основной' : 'Дополнительный'} · {file.name}
          </Text>)}
          {!files.length && <Text style={styles.meta}>Без вложений</Text>}
        </View>
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <CreationButton primary title={busy === 'send' ? 'Отправляю…' : uncertain ? 'Повторить отправку' : 'Отправить на согласование'}
          disabled={stop || (!uncertain && !valid)} busy={busy === 'send'} onPress={() => void submit()} />
        {uncertain && <CreationButton title="Проверить, создана ли заявка" disabled={stop} busy={busy === 'check'} onPress={() => void check()} />}
        {uncertain ? <CreationButton title="Закрыть форму" disabled={stop} onPress={close} />
          : <CreationButton title="Вернуться к форме" disabled={stop} onPress={edit} />}
      </> : <>
        <Text accessibilityRole="header" style={styles.title}>Новая заявка на оплату</Text>
        <View style={styles.card}>
          <Field label="Название заявки" value={title} onChangeText={setTitle} maxLength={240} editable={!stop} />
          <Field label="Сумма" value={amountText} onChangeText={setAmountText} maxLength={24} keyboardType="number-pad" editable={!stop} />
          {!!digits && !(Number.isSafeInteger(amount) && amount > 0) &&
            <Text style={styles.error}>Введите положительную целую сумму.</Text>}
          <View style={local.options}>
            {paymentCurrencies.map(value => <Pressable key={value} accessibilityRole="button"
              accessibilityState={{ selected: currency === value, disabled: stop }} disabled={stop}
              onPress={() => setCurrency(value)} style={[styles.option, currency === value && styles.selected]}>
              <Text style={styles.label}>{value}</Text>
            </Pressable>)}
          </View>
          <Field label="Назначение платежа" value={purpose} onChangeText={setPurpose} maxLength={20000} multiline editable={!stop} />
          <SelectField label="Категория" choices={paymentCategories.map(title => ({ id: title, title }))}
            value={category ?? ''} unset="Без категории" disabled={stop}
            onChange={value => { setCategory(paymentCategories.find(choice => choice === value) ?? null); setEvent(''); }} />
          {category === 'Мероприятия' && <SelectField label="Событие календаря" choices={events}
            value={eventId} disabled={stop} onChange={selectEvent} />}
          {category === 'Мероприятия' && !events.length &&
            <Text style={styles.error}>Для этой категории требуется доступное мероприятие из календаря.</Text>}
        </View>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.subtitle}>Проект и бюджет</Text>
          <SelectField label="Проект" value={project} unset="Без проекта" disabled={stop || lockedProject}
            choices={targets.projects.map(row => ({ ...row, title: row.code + ' · ' + row.title }))} onChange={selectProject} />
          {!!targetError && <>
            <Text accessibilityRole="alert" style={styles.error}>{targetError}</Text>
            <CreationButton title="Обновить проекты" disabled={stop} onPress={() => void refreshTargets()} />
          </>}
          {!!project && <>
            <SelectField label="Направление" value={stream} choices={workstreams} disabled={stop || lockedProject}
              onChange={value => { setStream(value); setItem(''); }} />
            <SelectField label="Работа" value={item} choices={works} unset="Без привязки к работе" disabled={stop || Boolean(lockedProject && event?.projectItemId)} onChange={setItem} />
            <SelectField label="Статья бюджета" value={budgetArticle} choices={articles} unset="Без статьи" disabled={stop} onChange={setArticle} />
          </>}
          {!validProject && <Text style={styles.error}>Укажите доступные проект и направление.</Text>}
        </View>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.subtitle}>Реквизиты и срок</Text>
          <PersonChoices label="Ответственный" people={creator.people} selected={[responsible]} disabled={stop} onToggle={setResponsible} />
          <Field label="Со счёта" value={sourceAccount} onChangeText={setSource} maxLength={500} editable={!stop} />
          <Field label="На счёт" value={destinationAccount} onChangeText={setDestination} maxLength={500} editable={!stop} />
          <Field label="Срок оплаты" value={deadlineText} onChangeText={setDeadline}
            placeholder="ДД.ММ.ГГГГ ЧЧ:ММ" maxLength={16} editable={!stop} />
          {!!deadlineText && !deadline && <Text style={styles.error}>Укажите дату и время устройства в указанном формате.</Text>}
          <View style={local.options}>
            {(['normal', 'urgent'] as const).map(value => <Pressable key={value} accessibilityRole="button"
              accessibilityState={{ selected: priority === value, disabled: stop }} disabled={stop}
              onPress={() => setPriority(value)} style={[styles.option, priority === value && styles.selected]}>
              <Text style={styles.label}>{value === 'urgent' ? 'Срочная' : 'Обычная'}</Text>
            </Pressable>)}
          </View>
          <Field label="Комментарий" value={comment} onChangeText={setComment} maxLength={20000} multiline editable={!stop} />
        </View>
        <FileChoices heading="Основные документы" hint="Например, счёт или договор. До 25 МБ на файл." selection={primary} disabled={stop} />
        <FileChoices heading="Дополнительные файлы" hint={`До ${maxFiles} файлов общим размером до ${maxTotalMiB} МиБ.`} selection={additional} disabled={stop} />
        {!totalValid && <Text accessibilityRole="alert" style={styles.error}>
          {`Уберите лишние файлы. Лимит заявки — ${maxFiles} файлов и ${maxTotalMiB} МиБ.`}
        </Text>}
        <CreationButton primary title="Проверить заявку" disabled={stop || !valid} onPress={review} />
        <CreationButton title="Закрыть форму" disabled={stop} onPress={close} />
      </>}
    </ScrollView>
  </EdgeBackModal>;
}

const local = StyleSheet.create({ options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } });
