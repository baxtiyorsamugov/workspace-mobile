const regionalNames = [
  ['Қорақалпоғистон Республикаси', ['qoraqalpogiston', 'қорақалпоғистон']],
  ['Андижон вилояти', ['andijon', 'андижон']],
  ['Бухоро вилояти', ['buxoro', 'бухоро']],
  ['Фарғона вилояти', ['fargona', 'фарғона']],
  ['Жиззах вилояти', ['jizzax', 'жиззах']],
  ['Наманган вилояти', ['namangan', 'наманган']],
  ['Навоий вилояти', ['navoiy', 'навоий']],
  ['Қашқадарё вилояти', ['qashqadaryo', 'қашқадарё']],
  ['Самарқанд вилояти', ['samarqand', 'самарқанд']],
  ['Сирдарё вилояти', ['sirdaryo', 'сирдарё']],
  ['Сурхондарё вилояти', ['surxondaryo', 'сурхондарё']],
  ['Тошкент шаҳри', ['toshkent shahar', 'toshkent shahri', 'тошкент шаҳ']],
  ['Тошкент вилояти', ['toshkent viloyat', 'тошкент вилоят']],
  ['Хоразм вилояти', ['xorazm', 'хоразм']],
] as const;

export const hisobotRegions = regionalNames.map(([name]) => name);
type HisobotRegion = (typeof hisobotRegions)[number];
export type HisobotScope = 'central' | 'hudud';

export type BotDepartment = { id: string; name: string; code: string; parentId: string; scope: 'central' | 'regional' };
export type BotDescriptor = { key: string; label: string; connected: boolean };
export type BotPerson = {
  userId: string; username: string; fullName: string; jobTitle: string; departmentId: string;
  telegramId: string | null; verified: boolean; botKeys: string[]; revision: number;
  hisobotScope: HisobotScope | null; hisobotRegion: string | null; hisobotReportRequired: boolean; hisobotManager: boolean;
};
export type BotRegistry = { bots: BotDescriptor[]; people: BotPerson[] };
export type BotDraft = {
  telegramId: string; botKeys: string[]; hisobotScope: HisobotScope; hisobotRegion: string;
  hisobotReportRequired: boolean; hisobotManager: boolean;
};

const text = (value: unknown) => typeof value === 'string' ? value : '';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const botKey = /^[a-z0-9_]+$/;
const telegramId = /^[1-9][0-9]{0,15}$/;
const matchText = (value: string) => value.toLocaleLowerCase('ru').replace(/[’ʻ‘`']/g, '').replace(/[_-]/g, ' ');

export function canManageBotAccess(role: unknown, adminMode: unknown, view: boolean, manage: boolean) {
  return view && adminMode !== false && (role === 'superadmin' || (role === 'admin' && manage));
}

export function readBotDepartments(value: unknown) {
  if (!Array.isArray(value)) return new Map<string, BotDepartment>();
  const departments = new Map<string, BotDepartment>();
  for (const item of value) {
    if (typeof item?.id !== 'string' || typeof item?.name !== 'string' || (item.scope !== 'central' && item.scope !== 'regional')) continue;
    departments.set(item.id, { id: item.id, name: item.name, code: text(item.code), parentId: text(item.parentId), scope: item.scope });
  }
  return departments;
}

export function readBotPerson(value: unknown): BotPerson {
  const person = value as Record<string, unknown> | null;
  if (!person || typeof person.userId !== 'string' || !uuid.test(person.userId) || typeof person.username !== 'string' ||
      typeof person.fullName !== 'string' || typeof person.revision !== 'number' ||
      !Number.isSafeInteger(person.revision) || person.revision < 0 || !Array.isArray(person.botKeys) ||
      person.botKeys.some(key => typeof key !== 'string' || !botKey.test(key)) || new Set(person.botKeys).size !== person.botKeys.length) {
    throw new Error('Invalid Telegram access record');
  }
  return {
    userId: person.userId, username: person.username, fullName: person.fullName, revision: person.revision,
    jobTitle: text(person.jobTitle), departmentId: text(person.departmentId),
    telegramId: text(person.telegramId) || null, verified: person.verified === true,
    botKeys: person.botKeys, hisobotScope: person.hisobotScope === 'central' || person.hisobotScope === 'hudud' ? person.hisobotScope : null,
    hisobotRegion: text(person.hisobotRegion) || null, hisobotReportRequired: person.hisobotReportRequired !== false,
    hisobotManager: person.hisobotManager === true,
  };
}

export function readBotRegistry(value: unknown): BotRegistry {
  const item = value as { bots?: unknown; people?: unknown } | null;
  if (!Array.isArray(item?.bots) || !Array.isArray(item?.people)) throw new Error('Invalid Telegram access registry');
  const bots = item.bots.map(bot => {
    if (typeof bot?.key !== 'string' || !botKey.test(bot.key) || typeof bot.label !== 'string') throw new Error('Invalid bot descriptor');
    return { key: bot.key, label: bot.label, connected: bot.connected === true };
  });
  return { bots, people: item.people.map(readBotPerson) };
}

export function botDepartmentRegion(department: BotDepartment | undefined, departments: ReadonlyMap<string, BotDepartment>): HisobotRegion | undefined {
  if (department?.scope !== 'regional') return undefined;
  const visited = new Set<string>();
  while (department && !visited.has(department.id)) {
    visited.add(department.id);
    const candidate = matchText(department.name + ' ' + department.code);
    const region = regionalNames.find(([, aliases]) => aliases.some(alias => candidate.includes(alias)));
    if (region) return region[0];
    department = departments.get(department.parentId);
  }
}

export function botDraft(person: BotPerson): BotDraft {
  return {
    telegramId: person.telegramId ?? '', botKeys: person.botKeys,
    hisobotScope: person.hisobotScope ?? 'central', hisobotRegion: person.hisobotRegion ?? '',
    hisobotReportRequired: person.hisobotReportRequired, hisobotManager: person.hisobotManager,
  };
}

export function botAccessUpdate(person: BotPerson, draft: BotDraft, departments: ReadonlyMap<string, BotDepartment>) {
  const department = departments.get(person.departmentId);
  const hasHisobot = draft.botKeys.includes('hisobot');
  const scope = department ? department.scope === 'regional' ? 'hudud' : 'central' : draft.hisobotScope;
  const region = botDepartmentRegion(department, departments) ?? draft.hisobotRegion;
  return {
    telegramId: draft.telegramId.trim() || null, botKeys: draft.botKeys,
    hisobotScope: hasHisobot ? scope : null, hisobotRegion: hasHisobot && scope === 'hudud' ? region || null : null,
    hisobotReportRequired: hasHisobot ? draft.hisobotReportRequired : true,
    hisobotManager: hasHisobot && draft.hisobotManager, expectedRevision: person.revision,
  } as const;
}

export type BotAccessUpdate = ReturnType<typeof botAccessUpdate>;

export function botDraftError(update: BotAccessUpdate) {
  if (update.botKeys.length && !update.telegramId) return 'Укажите Telegram ID перед выдачей доступа к ботам.';
  if (update.telegramId && !telegramId.test(update.telegramId)) return 'Введите от 1 до 16 цифр. Первая цифра должна быть от 1 до 9.';
  if (update.hisobotScope === 'hudud' && !hisobotRegions.some(name => name === update.hisobotRegion)) return 'Выберите регион для AI Hisobot.';
  return '';
}

export function botChanges(person: BotPerson, update: BotAccessUpdate) {
  return person.telegramId !== update.telegramId || person.botKeys.length !== update.botKeys.length ||
    update.botKeys.some(key => !person.botKeys.includes(key)) ||
    (update.botKeys.includes('hisobot') && (
      person.hisobotScope !== update.hisobotScope || (person.hisobotRegion || null) !== update.hisobotRegion ||
      person.hisobotReportRequired !== update.hisobotReportRequired || person.hisobotManager !== update.hisobotManager
    )) || Boolean(person.telegramId && !person.verified);
}
