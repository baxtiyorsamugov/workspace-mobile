import type { CreationPerson } from './CreationFields';

export type ZoomAccess = {
  canCreate: boolean;
  canEdit: boolean;
  viewerId: string;
  people: readonly CreationPerson[];
};

export const zoomStatuses = {
  provisioning: 'Создаётся', scheduled: 'Запланирована', cancellation_pending: 'Отменяется',
  cancelled: 'Отменена', failed: 'Не создана',
} as const;

type ZoomStatus = keyof typeof zoomStatuses;
export type ZoomMeeting = {
  id: string;
  topic: string;
  description: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  status: ZoomStatus;
  organizerId: string;
  organizerName: string;
  participants: string[];
  joinUrl: string | null;
  passcode: string;
  canEdit: boolean;
  canCancel: boolean;
};

export type ZoomRegistry = {
  configured: boolean;
  timezone: string;
  bookingHorizonDays: number;
  meetings: ZoomMeeting[];
};

export type ZoomDraft = {
  topic: string; description: string; startsAt: string; durationMinutes: number; participantIds: string[];
};

type BusyInterval = { start: number; end: number; meetingId?: string };
export type ZoomAvailability = { synced: boolean; intervals: BusyInterval[] };

const string = (value: unknown) => typeof value === 'string' ? value : '';

export function zoomJoinLink(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048 || /[\x00-\x20\x7f]/.test(value)) return null;
  try {
    const url = new URL(value);
    const trusted = ['zoom.us', 'zoom.com', 'zoomgov.com'].some(domain =>
      url.hostname === domain || url.hostname.endsWith('.' + domain));
    return url.protocol === 'https:' && trusted && !url.username && !url.password && !url.port &&
      /^\/(?:j\/\d{9,11}|wc\/(?:join|j)\/\d{9,11})\/?$/.test(url.pathname) ? url.href : null;
  } catch {
    return null;
  }
}

export function readZoomMeeting(value: unknown): ZoomMeeting {
  const meeting = value as Record<string, unknown> | null;
  if (!meeting || typeof meeting.id !== 'string' || !meeting.id || typeof meeting.topic !== 'string' ||
      typeof meeting.startsAt !== 'string' || typeof meeting.endsAt !== 'string' ||
      !Number.isFinite(Date.parse(meeting.startsAt)) || Date.parse(meeting.endsAt) <= Date.parse(meeting.startsAt) ||
      !Number.isFinite(Date.parse(meeting.endsAt)) ||
      typeof meeting.durationMinutes !== 'number' || !Number.isInteger(meeting.durationMinutes) ||
      typeof meeting.status !== 'string' || !Object.hasOwn(zoomStatuses, meeting.status)) {
    throw new Error('Invalid Workspace Zoom meeting');
  }
  return {
    id: meeting.id, topic: meeting.topic, description: string(meeting.description),
    startsAt: meeting.startsAt, endsAt: meeting.endsAt, durationMinutes: meeting.durationMinutes,
    status: meeting.status as ZoomStatus, organizerId: string(meeting.organizerUserId), organizerName: string(meeting.organizerName),
    participants: Array.isArray(meeting.participantIds) ? meeting.participantIds.filter(id => typeof id === 'string') : [],
    joinUrl: zoomJoinLink(meeting.joinUrl), passcode: string(meeting.passcode),
    canEdit: meeting.canEdit === true, canCancel: meeting.canCancel === true,
  };
}

export function readZoomRegistry(value: unknown): ZoomRegistry {
  const item = value as Partial<ZoomRegistry> | null;
  if (typeof item?.configured !== 'boolean' || !Array.isArray(item.meetings) ||
      typeof item.bookingHorizonDays !== 'number' || item.bookingHorizonDays < 0 ||
      !Number.isInteger(item.bookingHorizonDays) || typeof item.timezone !== 'string' || !item.timezone) {
    throw new Error('Invalid Workspace Zoom schedule');
  }
  new Intl.DateTimeFormat('en', { timeZone: item.timezone });
  return { configured: item.configured, timezone: item.timezone, bookingHorizonDays: item.bookingHorizonDays,
    meetings: item.meetings.map(readZoomMeeting) };
}

export function readZoomAvailability(value: unknown): ZoomAvailability {
  const item = value as { intervals?: unknown; configured?: unknown; hostCalendarSynced?: unknown } | null;
  if (!Array.isArray(item?.intervals)) throw new Error('Invalid Zoom availability');
  const intervals = item.intervals.map(entry => {
    const start = Date.parse(string(entry?.startsAt));
    const end = Date.parse(string(entry?.endsAt));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('Invalid Zoom interval');
    return { start, end, meetingId: string(entry?.meetingId) || undefined };
  });
  return { synced: item.configured === true && item.hostCalendarSynced === true, intervals };
}

function wallParts(time: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(time);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return { year: part('year'), month: part('month'), day: part('day'), hour: part('hour'), minute: part('minute') };
}

export function zoomLocalFields(time: number, zone: string) {
  const { year, month, day, hour, minute } = wallParts(time, zone);
  return { date: day + '.' + month + '.' + year, time: hour + ':' + minute, day: year + '-' + month + '-' + day };
}

export function zoomStartsAt(date: string, time: string, zone: string): number | null {
  const match = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(date + ' ' + time);
  if (!match) return null;
  const [, day, month, year, hour, minute] = match.map(Number);
  if (year < 100 || hour > 23 || minute > 59 || minute % 15 !== 0) return null;
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const asWall = (instant: number) => {
    const fields = wallParts(instant, zone);
    return Date.UTC(Number(fields.year), Number(fields.month) - 1, Number(fields.day), Number(fields.hour), Number(fields.minute));
  };
  let candidate = wall - (asWall(wall) - wall);
  if (asWall(candidate) !== wall) candidate -= asWall(candidate) - wall;
  const fields = zoomLocalFields(candidate, zone);
  return fields.date === date && fields.time === time ? candidate : null;
}

export function zoomSlotBusy(intervals: readonly BusyInterval[], start: number, end: number, ignore?: string) {
  return intervals.some(interval => (!ignore || interval.meetingId !== ignore) && interval.start < end && interval.end > start);
}

export function zoomSchedule(meetings: readonly ZoomMeeting[], scope: 'upcoming' | 'history', now: number) {
  return meetings.filter(meeting => meeting.status !== 'failed' &&
    (scope === 'upcoming') === (meeting.status !== 'cancelled' && Date.parse(meeting.endsAt) >= now))
    .sort((first, second) => (scope === 'upcoming' ? 1 : -1) * (Date.parse(first.startsAt) - Date.parse(second.startsAt)));
}
