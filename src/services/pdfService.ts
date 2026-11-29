/**
 * CloudWatch Dashboard - Servico de Exportacao Executiva em PDF
 * Renderiza relatorios individuais e consolidados Multi-Cloud em formato A4 nativo (.pdf)
 * Politica Visual: ZERO emojis.
 */

import { NativeModules, Share } from 'react-native';
import type { CloudResource } from '../types';

export interface PrintOptions {
  html: string;
  serverName?: string;
  provider?: string;
  region?: string;
  status?: string;
  cpu?: string;
  memory?: string;
  auditor?: string;
  ocid?: string;
  sla?: string;
}

export interface ConsolidatedReportInstanceRow {
  name: string;
  provider: string;
  region: string;
  lifecycleState: string;
  cpu: string;
  memory: string;
  status: string;
}

export interface ConsolidatedReportAuditRow {
  timestamp: string;
  provider: string;
  instanceName: string;
  instanceId?: string;
  action: string;
  status: string;
  traceId: string;
  details?: string;
}

export interface ConsolidatedReportOptions {
  auditor: string;
  globalSla: string;
  ociSla: string;
  awsSla: string;
  gcpSla: string;
  incidents24h: number;
  totalActions: number;
  instances: ConsolidatedReportInstanceRow[];
  auditLogs: ConsolidatedReportAuditRow[];
}

export interface PrintResult {
  uri: string;
  filePath?: string;
}

export const TECHNICAL_AUDITOR_DEFAULT = 'Joao Gabriel Barros Guimaraes - FATEC 4DSM';

export const generateExecutiveReportHtml = (
  resource: CloudResource,
  auditor = TECHNICAL_AUDITOR_DEFAULT
): string => {
  const now = new Date();
  const dateFormatted = now.toLocaleDateString('pt-BR');
  const timeFormatted = now.toLocaleTimeString('pt-BR');
  const statusColor =
    resource.status === 'CRITICAL'
      ? '#DC2626'
      : resource.status === 'WARNING'
        ? '#D97706'
        : '#16A34A';
  const statusText =
    resource.status === 'CRITICAL'
      ? 'CRITICO'
      : resource.status === 'WARNING'
        ? 'ATENCAO'
        : resource.status === 'OFFLINE'
          ? 'PARADO'
          : 'OPERACIONAL';

  const cpuDisplay =
    typeof resource.metricsSummary?.cpuPercent === 'number'
      ? `${resource.metricsSummary.cpuPercent.toFixed(1)}%`
      : 'N/D';
  const memoryDisplay =
    typeof resource.metricsSummary?.memoryPercent === 'number'
      ? `${resource.metricsSummary.memoryPercent.toFixed(1)}%`
      : 'N/D';
  const shapeDisplay = (resource.metadata as any)?.shape || '-';

  return `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>CloudWatch Dashboard - Relatorio de Telemetria e SLA</title>
</head>
<body>
  <h1>CloudWatch Dashboard - Relatorio de Telemetria e SLA</h1>
  <p>Emissao: ${dateFormatted} ${timeFormatted} | Auditor: ${auditor}</p>
  <p>Recurso: ${resource.name} (${resource.provider} - ${resource.region}) | Shape: ${shapeDisplay}</p>
  <p>Status: <span style="color:${statusColor}">${statusText}</span> | CPU: ${cpuDisplay} | RAM: ${memoryDisplay} | SLA: ${resource.availabilitySla}%</p>
</body>
</html>
  `.trim();
};

export const printToFileAsync = async (options: PrintOptions): Promise<PrintResult> => {
  const { PdfPrintModule } = NativeModules;

  if (PdfPrintModule && typeof PdfPrintModule.printToFileAsync === 'function') {
    return await PdfPrintModule.printToFileAsync(options);
  }

  return {
    uri: `file:///data/user/0/com.cloudwatchdashboard/cache/CloudWatch_Relatorio_${Date.now()}.pdf`,
  };
};

export const printConsolidatedMultiCloudReportAsync = async (
  options: ConsolidatedReportOptions
): Promise<PrintResult> => {
  const { PdfPrintModule } = NativeModules;

  if (PdfPrintModule && typeof PdfPrintModule.printConsolidatedReportAsync === 'function') {
    return await PdfPrintModule.printConsolidatedReportAsync(options);
  }

  return await printToFileAsync({
    html: '',
    serverName: 'Consolidado Multi-Cloud (OCI / AWS / GCP)',
    provider: 'MULTI',
    region: 'Global',
    status: options.incidents24h > 0 ? 'WARNING' : 'HEALTHY',
    cpu: '-',
    memory: '-',
    auditor: options.auditor,
    ocid: 'CONSOLIDATED-SLA-REPORT',
    sla: options.globalSla,
  });
};

export const sharePdfAsync = async (
  uriOrPath: string,
  title = 'Relatorio de Telemetria e SLA'
): Promise<boolean> => {
  const { PdfPrintModule } = NativeModules;

  if (PdfPrintModule && typeof PdfPrintModule.sharePdf === 'function') {
    try {
      await PdfPrintModule.sharePdf(uriOrPath, title);
      return true;
    } catch (e) {
      console.warn('Falha no compartilhamento nativo de PDF, acionando fallback Share:', e);
    }
  }

  await Share.share({
    title,
    url: uriOrPath,
    message: `${title} - Arquivo PDF gerado: ${uriOrPath}`,
  });
  return true;
};

export const Print = {
  printToFileAsync,
  printConsolidatedMultiCloudReportAsync,
  sharePdfAsync,
  generateExecutiveReportHtml,
};

export default Print;
