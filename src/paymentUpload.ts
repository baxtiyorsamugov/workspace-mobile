import { randomUUID } from 'expo-crypto';
import { File, FileMode, Paths, UploadType } from 'expo-file-system';
import { ApiError } from './api';
import type { DraftFile } from './CreationFields';

const uploadTimeout = 120_000;
const encoder = new TextEncoder();

export type PaymentDraftFile = DraftFile & { role: 'primary' | 'additional' };

export async function uploadPaymentFiles(origin: string, token: string, payload: object, files: readonly PaymentDraftFile[]) {
  const boundary = 'Workspace-' + randomUUID();
  const body = new File(Paths.cache, boundary + '.multipart');
  body.create();
  try {
    const writer = body.open(FileMode.WriteOnly);
    try {
      await writer.writeBytes(encoder.encode('--' + boundary
        + '\r\nContent-Disposition: form-data; name="payload"\r\n\r\n'
        + JSON.stringify(payload) + '\r\n'));
      for (const file of files) {
        const source = new File(file.uri);
        if (!source.exists || source.size !== file.size) throw new Error('Выбранный файл больше недоступен.');
        const filename = file.name.replace(/"/g, '%22');
        await writer.writeBytes(encoder.encode('--' + boundary + '\r\nContent-Disposition: form-data; name="' + file.role + '"; filename="'
          + filename + '"\r\nContent-Type: ' + file.mimeType + '\r\n\r\n'));
        const reader = source.open(FileMode.ReadOnly);
        try {
          let remaining = file.size;
          while (remaining > 0) {
            const bytes = await reader.readBytes(Math.min(remaining, 256 * 1024));
            if (!bytes.length) throw new Error('Не удалось полностью прочитать выбранный файл.');
            await writer.writeBytes(bytes);
            remaining -= bytes.length;
          }
        } finally {
          reader.close();
        }
        await writer.writeBytes(encoder.encode('\r\n'));
      }
      await writer.writeBytes(encoder.encode('--' + boundary + '--\r\n'));
    } finally {
      writer.close();
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), uploadTimeout);
    try {
      const response = await body.createUploadTask(origin + '/api/v1/approval-requests/submit', {
        httpMethod: 'POST',
        uploadType: UploadType.BINARY_CONTENT,
        sessionType: 'foreground',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'multipart/form-data; boundary=' + boundary,
          'Content-Length': String(body.size),
        },
        signal: controller.signal,
      }).uploadAsync();
      let result: unknown = null;
      try { result = JSON.parse(response.body || 'null'); }
      catch (error) { if (response.status >= 200 && response.status < 300) throw error; }
      if (response.status < 200 || response.status >= 300) {
        const detail = (result as { detail?: unknown } | null)?.detail;
        throw new ApiError(response.status, typeof detail === 'string' ? detail : '');
      }
      return result;
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    try { body.delete(); } catch { /* The cache may already have been cleared. */ }
  }
}
