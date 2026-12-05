import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeSavedSession, readSavedSessionRecord } from '../src/savedSessionRecord.ts';

const origin = 'https://workspace.example';

test('restores the refresh token only on the exact HTTPS origin', () => {
  const record = encodeSavedSession(origin, 'test-refresh-token');
  assert.deepEqual(JSON.parse(record), { version: 1, origin, refreshToken: 'test-refresh-token' });
  assert.equal(readSavedSessionRecord(record, origin), 'test-refresh-token');
  assert.equal(readSavedSessionRecord(record, origin + ':8443'), null);
  assert.equal(readSavedSessionRecord(record, 'https://other.example'), null);
});

test('ignores absent, damaged and incompatible Keychain records', () => {
  for (const value of [null, '{', 'null', '{"version":2}', encodeSavedSession(origin, '')]) {
    assert.equal(readSavedSessionRecord(value, origin), null);
  }
});
