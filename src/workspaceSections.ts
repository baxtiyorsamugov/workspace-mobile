import type { AiModule } from './aiModules';

export const workspaceSectionGroups = [
  { title: 'Рабочее пространство', sections: [
    { key: 'home', title: 'Главная', icon: 'house', description: 'Рабочий день и личная сводка' },
    { key: 'calendar', title: 'Календарь', icon: 'calendar', description: 'События и встречи' },
    { key: 'assistant', title: 'Ассистент', icon: 'sparkles', description: 'Диалоги и подготовка рабочих действий' },
    { key: 'settings', title: 'Настройки', icon: 'gearshape', description: 'Профиль, вход и настройки аккаунта' },
    { key: 'support', title: 'Поддержка', icon: 'questionmark.circle', description: 'Сообщения об ошибках и предложения' },
  ] },
  { title: 'Документы и связь', sections: [
    { key: 'incoming_letters', title: 'Входящие письма', icon: 'tray', description: 'Письма, поручения и исполнение' },
    { key: 'mail', title: 'Почта', icon: 'envelope', description: 'Рабочие письма и вложения' },
    { key: 'zoom_meetings', title: 'Zoom-конференции', icon: 'video', description: 'Создание и просмотр встреч' },
    { key: 'telegram_access', title: 'Доступ к ботам', icon: 'person.badge.key', description: 'Подключение и права в Telegram' },
  ] },
  { title: 'Организация', sections: [
    { key: 'trip_approvals', title: 'Поездки', icon: 'airplane', description: 'Служебные поездки и согласование' },
    { key: 'leave_approvals', title: 'Отпуска', icon: 'sun.max', description: 'Заявки на отпуск' },
    { key: 'absences', title: 'Отсутствия', icon: 'clock', description: 'Учёт отсутствий и согласование' },
    { key: 'hr', title: 'HR', icon: 'person.text.rectangle', description: 'Кадровые документы и процедуры' },
    { key: 'members', title: 'Работа с членами', icon: 'person.3', description: 'Члены организации и обращения' },
    { key: 'reference', title: 'Справочник', icon: 'book.closed', description: 'Партнёры, эксперты и шаблоны' },
  ] },
  { title: 'Проекты и аналитика', sections: [
    { key: 'projects', title: 'Список проектов', icon: 'list.bullet.rectangle', description: 'Карточки и реестр проектов' },
    { key: 'project_funding', title: 'Проектные заявки', icon: 'doc.text', description: 'Заявки на финансирование и их этапы' },
    { key: 'survey_analytics', title: 'Аналитика опросов', icon: 'chart.bar', description: 'Результаты и отчёты по опросам' },
  ] },
] as const;

export type WorkspaceSection = (typeof workspaceSectionGroups)[number]['sections'][number];
export const workspaceSections = workspaceSectionGroups.flatMap(group => [...group.sections] as WorkspaceSection[]);

export type FullWorkspaceSectionKey = 'tasks' | 'payment_requests' | 'project_hub' | 'grants' | 'messenger'
  | 'team_overview' | 'employees' | 'feed' | 'notifications';
export type EmbeddedWorkspaceKey = AiModule['key'] | WorkspaceSection['key'] | FullWorkspaceSectionKey;
