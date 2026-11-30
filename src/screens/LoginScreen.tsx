import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  ActivityIndicator,
  Alert,
  Platform,
  ScrollView,
  Image,
  Modal,
} from 'react-native';
import EncryptedStorage from 'react-native-encrypted-storage';
import { useAuth } from '../context/AuthContext';
import { FingerprintIcon, GovernanceIcon } from '../components/common/AppIcons';
import { AuthTechBackground } from '../components/common/AuthTechBackground';

export const LoginScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const {
    loginWithBiometrics,
    loginPasswordless,
    validateTwoFactorLogin,
    requestAccountRecovery,
    confirmAccountRecovery,
    hasPasswordlessDevice,
    passwordlessIdentifier,
    masterUser,
  } = useAuth();

  const [username, setUsername] = useState(masterUser?.username || passwordlessIdentifier || '');
  const [isBioLoading, setIsBioLoading] = useState(false);

  // Etapa 2: Autenticacao 2FA (TOTP / Backup Code)
  const [pending2faToken, setPending2faToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [useBackupCodeMode, setUseBackupCodeMode] = useState(false);
  const [isValidating2fa, setIsValidating2fa] = useState(false);

  // Modal de Recuperacao de Acesso (Sem Senha)
  const [isRecoveryOpen, setIsRecoveryOpen] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<1 | 2>(1);
  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [generatedRecoveryCode, setGeneratedRecoveryCode] = useState<string | null>(null);
  const [recoveryHint, setRecoveryHint] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [isRecoveryLoading, setIsRecoveryLoading] = useState(false);

  useEffect(() => {
    if (masterUser?.username) {
      setUsername((prev) => prev || masterUser.username);
      return;
    }
    if (passwordlessIdentifier) {
      setUsername((prev) => prev || passwordlessIdentifier);
      return;
    }
    let mounted = true;
    EncryptedStorage.getItem('@master_user_profile')
      .then((raw) => {
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw);
        if (parsed?.username) {
          setUsername((prev) => prev || parsed.username);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [masterUser?.username, passwordlessIdentifier]);

  const navigateToHome = () => {
    try {
      if (typeof navigation.replace === 'function') {
        navigation.replace('MainTabs');
      } else {
        navigation.navigate('MainTabs');
      }
    } catch (navErr) {
      console.log('Navegacao efetuada por estado condicional:', navErr);
    }
  };

  const handleBiometricLogin = async () => {
    setIsBioLoading(true);
    const targetIdent = username.trim() || passwordlessIdentifier || undefined;
    const result = hasPasswordlessDevice
      ? await loginPasswordless(targetIdent)
      : await loginWithBiometrics();
    setIsBioLoading(false);

    if (result.success && result.requires2FA && result.tempToken) {
      setPending2faToken(result.tempToken);
      setTwoFactorCode('');
      setUseBackupCodeMode(false);
      return;
    }

    if (result.success) {
      navigateToHome();
    } else {
      Alert.alert(
        'Autenticacao Biometrica',
        result.error || 'Biometria cancelada ou nao vinculada. Utilize "Recuperar acesso".'
      );
    }
  };

  const handleVerifyTwoFactor = async () => {
    if (!pending2faToken) return;
    const cleanCode = twoFactorCode.trim();
    if (cleanCode.length < 6) {
      Alert.alert(
        'Codigo Incompleto',
        useBackupCodeMode
          ? 'Informe um codigo de recuperacao valido (formato XXXX-XXXX).'
          : 'Informe o codigo de 6 digitos do seu aplicativo autenticador.'
      );
      return;
    }

    setIsValidating2fa(true);
    const res = await validateTwoFactorLogin(pending2faToken, cleanCode);
    setIsValidating2fa(false);

    if (res.success) {
      setPending2faToken(null);
      setTwoFactorCode('');
      navigateToHome();
    } else {
      Alert.alert('Verificacao 2FA Recusada', res.error || 'Codigo invalido ou expirado.');
    }
  };

  const handleOpenRecovery = () => {
    setRecoveryStep(1);
    setRecoveryIdentifier(username.trim());
    setRecoveryCodeInput('');
    setGeneratedRecoveryCode(null);
    setRecoveryHint(null);
    setRecoveryError(null);
    setIsRecoveryOpen(true);
  };

  const handleRequestRecoveryCode = async () => {
    setRecoveryError(null);
    const ident = recoveryIdentifier.trim();
    if (!ident) {
      setRecoveryError('Informe seu usuario ou e-mail cadastrado.');
      return;
    }

    setIsRecoveryLoading(true);
    const res = await requestAccountRecovery(ident);
    setIsRecoveryLoading(false);

    if (!res.success) {
      setRecoveryError(res.error || 'Conta nao encontrada.');
      return;
    }

    setGeneratedRecoveryCode(res.recoveryCode || null);
    setRecoveryHint(res.deliveryHint || 'Codigo gerado. Valido por 10 minutos.');
    if (res.recoveryCode) {
      setRecoveryCodeInput(res.recoveryCode);
    }
    setRecoveryStep(2);
  };

  const handleConfirmRecovery = async () => {
    setRecoveryError(null);
    if (recoveryCodeInput.trim().length < 6) {
      setRecoveryError('Informe o codigo de 6 digitos (ou codigo backup 2FA).');
      return;
    }

    setIsRecoveryLoading(true);
    const res = await confirmAccountRecovery(recoveryIdentifier.trim(), recoveryCodeInput.trim());
    setIsRecoveryLoading(false);

    if (!res.success) {
      setRecoveryError(res.error || 'Codigo de recuperacao invalido ou expirado.');
      return;
    }

    setIsRecoveryOpen(false);
    navigateToHome();
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <AuthTechBackground />

      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {pending2faToken ? (
          <View style={styles.loginCard}>
            <View style={styles.cardBrandBlock}>
              <Image
                source={require('../assets/logo.png')}
                style={styles.logoImage}
                resizeMode="cover"
              />
              <Text style={styles.title}>CloudPocket</Text>
              <Text style={styles.subtitle}>Verificacao 2FA</Text>
            </View>

            <View style={styles.twoFaHeaderRow}>
              <GovernanceIcon size={17} color="#93C5FD" focused />
              <Text style={styles.twoFaTitle}>Codigo do Autenticador</Text>
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>
                {useBackupCodeMode ? 'CODIGO DE RECUPERACAO' : 'CODIGO DE 6 DIGITOS'}
              </Text>
              <TextInput
                style={[styles.input, styles.otpInput]}
                value={twoFactorCode}
                onChangeText={setTwoFactorCode}
                placeholder={useBackupCodeMode ? 'ABCD-1234' : '000000'}
                placeholderTextColor="#64748B"
                keyboardType={useBackupCodeMode ? 'default' : 'number-pad'}
                autoCapitalize="characters"
                maxLength={useBackupCodeMode ? 12 : 6}
                autoFocus
              />
            </View>

            <TouchableOpacity
              style={[styles.biometricBtn, isValidating2fa && styles.btnDisabled]}
              onPress={handleVerifyTwoFactor}
              disabled={isValidating2fa}
              activeOpacity={0.85}
            >
              {isValidating2fa ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.biometricBtnText}>Verificar</Text>
              )}
            </TouchableOpacity>

            <View style={styles.twoFaFooterRow}>
              <TouchableOpacity
                onPress={() => {
                  setUseBackupCodeMode((prev) => !prev);
                  setTwoFactorCode('');
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.twoFaToggleLink}>
                  {useBackupCodeMode ? 'Usar autenticador' : 'Usar codigo backup'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  setPending2faToken(null);
                  setTwoFactorCode('');
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.twoFaCancelLink}>Cancelar</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.loginCard}>
            <View style={styles.cardBrandBlock}>
              <Image
                source={require('../assets/logo.png')}
                style={styles.logoImage}
                resizeMode="cover"
              />
              <Text style={styles.title}>CloudPocket</Text>
              <Text style={styles.subtitle}>Console de Acesso</Text>
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>USUARIO OU E-MAIL</Text>
              <TextInput
                style={styles.input}
                value={username}
                onChangeText={setUsername}
                placeholder="seu.usuario ou e-mail"
                placeholderTextColor="#64748B"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <TouchableOpacity
              style={[styles.biometricBtn, isBioLoading && styles.btnDisabled]}
              onPress={handleBiometricLogin}
              disabled={isBioLoading}
              activeOpacity={0.85}
            >
              {isBioLoading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <View style={styles.biometricBtnContent}>
                  <FingerprintIcon size={19} color="#FFFFFF" />
                  <Text style={styles.biometricBtnText}>Entrar com Biometria</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        )}

        {!pending2faToken && (
          <View style={styles.footerLinksRow}>
            <TouchableOpacity onPress={handleOpenRecovery} activeOpacity={0.7}>
              <Text style={styles.footerLinkText}>Recuperar acesso</Text>
            </TouchableOpacity>

            <Text style={styles.footerDot}>•</Text>

            <TouchableOpacity onPress={() => navigation.navigate('Register')} activeOpacity={0.7}>
              <Text style={styles.footerLinkAccent}>Criar conta</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Modal de Recuperacao de Acesso Sem Senha */}
      <Modal
        visible={isRecoveryOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsRecoveryOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Recuperar acesso</Text>
            <Text style={styles.modalSub}>
              {recoveryStep === 1
                ? 'Informe seu usuario ou e-mail para gerar um codigo e reativar a biometria neste aparelho.'
                : recoveryHint || 'Digite o codigo de 6 digitos e confirme sua digital.'}
            </Text>

            {recoveryStep === 1 ? (
              <>
                <Text style={styles.label}>USUARIO OU E-MAIL</Text>
                <TextInput
                  style={styles.input}
                  value={recoveryIdentifier}
                  onChangeText={setRecoveryIdentifier}
                  placeholder="seu.usuario"
                  placeholderTextColor="#64748B"
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                {recoveryError && <Text style={styles.errorText}>{recoveryError}</Text>}

                <TouchableOpacity
                  style={[styles.biometricBtn, { marginTop: 14 }, isRecoveryLoading && styles.btnDisabled]}
                  onPress={handleRequestRecoveryCode}
                  disabled={isRecoveryLoading}
                  activeOpacity={0.85}
                >
                  {isRecoveryLoading ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.biometricBtnText}>Gerar codigo de recuperacao</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                {generatedRecoveryCode && (
                  <View style={styles.devCodeBanner}>
                    <Text style={styles.devCodeLabel}>CODIGO GERADO</Text>
                    <Text selectable style={styles.devCodeValue}>
                      {generatedRecoveryCode}
                    </Text>
                  </View>
                )}

                <Text style={styles.label}>CODIGO DE 6 DIGITOS</Text>
                <TextInput
                  style={[styles.input, styles.otpInput]}
                  value={recoveryCodeInput}
                  onChangeText={setRecoveryCodeInput}
                  placeholder="000000"
                  placeholderTextColor="#64748B"
                  keyboardType="number-pad"
                  maxLength={12}
                />

                {recoveryError && <Text style={styles.errorText}>{recoveryError}</Text>}

                <TouchableOpacity
                  style={[styles.biometricBtn, { marginTop: 14 }, isRecoveryLoading && styles.btnDisabled]}
                  onPress={handleConfirmRecovery}
                  disabled={isRecoveryLoading}
                  activeOpacity={0.85}
                >
                  {isRecoveryLoading ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <View style={styles.biometricBtnContent}>
                      <FingerprintIcon size={17} color="#FFFFFF" />
                      <Text style={styles.biometricBtnText}>Reativar Biometria</Text>
                    </View>
                  )}
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              style={styles.modalCancelBtn}
              onPress={() => setIsRecoveryOpen(false)}
              activeOpacity={0.75}
            >
              <Text style={styles.modalCancelText}>Fechar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B1120',
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  loginCard: {
    backgroundColor: '#111827',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1F2937',
    padding: 24,
  },
  cardBrandBlock: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoImage: {
    width: 72,
    height: 72,
    borderRadius: 18,
    marginBottom: 14,
  },
  title: {
    color: '#F1F5F9',
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  subtitle: {
    color: '#94A3B8',
    fontSize: 12.5,
    marginTop: 4,
    textAlign: 'center',
  },
  formGroup: {
    marginBottom: 16,
  },
  label: {
    color: '#94A3B8',
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#0B1120',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1F2937',
    color: '#F1F5F9',
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 13.5,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  otpInput: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 4,
    textAlign: 'center',
    paddingVertical: 12,
  },
  biometricBtn: {
    backgroundColor: '#1D4ED8',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  biometricBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  biometricBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  twoFaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  twoFaTitle: {
    color: '#F1F5F9',
    fontSize: 14,
    fontWeight: '700',
  },
  twoFaFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
  },
  twoFaToggleLink: {
    color: '#93C5FD',
    fontSize: 12,
    fontWeight: '600',
  },
  twoFaCancelLink: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  footerLinksRow: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  footerLinkText: {
    color: '#94A3B8',
    fontSize: 12.5,
    fontWeight: '600',
  },
  footerDot: {
    color: '#475569',
    fontSize: 12,
  },
  footerLinkAccent: {
    color: '#93C5FD',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.82)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#111827',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#1F2937',
    padding: 20,
  },
  modalTitle: {
    color: '#F1F5F9',
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 6,
  },
  modalSub: {
    color: '#94A3B8',
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 16,
  },
  devCodeBanner: {
    backgroundColor: '#0B1120',
    borderWidth: 1,
    borderColor: '#2563EB',
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
    marginBottom: 14,
  },
  devCodeLabel: {
    color: '#93C5FD',
    fontSize: 9.5,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 4,
  },
  devCodeValue: {
    color: '#F1F5F9',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 4,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12,
    marginTop: 10,
  },
  modalCancelBtn: {
    marginTop: 12,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1F2937',
    alignItems: 'center',
  },
  modalCancelText: {
    color: '#94A3B8',
    fontSize: 13,
    fontWeight: '600',
  },
});
