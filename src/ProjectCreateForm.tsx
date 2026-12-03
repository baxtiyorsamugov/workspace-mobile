import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { closeUnsavedForm, EdgeBackModal } from './EdgeBack';
import { ApiError } from './api';
import { CreationButton, creationStyles as styles, Field, FileChoices, PersonChoices, useDraftFiles } from './CreationFields';
import { loadProjectDraft, loadProjectDrafts, publishProjectDraft, startProjectDraft, uploadProjectDocument,
  type ProjectCreation, type ProjectDraft, type ProjectFields } from './projectDocuments';
import { createProject, loadProjectHub, type Project, type ProjectAccess } from './projects';
import type { AuthorizedRequest } from './workspace';

type Props = {
  access: ProjectAccess; request: AuthorizedRequest; disabled: boolean;
  onCreated: (id: string, row?: Project) => void; onClose: () => void;
};

const currencies = ['UZS', 'USD', 'EUR'] as const;
const documentName = (name: string) => name.length <= 240 && /\.(pdf|docx|xlsx|txt)$/i.test(name);

function asIsoDate(value: string) {
  if (!value.trim()) return null;
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match || Number(match[3]) < 1000) return undefined;
  const iso = match[3] + '-' + match[2] + '-' + match[1];
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : undefined;
}

function messageForFailure(failure: unknown) {
  if (!(failure instanceof ApiError)) return 'Ответ не получен. Черновик можно открыть и проверить перед повторной отправкой.';
  if (failure.status === 403) return 'Недостаточно прав для создания проекта.';
  if (failure.status === 413) return 'Файлы превышают лимит Workspace.';
  if (failure.status === 404) return 'Форму с документами можно отправить после обновления сервера Workspace.';
  if (failure.status === 409 && failure.detail.includes('code')) return 'Этот код уже используется. Укажите другой код проекта.';
  if (failure.status === 409) return 'Черновик изменился или достигнут лимит черновиков. Проверьте сохранённые документы.';
  if (failure.status === 422) return 'Workspace отклонил данные. Проверьте поля и формат документов.';
  return 'Workspace не подтвердил создание. Проверьте черновик и повторите попытку.';
}

export default function ProjectCreateForm({ access, request, disabled, onClose, onCreated }: Props) {
  const insets = useSafeAreaInsets();
  const pending = useRef(false);
  const currentDraft = useRef<ProjectDraft | null>(null);
  const uploaded = useRef(new Set<string>());
  const sent = useRef(new Set<string>());
  const [draft, setDraft] = useState<ProjectDraft | null>(null);
  const [drafts, setDrafts] = useState<ProjectDraft[] | null>(null);
  const [draftChecked, setDraftChecked] = useState(false);
  const [needDraftLookup, setNeedDraftLookup] = useState(false);
  const [busy, setBusy] = useState<'save' | 'drafts' | 'check' | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState<ProjectCreation | null>(null);
  const [title, setTitle] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [budgetText, setBudgetText] = useState('0');
  const [currency, setCurrency] = useState<ProjectFields['currency']>('UZS');
  const [accessStatus, setAccessStatus] = useState<ProjectCreation['accessStatus']>('closed');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [manager, setManager] = useState(access.viewerId);
  const [responsible, setResponsible] = useState<string[]>([]);
  const selection = useDraftFiles(25, 100, documentName);
  const budget = /^\d+$/.test(budgetText.trim()) ? Number(budgetText.trim()) : NaN;
  const startDate = asIsoDate(start);
  const endDate = asIsoDate(end);
  const validDates = startDate !== undefined && endDate !== undefined && (!startDate || !endDate || startDate <= endDate);
  const valid = Boolean(title.trim() && code.trim() && manager && validDates && Number.isSafeInteger(budget));
  const stop = disabled || busy !== null || selection.choosing;

  function setSavedDraft(value: ProjectDraft) {
    currentDraft.current = value;
    setDraft(value);
  }

  async function listDrafts() {
    if (stop || pending.current) return;
    pending.current = true;
    setBusy('drafts');
    setError('');
    try {
      setDrafts((await request((origin, token) => loadProjectDrafts(origin, token))).filter(row => row.state === 'draft'));
      setDraftChecked(true);
      setNeedDraftLookup(false);
    } catch {
      setError('Не удалось загрузить сохранённые черновики.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  async function send() {
    if (stop || pending.current || needDraftLookup || !valid || startDate === undefined || endDate === undefined || uncertain) return;
    const creation: ProjectCreation = {
      project: { title: title.trim(), code: code.trim().toUpperCase(), description: description.trim(),
        startDate, endDate, budget, currency },
      managerUserId: manager, responsibleUserIds: responsible, accessStatus,
    };
    const withDocuments = Boolean(currentDraft.current || selection.files.length);
    let creatingDraft = false;
    let publishing = false;
    pending.current = true;
    setBusy('save');
    setError('');
    try {
      if (!withDocuments) {
        publishing = true;
        const saved = await request((origin, token) => createProject(origin, token, creation));
        onCreated(saved.id, saved);
        return;
      }
      const savedId = await request(async (origin, token) => {
        let current = currentDraft.current;
        if (current) {
          current = await loadProjectDraft(origin, token, current.id);
        } else {
          creatingDraft = true;
          current = await startProjectDraft(origin, token);
          creatingDraft = false;
        }
        setSavedDraft(current);
        if (current.state === 'published' && current.projectId) return current.projectId;
        if (current.state !== 'draft') throw new ApiError(409, 'Draft changed');
        const files = selection.files.filter(asset => !uploaded.current.has(asset.uri));
        for (const [index, asset] of files.entries()) {
          setStatus('Загрузка файлов · ' + (index + 1) + ' из ' + files.length);
          sent.current.add(asset.uri);
          try {
            current = await uploadProjectDocument(origin, token, current, asset);
          } catch (failure) {
            if (failure instanceof ApiError && [400, 413, 422].includes(failure.status)) sent.current.delete(asset.uri);
            throw failure;
          }
          uploaded.current.add(asset.uri);
          setSavedDraft(current);
        }
        if (!current.documents.length) throw new ApiError(422, 'Add a document');
        setStatus('Создаю проект…');
        publishing = true;
        return publishProjectDraft(origin, token, current, creation);
      });
      onCreated(savedId);
    } catch (failure) {
      const unknown = !(failure instanceof ApiError) || failure.status >= 500 || failure.status === 401;
      if (publishing && unknown) setUncertain(creation);
      setError(creatingDraft && unknown ? 'Не удалось подтвердить черновик. Откройте список черновиков перед повтором.'
        : publishing && unknown ? 'Workspace мог создать проект. Сначала проверьте результат.'
        : messageForFailure(failure));
      if (creatingDraft && unknown) {
        setDraftChecked(false);
        setNeedDraftLookup(true);
      }
    } finally {
      pending.current = false;
      setBusy(null);
      setStatus('');
    }
  }

  async function check() {
    if (!uncertain || stop || pending.current) return;
    pending.current = true;
    setBusy('check');
    setError('');
    try {
      if (currentDraft.current) {
        const id = currentDraft.current.id;
        const fresh = await request((origin, token) => loadProjectDraft(origin, token, id));
        setSavedDraft(fresh);
        if (fresh.state === 'published' && fresh.projectId) {
          onCreated(fresh.projectId);
          return;
        }
      } else {
        const overview = await request(loadProjectHub);
        const existing = overview.projects.find(row => row.code === uncertain.project.code
          && row.title === uncertain.project.title && row.createdByUserId === access.viewerId);
        if (existing) {
          onCreated(existing.id, existing);
          return;
        }
      }
      setUncertain(null);
      setError('Проект пока не найден. Проверьте поля и повторите отправку.');
    } catch {
      setError('Не удалось проверить проект. Попробуйте ещё раз.');
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  const locked = stop || uncertain !== null;
  const mayClose = busy === null && !selection.choosing;
  const close = () => { if (mayClose) onClose(); };

  function swipeBack() {
    if (!mayClose || pending.current) return;
    closeUnsavedForm(Boolean(title || code || description || start || end || responsible.length ||
      selection.files.length || budgetText !== '0' || currency !== 'UZS' ||
      accessStatus !== 'closed' || manager !== access.viewerId), close);
  }

  return <EdgeBackModal animationType="slide" presentationStyle="pageSheet" onRequestClose={close} onSwipeBack={swipeBack}>
    <ScrollView style={styles.surface} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets>
      <Text accessibilityRole="header" style={styles.title}>Новый проект</Text>
      <View style={styles.card}>
        <Field label="Название проекта" value={title} onChangeText={setTitle} maxLength={240} editable={!locked} />
        <Field label="Код проекта" value={code} onChangeText={setCode} maxLength={48} editable={!locked} autoCapitalize="characters" />
        <Field label="Описание" value={description} onChangeText={setDescription} maxLength={20000} multiline editable={!locked} />
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.subtitle}>Сроки и бюджет</Text>
        <Field label="Дата начала" value={start} onChangeText={setStart} maxLength={10} editable={!locked} placeholder="ДД.ММ.ГГГГ" />
        <Field label="Дата окончания" value={end} onChangeText={setEnd} maxLength={10} editable={!locked} placeholder="ДД.ММ.ГГГГ" />
        {!validDates && <Text style={styles.error}>Проверьте даты. Окончание должно быть после начала или в тот же день.</Text>}
        <Field label="Плановый бюджет" value={budgetText} onChangeText={setBudgetText} maxLength={16}
          keyboardType="number-pad" editable={!locked} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {currencies.map(value => <Pressable accessibilityRole="button" key={value} disabled={locked}
            accessibilityState={{ selected: currency === value, disabled: locked }}
            onPress={() => setCurrency(value)} style={[styles.option, currency === value && styles.selected]}>
            <Text style={styles.label}>{value}</Text>
          </Pressable>)}
        </View>
      </View>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.subtitle}>Команда и доступ</Text>
        {access.canAssignManager ? <PersonChoices label="Руководитель" people={access.activePeople} selected={manager ? [manager] : []}
          disabled={locked} onToggle={value => { setManager(value); setResponsible(rows => rows.filter(row => row !== value)); }} />
          : <Text style={styles.label}>Руководитель · {access.people.get(manager) ?? 'Вы'}</Text>}
        <PersonChoices label="Ответственные" people={access.activePeople.filter(person => person.id !== manager)}
          selected={responsible} disabled={locked} multiple onToggle={value => setResponsible(rows =>
            rows.includes(value) ? rows.filter(row => row !== value) : rows.length < 100 ? [...rows, value] : rows)} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(['closed', 'open'] as const).map(value => <Pressable accessibilityRole="button" key={value} disabled={locked}
            accessibilityState={{ selected: accessStatus === value, disabled: locked }}
            onPress={() => setAccessStatus(value)} style={[styles.option, accessStatus === value && styles.selected]}>
            <Text style={styles.label}>{value === 'closed' ? 'Закрытый' : 'Открытый'}</Text>
          </Pressable>)}
        </View>
      </View>
      {!draft && <CreationButton title={busy === 'drafts' ? 'Загружаю черновики…' : 'Открыть сохранённые черновики'}
        disabled={locked} onPress={() => void listDrafts()} />}
      {!draft && draftChecked && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.subtitle}>Черновики документов</Text>
        {!drafts?.length && <Text style={styles.meta}>У вас нет черновиков с документами.</Text>}
        {drafts?.map(row => <CreationButton key={row.id} disabled={locked}
          title={row.documents[0]?.name ?? 'Черновик без файлов'}
          onPress={() => { setError(''); setSavedDraft(row); }} />)}
      </View>}
      {draft && <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.subtitle}>В черновике Workspace</Text>
        {draft.documents.map(file => <Text key={file.id} style={styles.label}>{file.name}</Text>)}
        {!draft.documents.length && <Text style={styles.meta}>Файлы ещё не загружены.</Text>}
      </View>}
      <FileChoices selection={selection} disabled={locked} mayRemove={file => !sent.current.has(file.uri)}
        hint="PDF, DOCX, XLSX или TXT. До 25 файлов, до 25 МБ каждый и до 100 МБ всего." />
      {!!status && <Text accessibilityLiveRegion="polite" style={styles.meta}>{status}</Text>}
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {uncertain ? <CreationButton primary title="Проверить, создан ли проект" disabled={stop} onPress={() => void check()} />
        : <CreationButton primary title={busy === 'save' ? 'Сохраняю…' : 'Создать проект'} disabled={stop || !valid || needDraftLookup}
          busy={busy === 'save'} onPress={() => void send()} />}
      <CreationButton title="Закрыть" disabled={!mayClose} onPress={onClose} />
    </ScrollView>
  </EdgeBackModal>;
}
