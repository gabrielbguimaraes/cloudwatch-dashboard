/**
 * CloudPocket - Tela de Cadastro 100% Sem Senha (Biometria Nativa)
 */

import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  ActivityIndicator,
  Alert,
  Platform,
  Image,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { FingerprintIcon } from '../components/common/AppIcons';
import { AuthTechBackground } from '../components/common/AuthTechBackground';

export const RegisterScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { registerPasswordlessAccount } = useAuth();

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleFinalize = async () => {
    setErrorMessage(null);

    if (!username.trim() || !email.trim()) {
      setErrorMessage('Informe nome de usuario e e-mail para criar sua conta.');
      return;
    }

    setIsSubmitting(true);
    const res = await registerPasswordlessAccount(username, email);
    setIsSubmitting(false);

    if (!res.success) {
      const msg = res.error || 'Nao foi possivel concluir o cadastro sem senha no servidor.';
      setErrorMessage(msg);
      Alert.alert('Erro no Cadastro', msg);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <AuthTechBackground />

      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <View style={styles.header}>
            <Image
              source={require('../assets/logo.png')}
              style={styles.logoImage}
              resizeMode="cover"
            />
            <Text style={styles.title}>CloudPocket</Text>
            <Text style={styles.subtitle}>Criar conta sem senha</Text>
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>USUARIO</Text>
            <TextInput
              style={styles.input}
              value={username}
              onChangeText={setUsername}
              placeholder="seu.usuario"
              placeholderTextColor="#64748B"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={styles.label}>E-MAIL</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="nome@empresa.com"
              placeholderTextColor="#64748B"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          {errorMessage && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.submitBtn, isSubmitting && styles.submitBtnDisabled]}
            onPress={handleFinalize}
            disabled={isSubmitting}
            activeOpacity={0.85}
          >
            {isSubmitting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <View style={styles.submitBtnContent}>
                <FingerprintIcon size={18} color="#FFFFFF" />
                <Text style={styles.submitBtnText}>Criar conta com Biometria</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.loginLink}
          onPress={() => navigation.navigate('Login')}
          activeOpacity={0.7}
        >
          <Text style={styles.loginLinkText}>Ja tenho conta</Text>
        </TouchableOpacity>
      </ScrollView>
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
  card: {
    backgroundColor: '#111827',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1F2937',
    padding: 24,
  },
  header: {
    alignItems: 'center',
    marginBottom: 22,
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
  inputGroup: {
    marginBottom: 14,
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
  errorBox: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.4)',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  errorText: {
    color: '#FCA5A5',
    fontSize: 12,
    lineHeight: 17,
  },
  submitBtn: {
    backgroundColor: '#1D4ED8',
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 6,
  },
  submitBtnDisabled: {
    opacity: 0.65,
  },
  submitBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  loginLink: {
    marginTop: 22,
    alignItems: 'center',
    paddingVertical: 8,
  },
  loginLinkText: {
    color: '#93C5FD',
    fontSize: 12.5,
    fontWeight: '600',
  },
});
