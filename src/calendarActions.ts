import { request } from './api';
import { readCalendarEvent, type Attendance } from './calendar';

export type CalendarAction = Exclude<Attendance, 'pending'> | 'cancel';

export function applyCalendarAction(origin: string, token: string, id: string, action: CalendarAction) {
  const cancel = action === 'cancel';
  return request(origin, '/calendar/events/' + encodeURIComponent(id) + (cancel ? '/cancel' : '/response'), {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, ...(cancel ? {} : { 'Content-Type': 'application/json' }) },
    body: cancel ? undefined : JSON.stringify({ status: action }),
  }, async response => {
    const event = readCalendarEvent(await response.json());
    if (event?.id !== id || (cancel ? event.status !== 'cancelled' : event.attendance !== action)) {
      throw new Error('Invalid Workspace calendar response');
    }
    return event;
  });
}
