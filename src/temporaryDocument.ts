import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';

export const maxDocumentBytes = 100 * 1024 * 1024;

export function discardTemporaryDocument(folder: Directory) {
  try { folder.delete(); } catch { /* The system can clear the cache directory. */ }
}

export function createTemporaryDocument(name: unknown) {
  const safeName = typeof name === 'string'
    ? name.replace(/[\x00-\x1f\x7f/\\:]/g, '_').replace(/^\.+/, '').trim().slice(0, 120)
    : '';
  const folder = new Directory(Paths.cache, 'workspace-download-' + randomUUID());
  folder.create();
  try {
    const file = new File(folder, safeName || 'Документ Workspace');
    file.create();
    return { folder, file };
  } catch (error) {
    discardTemporaryDocument(folder);
    throw error;
  }
}

export async function shareTemporaryDocument(file: File) {
  if (!await isAvailableAsync()) throw new Error('Sharing unavailable');
  await shareAsync(file.uri, { dialogTitle: 'Сохранить документ' });
}
