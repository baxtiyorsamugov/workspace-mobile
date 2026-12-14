import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allowedProjectStages, filterRegisterProjects, projectDraft, readProjectLabels, readRegisterProjects, validateProjectDraft,
} from '../src/projectRegister.ts';

const person = { id: 'manager', name: 'Алёна Петрова' };
const project = {
  id: 'first', code: 'WS-101', title: 'Каталог', description: '', managerUserId: person.id,
  startDate: '2026-12-14', endDate: null, budget: 1000, spentBudget: 500, currency: 'UZS',
  status: 'in_progress', stage: 'approval', updatedAt: '2026-12-14T04:00:00Z',
  canEdit: true, canMove: true, chatId: null,
  history: [
    { id: 'first', fromStage: null, toStage: 'start', actorUserId: person.id, comment: null, createdAt: '2026-12-01T00:00:00Z' },
    { id: 'second', fromStage: 'preparation', toStage: 'approval', actorUserId: person.id, comment: 'Готово', createdAt: '2026-12-14T00:00:00Z' },
  ],
};

test('keeps an empty project list distinct from a missing snapshot and orders history newest first', () => {
  assert.equal(readRegisterProjects(null), null);
  assert.deepEqual(readRegisterProjects([]), []);
  assert.equal(readRegisterProjects([{ ...project, stage: 'archived' }]), null);
  assert.deepEqual(readRegisterProjects([project])[0].history.map(entry => entry.id), ['second', 'first']);
});

test('filters completed projects and finds a project by code and manager across the displayed fields', () => {
  const complete = { ...project, id: 'second', code: 'WS-102', status: 'completed', stage: 'success' };
  const people = new Map([[person.id, person.name]]);
  assert.deepEqual(filterRegisterProjects([project, complete], 'active', 'алена WS-101', people), [project]);
  assert.deepEqual(filterRegisterProjects([project, complete], 'completed', '', people), [complete]);
});

test('honors module and record permissions while preserving server workflow labels and transition rules', () => {
  const config = { canEdit: true, isAdministrator: false };
  assert.deepEqual(allowedProjectStages(project, config), ['preparation', 'success', 'failure']);
  assert.deepEqual(allowedProjectStages({ ...project, canMove: false }, config), []);
  assert.deepEqual(allowedProjectStages(project, { ...config, canEdit: false }), []);
  assert.deepEqual(allowedProjectStages(project, { ...config, isAdministrator: true }), ['start', 'preparation', 'success', 'failure']);
  assert.equal(readProjectLabels({ nodes: [{ id: 'approval', label: 'Рассмотрение' }] }).approval, 'Рассмотрение');
});

test('normalizes a form only when its dates, amounts and manager satisfy the project contract', () => {
  const draft = { ...projectDraft(project, person.id), code: '  WS-101 ', title: ' Каталог ' };
  const result = validateProjectDraft(draft, [person]);
  assert.equal(result.code, 'WS-101');
  assert.equal(result.title, 'Каталог');
  assert.equal(result.endDate, null);
  assert.equal(result.spentBudget, 500);
  assert.throws(() => validateProjectDraft({ ...draft, endDate: '2026-02-30' }, [person]), /формате/);
  assert.throws(() => validateProjectDraft({ ...draft, endDate: '2026-12-13' }, [person]), /окончания/);
  assert.throws(() => validateProjectDraft({ ...draft, spentBudget: '1001' }, [person]), /превышать/);
  assert.throws(() => validateProjectDraft({ ...draft, budget: '9007199254740992' }, [person]), /целые/);
  assert.throws(() => validateProjectDraft(draft, []), /ответственного/);
});
