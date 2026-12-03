import { request } from './api';
import type { CreationPerson } from './CreationFields';
import { uploadPaymentFiles, type PaymentDraftFile } from './paymentUpload';
import { readPaymentDetail, type Payment } from './payments';

export const paymentCategories = ['Мероприятия', 'Гонорары', 'Зарплаты', 'Перелеты', 'Оплата за услуги', 'Другие'] as const;
export type PaymentCategory = typeof paymentCategories[number];
export const paymentCurrencies = ['UZS', 'USD', 'EUR'] as const;
type Currency = typeof paymentCurrencies[number];

export type Choice = { id: string; title: string };
type ProjectChoice = Choice & { code: string };
type StreamChoice = Choice & { projectId: string };
type ItemChoice = StreamChoice & { workstreamId: string };
type EventChoice = Choice & {
  endsAt: string; projectId: string | null; workstreamId: string | null; projectItemId: string | null;
};
export type PaymentTargets = {
  projects: ProjectChoice[];
  workstreams: StreamChoice[];
  items: ItemChoice[];
  budgetArticles: StreamChoice[];
};
export type PaymentCreator = { viewerId: string; people: CreationPerson[]; events: EventChoice[] };

export type NewPayment = {
  requestId: string; title: string; amount: number; currency: Currency; purpose: string;
  paymentPurpose: PaymentCategory | null; responsibleUserId: string | null;
  requestPriority: 'normal' | 'urgent'; deadline: string | null; comment: string;
  projectId: string | null; workstreamId: string | null; projectItemId: string | null;
  budgetArticleId: string | null; calendarEventId: string | null;
  sourceAccount: string; destinationAccount: string;
};

function validChoice(row: unknown): row is Choice {
  const value = row as Partial<Choice> | null;
  return typeof value?.id === 'string' && typeof value.title === 'string';
}

function entries(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Invalid payment choices response');
  return value;
}

function scoped(row: unknown): row is StreamChoice {
  return validChoice(row) && typeof (row as Partial<StreamChoice>).projectId === 'string';
}

export function loadPaymentTargets(origin: string, token: string): Promise<PaymentTargets> {
  return request(origin, '/project-hub/payment-targets', {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => {
    const data = await response.json();
    return {
      projects: entries(data?.projects).filter((row): row is ProjectChoice =>
        validChoice(row) && typeof (row as Partial<ProjectChoice>).code === 'string'),
      workstreams: entries(data?.workstreams).filter(scoped),
      items: entries(data?.items).filter((row): row is ItemChoice =>
        scoped(row) && typeof (row as Partial<ItemChoice>).workstreamId === 'string'),
      budgetArticles: data?.budgetArticles == null ? [] : entries(data.budgetArticles).filter(scoped),
    };
  });
}

export function paymentEvents(value: unknown): EventChoice[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const row = entry as Partial<EventChoice> & { status?: string; eventType?: string; canEdit?: boolean } | null;
    if (!row || typeof row.id !== 'string' || typeof row.title !== 'string' || row.status !== 'scheduled' || row.canEdit !== true
      || (row.eventType !== 'general' && row.eventType !== 'meeting') || typeof row.endsAt !== 'string') return [];
    return [{
      id: row.id, title: row.title, endsAt: row.endsAt,
      projectId: typeof row.projectId === 'string' ? row.projectId : null,
      workstreamId: typeof row.workstreamId === 'string' ? row.workstreamId : null,
      projectItemId: typeof row.projectItemId === 'string' ? row.projectItemId : null,
    }];
  });
}

export function parsePaymentDeadline(value: string): Date | null {
  const parts = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(value.trim());
  if (!parts) return null;
  const [, day, month, year, hour, minute] = parts.map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    && date.getHours() === hour && date.getMinutes() === minute ? date : null;
}

export async function submitNewPayment(
  origin: string, token: string, payload: NewPayment, files: readonly PaymentDraftFile[],
): Promise<Payment> {
  if (files.length) return readPaymentDetail(await uploadPaymentFiles(origin, token, payload, files), payload.requestId);
  return request(origin, '/approval-requests/submit', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, async response => readPaymentDetail(await response.json(), payload.requestId));
}
