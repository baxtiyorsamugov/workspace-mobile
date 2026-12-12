import { FileMode, type File } from 'expo-file-system';
import { request } from './api';
import type { MessageAttachment } from './messenger';
import { maxDocumentBytes } from './temporaryDocument';

export async function downloadChatAttachment(origin: string, token: string, attachment: MessageAttachment, file: File) {
  return downloadWorkspaceDocument(origin, token, '/attachments/' + encodeURIComponent(attachment.id), attachment.byteSize, file);
}

export async function downloadWorkspaceDocument(origin: string, token: string, path: string, byteSize: number | null, file: File) {
  if (byteSize !== null && byteSize > maxDocumentBytes) throw new Error('Attachment exceeds download limit');
  await request(origin, path, {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
  }, async response => {
    if (response.status !== 200 || !response.body) throw new Error('Attachment data unavailable');
    const reader = response.body.getReader();
    const handle = file.open(FileMode.WriteOnly);
    let size = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > (byteSize ?? maxDocumentBytes)) throw new Error('Invalid attachment size');
        handle.writeBytesSync(chunk.value);
      }
      if (byteSize === null ? !size : size !== byteSize) throw new Error('Incomplete attachment');
    } finally {
      try { handle.close(); } finally { void reader.cancel().catch(() => undefined); }
    }
  }, 120_000);
}
