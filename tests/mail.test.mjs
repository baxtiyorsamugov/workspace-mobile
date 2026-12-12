import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mailConnectionProblem, readMailAccount, readMailPage, readMailThread } from '../src/mail.ts';

const summary = { id: 'message_1', threadId: 'thread_1', subject: 'План', receivedAt: '2026-12-12T06:00:00Z', unread: true };

test('keeps paging tokens and status on personal mailbox results', () => {
  const page = readMailPage({ messages: [summary], nextPageToken: 'opaque page token' });
  assert.equal(page.messages[0].unread, true);
  assert.equal(page.next, 'opaque page token');
  assert.equal(readMailPage({ messages: [] }).next, null);
  assert.throws(() => readMailPage({ messages: [{ ...summary, id: '..' }] }), /Invalid mail message/);
});

test('checks the thread ID and ignores malformed or unsafe attachment identifiers', () => {
  const value = { truncated: true, messages: [{
    ...summary, body: 'Text already extracted by Workspace',
    attachments: [{ id: 'file-_id', fileName: 'План.txt', sizeBytes: 12 }, { id: '..', fileName: 'bad', sizeBytes: 12 }],
  }] };
  const thread = readMailThread(value, 'thread_1');
  assert.equal(thread.truncated, true);
  assert.equal(thread.messages[0].body, 'Text already extracted by Workspace');
  assert.deepEqual(thread.messages[0].attachments.map(file => file.id), ['file-_id']);
  assert.throws(() => readMailThread(value, 'another_thread'), /Unexpected mail thread/);
});

test('keeps Gmail revocation separate from Workspace session expiry', () => {
  assert.equal(mailConnectionProblem(401, 'Подключите Gmail заново: доступ Google отозван'), 'expired');
  assert.equal(mailConnectionProblem(401, 'Invalid access token'), undefined);
  assert.equal(mailConnectionProblem(409, 'Сначала подключите свой Gmail'), 'disconnected');
  assert.equal(mailConnectionProblem(409, 'Workspace request in progress'), undefined);
  assert.equal(readMailAccount({ configured: true, reconnectRequired: true }).reconnectRequired, true);
});
