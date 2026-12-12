import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agendaDays, calendarDay, calendarMonth, readCalendarEvents } from '../src/calendar.ts';

const start = '2026-12-01T00:00:00+05:00';
const end = '2026-12-02T00:00:00+05:00';
const event = (id, fields = {}) => ({
  id, title: id, status: 'scheduled', startsAt: start, endsAt: end, allDay: true, ...fields,
});

test('uses Tashkent midnight and puts a multi-day event in each covered day of the selected month', () => {
  const month = calendarMonth(Date.parse(start));
  const events = readCalendarEvents([
    event('first', { startsAt: '2026-11-30T00:00:00+05:00' }),
    event('second', { startsAt: '2026-12-01T23:00:00+05:00', endsAt: '2026-12-02T01:00:00+05:00', allDay: false }),
    event('previous', { startsAt: '2026-11-29T00:00:00+05:00', endsAt: start }),
  ]);
  const days = agendaDays(events, month, 'scheduled', 'me');
  assert.deepEqual(days.map(group => group.day), [calendarDay(Date.parse(start)), calendarDay(Date.parse(end))]);
  assert.deepEqual(days.map(group => group.data.map(item => item.id)), [['first', 'second'], ['second']]);
});

test('includes organizers and invitees in personal events and keeps cancellations separate', () => {
  const month = calendarMonth(Date.parse(start));
  const events = readCalendarEvents([
    event('invited', { attendees: [{ userId: 'me', status: 'declined' }] }),
    event('mine', { organizerUserId: 'me' }),
    event('other', { organizerUserId: 'someone' }),
    event('cancelled', { organizerUserId: 'me', status: 'cancelled' }),
  ]);
  assert.deepEqual(agendaDays(events, month, 'mine', 'me')[0].data.map(item => item.id), ['invited', 'mine']);
  assert.deepEqual(agendaDays(events, month, 'cancelled', 'me')[0].data.map(item => item.id), ['cancelled']);
  assert.equal(agendaDays(events, month, 'mine', '').length, 0);
});

test('distinguishes a missing calendar feed and ignores entries with invalid time ranges', () => {
  assert.equal(readCalendarEvents(undefined), null);
  assert.deepEqual(readCalendarEvents([]), []);
  assert.deepEqual(readCalendarEvents([null, event('zero', { endsAt: start }), event('bad', { startsAt: 'invalid' })]), []);
});
