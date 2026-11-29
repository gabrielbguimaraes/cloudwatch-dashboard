/**
 * CloudWatch Dashboard - Contexto Global Multi-Cloud (CloudContext)
 * Sprint 3:
 *  - Unifica instancias de todos os provedores conectados pelo usuario (OCI + AWS + GCP)
 *  - Suporta filtro "Todos" ('ALL') com recalculo automatico de KPIs globais
 *  - Executa acoes remotas de ciclo de vida (START, STOP, REBOOT) com feedback haptico e auditoria
 *  - Sincroniza contagem de alertas nao lidos e notificacoes nativas Android em foreground
 */

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
  ReactNode,
} from 'react';
import { Vibration } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  CloudResource,
  CloudProvider,
  CloudAccount,
  AlertIncident,
  LifecycleState,
} from '../types';
import { useAuth } from './AuthContext';
import {
  telemetryRepository,
  TelemetrySource,
  InstanceLifecycleAction,
} from '../services/telemetryRepository';
import {
  startForegroundAlertSync,
  stopForegroundAlertSync,
  syncAndNotifyPendingAlerts,
} from '../services/notificationService';

const getPinnedStorageKey = (userId: string) => `@cloudwatch:pinned_resources:${userId}`;

interface CloudContextData {
  resources: CloudResource[];
  filteredResources: CloudResource[];
  pinnedResources: CloudResource[];
  pinnedResourceIds: string[];
  selectedProvider: CloudProvider | 'ALL';
  activeProvider: CloudProvider;
  connectedProviders: CloudProvider[];
  activeAccount: CloudAccount;
  isSimulationMode: boolean;
  timeRange: '1h' | '24h' | '7d';
  selectedResource: CloudResource | null;
  activeIncidents: AlertIncident[];
  unreadAlertsCount: number;
  pendingActionsByInstance: Record<string, LifecycleState | undefined>;
  kpis: {
    total: number;
    healthy: number;
    warning: number;
    critical: number;
    uptimeSla: number;
  };
  isLoading: boolean;
  lastUpdated: string;
  telemetrySource: TelemetrySource;
  providerSources: Partial<Record<CloudProvider, TelemetrySource>>;
  isLiveCloud: boolean;
  isOfflineCache: boolean;
  cachedAtHHmm: string | null;
  syncError: string | null;
  policyHint: string | null;
  setProviderFilter: (provider: CloudProvider | 'ALL') => void;
  setActiveProvider: (provider: CloudProvider) => void;
  isProviderConnected: (provider: CloudProvider) => boolean;
  setTimeRange: (range: '1h' | '24h' | '7d') => void;
  setSelectedResource: (resource: CloudResource | null) => void;
  refreshMetrics: (forceRefresh?: boolean) => Promise<void>;
  refreshAlertsCount: () => Promise<void>;
  setUnreadAlertsCount: React.Dispatch<React.SetStateAction<number>>;
  togglePin: (resourceId: string) => void;
  isResourcePinned: (resourceId: string) => boolean;
  executeLifecycleAction: (
    instance: CloudResource,
    action: InstanceLifecycleAction
  ) => Promise<{ ok: boolean; message: string; simulated?: boolean }>;
  simulateLoadSpike: (resourceId: string) => Promise<void>;
  mitigateAnomaly: (resourceId: string) => Promise<{ ok: boolean; message: string }>;
  provisionInstance: (targetProvider?: CloudProvider) => Promise<CloudResource | null>;
  deleteInstance: (resourceId: string) => Promise<void>;
}

const CloudContext = createContext<CloudContextData>({} as CloudContextData);

export const CloudProviderComponent: React.FC<{ children: ReactNode }> = ({ children }) => {
  const {
    masterUser,
    isAuthenticated,
    cloudAccounts,
    connectedProviders,
    activeProvider: authActiveProvider,
    activeOciAccountId,
    switchActiveProvider,
  } = useAuth();

  const [resources, setResources] = useState<CloudResource[]>([]);
  const [pinnedResourceIds, setPinnedResourceIds] = useState<string[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<CloudProvider | 'ALL'>('OCI');
  const [timeRange, setTimeRange] = useState<'1h' | '24h' | '7d'>('24h');
  const [selectedResource, setSelectedResource] = useState<CloudResource | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [lastUpdated, setLastUpdated] = useState<string>('-');
  const [telemetrySource, setTelemetrySource] = useState<TelemetrySource>('LIVE_OCI');
  const [providerSources, setProviderSources] = useState<
    Partial<Record<CloudProvider, TelemetrySource>>
  >({});
  const [isOfflineCache, setIsOfflineCache] = useState<boolean>(false);
  const [cachedAtHHmm, setCachedAtHHmm] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [policyHint, setPolicyHint] = useState<string | null>(null);
  const [unreadAlertsCount, setUnreadAlertsCount] = useState<number>(0);
  const [pendingActionsByInstance, setPendingActionsByInstance] = useState<
    Record<string, LifecycleState | undefined>
  >({});

  const activeProvider: CloudProvider = connectedProviders.includes(authActiveProvider)
    ? authActiveProvider
    : connectedProviders[0] || 'OCI';

  // Sincroniza filtro selecionado quando provedor ativo muda
  useEffect(() => {
    if (selectedProvider !== 'ALL' && !connectedProviders.includes(selectedProvider)) {
      setSelectedProvider(connectedProviders.length > 1 ? 'ALL' : activeProvider);
    }
  }, [connectedProviders, activeProvider, selectedProvider]);

  const activeAccount: CloudAccount = useMemo(() => {
    const cfg = cloudAccounts[activeProvider];
    return {
      id: cfg?.id || `acc-${activeProvider.toLowerCase()}`,
      name: cfg?.tenancyName || cfg?.accountIdentifier || `Conta ${activeProvider}`,
      provider: activeProvider,
      defaultRegion: cfg?.region || 'sa-saopaulo-1',
      isSimulationMode: cfg?.authMode === 'DEMO',
      createdAt: cfg?.lastSyncedAt || new Date().toISOString(),
      updatedAt: cfg?.lastSyncedAt || new Date().toISOString(),
    };
  }, [cloudAccounts, activeProvider]);

  // Limpa completamente o estado em memoria ao deslogar ou trocar de usuario no aparelho
  useEffect(() => {
    if (!isAuthenticated || !masterUser?.id) {
      stopForegroundAlertSync();
      setResources([]);
      setSelectedResource(null);
      setPinnedResourceIds([]);
      setCachedAtHHmm(null);
      setIsOfflineCache(false);
      setSyncError(null);
      setPolicyHint(null);
      setTelemetrySource('LIVE_OCI');
      setProviderSources({});
      setUnreadAlertsCount(0);
      setPendingActionsByInstance({});
      setLastUpdated('-');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const storedPinned = await AsyncStorage.getItem(getPinnedStorageKey(masterUser.id));
        if (!cancelled) {
          setPinnedResourceIds(storedPinned ? JSON.parse(storedPinned) : []);
        }
      } catch {
        if (!cancelled) setPinnedResourceIds([]);
      }
    })();

    const cleanupAlerts = startForegroundAlertSync(masterUser.id, (count) => {
      if (!cancelled) {
        setUnreadAlertsCount(count);
      }
    });

    return () => {
      cancelled = true;
      cleanupAlerts();
    };
  }, [isAuthenticated, masterUser?.id]);

  const fetchAllConnectedResources = useCallback(
    async (forceRefresh = false) => {
      if (!isAuthenticated || !masterUser?.id) {
        setResources([]);
        setSelectedResource(null);
        return;
      }

      if (connectedProviders.length === 0) {
        setResources([]);
        setSelectedResource(null);
        setSyncError(null);
        setPolicyHint(null);
        setIsOfflineCache(false);
        setCachedAtHHmm(null);
        setTelemetrySource('LIVE_OCI');
        setProviderSources({});
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setSyncError(null);

      try {
        const results = await Promise.all(
          connectedProviders.map(async (prov) => {
            const res = await telemetryRepository.getInstances(
              masterUser.id,
              prov,
              prov === 'OCI' ? activeOciAccountId : null,
              forceRefresh
            );
            return { provider: prov, res };
          })
        );

        const merged: CloudResource[] = [];
        const sourcesMap: Partial<Record<CloudProvider, TelemetrySource>> = {};
        let ociHint: string | null = null;
        let ociErr: string | null = null;
        let anyCache = false;
        let latestCachedHHmm: string | null = null;

        for (const { provider, res } of results) {
          sourcesMap[provider] = res.source;
          merged.push(...res.data);
          if (res.source === 'CACHE') {
            anyCache = true;
            if (res.cachedAtHHmm) latestCachedHHmm = res.cachedAtHHmm;
          }
          if (provider === 'OCI') {
            if (res.hint) ociHint = res.hint;
            if (res.error) ociErr = res.error;
          }
        }

        setProviderSources(sourcesMap);
        const primarySource: TelemetrySource =
          selectedProvider !== 'ALL' && sourcesMap[selectedProvider]
            ? sourcesMap[selectedProvider]!
            : sourcesMap[activeProvider] || 'LIVE_OCI';

        setTelemetrySource(primarySource);
        setIsOfflineCache(anyCache && primarySource === 'CACHE');
        setCachedAtHHmm(latestCachedHHmm);
        setPolicyHint(ociHint);
        setSyncError(ociErr);

        setResources(merged);
        setSelectedResource((prev) => {
          if (merged.length === 0) return null;
          if (prev) {
            const match = merged.find((r) => r.id === prev.id);
            if (match) return match;
          }
          return merged[0];
        });

        const hhmm =
          latestCachedHHmm ||
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setLastUpdated(hhmm);
      } catch (err: any) {
        setSyncError(err?.message || 'Nao foi possivel sincronizar instancias multi-cloud.');
      } finally {
        setIsLoading(false);
      }
    },
    [
      isAuthenticated,
      masterUser?.id,
      connectedProviders,
      activeProvider,
      selectedProvider,
      activeOciAccountId,
    ]
  );

  useEffect(() => {
    fetchAllConnectedResources(false);
  }, [fetchAllConnectedResources]);

  const isProviderConnected = useCallback(
    (provider: CloudProvider): boolean => connectedProviders.includes(provider),
    [connectedProviders]
  );

  const filteredResources = useMemo(() => {
    const decorated = resources
      .filter((r) => connectedProviders.includes(r.provider))
      .map((r) => {
        const pendingState = pendingActionsByInstance[r.id];
        if (!pendingState) return r;
        return {
          ...r,
          lifecycleState: pendingState,
        };
      });

    if (selectedProvider === 'ALL') {
      return decorated;
    }
    if (!connectedProviders.includes(selectedProvider)) {
      return [];
    }
    return decorated.filter((r) => r.provider === selectedProvider);
  }, [resources, selectedProvider, connectedProviders, pendingActionsByInstance]);

  const pinnedResources = useMemo(() => {
    return filteredResources.filter((r) => pinnedResourceIds.includes(r.id));
  }, [filteredResources, pinnedResourceIds]);

  const activeIncidents: AlertIncident[] = useMemo(() => {
    return filteredResources
      .filter((r) => r.status === 'CRITICAL' || r.status === 'WARNING')
      .map((r) => {
        const cpu = r.metricsSummary.cpuPercent;
        const mem = r.metricsSummary.memoryPercent;
        const isCpuHigh = typeof cpu === 'number' && cpu > 70;
        const val = isCpuHigh ? cpu! : typeof mem === 'number' ? mem : 0;
        return {
          id: `real-inc-${r.id}`,
          ruleId: 'multicloud-monitoring-threshold',
          resourceId: r.id,
          resourceName: r.name,
          provider: r.provider,
          severity: r.status === 'CRITICAL' ? 'CRITICAL' : 'WARN',
          triggeredAt: lastUpdated,
          valueRecorded: val,
          threshold: r.status === 'CRITICAL' ? 85 : 70,
          status: 'ACTIVE',
          message:
            r.status === 'CRITICAL'
              ? `Utilizacao elevada detectada em ${r.name} (${val.toFixed(1)}%).`
              : `Atencao operacional em ${r.name} (${val.toFixed(1)}%).`,
        };
      });
  }, [filteredResources, lastUpdated]);

  const kpis = useMemo(() => {
    const list = filteredResources;
    const total = list.length;
    const healthy = list.filter((r) => r.status === 'HEALTHY').length;
    const warning = list.filter((r) => r.status === 'WARNING').length;
    const critical = list.filter((r) => r.status === 'CRITICAL' || r.status === 'OFFLINE').length;
    const runningCount = list.filter((r) => r.lifecycleState === 'RUNNING').length;
    const uptimeSla = total > 0 ? Number(((runningCount / total) * 100).toFixed(1)) : 0;

    return {
      total,
      healthy,
      warning,
      critical,
      uptimeSla,
    };
  }, [filteredResources]);

  const togglePin = async (resourceId: string) => {
    if (!masterUser?.id) return;
    try {
      const updated = pinnedResourceIds.includes(resourceId)
        ? pinnedResourceIds.filter((id) => id !== resourceId)
        : [resourceId, ...pinnedResourceIds];
      setPinnedResourceIds(updated);
      await AsyncStorage.setItem(getPinnedStorageKey(masterUser.id), JSON.stringify(updated));
    } catch (err) {
      console.warn('[CloudContext] Erro ao salvar pin:', err);
    }
  };

  const isResourcePinned = (resourceId: string): boolean => {
    return pinnedResourceIds.includes(resourceId);
  };

  const refreshMetrics = async (forceRefresh = true): Promise<void> => {
    await fetchAllConnectedResources(forceRefresh);
  };

  const refreshAlertsCount = useCallback(async (): Promise<void> => {
    if (!masterUser?.id) return;
    await syncAndNotifyPendingAlerts(masterUser.id, setUnreadAlertsCount);
  }, [masterUser?.id]);

  const executeLifecycleAction = async (
    instance: CloudResource,
    action: InstanceLifecycleAction
  ): Promise<{ ok: boolean; message: string; simulated?: boolean }> => {
    const transitionalState: LifecycleState =
      action === 'START' ? 'STARTING' : action === 'STOP' ? 'STOPPING' : 'PROVISIONING';

    setPendingActionsByInstance((prev) => ({
      ...prev,
      [instance.id]: transitionalState,
    }));

    try {
      const res = await telemetryRepository.executeInstanceLifecycleAction({
        provider: instance.provider,
        instanceId: instance.ocid || instance.id,
        instanceName: instance.name,
        action,
        accountId: instance.provider === 'OCI' ? activeOciAccountId : null,
      });

      if (res.ok) {
        Vibration.vibrate(40);
        const finalState: LifecycleState =
          action === 'STOP'
            ? 'STOPPED'
            : ((res.lifecycleState as LifecycleState) || 'RUNNING');

        setResources((prev) =>
          prev.map((item) =>
            item.id === instance.id
              ? {
                  ...item,
                  lifecycleState: finalState,
                  status: finalState === 'STOPPED' ? 'OFFLINE' : 'HEALTHY',
                  metricsSummary:
                    finalState === 'STOPPED'
                      ? { ...item.metricsSummary, cpuPercent: 0, memoryPercent: 0 }
                      : item.metricsSummary,
                }
              : item
          )
        );
        setSelectedResource((prev) =>
          prev && prev.id === instance.id
            ? {
                ...prev,
                lifecycleState: finalState,
                status: finalState === 'STOPPED' ? 'OFFLINE' : 'HEALTHY',
              }
            : prev
        );
        // Sincroniza inventario real em segundo plano
        fetchAllConnectedResources(true).catch(() => {});
      }

      return {
        ok: res.ok,
        message: res.message,
        simulated: res.simulated,
      };
    } finally {
      setPendingActionsByInstance((prev) => {
        const copy = { ...prev };
        delete copy[instance.id];
        return copy;
      });
    }
  };

  const simulateLoadSpike = async (resourceId: string): Promise<void> => {
    telemetryRepository.triggerLoadSpike(resourceId);
    await fetchAllConnectedResources(false);
  };

  const mitigateAnomaly = async (
    resourceId: string
  ): Promise<{ ok: boolean; message: string }> => {
    const res = await telemetryRepository.mitigateRootCause(resourceId);
    await fetchAllConnectedResources(false);
    return { ok: res.ok, message: res.message };
  };

  const provisionInstance = async (
    targetProvider?: CloudProvider
  ): Promise<CloudResource | null> => {
    const prov = targetProvider || activeProvider;
    const created = await telemetryRepository.createInstance({
      name: `${prov} - Node-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      provider: prov,
      serviceType: prov === 'OCI' ? 'OCI_COMPUTE' : prov === 'AWS' ? 'EC2' : 'GCP_RUN',
      region:
        prov === 'OCI'
          ? 'sa-saopaulo-1'
          : prov === 'AWS'
            ? 'us-east-1'
            : 'southamerica-east1-b',
    });
    await fetchAllConnectedResources(false);
    return created.instance || null;
  };

  const deleteInstance = async (resourceId: string): Promise<void> => {
    await telemetryRepository.deleteInstance(resourceId);
    await fetchAllConnectedResources(false);
  };

  return (
    <CloudContext.Provider
      value={{
        resources,
        filteredResources,
        pinnedResources,
        pinnedResourceIds,
        selectedProvider,
        activeProvider,
        connectedProviders,
        activeAccount,
        isSimulationMode: telemetrySource === 'SIMULATION',
        timeRange,
        selectedResource,
        activeIncidents,
        unreadAlertsCount,
        pendingActionsByInstance,
        kpis,
        isLoading,
        lastUpdated,
        telemetrySource,
        providerSources,
        isLiveCloud:
          telemetrySource === 'LIVE_OCI' ||
          telemetrySource === 'LIVE_AWS' ||
          telemetrySource === 'LIVE_GCP',
        isOfflineCache,
        cachedAtHHmm,
        syncError,
        policyHint,
        setProviderFilter: (p) => {
          setSelectedProvider(p);
          if (p !== 'ALL') {
            switchActiveProvider(p);
          }
        },
        setActiveProvider: (p) => {
          setSelectedProvider(p);
          switchActiveProvider(p);
        },
        isProviderConnected,
        setTimeRange,
        setSelectedResource,
        refreshMetrics,
        refreshAlertsCount,
        setUnreadAlertsCount,
        togglePin,
        isResourcePinned,
        executeLifecycleAction,
        simulateLoadSpike,
        mitigateAnomaly,
        provisionInstance,
        deleteInstance,
      }}
    >
      {children}
    </CloudContext.Provider>
  );
};

export const useCloud = (): CloudContextData => {
  const context = useContext(CloudContext);
  if (!context) {
    throw new Error('useCloud deve ser utilizado dentro de um CloudProviderComponent');
  }
  return context;
};
