/**
 * AdvancedSecurityCard - Gestao de Biometria e 2FA (TOTP sem QR Code)
 * Politica Visual: Material Design 3 Dark sobrio, minimalista, ZERO emojis.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  TextInput,
  ActivityIndicator,
  NativeModules,
  Share,
  Platform,
  ScrollView,
  Linking,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import type { SecurityStatusPayload, TwoFactorSetupPayload } from '../services/api';
import {
  FingerprintIcon,
  GovernanceIcon,
  CopyIcon,
  RefreshCwIcon,
} from './common/AppIcons';
import { NEUTRAL_THEME } from '../theme/tokens';

interface AdvancedSecurityCardProps {
  onShowToast: (msg: string) => void;
}

function formatBase32Groups(secret: string): string {
  const clean = String(secret || '').replace(/\s+/g, '').toUpperCase();
  return clean.match(/.{1,4}/g)?.join(' ') || clean;
}

export const AdvancedSecurityCard: React.FC<AdvancedSecurityCardProps> = ({ onShowToast }) => {
  const {
    hasPasswordlessDevice,
    passwordlessDeviceId,
    getSecurityStatus,
    enrollPasswordlessBiometrics,
    revokePasswordlessBiometrics,
    setupTwoFactor,
    verifyTwoFactorSetup,
    disableTwoFactor,
  } = useAuth();

  const [status, setStatus] = useState<SecurityStatusPayload | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isEnrollingBio, setIsEnrollingBio] = useState(false);

  const [isSetupModalOpen, setIsSetupModalOpen] = useState(false);
  const [setupData, setSetupData] = useState<TwoFactorSetupPayload | null>(null);
  const [copiedKeyFeedback, setCopiedKeyFeedback] = useState(false);
  const [confirmCode, setConfirmCode] = useState('');
  const [isConfirmingSetup, setIsConfirmingSetup] = useState(false);
  const [generatedBackupCodes, setGeneratedBackupCodes] = useState<string[] | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [isDisableModalOpen, setIsDisableModalOpen] = useState(false);
  const [disableCode, setDisableCode] = useState('');
  const [isDisabling, setIsDisabling] = useState(false);
  const [disableError, setDisableError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await getSecurityStatus();
      if (res.success && res.data) {
        setStatus(res.data);
      }
    } finally {
      setIsLoading(false);
    }
  }, [getSecurityStatus]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const copyText = async (text: string, toastLabel?: string): Promise<boolean> => {
    try {
      const clipboard = (NativeModules as any)?.Clipboard;
      if (clipboard && typeof clipboard.setString === 'function') {
        clipboard.setString(text);
        if (toastLabel) onShowToast(toastLabel);
        return true;
      }
      await Share.share({ message: text });
      return true;
    } catch {
      onShowToast('Nao foi possivel copiar.');
      return false;
    }
  };

  const handleCopyBase32Key = async () => {
    if (!setupData?.secret) return;
    const rawSecret = setupData.secret.replace(/\s+/g, '');
    const ok = await copyText(rawSecret, 'Chave copiada');
    if (ok) {
      setCopiedKeyFeedback(true);
      setTimeout(() => setCopiedKeyFeedback(false), 2500);
    }
  };

  const handleOpenAuthenticatorApp = async () => {
    if (!setupData?.otpauthUrl) return;
    try {
      await Linking.openURL(setupData.otpauthUrl);
    } catch {
      onShowToast('Copie a chave e adicione no autenticador');
    }
  };

  const handleEnrollPasswordless = async () => {
    setIsEnrollingBio(true);
    try {
      const res = await enrollPasswordlessBiometrics();
      if (res.success) {
        onShowToast('Biometria ativada neste aparelho');
        await loadStatus();
      } else {
        onShowToast(res.error || 'Falha ao ativar biometria.');
      }
    } finally {
      setIsEnrollingBio(false);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    const res = await revokePasswordlessBiometrics(deviceId);
    if (res.success) {
      onShowToast('Dispositivo revogado');
      await loadStatus();
    } else {
      onShowToast(res.error || 'Falha ao revogar dispositivo.');
    }
  };

  const handleOpenTwoFactorSetup = async () => {
    setSetupError(null);
    setConfirmCode('');
    setCopiedKeyFeedback(false);
    setGeneratedBackupCodes(null);
    setSetupData(null);
    setIsSetupModalOpen(true);

    const res = await setupTwoFactor();
    if (res.success && res.data) {
      setSetupData(res.data);
    } else {
      setSetupError(res.error || 'Falha ao gerar chave 2FA.');
    }
  };

  const handleConfirmTwoFactorSetup = async () => {
    setSetupError(null);
    if (confirmCode.trim().length < 6) {
      setSetupError('Digite o codigo de 6 digitos.');
      return;
    }

    setIsConfirmingSetup(true);
    const res = await verifyTwoFactorSetup(confirmCode.trim());
    setIsConfirmingSetup(false);

    if (res.success && res.backupCodes) {
      setGeneratedBackupCodes(res.backupCodes);
      await loadStatus();
      onShowToast('2FA ativado');
    } else {
      setSetupError(res.error || 'Codigo invalido.');
    }
  };

  const handleConfirmDisableTwoFactor = async () => {
    setDisableError(null);
    if (disableCode.trim().length < 6) {
      setDisableError('Informe o codigo de 6 digitos ou recuperacao.');
      return;
    }

    setIsDisabling(true);
    const res = await disableTwoFactor(disableCode.trim());
    setIsDisabling(false);

    if (res.success) {
      setIsDisableModalOpen(false);
      setDisableCode('');
      await loadStatus();
      onShowToast('2FA desativado');
    } else {
      setDisableError(res.error || 'Codigo invalido.');
    }
  };

  const passwordlessActive = Boolean(status?.passwordlessEnabled || hasPasswordlessDevice);
  const totpActive = Boolean(status?.totpEnabled);

  return (
    <View style={styles.card}>
      <View style={styles.cardHeaderRow}>
        <View style={styles.cardTitleGroup}>
          <GovernanceIcon size={15} color="#93C5FD" focused />
          <Text style={styles.sectionTag}>SEGURANCA</Text>
        </View>
        <TouchableOpacity style={styles.refreshChip} onPress={loadStatus} disabled={isLoading}>
          {isLoading ? (
            <ActivityIndicator size="small" color="#93C5FD" />
          ) : (
            <RefreshCwIcon size={12} color="#93C5FD" />
          )}
        </TouchableOpacity>
      </View>

      {/* BLOCO 1: BIOMETRIA */}
      <View style={styles.featureBlock}>
        <View style={styles.featureHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>Biometria</Text>
          </View>
          <View
            style={[
              styles.statusPill,
              passwordlessActive ? styles.statusPillActive : styles.statusPillInactive,
            ]}
          >
            <Text
              style={[
                styles.statusPillText,
                { color: passwordlessActive ? '#86EFAC' : '#94A3B8' },
              ]}
            >
              {passwordlessActive ? 'ATIVO' : 'INATIVO'}
            </Text>
          </View>
        </View>

        {status?.enrolledDevices && status.enrolledDevices.length > 0 && (
          <View style={styles.devicesList}>
            {status.enrolledDevices.map((dev) => {
              const isCurrent = dev.deviceId === passwordlessDeviceId;
              return (
                <View key={dev.id || dev.deviceId} style={styles.deviceRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.deviceName} numberOfLines={1}>
                      {dev.deviceName}
                      {isCurrent ? ' (Atual)' : ''}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.revokeChipBtn}
                    onPress={() => handleRevokeDevice(dev.deviceId)}
                  >
                    <Text style={styles.revokeChipText}>Revogar</Text>
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}

        <TouchableOpacity
          style={styles.primaryActionBtn}
          onPress={handleEnrollPasswordless}
          disabled={isEnrollingBio}
          activeOpacity={0.85}
        >
          {isEnrollingBio ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <FingerprintIcon size={15} color="#FFFFFF" />
              <Text style={styles.primaryActionText}>
                {hasPasswordlessDevice ? 'Atualizar biometria' : 'Ativar biometria'}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      <View style={styles.divider} />

      {/* BLOCO 2: 2FA */}
      <View style={styles.featureBlock}>
        <View style={styles.featureHeaderRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.featureTitle}>2FA (Autenticador)</Text>
            {totpActive && (
              <Text style={styles.backupCountMeta}>
                {status?.backupCodesRemaining ?? 0} codigos de recuperacao
              </Text>
            )}
          </View>
          <View
            style={[
              styles.statusPill,
              totpActive ? styles.statusPillActive : styles.statusPillInactive,
            ]}
          >
            <Text
              style={[
                styles.statusPillText,
                { color: totpActive ? '#86EFAC' : '#94A3B8' },
              ]}
            >
              {totpActive ? 'ATIVO' : 'INATIVO'}
            </Text>
          </View>
        </View>

        {totpActive ? (
          <TouchableOpacity
            style={styles.dangerOutlineBtn}
            onPress={() => {
              setDisableCode('');
              setDisableError(null);
              setIsDisableModalOpen(true);
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.dangerOutlineText}>Desativar 2FA</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.secondaryActionBtn}
            onPress={handleOpenTwoFactorSetup}
            activeOpacity={0.85}
          >
            <GovernanceIcon size={15} color="#93C5FD" />
            <Text style={styles.secondaryActionText}>Ativar 2FA</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* MODAL: CONFIGURAR 2FA SEM QR CODE */}
      <Modal
        visible={isSetupModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsSetupModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.modalTitle}>
                {generatedBackupCodes ? 'Codigos de recuperacao' : 'Ativar 2FA'}
              </Text>

              {generatedBackupCodes ? (
                <View>
                  <View style={styles.backupGrid}>
                    {generatedBackupCodes.map((code) => (
                      <View key={code} style={styles.backupCodeBox}>
                        <Text selectable style={styles.backupCodeText}>
                          {code}
                        </Text>
                      </View>
                    ))}
                  </View>

                  <TouchableOpacity
                    style={styles.copySecretBtn}
                    onPress={() =>
                      copyText(generatedBackupCodes.join('\n'), 'Codigos copiados')
                    }
                  >
                    <CopyIcon size={14} color="#E2E8F0" />
                    <Text style={styles.copySecretText}>Copiar codigos</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.primaryActionBtn, { marginTop: 12 }]}
                    onPress={() => {
                      setIsSetupModalOpen(false);
                      setGeneratedBackupCodes(null);
                    }}
                  >
                    <Text style={styles.primaryActionText}>Concluir</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View>
                  {!setupData && !setupError ? (
                    <View style={styles.loadingQrBox}>
                      <ActivityIndicator size="small" color="#93C5FD" />
                    </View>
                  ) : null}

                  {setupData?.secret ? (
                    <View style={styles.secretBox}>
                      <Text selectable style={styles.secretValueMono}>
                        {formatBase32Groups(setupData.secret)}
                      </Text>

                      <View style={styles.secretActionsCol}>
                        <TouchableOpacity
                          style={styles.primaryCopyBtn}
                          onPress={handleCopyBase32Key}
                          activeOpacity={0.85}
                        >
                          <CopyIcon size={14} color="#FFFFFF" />
                          <Text style={styles.primaryCopyText}>
                            {copiedKeyFeedback ? 'Copiado' : 'Copiar chave'}
                          </Text>
                        </TouchableOpacity>

                        {setupData.otpauthUrl ? (
                          <TouchableOpacity
                            style={styles.copySecretBtn}
                            onPress={handleOpenAuthenticatorApp}
                            activeOpacity={0.8}
                          >
                            <Text style={styles.copySecretText}>Abrir no autenticador</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  ) : null}

                  <Text style={styles.inputLabel}>CODIGO DO AUTENTICADOR</Text>
                  <TextInput
                    style={styles.codeInput}
                    value={confirmCode}
                    onChangeText={setConfirmCode}
                    placeholder="000000"
                    placeholderTextColor="#64748B"
                    keyboardType="number-pad"
                    maxLength={6}
                  />

                  {setupError && <Text style={styles.errorText}>{setupError}</Text>}

                  <View style={styles.modalFooterRow}>
                    <TouchableOpacity
                      style={styles.modalCancelBtn}
                      onPress={() => setIsSetupModalOpen(false)}
                    >
                      <Text style={styles.modalCancelText}>Cancelar</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.modalConfirmBtn}
                      onPress={handleConfirmTwoFactorSetup}
                      disabled={isConfirmingSetup || !setupData}
                    >
                      {isConfirmingSetup ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.modalConfirmText}>Ativar</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* MODAL: DESATIVAR 2FA */}
      <Modal
        visible={isDisableModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsDisableModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Desativar 2FA</Text>
            <TextInput
              style={[styles.codeInput, { marginTop: 12 }]}
              value={disableCode}
              onChangeText={setDisableCode}
              placeholder="000000"
              placeholderTextColor="#64748B"
              autoCapitalize="characters"
              maxLength={12}
            />

            {disableError && <Text style={styles.errorText}>{disableError}</Text>}

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setIsDisableModalOpen(false)}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalConfirmBtn, { backgroundColor: '#B91C1C' }]}
                onPress={handleConfirmDisableTwoFactor}
                disabled={isDisabling}
              >
                {isDisabling ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Desativar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: NEUTRAL_THEME.surfaceCard,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: NEUTRAL_THEME.borderDefault,
    padding: 18,
    marginBottom: 16,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  cardTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  sectionTag: {
    fontSize: 10,
    fontWeight: '800',
    color: NEUTRAL_THEME.textSecondary,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    letterSpacing: 0.7,
  },
  refreshChip: {
    padding: 6,
    borderRadius: 6,
    backgroundColor: '#1A2230',
    borderWidth: 1,
    borderColor: '#2E3A4E',
  },
  featureBlock: {
    gap: 10,
  },
  featureHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  featureTitle: {
    color: '#F1F5F9',
    fontSize: 14,
    fontWeight: '700',
  },
  backupCountMeta: {
    color: '#93C5FD',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginTop: 3,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusPillActive: {
    backgroundColor: 'rgba(22, 163, 74, 0.14)',
    borderColor: 'rgba(74, 222, 128, 0.4)',
  },
  statusPillInactive: {
    backgroundColor: '#1B202A',
    borderColor: '#334155',
  },
  statusPillText: {
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  devicesList: {
    gap: 6,
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#12161E',
    borderWidth: 1,
    borderColor: '#242B37',
    borderRadius: 8,
    padding: 10,
    gap: 8,
  },
  deviceName: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '600',
  },
  revokeChipBtn: {
    backgroundColor: '#2A1618',
    borderWidth: 1,
    borderColor: '#5C2327',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
  },
  revokeChipText: {
    color: '#FCA5A5',
    fontSize: 11,
    fontWeight: '700',
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1D4ED8',
    borderRadius: 9,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  secondaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#172030',
    borderWidth: 1,
    borderColor: '#2E4366',
    borderRadius: 9,
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  secondaryActionText: {
    color: '#BFDBFE',
    fontSize: 12.5,
    fontWeight: '700',
  },
  dangerOutlineBtn: {
    backgroundColor: 'rgba(220, 38, 38, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.45)',
    borderRadius: 9,
    paddingVertical: 10,
    alignItems: 'center',
  },
  dangerOutlineText: {
    color: '#FCA5A5',
    fontSize: 12.5,
    fontWeight: '700',
  },
  divider: {
    height: 1,
    backgroundColor: NEUTRAL_THEME.borderDefault,
    marginVertical: 16,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: '#161B24',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2E3646',
    padding: 20,
    maxHeight: '88%',
  },
  modalTitle: {
    color: '#F1F5F9',
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 14,
  },
  loadingQrBox: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  secretBox: {
    backgroundColor: '#0F131A',
    borderWidth: 1,
    borderColor: '#28303E',
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
  },
  secretValueMono: {
    color: '#93C5FD',
    fontSize: 14,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    textAlign: 'center',
    letterSpacing: 1,
    marginBottom: 14,
  },
  secretActionsCol: {
    gap: 8,
  },
  primaryCopyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#1D4ED8',
    borderRadius: 8,
    paddingVertical: 10,
  },
  primaryCopyText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  copySecretBtn: {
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
  copySecretText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '700',
  },
  inputLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 6,
  },
  codeInput: {
    backgroundColor: '#0F131A',
    borderWidth: 1,
    borderColor: '#2E3748',
    borderRadius: 9,
    color: '#F1F5F9',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 4,
    textAlign: 'center',
    paddingVertical: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 12,
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12,
    marginBottom: 10,
  },
  backupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  backupCodeBox: {
    width: '48%',
    backgroundColor: '#0F131A',
    borderWidth: 1,
    borderColor: '#2E3A4E',
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  backupCodeText: {
    color: '#86EFAC',
    fontSize: 13,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  modalFooterRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: '#1F2633',
    borderWidth: 1,
    borderColor: '#2E3646',
    borderRadius: 9,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalCancelText: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modalConfirmBtn: {
    flex: 1.35,
    backgroundColor: '#1D4ED8',
    borderRadius: 9,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalConfirmText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
});
