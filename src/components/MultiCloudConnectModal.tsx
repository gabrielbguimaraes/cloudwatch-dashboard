/**
 * MultiCloudConnectModal - Pareamento Multi-Cloud Unificado (US14 AWS & US15 GCP)
 * Oferece duas opcoes claras e sobrias:
 *  1. Conectar Conta Real (validacao de formato e criptografia AES-256-GCM no BFF)
 *  2. Ativar Ambiente Demonstrativo (motor dinamico controlado sem exigir conta paga)
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { CloudLogo } from './common/CloudLogo';
import { NEUTRAL_THEME } from '../theme/tokens';

interface MultiCloudConnectModalProps {
  visible: boolean;
  provider: 'AWS' | 'GCP' | null;
  onClose: () => void;
  onConnect: (
    provider: 'AWS' | 'GCP',
    credentials: Record<string, string>,
    enableBiometrics: boolean
  ) => Promise<{ success: boolean; error?: string }>;
}

export const MultiCloudConnectModal: React.FC<MultiCloudConnectModalProps> = ({
  visible,
  provider,
  onClose,
  onConnect,
}) => {
  const [tab, setTab] = useState<'REAL' | 'DEMO'>('REAL');
  const [awsAccessKeyId, setAwsAccessKeyId] = useState('');
  const [awsSecretAccessKey, setAwsSecretAccessKey] = useState('');
  const [awsRegion, setAwsRegion] = useState('us-east-1');

  const [gcpProjectId, setGcpProjectId] = useState('');
  const [gcpZone, setGcpZone] = useState('southamerica-east1-b');
  const [gcpServiceAccountJson, setGcpServiceAccountJson] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setErrorMessage(null);
      setIsSubmitting(false);
      setTab('REAL');
    }
  }, [visible, provider]);

  if (!provider) return null;

  const isAws = provider === 'AWS';
  const accentColor = isAws ? '#FF9900' : '#4285F4';

  const handleSubmitReal = async () => {
    setErrorMessage(null);
    if (isAws) {
      const cleanKey = awsAccessKeyId.trim().toUpperCase();
      const cleanSecret = awsSecretAccessKey.trim();
      const cleanRegion = awsRegion.trim().toLowerCase();

      if (!/^(AKIA|ASIA)[A-Z0-9]{16}$/.test(cleanKey)) {
        setErrorMessage(
          'Informe um Access Key ID valido (iniciando com AKIA ou ASIA e 20 caracteres).'
        );
        return;
      }
      if (cleanSecret.length < 16) {
        setErrorMessage('Informe a Secret Access Key completa da AWS.');
        return;
      }
      if (!/^[a-z]{2}-[a-z]+-\d+$/.test(cleanRegion)) {
        setErrorMessage('Informe uma regiao AWS valida (ex.: us-east-1 ou sa-east-1).');
        return;
      }

      setIsSubmitting(true);
      const res = await onConnect(
        'AWS',
        {
          accessKeyId: cleanKey,
          secretAccessKey: cleanSecret,
          region: cleanRegion,
          mode: 'USER_API_KEY',
        },
        false
      );
      setIsSubmitting(false);
      if (res.success) {
        setAwsSecretAccessKey('');
        onClose();
      } else {
        setErrorMessage(res.error || 'Falha ao conectar conta AWS.');
      }
      return;
    }

    const cleanProject = gcpProjectId.trim().toLowerCase();
    const cleanZone = gcpZone.trim().toLowerCase();
    const cleanSa = gcpServiceAccountJson.trim();

    if (!/^[a-z][a-z0-9-]{4,29}$/.test(cleanProject)) {
      setErrorMessage('Informe um Project ID valido do Google Cloud (ex.: meu-projeto-gcp).');
      return;
    }
    if (!/^[a-z]+-[a-z]+\d+-[a-z]$/.test(cleanZone)) {
      setErrorMessage('Informe uma zona Compute Engine valida (ex.: southamerica-east1-b).');
      return;
    }
    if (!cleanSa.includes('client_email') || !cleanSa.includes('private_key')) {
      setErrorMessage(
        'Cole o conteudo JSON da Service Account contendo client_email e private_key.'
      );
      return;
    }

    setIsSubmitting(true);
    const res = await onConnect(
      'GCP',
      {
        projectId: cleanProject,
        zone: cleanZone,
        serviceAccountJson: cleanSa,
        mode: 'USER_API_KEY',
      },
      false
    );
    setIsSubmitting(false);
    if (res.success) {
      setGcpServiceAccountJson('');
      onClose();
    } else {
      setErrorMessage(res.error || 'Falha ao conectar projeto Google Cloud.');
    }
  };

  const handleActivateDemo = async () => {
    setErrorMessage(null);
    setIsSubmitting(true);

    const demoPayload: Record<string, string> = isAws
      ? {
          accessKeyId: 'AKIADEMOCLOUDWATCH01',
          secretAccessKey: 'demo-aws-secret-cloudwatch-fallback',
          region: awsRegion.trim() || 'us-east-1',
          mode: 'DEMO',
        }
      : {
          projectId: gcpProjectId.trim() || 'cloudwatch-gcp-prd',
          zone: gcpZone.trim() || 'southamerica-east1-b',
          serviceAccountJson: 'DEMO',
          mode: 'DEMO',
        };

    const res = await onConnect(provider, demoPayload, false);
    setIsSubmitting(false);
    if (res.success) {
      onClose();
    } else {
      setErrorMessage(res.error || `Nao foi possivel ativar o ambiente demonstrativo ${provider}.`);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.grabber} />

          <View style={styles.headerRow}>
            <CloudLogo provider={provider} size={34} />
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>
                {isAws ? 'Amazon Web Services (AWS)' : 'Google Cloud Platform (GCP)'}
              </Text>
              <Text style={styles.subtitle}>
                {isAws
                  ? 'EC2 & CloudWatch via SDK Oficial'
                  : 'Compute Engine & Cloud Monitoring via OAuth2'}
              </Text>
            </View>
          </View>

          <View style={styles.modeSwitchRow}>
            <TouchableOpacity
              style={[
                styles.modeBtn,
                tab === 'REAL' && { borderColor: accentColor, backgroundColor: '#1E2530' },
              ]}
              onPress={() => {
                setTab('REAL');
                setErrorMessage(null);
              }}
              activeOpacity={0.8}
            >
              <Text style={[styles.modeBtnText, tab === 'REAL' && { color: '#FFFFFF' }]}>
                Conectar Conta Real
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.modeBtn,
                tab === 'DEMO' && { borderColor: accentColor, backgroundColor: '#1E2530' },
              ]}
              onPress={() => {
                setTab('DEMO');
                setErrorMessage(null);
              }}
              activeOpacity={0.8}
            >
              <Text style={[styles.modeBtnText, tab === 'DEMO' && { color: '#FFFFFF' }]}>
                Ambiente Demonstrativo
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.bodyScroll} keyboardShouldPersistTaps="handled">
            {tab === 'REAL' ? (
              isAws ? (
                <View style={styles.formBlock}>
                  <Text style={styles.inputLabel}>ACCESS KEY ID</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="AKIAIOSFODNN7EXAMPLE"
                    placeholderTextColor="#6B7280"
                    autoCapitalize="characters"
                    value={awsAccessKeyId}
                    onChangeText={setAwsAccessKeyId}
                  />

                  <Text style={styles.inputLabel}>SECRET ACCESS KEY</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Chave secreta IAM somente leitura"
                    placeholderTextColor="#6B7280"
                    secureTextEntry
                    autoCapitalize="none"
                    value={awsSecretAccessKey}
                    onChangeText={setAwsSecretAccessKey}
                  />

                  <Text style={styles.inputLabel}>REGIAO AWS</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="us-east-1 ou sa-east-1"
                    placeholderTextColor="#6B7280"
                    autoCapitalize="none"
                    value={awsRegion}
                    onChangeText={setAwsRegion}
                  />

                  <Text style={styles.securityNote}>
                    As credenciais sao validadas e cifradas com AES-256-GCM exclusivamente no
                    servidor BFF, sem armazenamento em texto claro no aparelho.
                  </Text>
                </View>
              ) : (
                <View style={styles.formBlock}>
                  <Text style={styles.inputLabel}>PROJECT ID</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="meu-projeto-gcp-01"
                    placeholderTextColor="#6B7280"
                    autoCapitalize="none"
                    value={gcpProjectId}
                    onChangeText={setGcpProjectId}
                  />

                  <Text style={styles.inputLabel}>ZONA COMPUTE ENGINE</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="southamerica-east1-b"
                    placeholderTextColor="#6B7280"
                    autoCapitalize="none"
                    value={gcpZone}
                    onChangeText={setGcpZone}
                  />

                  <Text style={styles.inputLabel}>JSON DA SERVICE ACCOUNT (OAUTH2)</Text>
                  <TextInput
                    style={[styles.input, styles.multilineInput]}
                    placeholder='{"type":"service_account","project_id":"...","client_email":"...","private_key":"-----BEGIN PRIVATE KEY-----..."}'
                    placeholderTextColor="#6B7280"
                    multiline
                    autoCapitalize="none"
                    value={gcpServiceAccountJson}
                    onChangeText={setGcpServiceAccountJson}
                  />

                  <Text style={styles.securityNote}>
                    A chave privada da Service Account e descartada da memoria local logo apos o
                    envio seguro ao BFF (AES-256-GCM).
                  </Text>
                </View>
              )
            ) : (
              <View style={styles.demoCard}>
                <View style={styles.demoBadgeRow}>
                  <View style={styles.demoBadge}>
                    <Text style={styles.demoBadgeText}>SIMULADO CONTROLADO</Text>
                  </View>
                </View>
                <Text style={styles.demoTitle}>
                  Ativar Ambiente Demonstrativo ({provider})
                </Text>
                <Text style={styles.demoDesc}>
                  Conecta imediatamente instancias demonstrativas de {isAws ? 'AWS EC2' : 'Google Compute Engine'} ao seu painel unificado para validar o filtro Multi-Cloud, acoes operacionais Start/Stop/Reboot, alertas e relatorios consolidados sem exigir faturamento ativo em {provider}.
                </Text>
              </View>
            )}

            {errorMessage && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}
          </ScrollView>

          <View style={styles.footerRow}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={isSubmitting}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelText}>Cancelar</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.confirmBtn, { backgroundColor: accentColor }]}
              onPress={tab === 'REAL' ? handleSubmitReal : handleActivateDemo}
              disabled={isSubmitting}
              activeOpacity={0.85}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#0B0F17" />
              ) : (
                <Text style={[styles.confirmText, { color: isAws ? '#111827' : '#FFFFFF' }]}>
                  {tab === 'REAL' ? 'Validar e Conectar' : 'Ativar Demonstracao'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.76)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: NEUTRAL_THEME.surfaceElevated,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderWidth: 1,
    borderColor: '#2D333F',
    padding: 20,
    maxHeight: '88%',
    paddingBottom: Platform.OS === 'ios' ? 34 : 22,
  },
  grabber: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#4B5563',
    alignSelf: 'center',
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  title: {
    color: '#F1F5F9',
    fontSize: 16,
    fontWeight: '700',
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
  },
  modeSwitchRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#2B3240',
    backgroundColor: '#141820',
    alignItems: 'center',
  },
  modeBtnText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '700',
  },
  bodyScroll: {
    maxHeight: 360,
  },
  formBlock: {
    gap: 6,
    paddingBottom: 8,
  },
  inputLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginTop: 6,
  },
  input: {
    backgroundColor: '#0F131A',
    borderWidth: 1,
    borderColor: '#28303E',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F1F5F9',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  multilineInput: {
    minHeight: 92,
    textAlignVertical: 'top',
  },
  securityNote: {
    color: '#64748B',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 6,
  },
  demoCard: {
    backgroundColor: '#131822',
    borderWidth: 1,
    borderColor: '#273246',
    borderRadius: 12,
    padding: 16,
    marginVertical: 6,
  },
  demoBadgeRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  demoBadge: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  demoBadgeText: {
    color: '#93C5FD',
    fontSize: 10,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  demoTitle: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 6,
  },
  demoDesc: {
    color: '#94A3B8',
    fontSize: 12,
    lineHeight: 18,
  },
  errorBox: {
    marginTop: 10,
    padding: 11,
    borderRadius: 8,
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.4)',
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12,
    lineHeight: 17,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2D333F',
    backgroundColor: '#171B22',
    alignItems: 'center',
  },
  cancelText: {
    color: '#CBD5E1',
    fontSize: 13,
    fontWeight: '700',
  },
  confirmBtn: {
    flex: 1.4,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: {
    fontSize: 13,
    fontWeight: '800',
  },
});
