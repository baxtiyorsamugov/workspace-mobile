import { randomUUID } from 'expo-crypto';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { closeUnsavedForm, EdgeBackModal } from './EdgeBack';
import { ApiError } from './api';
import { CreationButton, creationStyles as styles, Field, FileChoices, PersonChoices, useDraftFiles,
  type CreationPerson } from './CreationFields';
import { createGrant, loadGrant, loadGrantRoute, parseGrantDate, type GrantCreation, type GrantDetail,
  type GrantRoute } from './grants';
import type { AuthorizedRequest } from './workspace';

type Props = {
  people: readonly CreationPerson[]; request: AuthorizedRequest; disabled: boolean;
  onCreated: (grant: GrantDetail) => void; onClose: () => void;
};

export default function GrantCreateForm({ people, request, disabled, onCreated, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const pending = useRef(false);
  const id = useRef<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState('');
  const [assignee, setAssignee] = useState('');
  const [coAssignees, setCoAssignees] = useState<string[]>([]);
  const [checklist, setChecklist] = useState('');
  const [route, setRoute] = useState<GrantRoute | null>(null);
  const [routeError, setRouteError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'route' | 'send' | 'check' | null>(null);
  const [retry, setRetry] = useState<GrantCreation | null>(null);
  const selection = useDraftFiles(20, 100, name => name.length <= 500);
  const dueAt = parseGrantDate(deadline);
  const validDate = Boolean(dueAt && dueAt.getTime() > Date.now());
  const items = checklist.split('\n').map(item => item.trim()).filter(Boolean);
  const validChecklist = items.length <= 100 && new Set(items).size === items.length && items.every(item => [...item].length <= 500);
  const validPeople = people.some(person => person.id === assignee)
    && coAssignees.every(value => people.some(person => person.id === value));
  const stop = disabled || busy !== null || selection.choosing;
  const frozen = stop || retry !== null;
  const ready = Boolean(route?.leaderUserId && route.chairUserId && route.leaderUserId !== route.chairUserId);
  const valid = [...title.trim()].length >= 3 && validDate && validChecklist && validPeople && ready;

  async function loadRoute() {
    if (pending.current) return;
    pending.current = true;
    setBusy('route');
    setRouteError('');
    try {
      setRoute(await request(loadGrantRoute));
    } catch {
      setRoute(null);
      setRouteError('Не удалось загрузить маршрут согласования.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  const loadOnOpen = useEffectEvent(() => { void loadRoute(); });
  useEffect(() => { loadOnOpen(); }, []);

  function close() {
    if (pending.current || selection.choosing) return;
    if (retry) {
      Alert.alert('Закрыть форму?', 'Workspace мог получить заявку. Проверьте список грантов перед новой отправкой.', [
        { text: 'Остаться', style: 'cancel' }, { text: 'Закрыть форму', onPress: onClose },
      ]);
    } else onClose();
  }

  async function send() {
    if (stop || pending.current || (!retry && (!valid || !dueAt))) return;
    id.current ??= randomUUID();
    const payload: GrantCreation = retry ?? {
      requestId: id.current, title: title.trim(), description: description.trim(), assigneeId: assignee,
      coAssigneeIds: coAssignees, dueAt: dueAt!.toISOString(), checklist: items,
    };
    pending.current = true;
    setBusy('send');
    setError('');
    try {
      onCreated(await request((origin, token) => createGrant(origin, token, payload, selection.files)));
    } catch (failure) {
      const response = failure instanceof ApiError ? failure : null;
      const unknown = !response || response.status >= 500 || response.status === 401;
      setRetry(previous => unknown ? payload : previous);
      setError(unknown ? 'Ответ не получен. Можно проверить заявку или повторить ту же отправку.'
        : response.status === 413 ? 'Файлы превышают лимит сервера.'
        : response.status === 411 ? 'Workspace не принял размер загрузки.'
        : response.detail || 'Workspace не создал заявку. Проверьте поля и права.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  async function check() {
    if (!retry || stop || pending.current) return;
    pending.current = true;
    setBusy('check');
    setError('');
    try {
      onCreated(await request((origin, token) => loadGrant(origin, token, retry.requestId)));
    } catch (failure) {
      setError(failure instanceof ApiError && failure.status === 404 ?
        'Заявка ещё не видна. Можно повторить ту же отправку.' : 'Не удалось проверить заявку. Попробуйте ещё раз.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  const name = (value: string | null | undefined) => people.find(person => person.id === value)?.name ?? 'Сотрудник';
  function swipeBack() {
    if (pending.current || selection.choosing) return;
    if (retry) close();
    else closeUnsavedForm(Boolean(title || description || deadline || assignee || coAssignees.length ||
      checklist || selection.files.length), onClose);
  }

  return <EdgeBackModal animationType="slide" presentationStyle="pageSheet" onRequestClose={close} onSwipeBack={swipeBack}>
    <ScrollView style={styles.surface} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
      <Text accessibilityRole="header" style={styles.title}>Новый грант</Text>
      <View style={styles.card}>
        <Field label="Название гранта" value={title} onChangeText={setTitle} maxLength={240} editable={!frozen} />
        <Field label="Описание" value={description} onChangeText={setDescription} maxLength={12000} multiline editable={!frozen} />
        <Field label="Срок" value={deadline} onChangeText={setDeadline} maxLength={16} editable={!frozen}
          placeholder="ДД.ММ.ГГГГ ЧЧ:ММ" autoCorrect={false} />
        <Text style={styles.meta}>Местное время устройства</Text>
        {!!deadline && !validDate && <Text style={styles.error}>Укажите будущую дату и время.</Text>}
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.subtitle}>Исполнители</Text>
        <PersonChoices label="Ответственный" people={people} selected={assignee ? [assignee] : []}
          disabled={frozen} onToggle={value => { setAssignee(value); setCoAssignees(rows => rows.filter(item => item !== value)); }} />
        <PersonChoices label="Соисполнители" people={people.filter(person => person.id !== assignee)}
          selected={coAssignees} disabled={frozen} multiple onToggle={value => setCoAssignees(rows =>
            rows.includes(value) ? rows.filter(item => item !== value) : rows.length < 100 ? [...rows, value] : rows)} />
      </View>
      <View style={styles.card}>
        <Field label="Чек-лист" value={checklist} onChangeText={setChecklist} multiline editable={!frozen}
          placeholder="Один пункт на строку" maxLength={50100} />
        {!validChecklist && <Text style={styles.error}>До 100 разных пунктов по 500 символов.</Text>}
      </View>
      <FileChoices selection={selection} disabled={frozen} hint="До 20 файлов, до 25 МБ каждый и до 100 МБ всего." />
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.subtitle}>Согласование</Text>
        {ready ? <>
          <Text style={styles.meta}>Запуск рассмотрит {name(route?.chairUserId)}.</Text>
          <Text style={styles.meta}>Результат проверят {name(route?.leaderUserId)} и председатель.</Text>
        </> : <Text style={routeError ? styles.error : styles.meta}>
          {routeError || (busy === 'route' ? 'Загружаю маршрут…' : 'Администратор должен назначить согласующих.')}
        </Text>}
        {!ready && <CreationButton title="Обновить маршрут" disabled={stop} onPress={() => void loadRoute()} />}
      </View>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <CreationButton primary title={busy === 'send' ? 'Отправляю…' : retry ? 'Повторить отправку' : 'Отправить на запуск'}
        disabled={stop || (!retry && !valid)} busy={busy === 'send'} onPress={() => void send()} />
      {retry && <CreationButton title="Проверить, создана ли заявка" disabled={stop}
        busy={busy === 'check'} onPress={() => void check()} />}
      <CreationButton title="Закрыть" disabled={busy !== null || selection.choosing} onPress={close} />
    </ScrollView>
  </EdgeBackModal>;
}
