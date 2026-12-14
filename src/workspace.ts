import { request } from './api';
import { canManageBotAccess, readBotDepartments, type BotDepartment } from './botAccess';
import { readCalendarEvents, type Calendar } from './calendar';
import { readCreationPeople, type CreationPerson } from './CreationFields';
import { paymentEvents, type PaymentCreator } from './paymentCreation';
import { readFeedPosts, type Feed } from './feed';
import type { IncomingLetterAccess } from './incomingLetters';
import { readMessenger, type Messenger } from './messenger';
import { readNotifications, type WorkspaceNotification } from './notifications';
import { readPayments, type Payment } from './payments';
import { readProjectLabels, readRegisterProjects, type ProjectRegister } from './projectRegister';
import type { ProjectAccess } from './projects';
import { readTasks, type Task, type TaskViewer } from './tasks';
import { aiModules, workspaceSections, type AiModule, type WorkspaceSection } from './workspaceSections';
import type { ZoomAccess } from './zoomMeetings';

export type PaymentHistoryContext = {
  people: ReadonlyMap<string, string>;
  routeLabels: ReadonlyMap<string, ReadonlyMap<string, string>>;
};

export type Workspace = {
  tasks: Task[] | null;
  calendar?: Calendar;
  incoming_letters?: IncomingLetterAccess;
  mail?: { canEdit: boolean };
  zoom_meetings?: ZoomAccess;
  telegram_access?: ReadonlyMap<string, BotDepartment>;
  taskViewer?: TaskViewer;
  grants?: { people: ReadonlyMap<string, string>; creators: readonly CreationPerson[] | null };
  payments: Payment[] | null;
  canApprovePayments?: boolean;
  paymentCreator?: PaymentCreator;
  messenger: Messenger | null;
  teamOverview?: { userId: string };
  feed: Feed | null;
  aiModules: readonly AiModule[];
  employees?: true;
  additionalSections: readonly WorkspaceSection[];
  notifications: readonly WorkspaceNotification[];
  account?: { jobTitle?: string; teamHome: boolean; adminMode?: boolean };
  paymentHistory?: PaymentHistoryContext;
  projectAccess?: ProjectAccess;
  projects?: ProjectRegister;
};

export type AuthorizedRequest = <T>(load: (origin: string, token: string) => Promise<T>) => Promise<T>;

type ModuleAccess = {
  moduleKey?: string;
  permissions?: { view?: boolean; approve?: boolean; edit?: boolean; create?: boolean; admin?: boolean };
};

type Labelled = { id: string; label: string };

const leadershipPositions = [
  '"Yuksalish" harakati raisi, Qonunchilik palatasi qo\'mita raisi',
  'Rais birinchi o‘rinbosari – ijrochi direktor',
  'Rais o‘rinbosari',
].map(title => title.toLowerCase());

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
    const botPermissions = moduleAccess.find(entry => entry?.moduleKey === 'telegram_access')?.permissions;
    const projectPermissions = moduleAccess.find(entry => entry?.moduleKey === 'projects')?.permissions;
    const user = data.currentUser;
    const projectAdministrator = ['admin', 'superadmin'].includes(user?.role);
    const projectManager = user?.role === 'manager' || projectAdministrator;
    const jobTitle = typeof user?.jobTitle === 'string' ? user.jobTitle : undefined;

    return {
      teamOverview: canView('team_overview') && typeof user?.id === 'string' ? { userId: user.id } : undefined,
      account: user ? {
        jobTitle,
        teamHome: user.role === 'manager' || leadershipPositions.includes(jobTitle?.trim().toLowerCase() ?? ''),
        adminMode: typeof user.adminModeEnabled === 'boolean' ? user.adminModeEnabled : undefined,
      } : undefined,
      tasks: canView('tasks') ? readTasks(data.tasks) : null,
      calendar: canView('calendar') ? {
        events: readCalendarEvents(data.calendarEvents),
        people,
        viewerId: typeof user?.id === 'string' ? user.id : '',
        canEdit: moduleAccess.some(entry => entry?.moduleKey === 'calendar' && entry.permissions?.edit === true),
      } : undefined,
      incoming_letters: canView('incoming_letters') ? {
        viewerId: typeof user?.id === 'string' ? user.id : '',
        canEdit: moduleAccess.some(entry => entry?.moduleKey === 'incoming_letters' && entry.permissions?.edit === true),
        people,
        activePeople: readCreationPeople(data.people),
      } : undefined,
      mail: canView('mail') ? {
        canEdit: moduleAccess.some(entry => entry?.moduleKey === 'mail' && entry.permissions?.edit === true),
      } : undefined,
      zoom_meetings: canView('zoom_meetings') ? {
        viewerId: typeof user?.id === 'string' ? user.id : '',
        canCreate: moduleAccess.some(entry => entry?.moduleKey === 'zoom_meetings' && entry.permissions?.create === true),
        canEdit: moduleAccess.some(entry => entry?.moduleKey === 'zoom_meetings' && entry.permissions?.edit === true),
        people: readCreationPeople(data.people),
      } : undefined,
      telegram_access: canManageBotAccess(user?.role, user?.adminModeEnabled,
        botPermissions?.view === true, botPermissions?.admin === true) ? readBotDepartments(data.departments) : undefined,
      taskViewer: typeof user?.id === 'string' && user.id ? {
        id: user.id,
        role: typeof user.role === 'string' ? user.role : undefined,
        jobTitle: typeof user.jobTitle === 'string' ? user.jobTitle : user.jobTitle === null ? '' : undefined,
      } : undefined,
      payments,
      canApprovePayments: payments !== null && moduleAccess.some(entry =>
        entry?.moduleKey === 'payment_requests' && entry.permissions?.approve === true),
      paymentCreator: payments !== null && data.canCreatePaymentRequests === true &&
        moduleAccess.some(entry => entry?.moduleKey === 'payment_requests' && entry.permissions?.create === true)
        && typeof user?.id === 'string' ? {
          viewerId: user.id, people: readCreationPeople(data.people), events: paymentEvents(data.calendarEvents),
        } : undefined,
      messenger: canView('messenger') ? readMessenger(data, people) : null,
      grants: canView('grants') ? {
        people,
        creators: moduleAccess.some(entry => entry?.moduleKey === 'grants' && entry.permissions?.create === true)
          ? readCreationPeople(data.people) : null,
      } : undefined,
      feed: feed?.view === true ? {
        posts: readFeedPosts(data.feedPosts), people, canCreate: feed.create === true, canInteract: feed.edit === true,
      } : null,
      aiModules: aiModules.filter(({ key }) => canView(key)),
      employees: canView('employees') ? true : undefined,
      additionalSections: workspaceSections.filter(section => section.key === 'settings' || section.key === 'support' || canView(section.key)),
      notifications: readNotifications(data.notifications),
      projects: projectPermissions?.view === true ? {
        items: readRegisterProjects(data.projects),
        people,
        activePeople: readCreationPeople(data.people),
        labels: readProjectLabels(data.projectWorkflow),
        viewerId: typeof user?.id === 'string' ? user.id : '',
        canCreate: projectManager && projectPermissions.create === true,
        canEdit: projectManager && projectPermissions.edit === true,
        isAdministrator: projectAdministrator,
        canManageWorkflow: projectAdministrator && projectPermissions.admin === true && Boolean(data.projectWorkflow),
      } : undefined,
      projectAccess: canView('project_hub') ? {
        viewerId: typeof user?.id === 'string' ? user.id : '',
        people,
        canEdit: moduleAccess.some(entry => entry?.moduleKey === 'project_hub' && entry.permissions?.edit === true),
        canCreate: ['manager', 'admin', 'superadmin'].includes(user?.role) &&
          moduleAccess.some(entry => entry?.moduleKey === 'project_hub' && entry.permissions?.create === true),
        canAssignManager: ['admin', 'superadmin'].includes(user?.role),
        activePeople: readCreationPeople(data.people),
        canPublish: moduleAccess.some(entry => entry?.moduleKey === 'calendar' && entry.permissions?.create === true),
      } : undefined,
      paymentHistory: payments ? paymentHistory(data, people) : undefined,
    };
  });
}
