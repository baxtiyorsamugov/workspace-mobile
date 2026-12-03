import { request } from './api';

type PaymentAction = {
  action: string;
  createdAt: string;
  actorUserId: string;
  nodeKey: string;
  comment: string | null;
};
type PaymentStage = { key: string; label: string; canAct: boolean };

export const paymentDecisions = {
  approve: { label: 'Согласовать', confirm: 'Подтвердить согласование', reasonRequired: false },
  return: { label: 'Вернуть', confirm: 'Подтвердить возврат', reasonRequired: true },
  reject: { label: 'Отклонить', confirm: 'Подтвердить отклонение', reasonRequired: true },
  clarify: { label: 'Запросить уточнение', confirm: 'Отправить запрос', reasonRequired: false },
} as const;
export type PaymentDecision = keyof typeof paymentDecisions;

export type PaymentAttachment = { id: string; fileName: string; documentRole: 'primary' | 'additional' | 'general' };

export type Payment = {
  attachments?: PaymentAttachment[];
  id: string;
  number: string;
  title: string;
  amount: number;
  currency: string;
  statusLabel: string;
  stageLabel: string;
  purpose: string;
  status: string | null;
  workflowId: string | null;
  requesterId: string | null;
  createdAt: string | null;
  activeStages: PaymentStage[];
  actions: PaymentAction[];
};

export type PaymentArchive = 'completed' | 'cancelled';
export type PaymentArchivePage = { items: Payment[]; nextOffset: number | null };

type PaymentSummary = Omit<Payment, 'status' | 'workflowId' | 'requesterId' | 'createdAt' | 'activeStages' | 'actions'>;

function isPayment(value: unknown): value is PaymentSummary {
  if (!value || typeof value !== 'object') return false;
  const payment = value as Record<string, unknown>;
  return typeof payment.id === 'string' && typeof payment.number === 'string' &&
    typeof payment.title === 'string' && typeof payment.amount === 'number' &&
    Number.isSafeInteger(payment.amount) && typeof payment.currency === 'string' &&
    typeof payment.statusLabel === 'string' && typeof payment.stageLabel === 'string' &&
    typeof payment.purpose === 'string';
}

export function readPayments(value: unknown): Payment[] {
  if (!Array.isArray(value) || !value.every(isPayment)) {
    throw new Error('Invalid Workspace payment response');
  }

  return value.map(item => {
    const { id, number, title, amount, currency, statusLabel, stageLabel, purpose } = item;
    const { status, workflowId, requesterId, createdAt, activeStages, actions } = item as Partial<Payment>;
    return {
      id, number, title, amount, currency, statusLabel, stageLabel, purpose,
      status: typeof status === 'string' ? status : null,
      workflowId: typeof workflowId === 'string' ? workflowId : null,
      requesterId: typeof requesterId === 'string' ? requesterId : null,
      createdAt: typeof createdAt === 'string' ? createdAt : null,
      activeStages: Array.isArray(activeStages) ? activeStages
        .filter(stage => stage && typeof stage.key === 'string' && typeof stage.label === 'string')
        .map(({ key, label, canAct }) => ({ key, label, canAct: canAct === true })) : [],
      actions: Array.isArray(actions) ? actions
        .filter(event => event && typeof event.action === 'string' &&
          typeof event.createdAt === 'string' && typeof event.actorUserId === 'string' &&
          typeof event.nodeKey === 'string')
        .map(({ action, createdAt, actorUserId, nodeKey, comment }) => ({
          action, createdAt, actorUserId, nodeKey, comment: typeof comment === 'string' ? comment : null,
        })) : [],
    };
  });
}

function readPayment(value: unknown, id: string): Payment {
  const [payment] = readPayments([value]);
  if (payment.id !== id) throw new Error('Invalid Workspace payment identifier');
  return payment;
}

export function readPaymentDetail(data: unknown, id: string): Payment {
  const value = data as { request?: unknown; attachments?: unknown } | null;
  const payment = readPayment(value?.request, id);
  const attachments = Array.isArray(value?.attachments) ? value.attachments.flatMap((entry: unknown) => {
    const file = entry as Partial<PaymentAttachment> | null;
    if (typeof file?.id !== 'string' || typeof file.fileName !== 'string') return [];
    return [{ id: file.id, fileName: file.fileName,
      documentRole: file.documentRole === 'primary' || file.documentRole === 'additional'
        ? file.documentRole : 'general' as const }];
  }) : undefined;
  return { ...payment, attachments };
}

export function loadPaymentDetail(origin: string, token: string, id: string): Promise<Payment> {
  return request(origin, '/approval-requests/' + encodeURIComponent(id), {
    headers: { Authorization: 'Bearer ' + token },
  }, async response => readPaymentDetail(await response.json(), id));
}

export function submitPaymentDecision(
  origin: string, token: string, id: string, action: PaymentDecision, nodeKey: string, comment: string,
): Promise<Payment> {
  return request(origin, '/approval-requests/' + encodeURIComponent(id) + '/actions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, nodeKey, comment: comment || null }),
  }, async response => readPayment(await response.json(), id));
}

export function loadPaymentArchive(
  origin: string, token: string, status: PaymentArchive, offset: number,
): Promise<PaymentArchivePage> {
  const query = new URLSearchParams({ status, scope: 'all', offset: String(offset) });
  return request(origin, '/approval-requests/archive?' + query, {
    headers: { Authorization: 'Bearer ' + token },
  }, async (response) => {
    const page = await response.json();
    if (!Number.isSafeInteger(page?.total) || page.total < 0 || page.offset !== offset) {
      throw new Error('Invalid Workspace payment archive response');
    }
    const items = readPayments(page.items);
    const next = offset + items.length;
    return { items, nextOffset: items.length && next < page.total ? next : null };
  });
}
