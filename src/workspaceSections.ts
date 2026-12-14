import type { Workspace } from './workspace';

const navigationGroups = [
  { title: 'Обзор', items: [
    { kind: 'web', key: 'home', title: 'Главная', icon: 'house' },
    { kind: 'native', key: 'tasks', moduleKey: 'tasks', title: 'Задачи', icon: 'checklist' },
    { kind: 'native', key: 'calendar', moduleKey: 'calendar', title: 'Календарь', icon: 'calendar' },
    { kind: 'notifications', key: 'notifications', title: 'Уведомления', icon: 'bell' },
    { kind: 'native', key: 'feed', moduleKey: 'feed', title: 'Лента', icon: 'newspaper' },
  ] },
  { title: 'Связь', items: [
    { kind: 'native', key: 'messenger', moduleKey: 'messenger', title: 'Мессенджер', icon: 'bubble.left.and.bubble.right' },
    { kind: 'native', key: 'incoming_letters', moduleKey: 'incoming_letters', title: 'Входящие письма', icon: 'tray' },
    { kind: 'native', key: 'mail', moduleKey: 'mail', title: 'Почта', icon: 'envelope' },
    { kind: 'native', key: 'zoom_meetings', moduleKey: 'zoom_meetings', title: 'Zoom-конференции', icon: 'video' },
    { kind: 'native', key: 'telegram_access', moduleKey: 'telegram_access', title: 'Доступ к ботам', icon: 'person.badge.key' },
  ] },
  { title: 'Проекты и финансы', items: [
    { kind: 'native', key: 'projectAccess', moduleKey: 'project_hub', title: 'Проекты', icon: 'folder' },
    { kind: 'native', key: 'projects', moduleKey: 'projects', title: 'Список проектов', icon: 'list.bullet.rectangle' },
    { kind: 'native', key: 'payments', moduleKey: 'payment_requests', title: 'Заявки на оплату', icon: 'creditcard' },
    { kind: 'native', key: 'grants', moduleKey: 'grants', title: 'Гранты', icon: 'trophy' },
    { kind: 'web', key: 'project_funding', title: 'Проектные заявки', icon: 'doc.text' },
  ] },
  { title: 'Команда и организация', items: [
    { kind: 'native', key: 'teamOverview', moduleKey: 'team_overview', title: 'Обзор команды', icon: 'person.2' },
    { kind: 'native', key: 'employees', moduleKey: 'employees', title: 'Сотрудники', icon: 'person.crop.rectangle' },
    { kind: 'web', key: 'trip_approvals', title: 'Поездки', icon: 'airplane' },
    { kind: 'web', key: 'leave_approvals', title: 'Отпуска', icon: 'sun.max' },
    { kind: 'web', key: 'absences', title: 'Отсутствия', icon: 'clock' },
    { kind: 'web', key: 'hr', title: 'HR', icon: 'person.text.rectangle' },
    { kind: 'web', key: 'members', title: 'Работа с членами', icon: 'person.3' },
    { kind: 'web', key: 'reference', title: 'Справочник', icon: 'book.closed' },
    { kind: 'web', key: 'survey_analytics', title: 'Аналитика опросов', icon: 'chart.bar' },
  ] },
  { title: 'ИИ-модули', items: [
    { kind: 'web', key: 'assistant', title: 'Ассистент', icon: 'sparkles' },
    { kind: 'ai', key: 'ai_referent', title: 'AI Referent', icon: 'doc.text' },
    { kind: 'ai', key: 'ai_hisobot', title: 'AI Hisobot', icon: 'chart.bar' },
    { kind: 'ai', key: 'ai_monthly_reports', title: 'Ойлик ҳисоботлар', icon: 'calendar' },
  ] },
  { title: 'Аккаунт', items: [
    { kind: 'web', key: 'settings', title: 'Настройки', icon: 'gearshape' },
    { kind: 'web', key: 'support', title: 'Поддержка', icon: 'questionmark.circle' },
  ] },
] as const;

export type WorkspaceNavigationItem = (typeof navigationGroups)[number]['items'][number];
export type WorkspaceNavigationGroup = { title: string; items: readonly WorkspaceNavigationItem[] };
export type WorkspaceDestination = Exclude<WorkspaceNavigationItem, { kind: 'notifications' }>;
export type WorkspaceSection = Extract<WorkspaceNavigationItem, { kind: 'web' }>;
export type AiModule = Extract<WorkspaceNavigationItem, { kind: 'ai' }>;
export type FullWorkspaceSectionKey = Extract<WorkspaceNavigationItem, { kind: 'native' }>['moduleKey'] | 'notifications';
export type EmbeddedWorkspaceKey = AiModule['key'] | WorkspaceSection['key'] | FullWorkspaceSectionKey;

const items = navigationGroups.flatMap((group): readonly WorkspaceNavigationItem[] => group.items);
export const workspaceSections = items.filter(item => item.kind === 'web');
export const aiModules = items.filter(item => item.kind === 'ai');

export function getWorkspaceNavigation(workspace: Workspace | null): WorkspaceNavigationGroup[] {
  if (!workspace) return [];

  const webKeys = new Set<string>([...workspace.additionalSections, ...workspace.aiModules].map(item => item.key));
  return navigationGroups.map((group: WorkspaceNavigationGroup) => ({
    title: group.title,
    items: group.items.filter(item => {
      if (item.kind === 'notifications') return true;
      if (item.kind === 'native') return workspace[item.key] != null;
      return webKeys.has(item.key);
    }),
  })).filter(group => group.items.length > 0);
}

export function searchText(value: string) {
  return value.trim().toLocaleLowerCase('ru-RU').replace(/ё/g, 'е');
}

export function getDockHome(workspace: Workspace | null): 'teamOverview' | 'home' | undefined {
  if (workspace?.teamOverview && workspace.account?.teamHome) return 'teamOverview';
  if (workspace?.additionalSections.some(item => item.key === 'home')) return 'home';
}

export function searchWorkspaceNavigation(groups: readonly WorkspaceNavigationGroup[], query: string) {
  const search = searchText(query);
  if (!search) return groups;

  return groups.map(group => ({
    ...group,
    items: group.items.filter(item => searchText(item.title).includes(search)),
  })).filter(group => group.items.length > 0);
}
