/**
 * AlertsScreen - Central de Alertas Inteligentes e Limiares (US17)
 *  - Lista alertas ativos e historicos com severidade CRITICAL / WARNING e reconhecimento
 *  - Configura limiares de CPU %, Memoria % e Queda de Instancia (STATUS)
 *  - Dispara notificacao critica real na barra do Android com som, vibracao e banner heads-up
 *  - Politica Visual: ZERO emojis
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Switch,
  RefreshControl,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useCloud } from '../context/CloudContext';
import {
  telemetryRepository,
  AlertEventItem,
  AlertRuleConfig,
} from '../services/telemetryRepository';
import {
  displayCriticalAlertNotification,
  markAlertAlreadyNotified,
  requestAndroidNotificationPermission,
} from '../services/notificationService';
import { BellIcon, ActivityPulseIcon } from '../components/common/AppIcons';
import { Toast } from '../components/common/Toast';
import { NEUTRAL_THEME } from '../theme/tokens';

export const AlertsScreen: React.FC = () => {
  const { masterUser, activeProvider } = useAuth();
  const { selectedResource, setUnreadAlertsCount } = useCloud();

  const [alerts, setAlerts] = useState<AlertEventItem[]>([]);
  const [cpuThreshold, setCpuThreshold] = useState<number>(85);
  const [cpuEnabled, setCpuEnabled] = useState<boolean>(true);
  const [memThreshold, setMemThreshold] = useState<number>(85);
  const [memEnabled, setMemEnabled] = useState<boolean>(true);
  const [statusEnabled, setStatusEnabled] = useState<boolean>(true);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isTestingAlert, setIsTestingAlert] = useState<boolean>(false);
  const [isSavingRules, setIsSavingRules] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const loadAlertsAndRules = useCallback(async () => {
    try {
      const [alertsRes, rules] = await Promise.all([
        telemetryRepository.getAlerts(),
        telemetryRepository.getAlertRules(),
      ]);

      if (alertsRes.ok) {
        setAlerts(alertsRes.alerts);
        setUnreadAlertsCount(alertsRes.unreadCount);
      }

      const cpuRule = rules.find((r) => r.metric === 'CPU');
      const memRule = rules.find((r) => r.metric === 'MEMORY');
      const stRule = rules.find((r) => r.metric === 'STATUS');

      if (cpuRule) {
        setCpuThreshold(Number(cpuRule.threshold) || 85);
        setCpuEnabled(Boolean(cpuRule.enabled));
      }
      if (memRule) {
        setMemThreshold(Number(memRule.threshold) || 85);
        setMemEnabled(Boolean(memRule.enabled));
      }
      if (stRule) {
        setStatusEnabled(Boolean(stRule.enabled));
      }
    } finally {
      setIsLoading(false);
    }
  }, [setUnreadAlertsCount]);

  useEffect(() => {
    requestAndroidNotificationPermission().catch(() => {});
    loadAlertsAndRules();
  }, [loadAlertsAndRules]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadAlertsAndRules();
    setIsRefreshing(false);
  };

  const handleAcknowledge = async (alertItem: AlertEventItem) => {
    setAlerts((prev) =>
      prev.map((a) => (a.id === alertItem.id ? { ...a, acknowledged: true } : a))
    );
    setUnreadAlertsCount((prev) => Math.max(0, prev - 1));

    const ok = await telemetryRepository.acknowledgeAlert(alertItem.id);
    if (ok) {
      setToastMessage('Alerta marcado como reconhecido');
    }
  };

  const handleSaveRules = async () => {
    setIsSavingRules(true);
    try {
      const payloads: AlertRuleConfig[] = [
        { provider: 'ALL', metric: 'CPU', threshold: cpuThreshold, enabled: cpuEnabled },
        { provider: 'ALL', metric: 'MEMORY', threshold: memThreshold, enabled: memEnabled },
        { provider: 'ALL', metric: 'STATUS', threshold: 1, enabled: statusEnabled },
      ];
      for (const p of payloads) {
        await telemetryRepository.saveAlertRule(p);
      }
      setToastMessage('Regras de limiar salvas no monitor em segundo plano');
    } finally {
      setIsSavingRules(false);
    }
  };

  const handleTriggerTestNotification = async () => {
    setIsTestingAlert(true);
    try {
      const targetRes = await telemetryRepository.triggerTestCriticalAlert({
        provider: selectedResource?.provider || activeProvider,
        instanceName: selectedResource?.name || 'vnic-sidebrain-prd',
        instanceId: selectedResource?.ocid || selectedResource?.id,
      });

      if (masterUser?.id) {
        markAlertAlreadyNotified(masterUser.id, targetRes.alert.id);
      }

      await displayCriticalAlertNotification(targetRes.alert);

      setAlerts((prev) => [targetRes.alert, ...prev]);
      setUnreadAlertsCount((prev) => prev + 1);
      setToastMessage('Notificacao critica enviada para a barra do Android');
    } finally {
      setIsTestingAlert(false);
    }
  };

  const unreadCount = alerts.filter((a) => !a.acknowledged).length;

  const adjustValue = (current: number, delta: number) => {
    return Math.min(99, Math.max(40, current + delta));
  };

  const formatTimestamp = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor="#93C5FD"
          />
        }
      >
        <View style={styles.header}>
          <View style={styles.headerTopRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Alertas Inteligentes</Text>
              <Text style={styles.headerSubtitle}>
                Monitoramento continuo de SLA (60s) e notificacoes nativas Android
              </Text>
            </View>
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>{unreadCount} PENDENTES</Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.testAlertBtn}
            onPress={handleTriggerTestNotification}
            disabled={isTestingAlert}
            activeOpacity={0.85}
          >
            {isTestingAlert ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <BellIcon size={16} color="#FFFFFF" focused />
                <Text style={styles.testAlertBtnText}>Testar Notificacao Critica</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* CONFIGURACAO DE LIMIARES */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <ActivityPulseIcon size={15} color="#93C5FD" />
            <Text style={styles.sectionTag}>REGRAS E LIMIARES DE DISPARO</Text>
          </View>

          {/* Regra CPU */}
          <View style={styles.ruleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.ruleTitle}>Sobrecarga de CPU</Text>
              <Text style={styles.ruleSub}>Dispara alerta quando CPU igual ou acima do limite</Text>
            </View>
            <View style={styles.stepperGroup}>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => setCpuThreshold((v) => adjustValue(v, -5))}
              >
                <Text style={styles.stepBtnText}>-</Text>
              </TouchableOpacity>
              <Text style={styles.thresholdMono}>{cpuThreshold}%</Text>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => setCpuThreshold((v) => adjustValue(v, 5))}
              >
                <Text style={styles.stepBtnText}>+</Text>
              </TouchableOpacity>
            </View>
            <Switch
              value={cpuEnabled}
              onValueChange={setCpuEnabled}
              trackColor={{ false: '#2A303C', true: '#1D4ED8' }}
              thumbColor={cpuEnabled ? '#93C5FD' : '#9CA3AF'}
            />
          </View>

          {/* Regra Memoria */}
          <View style={styles.ruleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.ruleTitle}>Pressao de Memoria RAM</Text>
              <Text style={styles.ruleSub}>Dispara alerta quando RAM igual ou acima do limite</Text>
            </View>
            <View style={styles.stepperGroup}>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => setMemThreshold((v) => adjustValue(v, -5))}
              >
                <Text style={styles.stepBtnText}>-</Text>
              </TouchableOpacity>
              <Text style={styles.thresholdMono}>{memThreshold}%</Text>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => setMemThreshold((v) => adjustValue(v, 5))}
              >
                <Text style={styles.stepBtnText}>+</Text>
              </TouchableOpacity>
            </View>
            <Switch
              value={memEnabled}
              onValueChange={setMemEnabled}
              trackColor={{ false: '#2A303C', true: '#1D4ED8' }}
              thumbColor={memEnabled ? '#93C5FD' : '#9CA3AF'}
            />
          </View>

          {/* Regra Queda de Instancia */}
          <View style={[styles.ruleRow, { borderBottomWidth: 0, paddingBottom: 4 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.ruleTitle}>Indisponibilidade / Queda (STOPPED)</Text>
              <Text style={styles.ruleSub}>Notifica imediatamente se uma VM ficar offline</Text>
            </View>
            <Switch
              value={statusEnabled}
              onValueChange={setStatusEnabled}
              trackColor={{ false: '#2A303C', true: '#1D4ED8' }}
              thumbColor={statusEnabled ? '#93C5FD' : '#9CA3AF'}
            />
          </View>

          <TouchableOpacity
            style={styles.saveRulesBtn}
            onPress={handleSaveRules}
            disabled={isSavingRules}
            activeOpacity={0.85}
          >
            {isSavingRules ? (
              <ActivityIndicator size="small" color="#E2E8F0" />
            ) : (
              <Text style={styles.saveRulesText}>Salvar Limiares de Monitoramento</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* LISTA DE EVENTOS DE ALERTA */}
        <View style={styles.card}>
          <Text style={styles.sectionTag}>HISTORICO DE EVENTOS E INCIDENTES</Text>

          {isLoading ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator size="small" color="#93C5FD" />
              <Text style={styles.emptyText}>Sincronizando central de alertas...</Text>
            </View>
          ) : alerts.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Nenhum incidente registrado</Text>
              <Text style={styles.emptyText}>
                Todas as instancias monitoradas operam dentro dos parametros configurados. Use o
                botao acima para validar a notificacao nativa no aparelho.
              </Text>
            </View>
          ) : (
            alerts.map((item) => {
              const isCritical = item.severity === 'CRITICAL';
              return (
                <View
                  key={String(item.id)}
                  style={[
                    styles.alertItem,
                    !item.acknowledged && styles.alertItemUnread,
                    isCritical && !item.acknowledged && styles.alertItemCriticalBorder,
                  ]}
                >
                  <View style={styles.alertTopRow}>
                    <View style={styles.badgesGroup}>
                      <View
                        style={[
                          styles.sevBadge,
                          isCritical ? styles.sevCritical : styles.sevWarning,
                        ]}
                      >
                        <Text
                          style={[
                            styles.sevBadgeText,
                            { color: isCritical ? '#FCA5A5' : '#FCD34D' },
                          ]}
                        >
                          {item.severity}
                        </Text>
                      </View>
                      <View style={styles.providerBadge}>
                        <Text style={styles.providerBadgeText}>{item.provider}</Text>
                      </View>
                    </View>
                    <Text style={styles.timeMono}>{formatTimestamp(item.createdAt)}</Text>
                  </View>

                  <Text style={styles.alertTitle}>{item.title}</Text>
                  <Text style={styles.alertMessage}>{item.message}</Text>

                  <View style={styles.alertFooterRow}>
                    <Text style={styles.instanceMono} numberOfLines={1}>
                      {item.instanceName || item.instanceId || 'Host Multi-Cloud'}
                    </Text>
                    {item.acknowledged ? (
                      <View style={styles.ackDoneTag}>
                        <Text style={styles.ackDoneText}>RECONHECIDO</Text>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={styles.ackBtn}
                        onPress={() => handleAcknowledge(item)}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.ackBtnText}>Reconhecer</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      <Toast message={toastMessage} onDismiss={() => setToastMessage(null)} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: NEUTRAL_THEME.background,
  },
  container: {
    padding: 16,
    paddingBottom: 110,
  },
  header: {
    marginBottom: 16,
    gap: 12,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitle: {
    color: '#F1F5F9',
    fontSize: 21,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 3,
    lineHeight: 17,
  },
  unreadBadge: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  unreadBadgeText: {
    color: '#93C5FD',
    fontSize: 10,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  testAlertBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#B91C1C',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  testAlertBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  card: {
    backgroundColor: NEUTRAL_THEME.surfaceCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: NEUTRAL_THEME.borderDefault,
    padding: 15,
    marginBottom: 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 10,
  },
  sectionTag: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 6,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#232832',
  },
  ruleTitle: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '700',
  },
  ruleSub: {
    color: '#94A3B8',
    fontSize: 11,
    marginTop: 2,
  },
  stepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#11151C',
    borderWidth: 1,
    borderColor: '#28303E',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  stepBtn: {
    width: 22,
    height: 22,
    borderRadius: 5,
    backgroundColor: '#1E2532',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '800',
  },
  thresholdMono: {
    color: '#93C5FD',
    fontSize: 12,
    fontWeight: '800',
    minWidth: 34,
    textAlign: 'center',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  saveRulesBtn: {
    marginTop: 12,
    backgroundColor: '#1F2937',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 9,
    paddingVertical: 11,
    alignItems: 'center',
  },
  saveRulesText: {
    color: '#E2E8F0',
    fontSize: 12.5,
    fontWeight: '700',
  },
  emptyBox: {
    paddingVertical: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '700',
  },
  emptyText: {
    color: '#94A3B8',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  alertItem: {
    backgroundColor: '#131720',
    borderWidth: 1,
    borderColor: '#242B37',
    borderRadius: 11,
    padding: 12,
    marginTop: 10,
  },
  alertItemUnread: {
    backgroundColor: '#171D28',
    borderColor: '#334155',
  },
  alertItemCriticalBorder: {
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  alertTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 7,
  },
  badgesGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sevBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 5,
    borderWidth: 1,
  },
  sevCritical: {
    backgroundColor: 'rgba(220, 38, 38, 0.16)',
    borderColor: 'rgba(248, 113, 113, 0.45)',
  },
  sevWarning: {
    backgroundColor: 'rgba(217, 119, 6, 0.16)',
    borderColor: 'rgba(251, 191, 36, 0.45)',
  },
  sevBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  providerBadge: {
    backgroundColor: '#1E2532',
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  providerBadgeText: {
    color: '#CBD5E1',
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  timeMono: {
    color: '#64748B',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  alertTitle: {
    color: '#F1F5F9',
    fontSize: 13.5,
    fontWeight: '700',
    marginBottom: 4,
  },
  alertMessage: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  alertFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  instanceMono: {
    flex: 1,
    color: '#93C5FD',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  ackBtn: {
    backgroundColor: '#1D4ED8',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  ackBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  ackDoneTag: {
    backgroundColor: 'rgba(34, 197, 94, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(74, 222, 128, 0.3)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  ackDoneText: {
    color: '#86EFAC',
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
});
