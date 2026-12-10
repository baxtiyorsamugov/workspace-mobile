import * as SecureStore from 'expo-secure-store';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Appearance, useColorScheme } from 'react-native';

export type ThemePreference = 'system' | 'light' | 'dark';
const key = 'workspace.appearance';
const Theme = createContext({
  preference: 'system' as ThemePreference,
  scheme: 'light' as 'light' | 'dark',
  change: (_preference: ThemePreference) => {},
});

export function WorkspaceAppearance({ children }: { children?: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>('system');
  const system = useColorScheme();
  const scheme = preference === 'system' ? system === 'dark' ? 'dark' : 'light' : preference;

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(key).then(value => {
      if (active && (value === 'light' || value === 'dark')) setPreference(value);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => { Appearance.setColorScheme(preference === 'system' ? 'unspecified' : preference); }, [preference]);

  function change(value: ThemePreference) {
    setPreference(value);
    void SecureStore.setItemAsync(key, value).catch(() => undefined);
  }

  return <Theme.Provider value={{ preference, scheme, change }}>{children}</Theme.Provider>;
}

export const useWorkspaceTheme = () => useContext(Theme);

export function useReducedEffect(kind: 'motion' | 'transparency') {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let active = true;
    const value = kind === 'motion' ? AccessibilityInfo.isReduceMotionEnabled() : AccessibilityInfo.isReduceTransparencyEnabled();
    const subscription = AccessibilityInfo.addEventListener(
      kind === 'motion' ? 'reduceMotionChanged' : 'reduceTransparencyChanged', setReduced,
    );
    value.then(enabled => { if (active) setReduced(enabled); }).catch(() => undefined);
    return () => { active = false; subscription.remove(); };
  }, [kind]);
  return reduced;
}
