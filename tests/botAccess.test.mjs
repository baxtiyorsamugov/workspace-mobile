import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  botAccessUpdate, botChanges, botDraft, botDraftError, canManageBotAccess, readBotDepartments, readBotPerson,
} from '../src/botAccess.ts';

const employee = readBotPerson({
  userId: '11111111-2222-4333-8444-555555555555', username: 'employee', fullName: 'Тест Workspace',
  departmentId: 'branch', revision: 4, telegramId: '123456789', verified: true, botKeys: ['ai_referent'],
});

test('requires an effective administrator and the module permission', () => {
  assert.equal(canManageBotAccess('employee', undefined, true, true), false);
  assert.equal(canManageBotAccess('admin', false, true, true), false);
  assert.equal(canManageBotAccess('admin', true, true, false), false);
  assert.equal(canManageBotAccess('admin', true, true, true), true);
  assert.equal(canManageBotAccess('superadmin', true, true, true), true);
});

test('inherits the known region through the Workspace department tree', () => {
  const departments = readBotDepartments([
    { id: 'branch', name: 'Исполнительный отдел', parentId: 'district', scope: 'regional' },
    { id: 'district', name: 'Farg‘ona filiali', scope: 'regional' },
  ]);
  const update = botAccessUpdate(employee, { ...botDraft(employee), botKeys: ['ai_referent', 'hisobot'],
    hisobotScope: 'central', hisobotRegion: 'Бухоро вилояти', hisobotManager: true }, departments);

  assert.equal(update.hisobotScope, 'hudud');
  assert.equal(update.hisobotRegion, 'Фарғона вилояти');
  assert.equal(update.hisobotManager, true);
  assert.equal(update.expectedRevision, 4);
  assert.equal(botDraftError(update), '');
});

test('requires an explicit region when the department cannot supply one', () => {
  const departments = readBotDepartments([{ id: 'branch', name: 'Отдел', scope: 'regional' }]);
  const draft = { ...botDraft(employee), botKeys: ['hisobot'] };
  const update = botAccessUpdate(employee, draft, departments);
  assert.equal(update.hisobotRegion, null);
  assert.match(botDraftError(update), /Выберите регион/);
  assert.match(botDraftError({ ...update, telegramId: null }), /Telegram ID/);
  assert.match(botDraftError({ ...update, telegramId: '0123' }), /Первая цифра/);
});

test('preserves grants and revision on an unchanged form and can clear one account', () => {
  const departments = new Map();
  const initial = botAccessUpdate(employee, botDraft(employee), departments);
  assert.equal(botChanges(employee, initial), false);
  assert.equal(botChanges({ ...employee, verified: false }, initial), true);
  const removed = botAccessUpdate(employee, { ...botDraft(employee), telegramId: '', botKeys: [] }, departments);
  assert.equal(botChanges(employee, removed), true);
  assert.equal(removed.telegramId, null);
  assert.deepEqual(removed.botKeys, []);
  assert.equal(removed.expectedRevision, 4);
});
