import { FileMode, type Directory, type File, type FileHandle } from 'expo-file-system';
import { useEffect, useRef, useState } from 'react';

import {
  createTemporaryDocument, discardTemporaryDocument, maxDocumentBytes, shareTemporaryDocument,
} from './temporaryDocument';
const chunkBytes = 48 * 1024;

// Workspace prepares authenticated downloads as blob URLs before clicking a download link.
export const downloadScript = String.raw`(() => {
  if (window !== window.top || window.workspaceDownloadInstalled) return;
  window.workspaceDownloadInstalled = true;
  const files = new Map();
  const createURL = URL.createObjectURL;
  const revokeURL = URL.revokeObjectURL;
  URL.createObjectURL = function (value) {
    const url = createURL.call(URL, value);
    if (value instanceof Blob) files.set(url, value);
    return url;
  };
  URL.revokeObjectURL = function (url) {
    files.delete(url);
    return revokeURL.call(URL, url);
  };
  let busy = false;
  const post = value => window.ReactNativeWebView.postMessage(JSON.stringify(value));
  async function send(blob, name) {
    if (busy) return;
    busy = true;
    try {
      if (blob.size > ${maxDocumentBytes}) throw new Error();
      post({type: 'start', name, size: blob.size});
      for (let offset = 0; offset < blob.size; offset += ${chunkBytes}) {
        const bytes = new Uint8Array(await blob.slice(offset, offset + ${chunkBytes}).arrayBuffer());
        let binary = '';
        for (const byte of bytes) binary += String.fromCharCode(byte);
        post({type: 'chunk', data: btoa(binary)});
      }
      post({type: 'finish'});
    } catch {
      post({type: 'error'});
    } finally {
      busy = false;
    }
  }
  function capture(anchor) {
    if (!anchor?.hasAttribute('download')) return false;
    const blob = files.get(anchor.href);
    if (!blob) return false;
    void send(blob, anchor.download);
    return true;
  }
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!capture(this)) click.call(this);
  };
  document.addEventListener('click', event => {
    const target = event.target instanceof Element ? event.target.closest('a[download]') : null;
    if (capture(target)) event.preventDefault();
  }, true);
})(); true;`;

type Transfer = { folder: Directory; file: File; handle: FileHandle; size: number; written: number };

export function useEmbeddedDownloads() {
  const transfer = useRef<Transfer | null>(null);
  const sharing = useRef(false);
  const [error, setError] = useState('');

  function discard() {
    const pending = transfer.current;
    transfer.current = null;
    if (!pending) return;
    try { pending.handle.close(); } finally { discardTemporaryDocument(pending.folder); }
  }

  useEffect(() => discard, []);

  async function receive(data: string) {
    if (sharing.current || data.length > 4 * Math.ceil(chunkBytes / 3) + 100) return;
    try {
      const message = JSON.parse(data);
      switch (message.type) {
        case 'start': {
          discard();
          setError('');
          if (!Number.isSafeInteger(message.size) || message.size < 0 || message.size > maxDocumentBytes) {
            throw new Error('Invalid download size');
          }
          const { folder, file } = createTemporaryDocument(message.name);
          try {
            transfer.current = { folder, file, handle: file.open(FileMode.WriteOnly), size: message.size, written: 0 };
          } catch (failure) {
            discardTemporaryDocument(folder);
            throw failure;
          }
          break;
        }
        case 'chunk': {
          const current = transfer.current;
          if (!current) return;
          if (typeof message.data !== 'string') throw new Error('Invalid download chunk');
          const bytes = Uint8Array.from(atob(message.data), char => char.charCodeAt(0));
          if (bytes.length > chunkBytes || current.written + bytes.length > current.size) {
            throw new Error('Invalid download length');
          }
          current.handle.writeBytesSync(bytes);
          current.written += bytes.length;
          break;
        }
        case 'finish': {
          const current = transfer.current;
          if (!current) return;
          if (current.written !== current.size) throw new Error('Incomplete download');
          transfer.current = null;
          sharing.current = true;
          try {
            current.handle.close();
            await shareTemporaryDocument(current.file);
          } finally {
            sharing.current = false;
            discardTemporaryDocument(current.folder);
          }
          break;
        }
        case 'error':
          throw new Error('Download unavailable');
      }
    } catch {
      discard();
      setError('Не удалось сохранить файл. Повторите загрузку.');
    }
  }

  return { error, receive };
}
