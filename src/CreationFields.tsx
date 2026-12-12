import { getDocumentAsync, type DocumentPickerAsset } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, layout } from './theme';

export type CreationPerson = { id: string; name: string; jobTitle?: string };
export type DraftFile = { uri: string; name: string; mimeType: string; size: number };

const MiB = 1024 * 1024;

export function readCreationPeople(value: unknown): CreationPerson[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: Partial<CreationPerson> & { status?: string }) =>
    typeof item?.id === 'string' && typeof item.name === 'string' && (item.status ?? 'active') === 'active'
      ? [{ id: item.id, name: item.name, jobTitle: typeof item.jobTitle === 'string' ? item.jobTitle : undefined }] : []);
}

function removeCacheCopy(uri: string) {
  try { new File(uri).delete(); } catch { /* The OS may already have cleared the cache. */ }
}

function asDraftFile(asset: DocumentPickerAsset, allowedName: (name: string) => boolean): DraftFile {
  if (!asset.name || !allowedName(asset.name) || /[\x00-\x1f\x7f/\\]/.test(asset.name)) {
    throw new Error('Файл не подходит. Проверьте название и формат.');
  }
  const file = new File(asset.uri);
  const size = file.size;
  if (!file.exists || !size || size > 25 * MiB) throw new Error('Каждый файл должен быть непустым и не больше 25 МБ.');
  const mimeType = asset.mimeType && /^[\w.+-]+\/[\w.+-]+$/.test(asset.mimeType)
    ? asset.mimeType : 'application/octet-stream';
  return { uri: asset.uri, name: asset.name, mimeType, size };
}

export function useDraftFiles(limit: number, maxTotalMiB: number, allowedName: (name: string) => boolean) {
  const filesRef = useRef<DraftFile[]>([]);
  const mounted = useRef(false);
  const picking = useRef(false);
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [fileError, setFileError] = useState('');
  const [choosing, setChoosing] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const file of filesRef.current) removeCacheCopy(file.uri);
      filesRef.current = [];
    };
  }, []);

  async function choose() {
    if (picking.current) return;
    picking.current = true;
    setChoosing(true);
    setFileError('');
    let assets: DocumentPickerAsset[] = [];
    let kept = false;
    try {
      const result = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (result.canceled) return;
      assets = result.assets;
      if (!mounted.current) return;
      const next = [...filesRef.current, ...assets.map(asset => asDraftFile(asset, allowedName))];
      if (next.length > limit || next.reduce((total, file) => total + file.size, 0) > maxTotalMiB * MiB) {
        throw new Error(`Можно выбрать до ${limit} файлов общим размером до ${maxTotalMiB} МиБ.`);
      }
      filesRef.current = next;
      setFiles(next);
      kept = true;
    } catch (failure) {
      if (mounted.current) setFileError(failure instanceof Error ? failure.message : 'Не удалось открыть файлы.');
    } finally {
      if (!kept) for (const asset of assets) removeCacheCopy(asset.uri);
      picking.current = false;
      if (mounted.current) setChoosing(false);
    }
  }

  function remove(uri: string) {
    removeCacheCopy(uri);
    filesRef.current = filesRef.current.filter(file => file.uri !== uri);
    setFiles(filesRef.current);
    setFileError('');
  }
  return { files, fileError, choosing, choose, remove };
}

export function Field({ label, multiline, ...input }: TextInputProps & { label: string }) {
  return <View style={creationStyles.field}>
    <Text style={creationStyles.label}>{label}</Text>
    <TextInput {...input} accessibilityLabel={label} placeholderTextColor={colors.muted}
      multiline={multiline} style={[creationStyles.input, multiline && creationStyles.multiline]} />
  </View>;
}

export function CreationButton({ title, onPress, disabled, primary, busy }: {
  title: string; onPress: () => void; disabled?: boolean; primary?: boolean; busy?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled, busy }} disabled={disabled}
    onPress={onPress} style={[creationStyles.button, primary && creationStyles.primary, disabled && creationStyles.disabled]}>
    <Text style={[creationStyles.link, primary && creationStyles.primaryText]}>{title}</Text>
  </Pressable>;
}

export function PersonChoices({ people, label, selected, onToggle, disabled, multiple }: {
  people: readonly CreationPerson[]; label: string; selected: readonly string[];
  onToggle: (id: string) => void; disabled: boolean; multiple?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const current = people.filter(person => selected.includes(person.id));
  const term = query.trim().toLocaleLowerCase();
  const matches = people.filter(person => [person.name, person.jobTitle ?? ''].some(value => value.toLocaleLowerCase().includes(term)));
  return <View style={creationStyles.field}>
    <Text style={creationStyles.label}>{label}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={label + '. ' + (current.map(person => person.name).join(', ') || 'Выбрать')}
      accessibilityState={{ expanded, disabled }} disabled={disabled} onPress={() => setExpanded(value => !value)}
      style={[creationStyles.input, creationStyles.picker]}>
      <Text style={creationStyles.meta}>{current.map(person => person.name).join(', ') || 'Выбрать сотрудника'}</Text>
      <SymbolView size={13} name={expanded ? 'chevron.up' : 'chevron.down'} tintColor={colors.link} />
    </Pressable>
    {expanded && !disabled && <>
      <Field label="Поиск сотрудника" placeholder="Имя или должность" value={query} onChangeText={setQuery} />
      {matches.slice(0, 12).map(person => {
        const checked = selected.includes(person.id);
        return <Pressable key={person.id} accessibilityRole={multiple ? 'checkbox' : 'button'}
          accessibilityState={multiple ? { checked } : { selected: checked }}
          onPress={() => { onToggle(person.id); if (!multiple) setExpanded(false); }}
          style={[creationStyles.option, checked && creationStyles.selected]}>
          <Text style={creationStyles.label}>{person.name}</Text>
          {!!person.jobTitle && <Text style={creationStyles.meta}>{person.jobTitle}</Text>}
        </Pressable>;
      })}
      {!matches.length && <Text style={creationStyles.meta}>Сотрудники не найдены.</Text>}
      {matches.length > 12 && <Text style={creationStyles.meta}>Уточните поиск, чтобы увидеть остальных.</Text>}
    </>}
  </View>;
}

export function FileChoices({ selection, disabled, hint, mayRemove, heading = "Файлы" }: {
  selection: ReturnType<typeof useDraftFiles>; disabled: boolean; hint: string; heading?: string; mayRemove?: (file: DraftFile) => boolean;
}) {
  return <View style={creationStyles.card}>
    <Text accessibilityRole="header" style={creationStyles.subtitle}>{heading}</Text>
    <Text style={creationStyles.meta}>{hint}</Text>
    {selection.files.map(file => <View key={file.uri} style={creationStyles.fileRow}>
      <SymbolView name="doc" size={17} tintColor={colors.link} />
      <View style={creationStyles.flex}>
        <Text style={creationStyles.label}>{file.name}</Text>
        <Text style={creationStyles.meta}>{Math.max(1, Math.ceil(file.size / 1024)).toLocaleString('ru-RU')} КБ</Text>
      </View>
      {(!mayRemove || mayRemove(file)) && <Pressable accessibilityRole="button" accessibilityLabel={'Убрать ' + file.name}
        disabled={disabled} onPress={() => selection.remove(file.uri)} style={creationStyles.remove}>
        <SymbolView name="xmark" size={16} tintColor={colors.link} />
      </Pressable>}
    </View>)}
    {!!selection.fileError && <Text accessibilityRole="alert" style={creationStyles.error}>{selection.fileError}</Text>}
    <CreationButton title={selection.choosing ? 'Открываю файлы…' : 'Выбрать файлы'}
      disabled={disabled || selection.choosing} onPress={() => void selection.choose()} />
  </View>;
}

export const creationStyles = StyleSheet.create({
  content: { padding: layout.inset, gap: 16 },
  surface: { flex: 1, backgroundColor: colors.canvas },
  title: { fontSize: 28, fontWeight: '600', color: colors.ink },
  subtitle: { fontSize: 18, fontWeight: '700', color: colors.navy },
  card: { gap: 12, padding: layout.inset, backgroundColor: colors.surface, borderRadius: layout.card, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  field: { gap: 5 },
  label: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 14, flexShrink: 1 },
  input: { minHeight: 44, borderRadius: layout.control, borderWidth: 1, borderColor: colors.line, padding: 12,
    backgroundColor: colors.surface, color: colors.ink, fontSize: 16 },
  multiline: { minHeight: 84, textAlignVertical: 'top' },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  option: { minHeight: 44, padding: 8, borderRadius: 9, justifyContent: 'center' },
  selected: { backgroundColor: colors.selected },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1, gap: 2 },
  remove: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  button: { minHeight: 44, padding: 10, justifyContent: 'center', alignItems: 'center', borderRadius: layout.control,
    backgroundColor: colors.selected },
  primary: { backgroundColor: colors.navy },
  link: { color: colors.link, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  primaryText: { color: colors.surface },
  disabled: { opacity: 0.55 },
  error: { color: colors.error, fontSize: 14 },
});
