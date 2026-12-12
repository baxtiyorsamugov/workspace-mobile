import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readZoomMeeting, zoomJoinLink, zoomLocalFields, zoomSchedule, zoomSlotBusy, zoomStartsAt } from '../src/zoomMeetings.ts';

test('accepts Zoom meeting URLs and blocks arbitrary hosts, credentials and paths', () => {
  assert.equal(zoomJoinLink('https://us02web.zoom.us/j/123456789?pwd=secret'), 'https://us02web.zoom.us/j/123456789?pwd=secret');
  assert.equal(zoomJoinLink('https://zoomgov.com/wc/join/1234567890'), 'https://zoomgov.com/wc/join/1234567890');
  for (const url of [
    'http://zoom.us/j/123456789', 'https://zoom.us:4430/j/123456789', 'https://zoom.us.example.test/j/123456789',
    'https://name@zoom.us/j/123456789', 'https://zoom.us/signin', 'https://zoom.us/j/1234',
  ]) assert.equal(zoomJoinLink(url), null);
});

test('interprets quarter-hour slots in the office zone and rejects invalid wall times', () => {
  const instant = zoomStartsAt('12.12.2026', '09:30', 'Asia/Tashkent');
  assert.equal(new Date(instant).toISOString(), '2026-12-12T04:30:00.000Z');
  assert.deepEqual(zoomLocalFields(instant, 'Asia/Tashkent'), { date: '12.12.2026', time: '09:30', day: '2026-12-12' });
  assert.equal(zoomStartsAt('31.11.2026', '09:30', 'Asia/Tashkent'), null);
  assert.equal(zoomStartsAt('12.12.2026', '09:32', 'Asia/Tashkent'), null);
  assert.equal(zoomStartsAt('08.03.2026', '02:30', 'America/New_York'), null);
});

test('allows adjacent meetings and ignores the original booking during edits', () => {
  const intervals = [{ start: 30, end: 60, meetingId: 'old' }, { start: 90, end: 120 }];
  assert.equal(zoomSlotBusy(intervals, 20, 30), false);
  assert.equal(zoomSlotBusy(intervals, 25, 40), true);
  assert.equal(zoomSlotBusy(intervals, 25, 40, 'old'), false);
  assert.equal(zoomSlotBusy(intervals, 75, 95, 'old'), true);
});

test('moves cancelled bookings to history and keeps private join data absent', () => {
  const now = Date.parse('2026-12-12T10:00:00Z');
  const fixture = { id: 'original', topic: 'Встреча', startsAt: '2026-12-12T11:00:00Z',
    endsAt: '2026-12-12T12:00:00Z', durationMinutes: 60, status: 'scheduled' };
  const upcoming = readZoomMeeting(fixture);
  const cancelled = readZoomMeeting({ ...fixture, id: 'cancelled', status: 'cancelled' });
  assert.deepEqual(zoomSchedule([cancelled, upcoming], 'upcoming', now).map(item => item.id), ['original']);
  assert.deepEqual(zoomSchedule([cancelled, upcoming], 'history', now).map(item => item.id), ['cancelled']);
  assert.equal(upcoming.joinUrl, null);
  assert.equal(upcoming.canCancel, false);
});
