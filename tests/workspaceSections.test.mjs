import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aiModules, getDockHome, getWorkspaceNavigation, searchWorkspaceNavigation, workspaceSections } from '../src/workspaceSections.ts';

const allSections = {
  tasks: [], calendar: {}, incoming_letters: {}, mail: {}, zoom_meetings: {}, telegram_access: new Map(),
  payments: [], projectAccess: {}, projects: {}, grants: {},
  messenger: {}, feed: {}, teamOverview: {}, employees: true,
  additionalSections: workspaceSections, aiModules,
};

function keys(groups) {
  return groups.flatMap(group => group.items.map(item => item.key));
}

test('puts Home first and includes every supported section exactly once', () => {
  const sections = keys(getWorkspaceNavigation(allSections));
  assert.equal(sections[0], 'home');
  assert.equal(sections.length, 30);
  assert.equal(new Set(sections).size, sections.length);
  for (const { key } of [...workspaceSections, ...aiModules]) assert.ok(sections.includes(key), key);
});

test('omits inaccessible sections and groups and keeps the first available section as the fallback', () => {
  assert.deepEqual(getWorkspaceNavigation(null), []);
  const groups = getWorkspaceNavigation({
    tasks: [], payments: null, messenger: null, feed: null,
    additionalSections: workspaceSections.filter(item => item.key === 'settings' || item.key === 'support'),
    aiModules: aiModules.filter(item => item.key === 'ai_hisobot'),
  });
  assert.deepEqual(groups.map(group => group.title), ['Обзор', 'ИИ-модули', 'Аккаунт']);
  assert.deepEqual(keys(groups), ['tasks', 'notifications', 'ai_hisobot', 'settings', 'support']);
});

test('finds partial titles across groups and ignores case and surrounding whitespace', () => {
  const groups = getWorkspaceNavigation(allSections);
  assert.deepEqual(keys(searchWorkspaceNavigation(groups, '  ҲИСОБОТ  ')), ['ai_monthly_reports']);
  assert.deepEqual(keys(searchWorkspaceNavigation(groups, 'проект')), ['projectAccess', 'projects', 'project_funding']);
  assert.deepEqual(searchWorkspaceNavigation(groups, 'раздел отсутствует'), []);
  assert.equal(searchWorkspaceNavigation(groups, ' '), groups);
});

test('uses the team dock destination only with a leadership role and team access', () => {
  assert.equal(getDockHome(null), undefined);
  assert.equal(getDockHome(allSections), 'home');
  assert.equal(getDockHome({ ...allSections, account: { teamHome: true } }), 'teamOverview');
  assert.equal(getDockHome({ ...allSections, account: { teamHome: true }, teamOverview: undefined }), 'home');
  assert.equal(getDockHome({ ...allSections, additionalSections: [] }), undefined);
});
