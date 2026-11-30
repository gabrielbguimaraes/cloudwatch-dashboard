/**
 * MultiCloudConnectModal - Pareamento 1-Comando AWS & GCP (100% Real) + Formulario Manual Discreto
 * Politica Visual: Material Design 3 Dark sobrio, minimalista, ZERO emojis, ZERO modo demo.
 */

import React, { useState, useEffect, useRef } from 'react';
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
  NativeModules,
  Share,
  Linking,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { CloudLogo } from './common/CloudLogo';
import { CopyIcon, MailSendIcon, ShareIcon } from './common/AppIcons';
import { NEUTRAL_THEME } from '../theme/tokens';
import {
  telemetryRepository,
  OciPairingSessionPayload,
  OciPairingStatusPayload,
} from '../services/telemetryRepository';

interface MultiCloudConnectModalProps {
  visible: boolean;
  provider: 'AWS' | 'GCP' | null;
  onClose: () => void;
  onConnect: (
    provider: 'AWS' | 'GCP',
    credentials: Record<string, string>,
    enableBiometrics: boolean
  ) => Promise<{ success: boolean; error?: string }>;
  onPairedSuccess?: (provider: 'AWS' | 'GCP') => Promise<void> | void;
}

export const MultiCloudConnectModal: React.FC<MultiCloudConnectModalProps> = ({
  visible,
  provider,
  onClose,
  onConnect,
  onPairedSuccess,
}) => {
  const { masterUser } = useAuth();
  const [pairingSession, setPairingSession] = useState<OciPairingSessionPayload | null>(null);
  const [pairingStatus, setPairingStatus] = useState<OciPairingStatusPayload | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const [showManual, setShowManual] = useState(false);
  const [awsAccessKeyId, setAwsAccessKeyId] = useState('');
  const [awsSecretAccessKey, setAwsSecretAccessKey] = useState('');
  const [awsRegion, setAwsRegion] = useState('us-east-1');

  const [gcpProjectId, setGcpProjectId] = useState('');
  const [gcpZone, setGcpZone] = useState('southamerica-east1-b');
  const [gcpServiceAccountJson, setGcpServiceAccountJson] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const completedSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (visible) {
      setErrorMessage(null);
      setIsSubmitting(false);
      setIsGenerating(false);
      setPairingSession(null);
      setPairingStatus(null);
      setCopiedFeedback(false);
      setShowManual(false);
      completedSessionRef.current = null;
    }
  }, [visible, provider]);

  useEffect(() => {
    if (!pairingSession?.expiresAt) {
      setRemainingSeconds(0);
      return;
    }
    const updateTimer = () => {
      const diffMs = new Date(pairingSession.expiresAt).getTime() - Date.now();
      setRemainingSeconds(Math.max(0, Math.floor(diffMs / 1000)));
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [pairingSession?.expiresAt]);

  useEffect(() => {
    if (!visible || !provider || !pairingSession?.id) return;
    if (
      pairingStatus &&
      (pairingStatus.status === 'CONNECTED' ||
        pairingStatus.status === 'COMPLETED' ||
        pairingStatus.status === 'EXPIRED' ||
        pairingStatus.status === 'FAILED')
    ) {
      return;
    }

    let active = true;
    const poll = async () => {
      try {
        const res =
          provider === 'AWS'
            ? await telemetryRepository.getAwsPairingStatus(pairingSession.id)
            : await telemetryRepository.getGcpPairingStatus(pairingSession.id);

        if (!active || !res.ok || !res.data) return;
        setPairingStatus(res.data);

        if (
          (res.data.status === 'CONNECTED' ||
            res.data.status === 'COMPLETED' ||
            res.data.completed) &&
          completedSessionRef.current !== pairingSession.id
        ) {
          completedSessionRef.current = pairingSession.id;
          await onPairedSuccess?.(provider);
          onClose();
        } else if (res.data.status === 'FAILED' && res.data.errorMessage) {
          setErrorMessage(res.data.errorMessage);
        }
      } catch {
        // ignora falha transiente no polling
      }
    };

    poll();
    const timer = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [visible, provider, pairingSession?.id, pairingStatus?.status, onClose, onPairedSuccess]);

  if (!provider) return null;

  const isAws = provider === 'AWS';
  const accentColor = isAws ? '#FF9900' : '#4285F4';

  const handleGenerateCommand = async () => {
    setErrorMessage(null);
    setPairingStatus(null);
    setCopiedFeedback(false);
    setIsGenerating(true);
    try {
      const res = isAws
        ? await telemetryRepository.createAwsPairingSession()
        : await telemetryRepository.createGcpPairingSession();

      if (!res.ok || !res.data) {
        setErrorMessage(res.error || `Falha ao gerar comando ${provider}.`);
        return;
      }
      setPairingSession(res.data);
    } catch (err: any) {
      setErrorMessage(err?.message || `Erro ao gerar comando ${provider}.`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyCommand = async () => {
    if (!pairingSession?.command) return;
    try {
      const clipboard = (NativeModules as any)?.Clipboard;
      if (clipboard && typeof clipboard.setString === 'function') {
        clipboard.setString(pairingSession.command);
        setCopiedFeedback(true);
        setTimeout(() => setCopiedFeedback(false), 2500);
        return;
      }
      await Share.share({ message: pairingSession.command });
    } catch {
      setErrorMessage('Nao foi possivel copiar o comando.');
    }
  };

  const handleShareCommand = async () => {
    if (!pairingSession?.command) return;
    await Share.share({ message: pairingSession.command }).catch(() => {});
  };

  const handleEmailCommand = async () => {
    if (!pairingSession?.command) return;
    const recipient = masterUser?.email || '';
    const subject = 'CloudPocket - Comando Cloud Shell';
    const mailtoUrl = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(pairingSession.command)}`;
    try {
      await Linking.openURL(mailtoUrl);
    } catch {
      await Share.share({ message: pairingSession.command }).catch(() => {});
    }
  };

  const handleSubmitManual = async () => {
    setErrorMessage(null);
    if (isAws) {
      const cleanKey = awsAccessKeyId.trim().toUpperCase();
      const cleanSecret = awsSecretAccessKey.trim();
      const cleanRegion = awsRegion.trim().toLowerCase();

      if (!/^(AKIA|ASIA)[A-Z0-9]{16}$/.test(cleanKey)) {
        setErrorMessage('Access Key ID invalida.');
        return;
      }
      if (cleanSecret.length < 16) {
        setErrorMessage('Secret Access Key invalida.');
        return;
      }
      if (!/^[a-z]{2}-[a-z]+-\d+$/.test(cleanRegion)) {
        setErrorMessage('Regiao invalida.');
        return;
      }

      setIsSubmitting(true);
      const res = await onConnect(
        'AWS',
        {
          accessKeyId: cleanKey,
          secretAccessKey: cleanSecret,
          region: cleanRegion,
        },
        false
      );
      setIsSubmitting(false);
      if (res.success) {
        setAwsSecretAccessKey('');
        onClose();
      } else {
        setErrorMessage(res.error || 'Falha ao conectar AWS.');
      }
      return;
    }

    const cleanProject = gcpProjectId.trim().toLowerCase();
    const cleanZone = gcpZone.trim().toLowerCase();
    const cleanSa = gcpServiceAccountJson.trim();

    if (!/^[a-z][a-z0-9-]{4,29}$/.test(cleanProject)) {
      setErrorMessage('Project ID invalido.');
      return;
    }
    if (!/^[a-z]+-[a-z]+\d+-[a-z]$/.test(cleanZone)) {
      setErrorMessage('Zona invalida.');
      return;
    }
    if (!cleanSa.includes('client_email') || !cleanSa.includes('private_key')) {
      setErrorMessage('JSON da Service Account invalido.');
      return;
    }

    setIsSubmitting(true);
    const res = await onConnect(
      'GCP',
      {
        projectId: cleanProject,
        zone: cleanZone,
        serviceAccountJson: cleanSa,
      },
      false
    );
    setIsSubmitting(false);
    if (res.success) {
      setGcpServiceAccountJson('');
      onClose();
    } else {
      setErrorMessage(res.error || 'Falha ao conectar GCP.');
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.grabber} />

          <View style={styles.headerRow}>
            <CloudLogo provider={provider} size={32} />
            <Text style={styles.title}>Conectar {provider}</Text>
          </View>

          <ScrollView style={styles.bodyScroll} keyboardShouldPersistTaps="handled">
            {/* FLUXO 1-COMANDO VIA CLOUD SHELL */}
            <TouchableOpacity
              style={[styles.primaryCmdBtn, { backgroundColor: accentColor }]}
              onPress={handleGenerateCommand}
              disabled={isGenerating}
              activeOpacity={0.85}
            >
              {isGenerating ? (
                <ActivityIndicator size="small" color={isAws ? '#111827' : '#FFFFFF'} />
              ) : (
                <Text style={[styles.primaryCmdText, { color: isAws ? '#111827' : '#FFFFFF' }]}>
                  {pairingSession ? 'Gerar novo comando' : 'Gerar comando (Cloud Shell)'}
                </Text>
              )}
            </TouchableOpacity>

            {pairingSession?.command ? (
              <View style={styles.commandCard}>
                <Text selectable style={styles.commandMono}>
                  {pairingSession.command}
                </Text>

                <View style={styles.cmdActionsRow}>
                  <TouchableOpacity
                    style={styles.copyBtn}
                    onPress={handleCopyCommand}
                    activeOpacity={0.8}
                  >
                    <CopyIcon size={13} color="#FFFFFF" />
                    <Text style={styles.copyBtnText}>
                      {copiedFeedback ? 'Copiado' : 'Copiar'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.shareBtn}
                    onPress={handleEmailCommand}
                    activeOpacity={0.8}
                  >
                    <MailSendIcon size={13} color="#93C5FD" />
                    <Text style={styles.shareBtnText}>Enviar por e-mail</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.shareIconBtn}
                    onPress={handleShareCommand}
                    activeOpacity={0.8}
                    accessibilityLabel="Compartilhar"
                  >
                    <ShareIcon size={13} color="#E2E8F0" />
                  </TouchableOpacity>
                </View>

                <View style={styles.pollRow}>
                  <ActivityIndicator size="small" color="#93C5FD" />
                  <Text style={styles.pollText}>Aguardando Cloud Shell...</Text>
                  <Text style={styles.timerMono}>{formatTimer(remainingSeconds)}</Text>
                </View>
              </View>
            ) : null}

            {/* ALTERNATIVA MANUAL COLAPSAVEL */}
            <TouchableOpacity
              style={styles.manualToggle}
              onPress={() => setShowManual((v) => !v)}
              activeOpacity={0.75}
            >
              <Text style={styles.manualToggleText}>
                {showManual ? 'Ocultar credenciais manuais' : 'Inserir credenciais manualmente'}
              </Text>
            </TouchableOpacity>

            {showManual && (
              <View style={styles.formBlock}>
                {isAws ? (
                  <>
                    <Text style={styles.inputLabel}>ACCESS KEY ID</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="AKIA..."
                      placeholderTextColor="#6B7280"
                      autoCapitalize="characters"
                      value={awsAccessKeyId}
                      onChangeText={setAwsAccessKeyId}
                    />

                    <Text style={styles.inputLabel}>SECRET ACCESS KEY</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="Chave secreta"
                      placeholderTextColor="#6B7280"
                      secureTextEntry
                      autoCapitalize="none"
                      value={awsSecretAccessKey}
                      onChangeText={setAwsSecretAccessKey}
                    />

                    <Text style={styles.inputLabel}>REGIAO</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="us-east-1"
                      placeholderTextColor="#6B7280"
                      autoCapitalize="none"
                      value={awsRegion}
                      onChangeText={setAwsRegion}
                    />
                  </>
                ) : (
                  <>
                    <Text style={styles.inputLabel}>PROJECT ID</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="meu-projeto-gcp"
                      placeholderTextColor="#6B7280"
                      autoCapitalize="none"
                      value={gcpProjectId}
                      onChangeText={setGcpProjectId}
                    />

                    <Text style={styles.inputLabel}>ZONA</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="southamerica-east1-b"
                      placeholderTextColor="#6B7280"
                      autoCapitalize="none"
                      value={gcpZone}
                      onChangeText={setGcpZone}
                    />

                    <Text style={styles.inputLabel}>JSON DA SERVICE ACCOUNT</Text>
                    <TextInput
                      style={[styles.input, styles.multilineInput]}
                      placeholder='{"type":"service_account",...}'
                      placeholderTextColor="#6B7280"
                      multiline
                      autoCapitalize="none"
                      value={gcpServiceAccountJson}
                      onChangeText={setGcpServiceAccountJson}
                    />
                  </>
                )}

                <TouchableOpacity
                  style={[styles.manualSubmitBtn, { borderColor: accentColor }]}
                  onPress={handleSubmitManual}
                  disabled={isSubmitting}
                  activeOpacity={0.85}
                >
                  {isSubmitting ? (
                    <ActivityIndicator size="small" color="#F1F5F9" />
                  ) : (
                    <Text style={styles.manualSubmitText}>Conectar</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {errorMessage && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            )}
          </ScrollView>

          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={onClose}
            disabled={isSubmitting}
            activeOpacity={0.8}
          >
            <Text style={styles.cancelText}>Fechar</Text>
          </TouchableOpacity>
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
    marginBottom: 16,
  },
  title: {
    color: '#F1F5F9',
    fontSize: 17,
    fontWeight: '700',
  },
  bodyScroll: {
    maxHeight: 420,
  },
  primaryCmdBtn: {
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  primaryCmdText: {
    fontSize: 13,
    fontWeight: '800',
  },
  commandCard: {
    backgroundColor: '#0F131A',
    borderWidth: 1,
    borderColor: '#28303E',
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  commandMono: {
    color: '#93C5FD',
    fontSize: 11.5,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    lineHeight: 17,
  },
  cmdActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  copyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1D4ED8',
    borderRadius: 8,
    paddingVertical: 9,
  },
  copyBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  shareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1E2634',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingVertical: 9,
  },
  shareBtnText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  shareIconBtn: {
    backgroundColor: '#1E2634',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pollRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
  },
  pollText: {
    flex: 1,
    color: '#94A3B8',
    fontSize: 12,
  },
  timerMono: {
    color: '#93C5FD',
    fontSize: 11.5,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  manualToggle: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  manualToggleText: {
    color: '#93C5FD',
    fontSize: 12,
    fontWeight: '600',
  },
  formBlock: {
    gap: 6,
    paddingBottom: 10,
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
    minHeight: 84,
    textAlignVertical: 'top',
  },
  manualSubmitBtn: {
    marginTop: 10,
    backgroundColor: '#1E2532',
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 11,
    alignItems: 'center',
  },
  manualSubmitText: {
    color: '#F1F5F9',
    fontSize: 13,
    fontWeight: '700',
  },
  errorBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.4)',
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12,
  },
  cancelBtn: {
    marginTop: 14,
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
});
