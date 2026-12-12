import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mayActOnEdo, readLetterDetail, readLetterPage } from '../src/incomingLetters.ts';

const document = { id: 'workspace-letter', revision: 2, number: '24', subject: 'Тема письма', canAssign: true };
const edo = {
  id: 12, version: 4, status: 1, organization: 'Организация',
  assignments: [{ user_id: 8, employee_id: 'viewer', queue: 1 }, { user_id: 10, queue: 2 }],
};

test('keeps offset and page pagination specific to each registry', () => {
  assert.equal(readLetterPage('workspace', { documents: [document], offset: 20, limit: 20, total: 41 }).next, 40);
  assert.equal(readLetterPage('edo', { data: [edo], meta: { page: 2, limit: 20, total: 41 } }).next, 3);
  assert.equal(readLetterPage('edo', { data: [edo], meta: { page: 3, limit: 20, total: 41 } }).next, null);
});

test('uses EDO assignment, edit access and status together', () => {
  const letter = readLetterDetail('edo', '12', { data: edo });
  assert.equal(mayActOnEdo(letter, 'viewer', true), true);
  assert.equal(mayActOnEdo(letter, 'viewer', false), false);
  assert.equal(mayActOnEdo(letter, 'another-employee', true), false);
  assert.equal(mayActOnEdo({ ...letter, status: 'executed' }, 'viewer', true), false);
  assert.throws(() => readLetterDetail('edo', '13', { data: edo }), /Unexpected incoming letter/);
});

test('preserves original file metadata and disables assignment when execution exists', () => {
  const letter = readLetterDetail('workspace', document.id, {
    document: { ...document, execution: { taskId: 'task', status: 'new' } },
    files: [{ id: 'original', name: 'stored/Letter.pdf', byteSize: 300 }],
  });
  assert.equal(letter.canAssign, false);
  assert.equal(letter.taskId, 'task');
  assert.deepEqual(letter.files, [{ id: 'original', name: 'Letter.pdf', size: 300 }]);
});
