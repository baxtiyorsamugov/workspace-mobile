import { request } from './api';

type PaymentAction = {
  action: string;
  createdAt: string;
  actorUserId: string;
  nodeKey: string;
  comment: string | null;
};
type PaymentStage = { key: string; label: string };

export type Payment = {
  id: string;
  number: string;
  title: string;
  amount: number;
  currency: string;
  statusLabel: string;
  stageLabel: string;
  purpose: string;
  workflowId: string | null;
  requesterId: string | null;
  createdAt: string | null;
  activeStages: PaymentStage[];
  actions: PaymentAction[];
};

export type PaymentArchive = 'completed' | 'cancelled';
export type PaymentArchivePage = { items: Payment[]; nextOffset: number | null };

type PaymentSummary = Omit<Payment, 'workflowId' | 'requesterId' | 'createdAt' | 'activeStages' | 'actions'>;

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
    const { workflowId, requesterId, createdAt, activeStages, actions } = item as Partial<Payment>;
    return {
      id, number, title, amount, currency, statusLabel, stageLabel, purpose,
      workflowId: typeof workflowId === 'string' ? workflowId : null,
      requesterId: typeof requesterId === 'string' ? requesterId : null,
      createdAt: typeof createdAt === 'string' ? createdAt : null,
      activeStages: Array.isArray(activeStages) ? activeStages
        .filter(stage => stage && typeof stage.key === 'string' && typeof stage.label === 'string')
        .map(({ key, label }) => ({ key, label })) : [],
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
