import { request } from './api';
import { readZoomAvailability, readZoomMeeting, readZoomRegistry, type ZoomDraft } from './zoomMeetings';

const path = '/zoom-meetings';
const headers = (token: string) => ({ Authorization: 'Bearer ' + token });

export function loadZoomRegistry(origin: string, token: string) {
  return request(origin, path, { headers: headers(token) }, async response => readZoomRegistry(await response.json()));
}

export function loadZoomAvailability(origin: string, token: string, day: string) {
  return request(origin, path + '/availability?day=' + encodeURIComponent(day), { headers: headers(token) },
    async response => readZoomAvailability(await response.json()), 45_000);
}

export function saveZoomMeeting(origin: string, token: string, draft: ZoomDraft, id?: string) {
  return request(origin, id ? path + '/' + encodeURIComponent(id) : path, {
    method: id ? 'PATCH' : 'POST', headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  }, async response => {
    const meeting = readZoomMeeting(await response.json());
    if (id && meeting.id !== id) throw new Error('Unexpected Workspace Zoom meeting');
    return meeting;
  }, 60_000);
}

export function cancelZoomMeeting(origin: string, token: string, id: string) {
  return request(origin, path + '/' + encodeURIComponent(id) + '/cancel', { method: 'POST', headers: headers(token) },
    async response => {
      const meeting = readZoomMeeting(await response.json());
      if (meeting.id !== id || meeting.status !== 'cancelled') throw new Error('Unexpected Workspace Zoom cancellation');
      return meeting;
    }, 60_000);
}
