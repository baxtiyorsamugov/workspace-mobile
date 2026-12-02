import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { ApiError } from './api';
import { CreationButton, creationStyles as styles } from './CreationFields';
import { loadProjectDrafts, type SourceDocument } from './projectDocuments';
import type { AuthorizedRequest } from './workspace';

export default function ProjectSourceFiles({ projectId, request, disabled }: {
  projectId: string; request: AuthorizedRequest; disabled: boolean;
}) {
  const pending = useRef(false);
  const [files, setFiles] = useState<SourceDocument[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    if (disabled || pending.current) return;
    pending.current = true;
    setLoading(true);
    setError('');
    try {
      const rows = await request((origin, token) => loadProjectDrafts(origin, token, projectId));
      setFiles(rows.filter(row => row.projectId === projectId && row.state === 'published').flatMap(row => row.documents));
    } catch (failure) {
      if (failure instanceof ApiError && [403, 404].includes(failure.status)) setFiles(null);
      setError('Не удалось загрузить документы проекта.');
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  return <View style={styles.card}>
    <Text accessibilityRole="header" style={styles.subtitle}>Документы проекта</Text>
    <CreationButton title={loading ? 'Загружаю…' : files ? 'Обновить список файлов' : 'Показать файлы'}
      disabled={disabled || loading} busy={loading} onPress={() => void load()} />
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    {files?.map(file => <Text key={file.id} style={styles.label}>{file.name}</Text>)}
    {files?.length === 0 && <Text style={styles.meta}>У проекта пока нет документов.</Text>}
  </View>;
}
