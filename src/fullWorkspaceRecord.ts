import { createContext, useContext, useLayoutEffect, type RefObject } from 'react';

export type FullWorkspaceRecord = {
  section: 'feed' | 'grants' | 'messenger' | 'project_hub';
  id: string;
};

export const FullWorkspaceRecordContext = createContext<RefObject<FullWorkspaceRecord | null> | null>(null);

export function useFullWorkspaceRecord(section: FullWorkspaceRecord['section'], id: string | undefined) {
  const target = useContext(FullWorkspaceRecordContext);
  useLayoutEffect(() => {
    if (!target || !id) return;
    const record = { section, id };
    target.current = record;
    return () => { if (target.current === record) target.current = null; };
  }, [target, section, id]);
}
