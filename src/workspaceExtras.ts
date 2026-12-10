import { request } from './api';
import { workdayLabels } from './team';

export type MyWorkday = {
  status: keyof typeof workdayLabels;
  startsAt: string;
  endsAt: string;
};

async function readWorkday(response: Response): Promise<MyWorkday> {
  const data = await response.json();
  if (typeof data?.status !== 'string' || !Object.hasOwn(workdayLabels, data.status)
      || typeof data.schedule?.startsAt !== 'string' || typeof data.schedule?.endsAt !== 'string') {
    throw new Error('Invalid workday response');
  }
  return { status: data.status, startsAt: data.schedule.startsAt, endsAt: data.schedule.endsAt };
}

export function loadMyWorkday(origin: string, token: string) {
  return request(origin, '/workday/me', { headers: { Authorization: 'Bearer ' + token } }, readWorkday);
}

export function changeWorkday(origin: string, token: string, working: boolean) {
  return request(origin, working ? '/workday/finish' : '/workday/start',
    { method: 'POST', headers: { Authorization: 'Bearer ' + token } }, readWorkday);
}

export function changeAdministratorMode(origin: string, token: string, enabled: boolean) {
  return request(origin, '/auth/admin-mode', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  }, async () => undefined);
}

export type ExchangeRates = {
  date: string; stale: boolean;
  rates: { code: string; rate: number; change: number | null }[];
};

export type Weather = {
  stale: boolean; airStale: boolean;
  places: { id: string; region: string; city: string; temperature: number | null; feelsLike: number | null;
    windSpeed: number | null; humidity: number | null; aqi: number | null }[];
};

export type Release = { version: string; title: string; publishedAt: string; notes: string[] };
export type SupportStatus = { inbox: boolean; unread: number };

function number(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

export function loadExchangeRates(origin: string, token: string): Promise<ExchangeRates> {
  return request(origin, '/context/exchange-rates', { headers: { Authorization: 'Bearer ' + token } }, async response => {
    const data = await response.json();
    if (typeof data?.effectiveDate !== 'string' || !Array.isArray(data.rates)) throw new Error('Invalid exchange rates');
    const rates = data.rates.flatMap((item: { code?: unknown; rateUzs?: unknown; changeUzs?: unknown } | null) => {
      const rate = number(item?.rateUzs);
      return typeof item?.code === 'string' && rate !== null && rate > 0
        ? [{ code: item.code, rate, change: number(item.changeUzs) }] : [];
    });
    if (!rates.length) throw new Error('No exchange rates');
    return { date: data.effectiveDate, stale: data.stale === true, rates };
  }, 20_000);
}

export function loadWeather(origin: string, token: string): Promise<Weather> {
  return request(origin, '/context/weather', { headers: { Authorization: 'Bearer ' + token } }, async response => {
    const data = await response.json();
    if (!Array.isArray(data?.locations)) throw new Error('Invalid weather response');
    const places = data.locations.flatMap((place: {
      id?: unknown; region?: unknown; city?: unknown;
      weather?: { temperature?: unknown; feelsLike?: unknown; windSpeed?: unknown; humidity?: unknown } | null;
      air?: { usAqi?: unknown } | null;
    } | null) => typeof place?.id === 'string' && typeof place.region === 'string' && typeof place.city === 'string'
      ? [{
        id: place.id, region: place.region, city: place.city, temperature: number(place.weather?.temperature),
        feelsLike: number(place.weather?.feelsLike), windSpeed: number(place.weather?.windSpeed),
        humidity: number(place.weather?.humidity), aqi: number(place.air?.usAqi),
      }] : []);
    return { places, stale: data.weatherStale === true, airStale: data.airStale === true };
  }, 20_000);
}

export function loadReleases(origin: string, token: string): Promise<Release[]> {
  return request(origin, '/updates/releases', { headers: { Authorization: 'Bearer ' + token } }, async response => {
    const data: unknown = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid release list');
    return data.flatMap((item): Release[] => typeof item?.version === 'string' && typeof item.title === 'string'
      && typeof item.publishedAt === 'string' && Number.isFinite(Date.parse(item.publishedAt)) && Array.isArray(item.notes)
      ? [{ version: item.version, title: item.title, publishedAt: item.publishedAt,
        notes: item.notes.filter((note: unknown): note is string => typeof note === 'string') }] : [])
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  });
}

export function loadSupportStatus(origin: string, token: string): Promise<SupportStatus> {
  return request(origin, '/support-requests', { headers: { Authorization: 'Bearer ' + token } }, async response => {
    const data = await response.json();
    if (data?.mode !== 'inbox' && data?.mode !== 'support') throw new Error('Invalid support status');
    return { inbox: data.mode === 'inbox', unread: Number.isSafeInteger(data.unreadResponseCount) ? data.unreadResponseCount : 0 };
  });
}
