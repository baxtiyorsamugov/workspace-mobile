import * as SecureStore from 'expo-secure-store';
import { encodeSavedSession, readSavedSessionRecord } from './savedSessionRecord';

const key = 'workspace.refresh-session';
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export async function loadSavedRefreshToken(origin: string): Promise<string | null> {
  return readSavedSessionRecord(await SecureStore.getItemAsync(key, options), origin);
}

export function saveRefreshToken(origin: string, refreshToken: string): Promise<void> {
  return SecureStore.setItemAsync(key, encodeSavedSession(origin, refreshToken), options);
}

export function clearSavedRefreshToken(): Promise<void> {
  return SecureStore.deleteItemAsync(key, options);
}
