import { useEffect, useEffectEvent } from 'react';
import { AppState } from 'react-native';

import { subscribeToWorkspaceEvents, type WorkspaceUpdate } from './workspaceSocket';

export type WorkspaceSnapshot = { reset: number };

export function useWorkspaceEvents(
  origin: string | null,
  token: string | undefined,
  sync: (kind: WorkspaceUpdate) => Promise<boolean>,
) {
  const refresh = useEffectEvent(sync);
  useEffect(() => {
    if (!origin || !token) return;
    let enabled = false;
    let running = false;
    let pending: WorkspaceUpdate | undefined;
    let disconnect: (() => void) | undefined;
    let queue: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;

    function enqueue(kind: WorkspaceUpdate) {
      if (!enabled) return;
      pending = pending === 'reset' ? pending : kind;
      if (!running && !queue) queue = setTimeout(drain, 350);
    }

    async function drain() {
      queue = undefined;
      const update = pending;
      if (!enabled || !update) return;
      pending = undefined;
      running = true;
      let done = true;
      try { done = await refresh(update); }
      catch { /* The next event or periodic refresh can recover. */ }
      finally {
        running = false;
        if (!done) enqueue(update);
        else if (pending) enqueue(pending);
      }
    }

    function deactivate() {
      enabled = false;
      pending = undefined;
      clearTimeout(queue);
      queue = undefined;
      clearInterval(poll);
      disconnect?.();
      disconnect = undefined;
    }

    function activate() {
      if (enabled) return;
      enabled = true;
      disconnect = subscribeToWorkspaceEvents(origin!, token!, enqueue);
      poll = setInterval(() => { if (!running) enqueue('latest'); }, 30_000);
      enqueue('latest');
    }

    const lifecycle = AppState.addEventListener('change', state => {
      if (state === 'active') activate();
      else deactivate();
    });
    if (AppState.currentState === 'active') activate();
    return () => {
      lifecycle.remove();
      deactivate();
    };
  }, [origin, token]);
}
