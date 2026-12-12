const dayLength = 86_400_000;

export const calendarTimeZone = 'Asia/Tashkent';
const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: calendarTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
});

export type Attendance = 'accepted' | 'pending' | 'declined';
export type CalendarEvent = {
  id: string;
  title: string;
  description: string;
  location: string;
  eventType: string;
  start: number;
  end: number;
  allDay: boolean;
  status: 'scheduled' | 'cancelled';
  organizerId: string;
  attendees: { userId: string; status: Attendance }[];
  attendance: Attendance | null;
  canRespond: boolean;
  canEdit: boolean;
};

export type Calendar = {
  events: CalendarEvent[] | null;
  viewerId: string;
  people: ReadonlyMap<string, string>;
  canEdit: boolean;
};

export type CalendarFilter = 'scheduled' | 'mine' | 'cancelled';

function isAttendance(value: unknown): value is Attendance {
  return value === 'accepted' || value === 'pending' || value === 'declined';
}

export function readCalendarEvent(value: unknown): CalendarEvent | null {
  if (typeof value !== 'object' || value === null) return null;
  const event = value as Record<string, unknown>;
  const start = typeof event.startsAt === 'string' ? Date.parse(event.startsAt) : NaN;
  const end = typeof event.endsAt === 'string' ? Date.parse(event.endsAt) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start ||
      typeof event.id !== 'string' || !event.id || typeof event.title !== 'string' ||
      (event.status !== 'scheduled' && event.status !== 'cancelled')) return null;

  const attendees: CalendarEvent['attendees'] = [];
  if (Array.isArray(event.attendees)) {
    for (const person of event.attendees as Array<{ userId?: unknown; status?: unknown } | null>) {
      if (typeof person?.userId === 'string' && isAttendance(person.status)) {
        attendees.push({ userId: person.userId, status: person.status });
      }
    }
  }
  return {
    id: event.id, title: event.title, start, end, attendees, status: event.status,
    description: typeof event.description === 'string' ? event.description : '',
    location: typeof event.location === 'string' ? event.location : '',
    eventType: typeof event.eventType === 'string' ? event.eventType : 'general',
    organizerId: typeof event.organizerUserId === 'string' ? event.organizerUserId : '',
    allDay: event.allDay === true, canRespond: event.canRespond === true, canEdit: event.canEdit === true,
    attendance: isAttendance(event.currentUserAttendanceStatus) ? event.currentUserAttendanceStatus : null,
  };
}

export function readCalendarEvents(value: unknown) {
  return Array.isArray(value) ? value.map(readCalendarEvent).filter(event => event !== null) : null;
}

// Use UTC day numbers for local calendar dates, including the exclusive event end.
export function calendarDay(instant: number) {
  const parts = localDate.formatToParts(instant);
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day'));
}

export function calendarMonth(instant: number) {
  const date = new Date(calendarDay(instant));
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export function shiftCalendarMonth(month: number, amount: number) {
  const date = new Date(month);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 1);
}

export function agendaDays(events: readonly CalendarEvent[], month: number, filter: CalendarFilter, viewerId: string) {
  const nextMonth = shiftCalendarMonth(month, 1);
  const days = new Map<number, CalendarEvent[]>();
  const sorted = events.filter(event => {
    if (filter === 'cancelled') return event.status === 'cancelled';
    return event.status === 'scheduled' && (filter !== 'mine' ||
      Boolean(viewerId && (event.organizerId === viewerId || event.attendance ||
        event.attendees.some(person => person.userId === viewerId))));
  }).sort((first, second) => first.start - second.start || first.title.localeCompare(second.title, 'ru'));

  for (const event of sorted) {
    const firstDay = Math.max(month, calendarDay(event.start));
    const lastDay = Math.min(nextMonth - dayLength, calendarDay(event.end - 1));
    for (let day = firstDay; day <= lastDay; day += dayLength) {
      const group = days.get(day) ?? [];
      group.push(event);
      days.set(day, group);
    }
  }
  return [...days.entries()].sort(([first], [second]) => first - second)
    .map(([day, data]) => ({ key: String(day), day, data }));
}
