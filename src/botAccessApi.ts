import { request } from './api';
import { readBotPerson, readBotRegistry, type BotAccessUpdate } from './botAccess';

const route = '/telegram-access';

export function loadBotAccess(origin: string, token: string) {
  return request(origin, route, {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', cache: 'no-store',
  }, async response => readBotRegistry(await response.json()));
}

export function saveBotAccess(origin: string, token: string, userId: string, update: BotAccessUpdate) {
  return request(origin, route + '/' + encodeURIComponent(userId), {
    method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(update), redirect: 'error', cache: 'no-store',
  }, async response => {
    const person = readBotPerson(await response.json());
    if (person.userId !== userId || person.revision <= update.expectedRevision) throw new Error('Unexpected Telegram access update');
    return person;
  });
}
