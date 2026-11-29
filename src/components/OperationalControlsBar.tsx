/**
 * OperationalControlsBar - Controles Remotos de Ciclo de Vida (US16: START, STOP, REBOOT)
 *  - Regras estritas de habilitacao conforme lifecycleState (RUNNING vs STOPPED vs transitorio)
 *  - Modal Step-Up de Confirmacao + Validacao Biometrica Nativa (com fallback automatico)
 *    antes de disparar acoes criticas STOP ou REBOOT.
 *  - Zero emojis.
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from 'react-native';
import type { CloudResource } from '../types';
import type { InstanceLifecycleAction } from '../services/telemetryRepository';
import { useAuth } from '../context/AuthContext';
import { useCloud } from '../context/CloudContext';
import {
  PlayIcon,
  RefreshCwIcon,
  StopSquareIcon,
  FingerprintIcon,
} from './common/AppIcons';

interface OperationalControlsBarProps {
  instance: CloudResource;
  onShowToast?: (message: string) => void;
  onActionCompleted?: () => void;
  compact?: boolean;
}

export const OperationalControlsBar: React.FC<OperationalControlsBarProps> = ({
  instance,
  onShowToast,
  onActionCompleted,
  compact = false,
}) => {
  const { verifyStepUpBiometrics } = useAuth();
  const { executeLifecycleAction, pendingActionsByInstance } = useCloud();

  const [stepUpAction, setStepUpAction] = useState<'STOP' | 'REBOOT' | null>(null);
  const [localExecuting, setLocalExecuting] = useState<InstanceLifecycleAction | null>(null);

  const rawState = String(
    pendingActionsByInstance[instance.id] || instance.lifecycleState || 'RUNNING'
  ).toUpperCase();

  const isTransitional =
    Boolean(localExecuting) ||
    rawState === 'STARTING' ||
    rawState === 'STOPPING' ||
    rawState === 'PROVISIONING' ||
    rawState === 'REBOOTING';

  const isRunning = rawState === 'RUNNING';
  const isStopped = rawState === 'STOPPED' || rawState === 'TERMINATED';

  const canStart = !isTransitional && isStopped;
  const canReboot = !isTransitional && isRunning;
  const canStop = !isTransitional && isRunning;

  const transitionalLabel =
    localExecuting === 'START' || rawState === 'STARTING'
      ? 'STARTING'
      : localExecuting === 'STOP' || rawState === 'STOPPING'
        ? 'STOPPING'
        : localExecuting === 'REBOOT' || rawState === 'PROVISIONING' || rawState === 'REBOOTING'
          ? 'REBOOTING'
          : null;

  const runActionNow = async (action: InstanceLifecycleAction) => {
    setLocalExecuting(action);
    try {
      const res = await executeLifecycleAction(instance, action);
      if (onShowToast) {
        onShowToast(res.message);
      }
      if (res.ok && onActionCompleted) {
        onActionCompleted();
      }
    } finally {
      setLocalExecuting(null);
    }
  };

  const handlePressStart = () => {
    if (!canStart) return;
    runActionNow('START');
  };

  const handleConfirmStepUp = async () => {
    if (!stepUpAction) return;
    const chosenAction = stepUpAction;
    const desc =
      chosenAction === 'STOP'
        ? `Autorizar desligamento (STOP) de ${instance.name}`
        : `Autorizar reinicializacao (REBOOT) de ${instance.name}`;

    const bio = await verifyStepUpBiometrics(desc);
    if (!bio.ok) {
      setStepUpAction(null);
      if (onShowToast) {
        onShowToast('Operacao cancelada na validacao biometrica.');
      }
      return;
    }

    setStepUpAction(null);
    await runActionNow(chosenAction);
  };

  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <View style={styles.headerRow}>
        <Text style={styles.sectionLabel}>CONTROLES OPERACIONAIS</Text>
        {transitionalLabel ? (
          <View style={styles.transitionalPill}>
            <ActivityIndicator size="small" color="#FBBF24" style={{ transform: [{ scale: 0.7 }] }} />
            <Text style={styles.transitionalText}>{transitionalLabel}</Text>
          </View>
        ) : (
          <Text style={styles.stateHintMono}>{rawState}</Text>
        )}
      </View>

      <View style={styles.buttonsRow}>
        {/* INICIAR */}
        <TouchableOpacity
          style={[styles.ctrlBtn, styles.startBtn, !canStart && styles.disabledBtn]}
          disabled={!canStart}
          onPress={handlePressStart}
          activeOpacity={0.8}
        >
          {localExecuting === 'START' ? (
            <ActivityIndicator size="small" color="#4ADE80" />
          ) : (
            <>
              <PlayIcon size={13} color={canStart ? '#4ADE80' : '#4B5563'} />
              <Text style={[styles.ctrlBtnText, { color: canStart ? '#86EFAC' : '#6B7280' }]}>
                Iniciar
              </Text>
            </>
          )}
        </TouchableOpacity>

        {/* REINICIAR */}
        <TouchableOpacity
          style={[styles.ctrlBtn, styles.rebootBtn, !canReboot && styles.disabledBtn]}
          disabled={!canReboot}
          onPress={() => setStepUpAction('REBOOT')}
          activeOpacity={0.8}
        >
          {localExecuting === 'REBOOT' ? (
            <ActivityIndicator size="small" color="#93C5FD" />
          ) : (
            <>
              <RefreshCwIcon size={13} color={canReboot ? '#93C5FD' : '#4B5563'} />
              <Text style={[styles.ctrlBtnText, { color: canReboot ? '#BFDBFE' : '#6B7280' }]}>
                Reiniciar
              </Text>
            </>
          )}
        </TouchableOpacity>

        {/* PARAR */}
        <TouchableOpacity
          style={[styles.ctrlBtn, styles.stopBtn, !canStop && styles.disabledBtn]}
          disabled={!canStop}
          onPress={() => setStepUpAction('STOP')}
          activeOpacity={0.8}
        >
          {localExecuting === 'STOP' ? (
            <ActivityIndicator size="small" color="#FCA5A5" />
          ) : (
            <>
              <StopSquareIcon size={13} color={canStop ? '#F87171' : '#4B5563'} />
              <Text style={[styles.ctrlBtnText, { color: canStop ? '#FECACA' : '#6B7280' }]}>
                Parar
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* MODAL STEP-UP DE SEGURANCA PARA STOP / REBOOT */}
      <Modal
        visible={stepUpAction !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setStepUpAction(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderBadge}>
              <FingerprintIcon size={15} color="#FCA5A5" />
              <Text style={styles.modalHeaderBadgeText}>CONFIRMACAO DE IMPACTO OPERACIONAL</Text>
            </View>

            <Text style={styles.modalTitle}>
              {stepUpAction === 'STOP'
                ? 'Confirmar desligamento da instancia?'
                : 'Confirmar reinicializacao da instancia?'}
            </Text>

            <Text style={styles.modalInstanceMeta}>
              {instance.name} ({instance.provider} - {instance.region})
            </Text>

            <Text style={styles.modalImpactText}>
              {stepUpAction === 'STOP'
                ? 'Esta acao enviara o comando STOP ao provedor e interrompera imediatamente as conexoes ativas neste servidor. Toda a execucao sera gravada na trilha de auditoria.'
                : 'Esta acao executara um Soft Reset no sistema operacional da instancia, causando indisponibilidade temporaria de servicos durante o reboot.'}
            </Text>

            <View style={styles.modalActionsRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setStepUpAction(null)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalCancelText}>Cancelar</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalConfirmBtn,
                  stepUpAction === 'STOP' ? styles.modalConfirmStop : styles.modalConfirmReboot,
                ]}
                onPress={handleConfirmStepUp}
                activeOpacity={0.85}
              >
                <FingerprintIcon size={15} color="#FFFFFF" />
                <Text style={styles.modalConfirmText}>
                  {stepUpAction === 'STOP' ? 'Validar e Parar' : 'Validar e Reiniciar'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#13171F',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#262C38',
    padding: 12,
    marginBottom: 12,
  },
  containerCompact: {
    marginBottom: 10,
    padding: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionLabel: {
    color: '#94A3B8',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  stateHintMono: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  transitionalPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.4)',
  },
  transitionalText: {
    color: '#FBBF24',
    fontSize: 10,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  buttonsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  ctrlBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  startBtn: {
    backgroundColor: 'rgba(22, 163, 74, 0.14)',
    borderColor: 'rgba(74, 222, 128, 0.35)',
  },
  rebootBtn: {
    backgroundColor: 'rgba(37, 99, 235, 0.14)',
    borderColor: 'rgba(147, 197, 253, 0.35)',
  },
  stopBtn: {
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
    borderColor: 'rgba(248, 113, 113, 0.35)',
  },
  disabledBtn: {
    backgroundColor: '#181C24',
    borderColor: '#242934',
    opacity: 0.55,
  },
  ctrlBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#161B24',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2E3646',
    padding: 20,
  },
  modalHeaderBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  modalHeaderBadgeText: {
    color: '#FCA5A5',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  modalTitle: {
    color: '#F1F5F9',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  modalInstanceMeta: {
    color: '#93C5FD',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 12,
  },
  modalImpactText: {
    color: '#94A3B8',
    fontSize: 12.5,
    lineHeight: 19,
    marginBottom: 18,
  },
  modalActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#2E3646',
    backgroundColor: '#1F2633',
    alignItems: 'center',
  },
  modalCancelText: {
    color: '#CBD5E1',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modalConfirmBtn: {
    flex: 1.35,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 9,
  },
  modalConfirmStop: {
    backgroundColor: '#B91C1C',
  },
  modalConfirmReboot: {
    backgroundColor: '#1D4ED8',
  },
  modalConfirmText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
});
