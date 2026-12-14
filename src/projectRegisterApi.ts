import { ApiError, request } from './api';
import { readRegisterProject, type ProjectInput, type ProjectStage, type RegisterProject } from './projectRegister';

type ProjectChange =
  | { kind: 'create'; input: ProjectInput }
  | { kind: 'edit'; id: string; input: ProjectInput }
  | { kind: 'move'; id: string; stage: ProjectStage; comment: string };

export function saveRegisterProject(origin: string, token: string, change: ProjectChange): Promise<RegisterProject> {
  const path = '/projects' + (change.kind === 'create' ? '' : '/' + encodeURIComponent(change.id));
  const body = change.kind === 'move' ? { stage: change.stage, comment: change.comment.trim() } : change.input;
  return request(origin, path + (change.kind === 'move' ? '/stage' : ''), {
    method: change.kind === 'create' ? 'POST' : 'PATCH',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }, async response => {
    const project = readRegisterProject(await response.json());
    if (!project || (change.kind !== 'create' && project.id !== change.id)) {
      throw new Error('Unexpected project response');
    }
    return project;
  });
}

export function projectSaveError(failure: unknown) {
  if (failure instanceof ApiError) {
    if (failure.status === 403) return 'Недостаточно прав для этого действия.';
    if (failure.status === 404) return 'Проект больше недоступен.';
    if (failure.status === 409 && failure.detail === 'Project code is already in use') return 'Этот код уже используется. Введите другой.';
    if (failure.status === 409) return 'Этап проекта изменился. Обновите список перед повторной попыткой.';
    if (failure.status === 422) return 'Workspace отклонил изменения. Проверьте заполненные данные.';
  }
  return 'Не удалось подтвердить сохранение. Обновите список и проверьте проект перед повторной попыткой.';
}
