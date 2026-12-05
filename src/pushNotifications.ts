import { isRunningInExpoGo } from 'expo';
import { randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { ApiError, request } from './api';
import type { Session } from './auth';
import { pushNotificationId } from './pushPayload';

type Notifications = typeof import('expo-notifications');
const native = Platform.OS === 'ios' && !isRunningInExpoGo()
  ? require('expo-notifications') as Notifications : undefined;
const storeOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const installationKey = 'workspace.push.installation';
const ownerKey = 'workspace.push.owner';
type PushStatus = 'unavailable' | 'off' | 'blocked' | 'on';

async function installationId() {
  const saved = await SecureStore.getItemAsync(installationKey, storeOptions);
  if (saved) return saved;
  const id = randomUUID();
  await SecureStore.setItemAsync(installationKey, id, storeOptions);
  return id;
}

async function updateDevice(origin: string, accessToken: string, id: string, token?: string) {
  await request(origin, '/mobile/push', {
    method: token ? 'PUT' : 'DELETE',
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ installationId: id, ...(token ? { token } : {}) }),
  }, async () => undefined);
}

async function getPushStatus(origin: string, accessToken: string) {
  return request(origin, '/mobile/push', { headers: { Authorization: 'Bearer ' + accessToken } },
    async response => (await response.json()).available === true);
}

async function deviceToken(notifications: Notifications) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      notifications.getDevicePushTokenAsync(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('APNs registration timed out')), 12_000);
      }),
    ]);
    return result.data;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function iosAllowed(permission: Awaited<ReturnType<Notifications['getPermissionsAsync']>>) {
  return permission.granted && permission.ios?.allowsAlert !== false;
}

export function usePushNotifications(origin: string | null, session: Session | null) {
  const [status, setStatus] = useState<PushStatus>('unavailable');
  const [notificationId, setNotificationId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const operating = useRef(false);
  const userKey = session && origin ? origin + '|' + session.user.username : null;

  useEffect(() => {
    if (!native) return;
    function handle(response: ReturnType<Notifications['getLastNotificationResponse']>) {
      if (response?.actionIdentifier !== native?.DEFAULT_ACTION_IDENTIFIER) return;
      const delivery = response?.notification.request;
      // Expo exposes custom top-level APNs keys on the iOS push trigger's payload.
      const trigger = delivery?.trigger;
      const payload = trigger && 'type' in trigger && trigger.type === 'push' ? trigger.payload : undefined;
      const id = pushNotificationId(payload)
        ?? pushNotificationId(delivery?.content.data);
      if (id) {
        setNotificationId(id);
        native?.clearLastNotificationResponse();
      }
    }
    const subscription = native.addNotificationResponseReceivedListener(handle);
    handle(native.getLastNotificationResponse());
    return () => subscription.remove();
  }, []);

  async function sync(mode: 'check' | 'enable' | 'disable', newToken?: string) {
    if (!native || !origin || !session || !userKey || operating.current) return;
    operating.current = true;
    setBusy(true);
    try {
      if (mode !== 'disable' && !await getPushStatus(origin, session.accessToken)) {
        setStatus('unavailable');
        return;
      }
      const savedOwner = await SecureStore.getItemAsync(ownerKey, storeOptions);
      const id = await installationId();
      if (mode === 'disable' || (mode === 'check' && savedOwner !== userKey)) {
        if (savedOwner || mode === 'disable') await updateDevice(origin, session.accessToken, id);
        if (savedOwner) await SecureStore.deleteItemAsync(ownerKey, storeOptions);
        setStatus('off');
        return;
      }
      let permission = await native.getPermissionsAsync();
      if (!iosAllowed(permission) && mode === 'enable' && permission.canAskAgain) {
        permission = await native.requestPermissionsAsync({
          ios: { allowAlert: true, allowBadge: false, allowSound: true },
        });
      }
      if (!iosAllowed(permission)) {
        if (savedOwner === userKey) await updateDevice(origin, session.accessToken, id);
        setStatus('blocked');
        return;
      }
      const token = newToken ?? await deviceToken(native);
      if (typeof token !== 'string' || !token) throw new Error('Invalid APNs device token');
      await updateDevice(origin, session.accessToken, id, token);
      await SecureStore.setItemAsync(ownerKey, userKey, storeOptions);
      setStatus('on');
    } catch (error) {
      if (error instanceof ApiError && [404, 503].includes(error.status)) setStatus('unavailable');
      else if (mode !== 'check') throw error;
    } finally {
      operating.current = false;
      setBusy(false);
    }
  }

  const check = useEffectEvent(() => { void sync('check'); });
  const rotate = useEffectEvent((data: unknown) => {
    if (typeof data === 'string') void sync('check', data);
  });
  const accessToken = session?.accessToken;
  useEffect(() => {
    if (!native || !accessToken) {
      setStatus('unavailable');
      return;
    }
    check();
    const state = AppState.addEventListener('change', next => { if (next === 'active') check(); });
    const token = native.addPushTokenListener(next => rotate(next.data));
    return () => { state.remove(); token.remove(); };
  }, [accessToken, userKey]);

  async function toggle() {
    if (status === 'blocked') await Linking.openSettings();
    else await sync(status === 'on' ? 'disable' : 'enable');
  }

  return {
    status, busy, notificationId, toggle,
    processed: () => setNotificationId(undefined),
  };
}
