/**
 * CloudWatch Dashboard - Servico de Notificacoes Nativas Android (US17)
 *  - Utiliza @notifee/react-native com fallback para NotificationBridgeModule nativo Kotlin
 *  - Cria canal de alta prioridade "critical_alerts" (som padrao, vibracao e banner heads-up)
 *  - Solicita permissao POST_NOTIFICATIONS em runtime no Android 13+ (API 33+)
 *  - Sincronizacao periodica em foreground (30s) + verificacao via AppState sem duplicar alertas
 *  - Politica estrita: ZERO emojis nos textos de notificacao
 */

import {
  AppState,
  AppStateStatus,
  NativeModules,
  PermissionsAndroid,
  Platform,
  Vibration,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import notifee, { AndroidImportance, AndroidVisibility } from '@notifee/react-native';
import apiClient from './apiClient';

export const CRITICAL_ALERTS_CHANNEL_ID = 'critical_alerts';

export interface SmartAlertEvent {
  id: number | string;
  provider: 'OCI' | 'AWS' | 'GCP';
  instanceId?: string | null;
  instanceName?: string | null;
  severity: 'CRITICAL' | 'WARNING';
  title: string;
  message: string;
  acknowledged: boolean;
  createdAt: string;
}

const NOTIFIED_IDS_STORAGE_PREFIX = '@cloudwatch:notified_alert_ids:';
const DEVICE_TOKEN_STORAGE_KEY = '@cloudwatch:device_push_token_v1';

let channelInitialized = false;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let appStateSubscription: { remove: () => void } | null = null;
const memoryNotifiedIds = new Set<string>();

function sanitizePlainText(input: string): string {
  // Remove emojis suplementares garantindo conformidade com a politica visual
  return String(input || '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim();
}

export async function requestAndroidNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }

  try {
    if (typeof Platform.Version === 'number' && Platform.Version >= 33) {
      const permission = (PermissionsAndroid.PERMISSIONS as any).POST_NOTIFICATIONS || 'android.permission.POST_NOTIFICATIONS';
      const alreadyGranted = await PermissionsAndroid.check(permission);
      if (alreadyGranted) {
        return true;
      }
      const status = await PermissionsAndroid.request(permission, {
        title: 'Permissao de Alertas Criticos',
        message:
          'Permita notificacoes para receber alertas imediatos de sobrecarga de CPU, memoria e queda de instancias.',
        buttonPositive: 'Permitir',
        buttonNegative: 'Agora nao',
      });
      return status === PermissionsAndroid.RESULTS.GRANTED;
    }

    await notifee.requestPermission();
    return true;
  } catch {
    return false;
  }
}

export async function ensureCriticalAlertsChannel(): Promise<string> {
  if (channelInitialized) {
    return CRITICAL_ALERTS_CHANNEL_ID;
  }

  try {
    await notifee.createChannel({
      id: CRITICAL_ALERTS_CHANNEL_ID,
      name: 'Alertas Criticos de Infraestrutura',
      description: 'Alertas operacionais de CPU, memoria e indisponibilidade em OCI, AWS e GCP',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
      sound: 'default',
      vibration: true,
      vibrationPattern: [300, 150, 300, 150],
    });
    channelInitialized = true;
    return CRITICAL_ALERTS_CHANNEL_ID;
  } catch {
    // Fallback para o modulo Kotlin NotificationBridgeModule
    try {
      const bridge = (NativeModules as any)?.NotificationBridgeModule;
      if (bridge && typeof bridge.ensureChannel === 'function') {
        await bridge.ensureChannel();
        channelInitialized = true;
      }
    } catch {
      // ignora em ambiente de teste sem bridge
    }
    return CRITICAL_ALERTS_CHANNEL_ID;
  }
}

export async function displayCriticalAlertNotification(
  alert: Pick<SmartAlertEvent, 'id' | 'title' | 'message' | 'severity' | 'provider' | 'instanceName'>
): Promise<boolean> {
  await requestAndroidNotificationPermission();
  await ensureCriticalAlertsChannel();

  const cleanTitle = sanitizePlainText(
    alert.title || `[${alert.provider}] Alerta Operacional`
  );
  const cleanBody = sanitizePlainText(
    alert.message || `Verifique o recurso ${alert.instanceName || alert.provider}.`
  );

  Vibration.vibrate([0, 220, 100, 220]);

  try {
    await notifee.displayNotification({
      id: `cw-alert-${alert.id}`,
      title: cleanTitle,
      body: cleanBody,
      android: {
        channelId: CRITICAL_ALERTS_CHANNEL_ID,
        importance: AndroidImportance.HIGH,
        smallIcon: 'ic_launcher',
        color: alert.severity === 'CRITICAL' ? '#DC2626' : '#D97706',
        sound: 'default',
        vibrationPattern: [300, 150, 300, 150],
        pressAction: {
          id: 'default',
        },
      },
    });
    return true;
  } catch {
    try {
      const bridge = (NativeModules as any)?.NotificationBridgeModule;
      if (bridge && typeof bridge.displayHighPriorityNotification === 'function') {
        await bridge.displayHighPriorityNotification({
          id: String(alert.id),
          title: cleanTitle,
          body: cleanBody,
          severity: alert.severity,
        });
        return true;
      }
    } catch {
      // ignora falha silenciosa
    }
  }

  return false;
}

export async function registerDeviceForAlerts(): Promise<void> {
  try {
    let token = await AsyncStorage.getItem(DEVICE_TOKEN_STORAGE_KEY);
    if (!token) {
      token = `local-notifee-${Platform.OS}-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 10)}`;
      await AsyncStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, token);
    }

    await apiClient.post('/alerts/register-device', {
      token,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
    });
  } catch {
    // Registro em segundo plano nao bloqueante
  }
}

async function loadNotifiedSetForUser(userId: string): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(`${NOTIFIED_IDS_STORAGE_PREFIX}${userId}`);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        arr.forEach((id) => memoryNotifiedIds.add(`${userId}:${id}`));
      }
    }
  } catch {
    // ignora
  }
  return memoryNotifiedIds;
}

async function persistNotifiedIdsForUser(userId: string): Promise<void> {
  try {
    const prefix = `${userId}:`;
    const list = Array.from(memoryNotifiedIds)
      .filter((k) => k.startsWith(prefix))
      .map((k) => k.slice(prefix.length))
      .slice(-100);
    await AsyncStorage.setItem(`${NOTIFIED_IDS_STORAGE_PREFIX}${userId}`, JSON.stringify(list));
  } catch {
    // ignora
  }
}

export function markAlertAlreadyNotified(userId: string, alertId: string | number): void {
  memoryNotifiedIds.add(`${userId}:${alertId}`);
  persistNotifiedIdsForUser(userId).catch(() => {});
}

export async function syncAndNotifyPendingAlerts(
  userId: string,
  onUnreadCountChange?: (count: number) => void
): Promise<number> {
  if (!userId) return 0;

  try {
    await loadNotifiedSetForUser(userId);
    const res = await apiClient.get<{
      success: boolean;
      unreadCount?: number;
      alerts?: SmartAlertEvent[];
    }>('/alerts', { timeoutMs: 8000 });

    if (!res.ok || !res.data?.success || !Array.isArray(res.data.alerts)) {
      return 0;
    }

    const alerts = res.data.alerts;
    const unreadCount =
      typeof res.data.unreadCount === 'number'
        ? res.data.unreadCount
        : alerts.filter((a) => !a.acknowledged).length;

    if (onUnreadCountChange) {
      onUnreadCountChange(unreadCount);
    }

    const freshUnacknowledged = alerts.filter(
      (a) => !a.acknowledged && !memoryNotifiedIds.has(`${userId}:${a.id}`)
    );

    if (freshUnacknowledged.length > 0) {
      // Notifica o evento mais recente para evitar rajada sonora e marca os demais vistos na sincronizacao
      const newest = freshUnacknowledged[0];
      freshUnacknowledged.forEach((a) => memoryNotifiedIds.add(`${userId}:${a.id}`));
      await persistNotifiedIdsForUser(userId);
      await displayCriticalAlertNotification(newest);
    }

    return unreadCount;
  } catch {
    return 0;
  }
}

export function startForegroundAlertSync(
  userId: string,
  onUnreadCountChange?: (count: number) => void
): () => void {
  stopForegroundAlertSync();

  requestAndroidNotificationPermission().catch(() => {});
  ensureCriticalAlertsChannel().catch(() => {});
  registerDeviceForAlerts().catch(() => {});
  syncAndNotifyPendingAlerts(userId, onUnreadCountChange).catch(() => {});

  syncTimer = setInterval(() => {
    syncAndNotifyPendingAlerts(userId, onUnreadCountChange).catch(() => {});
  }, 30 * 1000);

  appStateSubscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
    if (nextState === 'active') {
      syncAndNotifyPendingAlerts(userId, onUnreadCountChange).catch(() => {});
    }
  });

  return () => {
    stopForegroundAlertSync();
  };
}

export function stopForegroundAlertSync(): void {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  if (appStateSubscription) {
    appStateSubscription.remove();
    appStateSubscription = null;
  }
}
