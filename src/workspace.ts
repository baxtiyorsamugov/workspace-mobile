import { aiModules, type AiModule } from './aiModules';
import { request } from './api';
import { readFeedPosts, type Feed } from './feed';
import { readMessenger, type Messenger } from './messenger';
import { readPayments, type Payment } from './payments';
import { readTasks, type Task, type TaskViewer } from './tasks';

export type PaymentHistoryContext = {
  people: ReadonlyMap<string, string>;
  routeLabels: ReadonlyMap<string, ReadonlyMap<string, string>>;
};

export type Workspace = {
  tasks: Task[] | null;
  taskViewer?: TaskViewer;
  payments: Payment[] | null;
  messenger: Messenger | null;
  feed: Feed | null;
  aiModules: readonly AiModule[];
  paymentHistory?: PaymentHistoryContext;
};

export type AuthorizedRequest = <T>(load: (origin: string, token: string) => Promise<T>) => Promise<T>;

type ModuleAccess = {
  moduleKey?: string;
  permissions?: { view?: boolean; create?: boolean; edit?: boolean };
};

type Labelled = { id: string; label: string };

function workspacePeople(value: unknown): ReadonlyMap<string, string> {
  const people = new Map<string, string>();
  if (Array.isArray(value)) {
    for (const person of value) {
      if (typeof person?.id === 'string' && typeof person.name === 'string') people.set(person.id, person.name);
    }
  }
  return people;
}

function paymentHistory(data: { requestWorkflows?: unknown }, people: ReadonlyMap<string, string>): PaymentHistoryContext {
  const labels = new Map<string, ReadonlyMap<string, string>>();
  if (Array.isArray(data.requestWorkflows)) {
    for (const workflow of data.requestWorkflows) {
      if (typeof workflow?.id !== 'string' || !Array.isArray(workflow.nodes)) continue;
      const nodes = new Map<string, string>();
      for (const node of workflow.nodes as Array<Partial<Labelled> | null>) {
        if (typeof node?.id === 'string' && typeof node.label === 'string') nodes.set(node.id, node.label);
      }
      labels.set(workflow.id, nodes);
    }
  }
  return { people, routeLabels: labels };
}

export function loadWorkspace(origin: string, accessToken: string): Promise<Workspace> {
  return request(origin, '/workspace/bootstrap?includeMessageHistory=false&approvalArchive=windowed', {
    headers: { Authorization: 'Bearer ' + accessToken },
  }, async (response) => {
    const data = await response.json();
    if (!Array.isArray(data?.moduleAccess)) {
      throw new Error('Invalid Workspace bootstrap response');
    }
    const moduleAccess: Array<ModuleAccess | null> = data.moduleAccess;
    const canView = (key: string) => moduleAccess.some((entry) =>
      entry?.moduleKey === key && entry.permissions?.view === true);
    const payments = canView('payment_requests') ? readPayments(data.requests) : null;
    const people = workspacePeople(data.people);
    const feed = moduleAccess.find(entry => entry?.moduleKey === 'feed')?.permissions;
    const user = data.currentUser;

    return {
      tasks: canView('tasks') ? readTasks(data.tasks) : null,
      taskViewer: typeof user?.id === 'string' && user.id ? {
        id: user.id,
        role: typeof user.role === 'string' ? user.role : undefined,
        jobTitle: typeof user.jobTitle === 'string' ? user.jobTitle : user.jobTitle === null ? '' : undefined,
      } : undefined,
      payments,
      messenger: canView('messenger') ? readMessenger(data, people) : null,
      feed: feed?.view === true ? {
        posts: readFeedPosts(data.feedPosts), people, canCreate: feed.create === true, canInteract: feed.edit === true,
      } : null,
      aiModules: aiModules.filter(({ key }) => canView(key)),
      paymentHistory: payments ? paymentHistory(data, people) : undefined,
    };
  });
}
