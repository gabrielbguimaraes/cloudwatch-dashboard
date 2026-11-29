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
} from 'react-native';
import EncryptedStorage from 'react-native-encrypted-storage';
import { useAuth } from '../context/AuthContext';
import { AppImage } from '../components/common/AppImage';
import { FingerprintIcon, GovernanceIcon } from '../components/common/AppIcons';

export const LoginScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const {
    loginMaster,
    loginWithBiometrics,
    loginPasswordless,
    validateTwoFactorLogin,
    hasPasswordlessDevice,
    passwordlessIdentifier,
    masterUser,
  } = useAuth();

  const [username, setUsername] = useState(masterUser?.username || passwordlessIdentifier || '');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isBioLoading, setIsBioLoading] = useState(false);

  // Estado para segunda etapa de autenticacao 2FA (TOTP / Backup Code)
  const [pending2faToken, setPending2faToken] = useState<string | null>(null);
  const [pending2faMethod, setPending2faMethod] = useState<string>('PASSWORD');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [useBackupCodeMode, setUseBackupCodeMode] = useState(false);
  const [isValidating2fa, setIsValidating2fa] = useState(false);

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

  const handlePasswordLogin = async () => {
    if (!username.trim() || !password.trim()) {
      Alert.alert('Campos Obrigatorios', 'Informe seu usuario (ou e-mail) e senha para entrar.');
      return;
    }

    setIsLoading(true);
    const result = await loginMaster(username, password);
    setIsLoading(false);

    if (result.success && result.requires2FA && result.tempToken) {
      setPending2faToken(result.tempToken);
      setPending2faMethod(result.authMethod || 'PASSWORD');
      setTwoFactorCode('');
      setUseBackupCodeMode(false);
      return;
    }

    if (result.success) {
      navigateToHome();
    } else {
      Alert.alert('Falha na Autenticacao', result.error || 'Credenciais invalidas.');
    }
  };

  const handleBiometricLogin = async () => {
    setIsBioLoading(true);
    const result = hasPasswordlessDevice
      ? await loginPasswordless(username.trim() || passwordlessIdentifier || undefined)
      : await loginWithBiometrics();
    setIsBioLoading(false);

    if (result.success && result.requires2FA && result.tempToken) {
      setPending2faToken(result.tempToken);
      setPending2faMethod(result.authMethod || 'PASSWORDLESS_BIOMETRIC');
      setTwoFactorCode('');
      setUseBackupCodeMode(false);
      return;
    }

    if (result.success) {
      navigateToHome();
    } else {
      Alert.alert(
        'Autenticacao Biometrica',
        result.error ||
          'Biometria cancelada ou indisponivel neste dispositivo. Utilize sua senha para entrar.'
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

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {/* Cabecalho Corporativo */}
        <View style={styles.header}>
          <View style={styles.logoBox}>
            <AppImage
              source={require('../assets/logo.png')}
              fallbackLabel="CW"
              size={56}
              isCircular={false}
            />
          </View>
          <Text style={styles.title}>CloudWatch Mobile</Text>
          <Text style={styles.subtitle}>Autentique-se para gerenciar sua infraestrutura</Text>
        </View>

        {pending2faToken ? (
          /* ETAPA 2: VERIFICACAO 2FA (TOTP RFC 6238 OU BACKUP CODE) */
          <View style={styles.loginCard}>
            <View style={styles.twoFaHeaderRow}>
              <GovernanceIcon size={18} color="#93C5FD" focused />
              <View style={{ flex: 1 }}>
                <Text style={styles.twoFaTitle}>Verificacao em 2 Fatores (2FA)</Text>
                <Text style={styles.twoFaSub}>
                  Primeiro fator validado via{' '}
                  {pending2faMethod === 'PASSWORDLESS_BIOMETRIC'
                    ? 'Biometria Passwordless'
                    : 'Senha'}
                </Text>
              </View>
            </View>

            <Text style={styles.twoFaHelper}>
              {useBackupCodeMode
                ? 'Informe um dos codigos de recuperacao de uso unico gerados na ativacao do 2FA.'
                : 'Digite o codigo de 6 digitos exibido no Google Authenticator, Authy ou Microsoft Authenticator.'}
            </Text>

            <View style={styles.formGroup}>
              <Text style={styles.label}>
                {useBackupCodeMode ? 'CODIGO DE RECUPERACAO (XXXX-XXXX)' : 'CODIGO TOTP (6 DIGITOS)'}
              </Text>
              <TextInput
                style={[styles.input, styles.otpInput]}
                value={twoFactorCode}
                onChangeText={setTwoFactorCode}
                placeholder={useBackupCodeMode ? 'ABCD-1234' : '000000'}
                placeholderTextColor="#5F6368"
                keyboardType={useBackupCodeMode ? 'default' : 'number-pad'}
                autoCapitalize="characters"
                maxLength={useBackupCodeMode ? 12 : 6}
                autoFocus
              />
            </View>

            <TouchableOpacity
              style={[styles.biometricBtn, isValidating2fa && styles.loginBtnDisabled]}
              onPress={handleVerifyTwoFactor}
              disabled={isValidating2fa}
              activeOpacity={0.85}
            >
              {isValidating2fa ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.biometricBtnText}>Validar Codigo e Entrar</Text>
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
                  {useBackupCodeMode ? 'Usar codigo do autenticador' : 'Usar codigo de recuperacao'}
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
          /* ETAPA 1: PASSWORDLESS BIOMETRICO + FALLBACK POR SENHA */
          <View style={styles.loginCard}>
            <TouchableOpacity
              style={styles.biometricBtn}
              onPress={handleBiometricLogin}
              disabled={isBioLoading}
              activeOpacity={0.8}
            >
              {isBioLoading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <View style={styles.biometricBtnContent}>
                  <FingerprintIcon size={18} color="#FFFFFF" />
                  <Text style={styles.biometricBtnText}>
                    {hasPasswordlessDevice
                      ? 'Entrar sem Senha (Biometria)'
                      : 'Entrar com Biometria'}
                  </Text>
                </View>
              )}
            </TouchableOpacity>

            {hasPasswordlessDevice && passwordlessIdentifier ? (
              <Text style={styles.passwordlessHint}>
                Challenge-Response HMAC-SHA256 ativo para {passwordlessIdentifier}
              </Text>
            ) : null}

            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>OU ENTRE COM SENHA</Text>
              <View style={styles.dividerLine} />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>USUARIO OU E-MAIL</Text>
              <TextInput
                style={styles.input}
                value={username}
                onChangeText={setUsername}
                placeholder="ex: seu.usuario ou nome@empresa.com"
                placeholderTextColor="#5F6368"
                autoCapitalize="none"
              />
            </View>

            <View style={styles.formGroup}>
              <Text style={styles.label}>SENHA</Text>
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder="Senha da sua conta"
                placeholderTextColor="#5F6368"
                secureTextEntry
              />
            </View>

            <TouchableOpacity
              style={[styles.loginBtn, isLoading && styles.loginBtnDisabled]}
              onPress={handlePasswordLogin}
              disabled={isLoading}
              activeOpacity={0.8}
            >
              {isLoading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.loginBtnText}>Entrar</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* Rodape Limpo com Link Sutil */}
        {!pending2faToken && (
          <TouchableOpacity
            style={styles.registerLink}
            onPress={() => navigation.navigate('Register')}
            activeOpacity={0.7}
          >
            <Text style={styles.registerLinkText}>Criar nova conta</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0F1318',
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoBox: {
    width: 56,
    height: 56,
    marginBottom: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: '#E8EAED',
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: '#9AA0A6',
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
  loginCard: {
    backgroundColor: '#181C22',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#282E38',
    padding: 20,
  },
  biometricBtn: {
    backgroundColor: '#1A73E8',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  biometricBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  biometricBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  passwordlessHint: {
    color: '#81C995',
    fontSize: 10.5,
    textAlign: 'center',
    marginTop: 8,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 20,
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#282E38',
  },
  dividerText: {
    color: '#5F6368',
    fontSize: 9,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    letterSpacing: 0.5,
  },
  formGroup: {
    marginBottom: 14,
  },
  label: {
    color: '#9AA0A6',
    fontSize: 9,
    fontWeight: '700',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: 6,
  },
  input: {
    backgroundColor: '#0F1318',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#282E38',
    color: '#E8EAED',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  otpInput: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 4,
    textAlign: 'center',
    paddingVertical: 12,
  },
  loginBtn: {
    backgroundColor: '#282E38',
    borderWidth: 1,
    borderColor: '#3C4043',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 6,
  },
  loginBtnDisabled: {
    opacity: 0.6,
  },
  loginBtnText: {
    color: '#E8EAED',
    fontSize: 12,
    fontWeight: '700',
  },
  twoFaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  twoFaTitle: {
    color: '#E8EAED',
    fontSize: 15,
    fontWeight: '700',
  },
  twoFaSub: {
    color: '#93C5FD',
    fontSize: 11,
    marginTop: 2,
  },
  twoFaHelper: {
    color: '#9AA0A6',
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
  },
  twoFaFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
  },
  twoFaToggleLink: {
    color: '#93C5FD',
    fontSize: 11.5,
    fontWeight: '600',
  },
  twoFaCancelLink: {
    color: '#9AA0A6',
    fontSize: 11.5,
    fontWeight: '600',
  },
  registerLink: {
    marginTop: 24,
    alignItems: 'center',
    paddingVertical: 8,
  },
  registerLinkText: {
    color: '#9AA0A6',
    fontSize: 12,
    fontWeight: '600',
  },
});
