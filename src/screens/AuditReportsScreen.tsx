/**
 * AuditReportsScreen - Auditoria e Relatorio PDF Multi-Cloud
 * Politica Visual: Minimalista, exportacao exclusiva em PDF, ZERO emojis.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useCloud } from '../context/CloudContext';
import {
  telemetryRepository,
  AuditLogRecord,
  SlaMultiCloudSummary,
  FinOpsEstimateSummary,
} from '../services/telemetryRepository';
import {
  Print,
  sharePdfAsync,
  ConsolidatedReportAuditRow,
} from '../services/pdfService';
import {
  FileReportIcon,
  ShieldAuditIcon,
} from '../components/common/AppIcons';
import { Toast } from '../components/common/Toast';
import { NEUTRAL_THEME } from '../theme/tokens';
import type { CloudProvider } from '../types';

export const AuditReportsScreen: React.FC<{ navigation?: any }> = ({ navigation }) => {
  const { masterUser, activeProvider } = useAuth();
  const { resources, kpis } = useCloud();

  const [providerFilter, setProviderFilter] = useState<'ALL' | CloudProvider>('ALL');
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [slaSummary, setSlaSummary] = useState<SlaMultiCloudSummary | null>(null);
  const [finopsSummary, setFinopsSummary] = useState<FinOpsEstimateSummary | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const loadAuditData = useCallback(async () => {
    try {
      const [logsRes, summary, finopsRes] = await Promise.all([
        telemetryRepository.getAuditLogs({ provider: providerFilter, limit: 50 }),
        telemetryRepository.getSlaSummary(),
        telemetryRepository.getFinOpsEstimate(),
      ]);
      if (logsRes.ok) {
        setAuditLogs(logsRes.logs);
      }
      if (summary) {
        setSlaSummary(summary);
      }
      if (finopsRes) {
        setFinopsSummary(finopsRes);
      }
    } finally {
      setIsLoading(false);
    }
  }, [providerFilter]);

  useEffect(() => {
    loadAuditData();
  }, [loadAuditData]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadAuditData();
    setIsRefreshing(false);
  };

  const resolveProviderSlaLabel = (prov: CloudProvider): string => {
    const serverVal = slaSummary?.providers?.[prov]?.slaPercent;
    if (typeof serverVal === 'number') {
      return `${serverVal.toFixed(2)}%`;
    }
    const localSubset = resources.filter((r) => r.provider === prov);
    if (localSubset.length === 0) return 'N/D';
    const running = localSubset.filter((r) => r.lifecycleState === 'RUNNING').length;
    return `${((running / localSubset.length) * 100).toFixed(1)}%`;
  };

  const globalSlaDisplay = slaSummary
    ? `${slaSummary.globalSlaPercent.toFixed(2)}%`
    : `${kpis.uptimeSla.toFixed(1)}%`;

  const formatLogRowsForExport = (): ConsolidatedReportAuditRow[] => {
    if (auditLogs.length > 0) {
      return auditLogs.map((l) => ({
        timestamp: l.createdAt,
        provider: l.provider,
        instanceName: l.instanceName,
        instanceId: l.instanceId || '',
        action: l.action,
        status: l.status,
        traceId: l.traceId || '-',
        details: l.details || '',
      }));
    }

    return [
      {
        timestamp: new Date().toISOString(),
        provider: activeProvider,
        instanceName: 'Multi-Cloud',
        instanceId: 'snapshot',
        action: 'EXPORT_REPORT',
        status: 'SUCCESS',
        traceId: `tr-${Date.now().toString(36)}`,
        details: 'Relatorio PDF CloudPocket',
      },
    ];
  };

  const handleExportConsolidatedPdf = async () => {
    setIsExportingPdf(true);
    try {
      const auditorLabel = masterUser
        ? `${masterUser.username} (${masterUser.email})`
        : 'Auditor CloudPocket';

      const pdfRes = await Print.printConsolidatedMultiCloudReportAsync({
        auditor: auditorLabel,
        globalSla: globalSlaDisplay,
        ociSla: resolveProviderSlaLabel('OCI'),
        awsSla: resolveProviderSlaLabel('AWS'),
        gcpSla: resolveProviderSlaLabel('GCP'),
        incidents24h: slaSummary?.criticalIncidents24h ?? 0,
        totalActions: slaSummary?.totalOperationalActions ?? auditLogs.length,
        instances: resources.map((r) => ({
          name: r.name,
          provider: r.provider,
          region: r.region,
          lifecycleState: r.lifecycleState,
          cpu:
            typeof r.metricsSummary?.cpuPercent === 'number'
              ? `${r.metricsSummary.cpuPercent.toFixed(1)}%`
              : 'N/D',
          memory:
            typeof r.metricsSummary?.memoryPercent === 'number'
              ? `${r.metricsSummary.memoryPercent.toFixed(1)}%`
              : 'N/D',
          status: r.status,
        })),
        auditLogs: formatLogRowsForExport(),
      });

      await telemetryRepository.recordReportExport('PDF', activeProvider);
      await sharePdfAsync(pdfRes.uri, 'Relatorio SLA Multi-Cloud (PDF)');
      await loadAuditData();
      setToastMessage('PDF gerado');
    } catch {
      setToastMessage('Falha ao exportar PDF');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const formatDateTime = (iso: string) => {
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
        <View style={styles.headerRow}>
          {navigation?.canGoBack?.() && (
            <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
              <Text style={styles.backBtnText}>Voltar</Text>
            </TouchableOpacity>
          )}
          <Text style={styles.headerTitle}>Auditoria</Text>
        </View>

        {/* PAINEL DE SLA */}
        <View style={styles.card}>
          <View style={styles.sectionHeaderRow}>
            <ShieldAuditIcon size={15} color="#93C5FD" />
            <Text style={styles.sectionTag}>SLA</Text>
          </View>

          <View style={styles.slaGrid}>
            <View style={[styles.slaCard, { borderLeftColor: '#C74634' }]}>
              <Text style={styles.slaCardLabel}>OCI</Text>
              <Text style={styles.slaCardValue}>{resolveProviderSlaLabel('OCI')}</Text>
              <Text style={styles.slaCardMeta}>
                {slaSummary?.providers?.OCI?.totalResources ??
                  resources.filter((r) => r.provider === 'OCI').length}{' '}
                VMs
              </Text>
            </View>

            <View style={[styles.slaCard, { borderLeftColor: '#FF9900' }]}>
              <Text style={styles.slaCardLabel}>AWS</Text>
              <Text style={styles.slaCardValue}>{resolveProviderSlaLabel('AWS')}</Text>
              <Text style={styles.slaCardMeta}>
                {slaSummary?.providers?.AWS?.totalResources ??
                  resources.filter((r) => r.provider === 'AWS').length}{' '}
                VMs
              </Text>
            </View>

            <View style={[styles.slaCard, { borderLeftColor: '#4285F4' }]}>
              <Text style={styles.slaCardLabel}>GCP</Text>
              <Text style={styles.slaCardValue}>{resolveProviderSlaLabel('GCP')}</Text>
              <Text style={styles.slaCardMeta}>
                {slaSummary?.providers?.GCP?.totalResources ??
                  resources.filter((r) => r.provider === 'GCP').length}{' '}
                VMs
              </Text>
            </View>

            <View style={[styles.slaCard, { borderLeftColor: '#22C55E' }]}>
              <Text style={styles.slaCardLabel}>GLOBAL</Text>
              <Text style={[styles.slaCardValue, { color: '#4ADE80' }]}>{globalSlaDisplay}</Text>
              <Text style={styles.slaCardMeta}>
                {slaSummary?.criticalIncidents24h ?? 0} criticos
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.exportPdfBtn}
            onPress={handleExportConsolidatedPdf}
            disabled={isExportingPdf}
            activeOpacity={0.85}
          >
            {isExportingPdf ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <FileReportIcon size={15} color="#FFFFFF" />
                <Text style={styles.exportBtnText}>Exportar PDF</Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* FINOPS — CUSTO MENSAL ESTIMADO */}
        <View style={styles.card}>
          <View style={styles.finopsHeaderRow}>
            <Text style={styles.sectionTag}>CUSTO MENSAL ESTIMADO</Text>
            <View
              style={[
                styles.finopsTierPill,
                (finopsSummary?.totalMonthlyUsd ?? 0) === 0
                  ? styles.finopsPillFree
                  : styles.finopsPillPaid,
              ]}
            >
              <Text
                style={[
                  styles.finopsPillText,
                  { color: (finopsSummary?.totalMonthlyUsd ?? 0) === 0 ? '#86EFAC' : '#93C5FD' },
                ]}
              >
                {(finopsSummary?.totalMonthlyUsd ?? 0) === 0 ? 'Always Free' : 'Estimativa 730h'}
              </Text>
            </View>
          </View>

          <Text style={styles.finopsTotalValue}>
            {`US$ ${(finopsSummary?.totalMonthlyUsd ?? 0).toFixed(2).replace('.', ',')}`}
          </Text>

          <View style={styles.finopsProvidersList}>
            {(['OCI', 'AWS', 'GCP'] as const).map((prov) => {
              const pInfo = finopsSummary?.providers?.[prov];
              const localCount = resources.filter((r) => r.provider === prov).length;
              const count = pInfo?.instanceCount ?? localCount;
              const usd = pInfo?.monthlyUsd ?? 0;
              const tier = pInfo?.tierLabel || (count === 0 ? 'Sem recursos' : 'Free Tier');
              return (
                <View key={prov} style={styles.finopsProvRow}>
                  <Text style={styles.finopsProvName}>{prov}</Text>
                  <Text style={styles.finopsProvMeta}>
                    {count} {count === 1 ? 'VM' : 'VMs'} • {tier}
                  </Text>
                  <Text style={styles.finopsProvCost}>
                    {`US$ ${usd.toFixed(2).replace('.', ',')}`}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>

        {/* REGISTROS */}
        <View style={styles.card}>
          <Text style={styles.sectionTag}>REGISTROS</Text>

          <View style={styles.filterPillsRow}>
            {(['ALL', 'OCI', 'AWS', 'GCP'] as const).map((f) => {
              const active = providerFilter === f;
              return (
                <TouchableOpacity
                  key={f}
                  style={[styles.filterPill, active && styles.filterPillActive]}
                  onPress={() => setProviderFilter(f)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                    {f === 'ALL' ? 'Todos' : f}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {isLoading ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator size="small" color="#93C5FD" />
            </View>
          ) : auditLogs.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>Nenhum registro.</Text>
            </View>
          ) : (
            auditLogs.map((log) => {
              const isSuccess = log.status === 'SUCCESS';
              return (
                <View key={String(log.id)} style={styles.logItem}>
                  <View style={styles.logHeaderRow}>
                    <View style={styles.logBadges}>
                      <View style={styles.actionBadge}>
                        <Text style={styles.actionBadgeText}>{log.action}</Text>
                      </View>
                      <View style={styles.provBadge}>
                        <Text style={styles.provBadgeText}>{log.provider}</Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          isSuccess ? styles.statusSuccess : styles.statusFailed,
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            { color: isSuccess ? '#86EFAC' : '#FCA5A5' },
                          ]}
                        >
                          {log.status}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.logTimeMono}>{formatDateTime(log.createdAt)}</Text>
                  </View>

                  <Text style={styles.logInstance}>{log.instanceName}</Text>
                  {log.details ? <Text style={styles.logDetails}>{log.details}</Text> : null}

                  <Text selectable style={styles.traceIdMono} numberOfLines={1}>
                    {log.traceId || '-'}
                  </Text>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  backBtn: {
    backgroundColor: '#181C24',
    borderWidth: 1,
    borderColor: '#2A313F',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  backBtnText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  headerTitle: {
    color: '#F1F5F9',
    fontSize: 21,
    fontWeight: '700',
  },
  card: {
    backgroundColor: NEUTRAL_THEME.surfaceCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: NEUTRAL_THEME.borderDefault,
    padding: 16,
    marginBottom: 16,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 12,
  },
  sectionTag: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  slaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  slaCard: {
    width: '48%',
    backgroundColor: '#12161E',
    borderWidth: 1,
    borderColor: '#242B37',
    borderLeftWidth: 3,
    borderRadius: 10,
    padding: 12,
  },
  slaCardLabel: {
    color: '#94A3B8',
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  slaCardValue: {
    color: '#F1F5F9',
    fontSize: 18,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginTop: 4,
  },
  slaCardMeta: {
    color: '#64748B',
    fontSize: 11,
    marginTop: 3,
  },
  exportPdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1D4ED8',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  exportBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    marginBottom: 6,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#131720',
    borderWidth: 1,
    borderColor: '#252C39',
  },
  filterPillActive: {
    backgroundColor: '#1E293B',
    borderColor: '#60A5FA',
  },
  filterPillText: {
    color: '#94A3B8',
    fontSize: 11.5,
    fontWeight: '700',
  },
  filterPillTextActive: {
    color: '#F1F5F9',
  },
  emptyBox: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  emptyText: {
    color: '#94A3B8',
    fontSize: 12.5,
  },
  logItem: {
    backgroundColor: '#131720',
    borderWidth: 1,
    borderColor: '#232A36',
    borderRadius: 10,
    padding: 12,
    marginTop: 10,
  },
  logHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  logBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  actionBadge: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  actionBadgeText: {
    color: '#93C5FD',
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  provBadge: {
    backgroundColor: '#1B202B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  provBadgeText: {
    color: '#CBD5E1',
    fontSize: 9.5,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  statusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  statusSuccess: {
    backgroundColor: 'rgba(22, 163, 74, 0.14)',
    borderColor: 'rgba(74, 222, 128, 0.35)',
  },
  statusFailed: {
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
    borderColor: 'rgba(248, 113, 113, 0.35)',
  },
  statusBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  logTimeMono: {
    color: '#64748B',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  logInstance: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  logDetails: {
    color: '#94A3B8',
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 6,
  },
  traceIdMono: {
    color: '#64748B',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  finopsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  finopsTierPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  finopsPillFree: {
    backgroundColor: 'rgba(22, 163, 74, 0.14)',
    borderColor: 'rgba(74, 222, 128, 0.35)',
  },
  finopsPillPaid: {
    backgroundColor: 'rgba(37, 99, 235, 0.14)',
    borderColor: 'rgba(96, 165, 250, 0.4)',
  },
  finopsPillText: {
    fontSize: 10,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  finopsTotalValue: {
    color: '#F1F5F9',
    fontSize: 22,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 12,
  },
  finopsProvidersList: {
    gap: 8,
  },
  finopsProvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#12161E',
    borderWidth: 1,
    borderColor: '#232A36',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  finopsProvName: {
    color: '#E2E8F0',
    fontSize: 11.5,
    fontWeight: '800',
    width: 44,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  finopsProvMeta: {
    flex: 1,
    color: '#94A3B8',
    fontSize: 11.5,
  },
  finopsProvCost: {
    color: '#86EFAC',
    fontSize: 12,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
});
