/**
 * AuditReportsScreen - Auditoria Avancada e Relatorio Consolidado Multi-Cloud (US18)
 *  - Painel comparativo de SLA Multi-Cloud (Oracle OCI, Amazon AWS, Google Cloud e Global)
 *  - Exportacao executiva A4 em PDF Consolidado (.pdf) e Planilha de Auditoria (.csv UTF-8)
 *  - Trilha cronologica de acoes operacionais com filtro por provedor e trace_id monoespacado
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
} from '../services/telemetryRepository';
import {
  Print,
  sharePdfAsync,
  exportAuditLogsCsvAsync,
  ConsolidatedReportAuditRow,
} from '../services/pdfService';
import {
  FileReportIcon,
  TableCsvIcon,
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
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [exportingFormat, setExportingFormat] = useState<'PDF' | 'CSV' | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const loadAuditData = useCallback(async () => {
    try {
      const [logsRes, summary] = await Promise.all([
        telemetryRepository.getAuditLogs({ provider: providerFilter, limit: 50 }),
        telemetryRepository.getSlaSummary(),
      ]);
      if (logsRes.ok) {
        setAuditLogs(logsRes.logs);
      }
      if (summary) {
        setSlaSummary(summary);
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
        instanceName: 'Inventario Multi-Cloud',
        instanceId: 'snapshot-atual',
        action: 'EXPORT_REPORT',
        status: 'SUCCESS',
        traceId: `tr-${Date.now().toString(36)}`,
        details: 'Exportacao consolidada gerada pelo CloudWatch Dashboard',
      },
    ];
  };

  const handleExportConsolidatedPdf = async () => {
    setExportingFormat('PDF');
    try {
      const auditorLabel = masterUser
        ? `${masterUser.username} (${masterUser.email})`
        : 'Auditor CloudWatch';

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
      await sharePdfAsync(pdfRes.uri, 'Relatorio Consolidado Multi-Cloud (PDF)');
      await loadAuditData();
      setToastMessage('Relatorio PDF consolidado gerado com sucesso');
    } catch {
      setToastMessage('Falha ao exportar relatorio PDF consolidado');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportCsv = async () => {
    setExportingFormat('CSV');
    try {
      const rows = formatLogRowsForExport();
      await telemetryRepository.recordReportExport('CSV', activeProvider);
      await exportAuditLogsCsvAsync(rows, 'Trilha de Auditoria Multi-Cloud (CSV)');
      await loadAuditData();
      setToastMessage('Planilha CSV UTF-8 exportada com sucesso');
    } catch {
      setToastMessage('Falha ao exportar planilha CSV');
    } finally {
      setExportingFormat(null);
    }
  };

  const formatDateTime = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return `${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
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
        {/* TOPO */}
        <View style={styles.headerRow}>
          {navigation?.canGoBack?.() && (
            <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
              <Text style={styles.backBtnText}>Voltar</Text>
            </TouchableOpacity>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Auditoria & SLA Multi-Cloud</Text>
            <Text style={styles.headerSubtitle}>
              Disponibilidade consolidada (OCI, AWS e GCP) e rastreabilidade por trace_id
            </Text>
          </View>
        </View>

        {/* PAINEL COMPARATIVO DE SLA MULTI-CLOUD */}
        <View style={styles.card}>
          <View style={styles.sectionHeaderRow}>
            <ShieldAuditIcon size={15} color="#93C5FD" />
            <Text style={styles.sectionTag}>PAINEL DE SLA MULTI-CLOUD</Text>
          </View>

          <View style={styles.slaGrid}>
            <View style={[styles.slaCard, { borderLeftColor: '#C74634' }]}>
              <Text style={styles.slaCardLabel}>ORACLE OCI</Text>
              <Text style={styles.slaCardValue}>{resolveProviderSlaLabel('OCI')}</Text>
              <Text style={styles.slaCardMeta}>
                {slaSummary?.providers?.OCI?.totalResources ??
                  resources.filter((r) => r.provider === 'OCI').length}{' '}
                recursos
              </Text>
            </View>

            <View style={[styles.slaCard, { borderLeftColor: '#FF9900' }]}>
              <Text style={styles.slaCardLabel}>AMAZON AWS</Text>
              <Text style={styles.slaCardValue}>{resolveProviderSlaLabel('AWS')}</Text>
              <Text style={styles.slaCardMeta}>
                {slaSummary?.providers?.AWS?.totalResources ??
                  resources.filter((r) => r.provider === 'AWS').length}{' '}
                recursos
              </Text>
            </View>

            <View style={[styles.slaCard, { borderLeftColor: '#4285F4' }]}>
              <Text style={styles.slaCardLabel}>GOOGLE CLOUD</Text>
              <Text style={styles.slaCardValue}>{resolveProviderSlaLabel('GCP')}</Text>
              <Text style={styles.slaCardMeta}>
                {slaSummary?.providers?.GCP?.totalResources ??
                  resources.filter((r) => r.provider === 'GCP').length}{' '}
                recursos
              </Text>
            </View>

            <View style={[styles.slaCard, { borderLeftColor: '#22C55E' }]}>
              <Text style={styles.slaCardLabel}>SLA GLOBAL</Text>
              <Text style={[styles.slaCardValue, { color: '#4ADE80' }]}>{globalSlaDisplay}</Text>
              <Text style={styles.slaCardMeta}>
                {slaSummary?.criticalIncidents24h ?? 0} incidentes 24h
              </Text>
            </View>
          </View>

          {/* BOTOES DE EXPORTACAO PDF E CSV */}
          <View style={styles.exportRow}>
            <TouchableOpacity
              style={styles.exportPdfBtn}
              onPress={handleExportConsolidatedPdf}
              disabled={exportingFormat !== null}
              activeOpacity={0.85}
            >
              {exportingFormat === 'PDF' ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <FileReportIcon size={15} color="#FFFFFF" />
                  <Text style={styles.exportBtnText}>Relatorio Consolidado</Text>
                  <View style={styles.formatPillPdf}>
                    <Text style={styles.formatPillText}>PDF</Text>
                  </View>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportCsvBtn}
              onPress={handleExportCsv}
              disabled={exportingFormat !== null}
              activeOpacity={0.85}
            >
              {exportingFormat === 'CSV' ? (
                <ActivityIndicator size="small" color="#6EE7B7" />
              ) : (
                <>
                  <TableCsvIcon size={15} color="#6EE7B7" />
                  <Text style={styles.exportCsvText}>Planilha</Text>
                  <View style={styles.formatPillCsv}>
                    <Text style={[styles.formatPillText, { color: '#6EE7B7' }]}>CSV</Text>
                  </View>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* TRILHA DE AUDITORIA */}
        <View style={styles.card}>
          <Text style={styles.sectionTag}>TRILHA DE AUDITORIA OPERACIONAL</Text>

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
              <Text style={styles.emptyText}>Carregando registros de auditoria...</Text>
            </View>
          ) : auditLogs.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Nenhuma acao registrada neste filtro</Text>
              <Text style={styles.emptyText}>
                Execute comandos operacionais (Iniciar, Reiniciar, Parar), conecte uma nuvem ou
                exporte um relatorio para visualizar os registros auditados com trace_id.
              </Text>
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
                    trace_id: {log.traceId || '-'}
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
    fontSize: 20,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  card: {
    backgroundColor: NEUTRAL_THEME.surfaceCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: NEUTRAL_THEME.borderDefault,
    padding: 15,
    marginBottom: 14,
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
  exportRow: {
    flexDirection: 'row',
    gap: 8,
  },
  exportPdfBtn: {
    flex: 1.45,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1D4ED8',
    borderRadius: 9,
    paddingVertical: 11,
    paddingHorizontal: 10,
  },
  exportBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  exportCsvBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#13221E',
    borderWidth: 1,
    borderColor: '#1F473A',
    borderRadius: 9,
    paddingVertical: 11,
    paddingHorizontal: 10,
  },
  exportCsvText: {
    color: '#D1FAE5',
    fontSize: 12,
    fontWeight: '700',
  },
  formatPillPdf: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  formatPillCsv: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
  },
  formatPillText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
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
  logItem: {
    backgroundColor: '#131720',
    borderWidth: 1,
    borderColor: '#232A36',
    borderRadius: 10,
    padding: 12,
    marginTop: 9,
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
});
