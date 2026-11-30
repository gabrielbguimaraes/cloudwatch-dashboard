// src/context/AuthContext.tsx

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { LayoutAnimation, Platform } from 'react-native';
import * as Keychain from 'react-native-keychain';
import EncryptedStorage from 'react-native-encrypted-storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  SupportedCloud,
  MasterProfile,
  CloudCredentialConfig,
} from '../types/auth';
import type { UserSession, CloudProvider } from '../types';
import {
  apiService,
  SecurityStatusPayload,
  TwoFactorSetupPayload,
} from '../services/api';
import apiClient, {
  saveAuthTokens,
  getAuthTokens,
  clearAuthTokens,
  clearVolatileAccessToken,
  purgeKeychainForActiveSessionOnly,
  setUnauthorizedHandler,
} from '../services/apiClient';
import { hmacSha256Hex } from '../utils/hmacSha256';
import { BIOMETRIC_REAUTH_WINDOW_MS } from '../config/env';

export interface OciAccountSummary {
  id: string;
  provider: 'OCI';
  accountIdentifier: string;
  tenancyName?: string;
  region: string;
  subscribedRegions?: string[];
  permissionStatus: 'OK' | 'NO_PERMISSION' | 'UNKNOWN';
  authMode: 'USER_API_KEY' | 'INSTANCE_PRINCIPAL';
  biometricsEnabled?: boolean;
  createdAt?: string;
}

interface AuthContextData {
  masterUser: MasterProfile | null;
  cloudAccounts: Record<SupportedCloud, CloudCredentialConfig>;
  ociAccountsList: OciAccountSummary[];
  activeOciAccountId: string | null;
  setActiveOciAccountId: (id: string | null) => void;
  activeProvider: SupportedCloud;
  connectedProviders: SupportedCloud[];
  hasConnectedClouds: boolean;
  justRegistered: boolean;
  clearJustRegistered: () => void;
  isOwnerUser: boolean;
  isAuthenticated: boolean;
  isLoading: boolean;
  session: UserSession | null;
  registerMasterAccount: (
    username: string,
    email: string,
    password: string
  ) => Promise<{ success: boolean; error?: string }>;
  registerPasswordlessAccount: (
    username: string,
    email: string
  ) => Promise<{ success: boolean; error?: string }>;
  requestAccountRecovery: (identifier: string) => Promise<{
    success: boolean;
    deliveryHint?: string;
    recoveryCode?: string;
    error?: string;
  }>;
  confirmAccountRecovery: (
    identifier: string,
    code: string
  ) => Promise<{ success: boolean; error?: string }>;
  refreshCloudAccounts: () => Promise<void>;
  linkCloudProvider: (
    provider: SupportedCloud,
    credentials: Record<string, string>,
    enableBiometrics: boolean
  ) => Promise<{ success: boolean; error?: string; permissionStatus?: string; hint?: string }>;
  activateOwnerDemoAccount: () => Promise<{ success: boolean; error?: string }>;
  toggleBiometrics: (provider: SupportedCloud, enabled: boolean) => Promise<boolean>;
  unlinkCloudProvider: (provider: SupportedCloud, accountId?: string) => Promise<boolean>;
  switchActiveProvider: (provider: SupportedCloud) => Promise<boolean>;
  loginMaster: (
    username: string,
    password: string
  ) => Promise<{
    success: boolean;
    requires2FA?: boolean;
    tempToken?: string;
    authMethod?: string;
    error?: string;
  }>;
  loginWithBiometrics: () => Promise<{
    success: boolean;
    requires2FA?: boolean;
    tempToken?: string;
    authMethod?: string;
    error?: string;
  }>;
  hasPasswordlessDevice: boolean;
  passwordlessDeviceId: string | null;
  passwordlessIdentifier: string | null;
  getSecurityStatus: () => Promise<{ success: boolean; data?: SecurityStatusPayload; error?: string }>;
  enrollPasswordlessBiometrics: () => Promise<{ success: boolean; deviceId?: string; error?: string }>;
  revokePasswordlessBiometrics: (deviceId?: string) => Promise<{ success: boolean; error?: string }>;
  loginPasswordless: (identifier?: string) => Promise<{
    success: boolean;
    requires2FA?: boolean;
    tempToken?: string;
    authMethod?: string;
    error?: string;
  }>;
  setupTwoFactor: () => Promise<{ success: boolean; data?: TwoFactorSetupPayload; error?: string }>;
  verifyTwoFactorSetup: (
    code: string
  ) => Promise<{ success: boolean; backupCodes?: string[]; error?: string }>;
  disableTwoFactor: (code: string) => Promise<{ success: boolean; error?: string }>;
  validateTwoFactorLogin: (
    tempToken: string,
    code: string
  ) => Promise<{ success: boolean; usedBackupCode?: boolean; error?: string }>;
  logoutMaster: () => Promise<void>;
  logout: () => void;
  revokeBiometricsOnDevice: () => Promise<boolean>;
  verifyStepUpBiometrics: (
    actionDescription: string
  ) => Promise<{ ok: boolean; method: 'BIOMETRIC' | 'FALLBACK_CONFIRM'; cancelled?: boolean }>;
  hasStoredCredentials: boolean;
  storedCredentials: null;
  selectedLoginProvider: CloudProvider;
  setSelectedLoginProvider: (p: CloudProvider) => void;
  verifyTwoFactorToken: (token: string) => Promise<boolean>;
  clearStoredCredentials: () => Promise<void>;
}

const AuthContext = createContext<AuthContextData>({} as AuthContextData);

const STORAGE_KEY_MASTER_USER = '@master_user_profile';
const LEGACY_STORAGE_KEY_MASTER_PASS = '@master_user_secret';
const BIOMETRIC_GATE_SERVICE = 'cloudwatch_biometric_gate_v2';
const BIOMETRIC_GATE_USER = 'cloudwatch_bio_marker';
const PASSWORDLESS_KEYCHAIN_SERVICE = 'cloudwatch_passwordless_hmac_v1';
const PASSWORDLESS_META_STORAGE_KEY = '@cloudwatch:passwordless_meta_v1';

const getCloudAccountsStorageKey = (userId: string) => `@cloud_accounts_config:${userId}`;

export const createEmptyAccountsState = (): Record<SupportedCloud, CloudCredentialConfig> => ({
  OCI: {
    provider: 'OCI',
    isConfigured: false,
    biometricsEnabled: false,
    accountIdentifier: '',
    region: 'sa-saopaulo-1',
    credentials: {},
  },
  AWS: {
    provider: 'AWS',
    isConfigured: false,
    biometricsEnabled: false,
    accountIdentifier: '',
    region: 'us-east-1',
    credentials: {},
  },
  GCP: {
    provider: 'GCP',
    isConfigured: false,
    biometricsEnabled: false,
    accountIdentifier: '',
    region: 'southamerica-east1',
    credentials: {},
  },
});

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [masterUser, setMasterUser] = useState<MasterProfile | null>(null);
  const [accessTokenState, setAccessTokenState] = useState<string>('');
  const [cloudAccounts, setCloudAccounts] = useState<Record<SupportedCloud, CloudCredentialConfig>>(
    createEmptyAccountsState
  );
  const [ociAccountsList, setOciAccountsList] = useState<OciAccountSummary[]>([]);
  const [activeOciAccountId, setActiveOciAccountId] = useState<string | null>(null);
  const [activeProvider, setActiveProvider] = useState<SupportedCloud>('OCI');
  const [unlockedClouds, setUnlockedClouds] = useState<Record<SupportedCloud, number>>({
    OCI: 0,
    AWS: 0,
    GCP: 0,
  });
  const [isOwnerUser, setIsOwnerUser] = useState<boolean>(false);
  const [justRegistered, setJustRegistered] = useState<boolean>(false);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [biometricAvailableOnDevice, setBiometricAvailableOnDevice] = useState<boolean>(false);
  const [passwordlessDeviceId, setPasswordlessDeviceId] = useState<string | null>(null);
  const [passwordlessIdentifier, setPasswordlessIdentifier] = useState<string | null>(null);

  const hasPasswordlessDevice = Boolean(passwordlessDeviceId && passwordlessIdentifier);

  const connectedProviders = (['OCI', 'AWS', 'GCP'] as SupportedCloud[]).filter(
    (p) => cloudAccounts[p]?.isConfigured
  );
  const hasConnectedClouds = connectedProviders.length > 0;

  /**
   * Purga chaves legadas globais e credenciais locais antigas no dispositivo
   */
  const purgeLegacyDeviceSecrets = useCallback(async () => {
    await EncryptedStorage.removeItem(LEGACY_STORAGE_KEY_MASTER_PASS).catch(() => {});
    await EncryptedStorage.removeItem('@cloud_creds_OCI').catch(() => {});
    await EncryptedStorage.removeItem('@cloud_creds_AWS').catch(() => {});
    await EncryptedStorage.removeItem('@cloud_creds_GCP').catch(() => {});
    await AsyncStorage.removeItem('@cloud_accounts_config').catch(() => {});
    await AsyncStorage.removeItem('@cloudwatch_resources').catch(() => {});
    await AsyncStorage.removeItem('@cloudwatch:pinned_resources').catch(() => {});
  }, []);

  /**
   * Limpa o estado em memoria e o cache local pertencente a um usuario
   */
  const clearUserScopedLocalData = useCallback(async (userId?: string | null) => {
    setCloudAccounts(createEmptyAccountsState());
    setOciAccountsList([]);
    setActiveOciAccountId(null);
    setUnlockedClouds({ OCI: 0, AWS: 0, GCP: 0 });
    setIsOwnerUser(false);
    setActiveProvider('OCI');

    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const keysToRemove = allKeys.filter((k) => {
        if (
          k === '@cloud_accounts_config' ||
          k === '@cloudwatch_resources' ||
          k === '@cloudwatch:pinned_resources' ||
          k.startsWith('@cloudwatch_cache_instances') ||
          k.startsWith('@cloudwatch_cache_metrics') ||
          k.startsWith('@cloudwatch_cache_logs')
        ) {
          return true;
        }
        if (userId && k.includes(`:${userId}`)) {
          return true;
        }
        return false;
      });
      if (keysToRemove.length > 0) {
        await AsyncStorage.multiRemove(keysToRemove);
      }
    } catch (err) {
      console.warn('[AuthContext] Aviso ao limpar chaves locais:', err);
    }
  }, []);

  /**
   * Carrega o estado real das contas conectadas do usuario a partir do BFF (GET /api/oci/accounts)
   * com fallback para snapshot em cache do proprio usuario se offline
   */
  const loadAccountsForUser = useCallback(async (userId: string) => {
    const storageKey = getCloudAccountsStorageKey(userId);
    let baseAccounts = createEmptyAccountsState();

    // 1. Carrega ultimo estado salvo especificamente para este userId (biometria local + offline cache)
    try {
      const cachedRaw = await AsyncStorage.getItem(storageKey);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && typeof parsed === 'object') {
          baseAccounts = {
            ...createEmptyAccountsState(),
            ...parsed,
            OCI: { ...createEmptyAccountsState().OCI, ...(parsed.OCI || {}), credentials: {} },
            AWS: { ...createEmptyAccountsState().AWS, ...(parsed.AWS || {}), credentials: {} },
            GCP: { ...createEmptyAccountsState().GCP, ...(parsed.GCP || {}), credentials: {} },
          };
        }
      }
    } catch {
      // ignora erro de parse
    }

    // 2. Consulta o BFF para obter todas as contas conectadas (OCI, AWS e GCP) vinculadas a este usuario
    const [accountsRes, multiRes, statusRes] = await Promise.all([
      apiClient.get<{ accounts?: OciAccountSummary[]; allAccounts?: any[]; isOwner?: boolean }>('/oci/accounts'),
      apiClient.get<{
        accounts?: any[];
        ociAccounts?: OciAccountSummary[];
        awsAccount?: any;
        gcpAccount?: any;
        isOwner?: boolean;
      }>('/accounts'),
      apiClient.get<{ isOwner?: boolean }>('/oci/status'),
    ]);

    if (statusRes.ok && statusRes.data) {
      setIsOwnerUser(Boolean(statusRes.data.isOwner));
    } else if (accountsRes.ok && accountsRes.data && typeof accountsRes.data.isOwner === 'boolean') {
      setIsOwnerUser(accountsRes.data.isOwner);
    }

    if (accountsRes.ok && accountsRes.data && Array.isArray(accountsRes.data.accounts)) {
      const serverOciAccounts = accountsRes.data.accounts.filter(
        (a: any) => !a.provider || a.provider === 'OCI'
      );
      setOciAccountsList(serverOciAccounts);

      if (serverOciAccounts.length > 0) {
        const primary = serverOciAccounts[0];
        setActiveOciAccountId((prev) =>
          prev && serverOciAccounts.some((a) => a.id === prev) ? prev : primary.id
        );

        baseAccounts = {
          ...baseAccounts,
          OCI: {
            id: primary.id,
            provider: 'OCI',
            isConfigured: true,
            biometricsEnabled: Boolean(
              baseAccounts.OCI.biometricsEnabled || primary.biometricsEnabled
            ),
            accountIdentifier:
              primary.tenancyName || primary.accountIdentifier || 'Tenancy OCI',
            tenancyName: primary.tenancyName,
            region: primary.region || 'sa-saopaulo-1',
            subscribedRegions: primary.subscribedRegions || [],
            permissionStatus: primary.permissionStatus || 'OK',
            authMode: primary.authMode || 'USER_API_KEY',
            credentials: {},
            lastSyncedAt: new Date().toISOString(),
          },
        };
      } else {
        setActiveOciAccountId(null);
        baseAccounts = {
          ...baseAccounts,
          OCI: createEmptyAccountsState().OCI,
        };
      }
    }

    if (multiRes.ok && multiRes.data) {
      const awsAcc = multiRes.data.awsAccount;
      if (awsAcc) {
        baseAccounts = {
          ...baseAccounts,
          AWS: {
            id: awsAcc.id,
            provider: 'AWS',
            isConfigured: true,
            biometricsEnabled: Boolean(baseAccounts.AWS.biometricsEnabled || awsAcc.biometricsEnabled),
            accountIdentifier: awsAcc.accountIdentifier || 'Conta AWS',
            tenancyName: awsAcc.tenancyName || `AWS (${awsAcc.region || 'us-east-1'})`,
            region: awsAcc.region || 'us-east-1',
            subscribedRegions: awsAcc.subscribedRegions || [awsAcc.region || 'us-east-1'],
            permissionStatus: 'OK',
            authMode: 'USER_API_KEY',
            credentials: {},
            lastSyncedAt: new Date().toISOString(),
          },
        };
      } else {
        baseAccounts = {
          ...baseAccounts,
          AWS: createEmptyAccountsState().AWS,
        };
      }

      const gcpAcc = multiRes.data.gcpAccount;
      if (gcpAcc) {
        baseAccounts = {
          ...baseAccounts,
          GCP: {
            id: gcpAcc.id,
            provider: 'GCP',
            isConfigured: true,
            biometricsEnabled: Boolean(baseAccounts.GCP.biometricsEnabled || gcpAcc.biometricsEnabled),
            accountIdentifier: gcpAcc.accountIdentifier || 'Projeto GCP',
            tenancyName: gcpAcc.tenancyName || `GCP (${gcpAcc.region || 'southamerica-east1-b'})`,
            region: gcpAcc.region || 'southamerica-east1-b',
            subscribedRegions: gcpAcc.subscribedRegions || [gcpAcc.region || 'southamerica-east1-b'],
            permissionStatus: 'OK',
            authMode: 'USER_API_KEY',
            credentials: {},
            lastSyncedAt: new Date().toISOString(),
          },
        };
      } else {
        baseAccounts = {
          ...baseAccounts,
          GCP: createEmptyAccountsState().GCP,
        };
      }
    }

    await AsyncStorage.setItem(storageKey, JSON.stringify(baseAccounts)).catch(() => {});

    setCloudAccounts(baseAccounts);
    const firstConnected = (['OCI', 'AWS', 'GCP'] as SupportedCloud[]).find(
      (c) => baseAccounts[c]?.isConfigured
    );
    setActiveProvider(firstConnected || 'OCI');
  }, []);

  const refreshCloudAccounts = useCallback(async () => {
    if (masterUser?.id) {
      await loadAccountsForUser(masterUser.id);
    }
  }, [masterUser?.id, loadAccountsForUser]);

  // Handler automatico de 401 nao renovavel no apiClient
  useEffect(() => {
    setUnauthorizedHandler(async () => {
      setAccessTokenState('');
      setIsAuthenticated(false);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Bootstrap inicial: purga segredos legados e verifica perfil + disponibilidade de biometria
  useEffect(() => {
    const bootstrap = async () => {
      try {
        await purgeLegacyDeviceSecrets();

        const supportedBio = await Keychain.getSupportedBiometryType().catch(() => null);
        setBiometricAvailableOnDevice(Boolean(supportedBio));

        const storedUser = await EncryptedStorage.getItem(STORAGE_KEY_MASTER_USER);
        if (storedUser) {
          const parsed: MasterProfile = JSON.parse(storedUser);
          setMasterUser({
            ...parsed,
            role: parsed.role || 'USER',
          });
        }

        const storedPwMeta = await AsyncStorage.getItem(PASSWORDLESS_META_STORAGE_KEY);
        if (storedPwMeta) {
          const pwParsed = JSON.parse(storedPwMeta);
          if (pwParsed?.deviceId && pwParsed?.identifier) {
            setPasswordlessDeviceId(String(pwParsed.deviceId));
            setPasswordlessIdentifier(String(pwParsed.identifier));
          }
        }
      } catch (err) {
        console.warn('[AuthContext] Falha no bootstrap:', err);
      } finally {
        setIsLoading(false);
      }
    };

    bootstrap();
  }, [purgeLegacyDeviceSecrets]);

  /**
   * Salva um marcador pequeno (< 64 bytes) protegido por biometria de hardware
   */
  const enrollBiometricMarker = async (userId: string) => {
    try {
      await Keychain.setGenericPassword(BIOMETRIC_GATE_USER, userId, {
        service: BIOMETRIC_GATE_SERVICE,
        accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY,
        accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    } catch {
      try {
        await Keychain.setGenericPassword(BIOMETRIC_GATE_USER, userId, {
          service: BIOMETRIC_GATE_SERVICE,
          accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE,
          accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
      } catch {
        // Dispositivo sem biometria cadastrada — segue normalmente com senha
      }
    }
  };

  const sealPasswordlessSecretInKeychain = async (
    identifier: string,
    devId: string,
    deviceSecret: string,
    compactPayloadOverride?: string
  ): Promise<boolean> => {
    const compactPayload = compactPayloadOverride || `${devId}|${deviceSecret}`;
    let sealed = false;
    try {
      await Keychain.setGenericPassword(identifier, compactPayload, {
        service: PASSWORDLESS_KEYCHAIN_SERVICE,
        accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY,
        accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
      sealed = true;
    } catch {
      try {
        await Keychain.setGenericPassword(identifier, compactPayload, {
          service: PASSWORDLESS_KEYCHAIN_SERVICE,
          accessControl: Keychain.ACCESS_CONTROL.BIOMETRY_ANY_OR_DEVICE_PASSCODE,
          accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
        sealed = true;
      } catch {
        try {
          await Keychain.setGenericPassword(identifier, compactPayload, {
            service: PASSWORDLESS_KEYCHAIN_SERVICE,
            accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
          });
          sealed = true;
        } catch {
          sealed = false;
        }
      }
    }

    if (sealed) {
      await AsyncStorage.setItem(
        PASSWORDLESS_META_STORAGE_KEY,
        JSON.stringify({
          deviceId: devId,
          identifier,
        })
      ).catch(() => {});
      setPasswordlessDeviceId(devId);
      setPasswordlessIdentifier(identifier);
    }

    return sealed;
  };

  /**
   * Cadastro 100% Sem Senha com Biometria Nativa
   */
  const registerPasswordlessAccount = async (
    username: string,
    email: string
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanUser = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanUser || !cleanEmail) {
      return { success: false, error: 'Informe nome de usuario e e-mail.' };
    }

    const bioCheck = await verifyStepUpBiometrics('Confirmar biometria para criar conta CloudPocket');
    if (bioCheck.cancelled) {
      return { success: false, error: 'Confirmacao biometrica cancelada.' };
    }

    const generatedDeviceId =
      passwordlessDeviceId ||
      `cp-${Date.now().toString(36).slice(-6)}${Math.random().toString(16).slice(2, 8)}`;
    const deviceName = Platform.OS === 'android' ? 'Android Biometric Device' : 'Mobile Device';

    const previousUserId = masterUser?.id;
    const remoteRes = await apiService.registerPasswordless({
      username: cleanUser,
      email: cleanEmail,
      deviceId: generatedDeviceId,
      deviceName,
    });

    if (
      !remoteRes.success ||
      !remoteRes.data?.user ||
      !remoteRes.data?.accessToken ||
      !remoteRes.data?.refreshToken
    ) {
      return {
        success: false,
        error: remoteRes.error || 'Nao foi possivel concluir o cadastro sem senha no servidor.',
      };
    }

    await clearUserScopedLocalData(previousUserId);
    await clearUserScopedLocalData(remoteRes.data.user.id);

    const profile: MasterProfile = {
      id: remoteRes.data.user.id,
      username: remoteRes.data.user.username,
      email: remoteRes.data.user.email,
      role: remoteRes.data.user.role || 'USER',
      createdAt: remoteRes.data.user.createdAt || new Date().toISOString(),
    };

    if (remoteRes.data.deviceSecret) {
      await sealPasswordlessSecretInKeychain(
        profile.username,
        remoteRes.data.deviceId || generatedDeviceId,
        remoteRes.data.deviceSecret
      );
    }

    await saveAuthTokens(remoteRes.data.accessToken, remoteRes.data.refreshToken);
    setAccessTokenState(remoteRes.data.accessToken);
    await EncryptedStorage.setItem(STORAGE_KEY_MASTER_USER, JSON.stringify(profile));
    await enrollBiometricMarker(profile.id);

    setMasterUser(profile);
    setJustRegistered(true);
    setIsAuthenticated(true);

    await loadAccountsForUser(profile.id).catch(() => {});

    return { success: true };
  };

  /**
   * Recuperacao de Acesso Sem Senha (Passo 1: gerar codigo; Passo 2: validar e reativar biometria)
   */
  const requestAccountRecovery = async (
    identifier: string
  ): Promise<{
    success: boolean;
    deliveryHint?: string;
    recoveryCode?: string;
    error?: string;
  }> => {
    const clean = identifier.trim();
    if (!clean) {
      return { success: false, error: 'Informe seu usuario ou e-mail.' };
    }
    const res = await apiService.requestAccountRecovery(clean);
    if (!res.success || !res.data) {
      return { success: false, error: res.error || 'Conta nao encontrada.' };
    }
    return {
      success: true,
      deliveryHint: res.data.deliveryHint,
      recoveryCode: res.data.recoveryCode || res.data.devCode,
    };
  };

  const confirmAccountRecovery = async (
    identifier: string,
    code: string
  ): Promise<{ success: boolean; error?: string }> => {
    const cleanIdent = identifier.trim();
    const cleanCode = code.trim();
    if (!cleanIdent || cleanCode.length < 6) {
      return { success: false, error: 'Informe usuario/e-mail e codigo de 6 digitos.' };
    }

    const bioCheck = await verifyStepUpBiometrics('Reativar biometria CloudPocket neste aparelho');
    if (bioCheck.cancelled) {
      return { success: false, error: 'Confirmacao biometrica cancelada.' };
    }

    const generatedDeviceId =
      passwordlessDeviceId ||
      `cp-${Date.now().toString(36).slice(-6)}${Math.random().toString(16).slice(2, 8)}`;
    const deviceName = Platform.OS === 'android' ? 'Android Biometric Device' : 'Mobile Device';

    setIsLoading(true);
    try {
      const res = await apiService.confirmAccountRecovery({
        identifier: cleanIdent,
        code: cleanCode,
        deviceId: generatedDeviceId,
        deviceName,
      });

      if (!res.success || !res.data?.user || !res.data?.accessToken || !res.data?.refreshToken) {
        setIsLoading(false);
        return {
          success: false,
          error: res.error || 'Codigo de recuperacao invalido ou expirado.',
        };
      }

      if (res.data.deviceSecret) {
        await sealPasswordlessSecretInKeychain(
          res.data.user.username,
          res.data.deviceId || generatedDeviceId,
          res.data.deviceSecret
        );
      }

      await finalizeAuthenticatedSession(
        res.data.user,
        res.data.accessToken,
        res.data.refreshToken
      );
      setIsLoading(false);
      return { success: true };
    } catch (err: any) {
      setIsLoading(false);
      return {
        success: false,
        error: err?.message || 'Falha ao reativar acesso biometrico.',
      };
    }
  };

  /**
   * Cadastro de Conta no App (100% dependente do BFF; nunca cria conta local falsa)
   */
  const registerMasterAccount = async (
    username: string,
    email: string,
    password: string
  ): Promise<{ success: boolean; error?: string }> => {
    if (!username.trim() || !email.trim() || !password.trim()) {
      return { success: false, error: 'Informe nome de usuário, e-mail e senha.' };
    }

    const previousUserId = masterUser?.id;
    const remoteRes = await apiService.registerMaster(
      username.trim(),
      email.trim().toLowerCase(),
      password
    );

    if (!remoteRes.success || !remoteRes.data?.user || !remoteRes.data?.accessToken || !remoteRes.data?.refreshToken) {
      return {
        success: false,
        error: remoteRes.error || 'Não foi possível concluir o cadastro no servidor.',
      };
    }

    // Limpa completamente qualquer estado, conta ou cache de usuario anterior no mesmo aparelho
    await clearUserScopedLocalData(previousUserId);
    await clearUserScopedLocalData(remoteRes.data.user.id);

    const profile: MasterProfile = {
      id: remoteRes.data.user.id,
      username: remoteRes.data.user.username,
      email: remoteRes.data.user.email,
      role: remoteRes.data.user.role || 'USER',
      createdAt: remoteRes.data.user.createdAt || new Date().toISOString(),
    };

    await saveAuthTokens(remoteRes.data.accessToken, remoteRes.data.refreshToken);
    setAccessTokenState(remoteRes.data.accessToken);
    await EncryptedStorage.setItem(STORAGE_KEY_MASTER_USER, JSON.stringify(profile));
    await enrollBiometricMarker(profile.id);

    setMasterUser(profile);
    setJustRegistered(true);
    setIsAuthenticated(true);

    // Verifica se este usuario recem-criado e o OWNER_USERNAME no BFF
    await loadAccountsForUser(profile.id).catch(() => {});

    return { success: true };
  };

  const finalizeAuthenticatedSession = async (
    incomingUser: MasterProfile,
    accessToken: string,
    refreshToken: string
  ) => {
    const previousUserId = masterUser?.id;
    if (previousUserId && previousUserId !== incomingUser.id) {
      await clearUserScopedLocalData(previousUserId);
    } else {
      setCloudAccounts(createEmptyAccountsState());
      setOciAccountsList([]);
      setActiveOciAccountId(null);
      setUnlockedClouds({ OCI: 0, AWS: 0, GCP: 0 });
    }

    const profile: MasterProfile = {
      id: incomingUser.id,
      username: incomingUser.username,
      email: incomingUser.email,
      role: incomingUser.role || 'USER',
      createdAt: incomingUser.createdAt || new Date().toISOString(),
    };

    await saveAuthTokens(accessToken, refreshToken);
    setAccessTokenState(accessToken);
    await EncryptedStorage.setItem(STORAGE_KEY_MASTER_USER, JSON.stringify(profile));
    await enrollBiometricMarker(profile.id);

    setMasterUser(profile);
    setJustRegistered(false);
    await loadAccountsForUser(profile.id);
    setIsAuthenticated(true);
  };

  /**
   * Login com Usuario/E-mail e Senha (com suporte a desafio 2FA TOTP)
   */
  const loginMaster = async (
    username: string,
    password: string
  ): Promise<{
    success: boolean;
    requires2FA?: boolean;
    tempToken?: string;
    authMethod?: string;
    error?: string;
  }> => {
    if (!username.trim() || !password) {
      return { success: false, error: 'Informe seu usuário (ou e-mail) e senha.' };
    }

    setIsLoading(true);
    try {
      const remoteRes = await apiService.loginMaster(username.trim(), password);

      if (!remoteRes.success || !remoteRes.data) {
        setIsLoading(false);
        return {
          success: false,
          error: remoteRes.error || 'Usuário ou senha inválidos.',
        };
      }

      if (remoteRes.data.requires2FA && remoteRes.data.tempToken) {
        setIsLoading(false);
        return {
          success: true,
          requires2FA: true,
          tempToken: remoteRes.data.tempToken,
          authMethod: remoteRes.data.authMethod || 'PASSWORD',
        };
      }

      if (!remoteRes.data.user || !remoteRes.data.accessToken || !remoteRes.data.refreshToken) {
        setIsLoading(false);
        return {
          success: false,
          error: 'Resposta de autenticacao incompleta do servidor.',
        };
      }

      await finalizeAuthenticatedSession(
        remoteRes.data.user,
        remoteRes.data.accessToken,
        remoteRes.data.refreshToken
      );
      setIsLoading(false);
      return { success: true };
    } catch (err: any) {
      setIsLoading(false);
      return {
        success: false,
        error: err?.message || 'Falha ao autenticar com o servidor.',
      };
    }
  };

  const getSecurityStatus = async () => {
    const res = await apiService.getSecurityStatus();
    return {
      success: res.success,
      data: res.data,
      error: res.error,
    };
  };

  /**
   * Registra este aparelho para Login Passwordless (Biometria + Challenge-Response HMAC-SHA256).
   * Payload selado no Android Keystore: "<deviceId>|<deviceSecret>" (~80 bytes, muito abaixo de 180 bytes).
   */
  const enrollPasswordlessBiometrics = async (): Promise<{
    success: boolean;
    deviceId?: string;
    error?: string;
  }> => {
    if (!masterUser?.username) {
      return { success: false, error: 'Sessao de usuario nao encontrada.' };
    }

    const generatedDeviceId =
      passwordlessDeviceId ||
      `cw-${Date.now().toString(36).slice(-6)}${Math.random().toString(16).slice(2, 8)}`;
    const deviceName = Platform.OS === 'android' ? 'Android Biometric Device' : 'Mobile Device';

    try {
      const enrollRes = await apiService.enrollPasswordlessDevice({
        deviceId: generatedDeviceId,
        deviceName,
      });

      if (!enrollRes.success || !enrollRes.data?.deviceSecret) {
        return {
          success: false,
          error: enrollRes.error || 'Nao foi possivel registrar o dispositivo no BFF.',
        };
      }

      const compactPayload = `${enrollRes.data.deviceId}|${enrollRes.data.deviceSecret}`;
      const identifier = masterUser.username;
      const sealed = await sealPasswordlessSecretInKeychain(
        identifier,
        enrollRes.data.deviceId,
        enrollRes.data.deviceSecret,
        compactPayload
      );

      if (!sealed) {
        await apiService.revokePasswordlessDevice(enrollRes.data.deviceId).catch(() => {});
        return {
          success: false,
          error:
            'Biometria indisponivel ou nao cadastrada neste aparelho. Cadastre uma digital nas configuracoes do Android.',
        };
      }

      return {
        success: true,
        deviceId: enrollRes.data.deviceId,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Erro ao configurar login sem senha.',
      };
    }
  };

  const revokePasswordlessBiometrics = async (
    targetDeviceId?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const devId = targetDeviceId || passwordlessDeviceId;
    if (devId) {
      const res = await apiService.revokePasswordlessDevice(devId);
      if (!res.success) {
        return { success: false, error: res.error };
      }
    }

    if (!targetDeviceId || targetDeviceId === passwordlessDeviceId) {
      await Keychain.resetGenericPassword({ service: PASSWORDLESS_KEYCHAIN_SERVICE }).catch(() => {});
      await AsyncStorage.removeItem(PASSWORDLESS_META_STORAGE_KEY).catch(() => {});
      setPasswordlessDeviceId(null);
      setPasswordlessIdentifier(null);
    }

    return { success: true };
  };

  /**
   * Login Passwordless (Biometria + Challenge-Response HMAC-SHA256):
   * 1. Solicita nonce unico (2 min) ao BFF
   * 2. Desbloqueia deviceSecret no Android Keystore via prompt biometrico nativo
   * 3. Assina nonce com hmacSha256Hex(deviceSecret, nonce) em TypeScript puro
   * 4. Valida no BFF; se 2FA estiver ativo, retorna { requires2FA: true, tempToken }
   */
  const loginPasswordless = async (
    overrideIdentifier?: string
  ): Promise<{
    success: boolean;
    requires2FA?: boolean;
    tempToken?: string;
    authMethod?: string;
    error?: string;
  }> => {
    setIsLoading(true);
    try {
      let devId = passwordlessDeviceId;
      let ident = (overrideIdentifier || passwordlessIdentifier || '').trim();

      if (!devId || !ident) {
        const storedRaw = await AsyncStorage.getItem(PASSWORDLESS_META_STORAGE_KEY);
        if (storedRaw) {
          const parsed = JSON.parse(storedRaw);
          devId = devId || parsed?.deviceId || null;
          ident = ident || parsed?.identifier || '';
        }
      }

      if (!devId || !ident) {
        setIsLoading(false);
        return {
          success: false,
          error:
            'Biometria nao vinculada a este aparelho. Use "Recuperar acesso" abaixo para reativar.',
        };
      }

      const chlRes = await apiService.requestPasswordlessChallenge(ident, devId);
      if (!chlRes.success || !chlRes.data) {
        setIsLoading(false);
        return {
          success: false,
          error: chlRes.error || 'Nao foi possivel iniciar o desafio biometrico.',
        };
      }

      const bioCreds = await Keychain.getGenericPassword({
        service: PASSWORDLESS_KEYCHAIN_SERVICE,
        authenticationPrompt: {
          title: 'Login sem Senha',
          subtitle: 'CloudPocket',
          description: 'Confirme sua biometria para acessar o CloudPocket',
          cancel: 'Cancelar',
        },
      }).catch(() => false as const);

      if (!bioCreds || !bioCreds.password) {
        setIsLoading(false);
        return {
          success: false,
          error: 'Biometria cancelada ou recusada pelo sistema.',
        };
      }

      const parts = bioCreds.password.split('|');
      const sealedDeviceId = parts[0] || devId;
      const sealedSecret = parts[1] || '';

      if (!sealedSecret || sealedSecret.length < 32) {
        setIsLoading(false);
        return {
          success: false,
          error: 'Chave biometrica local corrompida. Reative o login sem senha nas configuracoes.',
        };
      }

      const signature = hmacSha256Hex(sealedSecret, chlRes.data.nonce);
      const verifyRes = await apiService.verifyPasswordlessChallenge(
        chlRes.data.challengeId,
        sealedDeviceId,
        signature
      );

      if (!verifyRes.success || !verifyRes.data) {
        setIsLoading(false);
        return {
          success: false,
          error: verifyRes.error || 'Falha ao validar assinatura biometrica no servidor.',
        };
      }

      if (verifyRes.data.requires2FA && verifyRes.data.tempToken) {
        setIsLoading(false);
        return {
          success: true,
          requires2FA: true,
          tempToken: verifyRes.data.tempToken,
          authMethod: verifyRes.data.authMethod || 'PASSWORDLESS_BIOMETRIC',
        };
      }

      if (!verifyRes.data.user || !verifyRes.data.accessToken || !verifyRes.data.refreshToken) {
        setIsLoading(false);
        return {
          success: false,
          error: 'Resposta de autenticacao passwordless incompleta.',
        };
      }

      await finalizeAuthenticatedSession(
        verifyRes.data.user,
        verifyRes.data.accessToken,
        verifyRes.data.refreshToken
      );
      setIsLoading(false);
      return { success: true, authMethod: 'PASSWORDLESS_BIOMETRIC' };
    } catch (err: any) {
      setIsLoading(false);
      return {
        success: false,
        error: err?.message || 'Erro ao executar autenticacao biometrica sem senha.',
      };
    }
  };

  const setupTwoFactor = async () => {
    const res = await apiService.setupTwoFactor();
    return {
      success: res.success,
      data: res.data,
      error: res.error,
    };
  };

  const verifyTwoFactorSetup = async (code: string) => {
    const res = await apiService.verifyTwoFactorSetup(code.trim());
    return {
      success: res.success,
      backupCodes: res.data?.backupCodes,
      error: res.error,
    };
  };

  const disableTwoFactor = async (code: string) => {
    const res = await apiService.disableTwoFactor(code.trim());
    return {
      success: res.success,
      error: res.error,
    };
  };

  const validateTwoFactorLogin = async (
    tempToken: string,
    code: string
  ): Promise<{ success: boolean; usedBackupCode?: boolean; error?: string }> => {
    setIsLoading(true);
    try {
      const res = await apiService.validateTwoFactorLogin(tempToken, code.trim());
      if (!res.success || !res.data?.user || !res.data?.accessToken || !res.data?.refreshToken) {
        setIsLoading(false);
        return {
          success: false,
          error: res.error || 'Codigo 2FA invalido ou expirado.',
        };
      }

      await finalizeAuthenticatedSession(
        res.data.user,
        res.data.accessToken,
        res.data.refreshToken
      );
      setIsLoading(false);
      return {
        success: true,
        usedBackupCode: Boolean(res.data.usedBackupCode),
      };
    } catch (err: any) {
      setIsLoading(false);
      return {
        success: false,
        error: err?.message || 'Erro ao validar codigo de 2 fatores.',
      };
    }
  };

  /**
   * Desbloqueio por Biometria: prioriza Login Passwordless (Challenge-Response HMAC-SHA256)
   * quando o dispositivo esta registrado; caso contrario, retoma sessao via refresh token no Keychain.
   */
  const loginWithBiometrics = async (): Promise<{
    success: boolean;
    requires2FA?: boolean;
    tempToken?: string;
    authMethod?: string;
    error?: string;
  }> => {
    if (hasPasswordlessDevice) {
      return await loginPasswordless();
    }

    setIsLoading(true);
    try {
      const tokens = await getAuthTokens();
      const storedUserJson = await EncryptedStorage.getItem(STORAGE_KEY_MASTER_USER);

      if (!tokens?.refreshToken || !storedUserJson) {
        setIsLoading(false);
        return {
          success: false,
          error: 'Nenhuma sessão ativa encontrada neste dispositivo. Entre com usuário e senha.',
        };
      }

      const bioResult = await Keychain.getGenericPassword({
        service: BIOMETRIC_GATE_SERVICE,
        authenticationPrompt: {
          title: 'Autenticacao Biometrica',
          subtitle: 'CloudPocket',
          description: 'Confirme sua identidade para retomar a sessao',
          cancel: 'Cancelar',
        },
      }).catch(() => false as const);

      if (!bioResult || !bioResult.password) {
        setIsLoading(false);
        return {
          success: false,
          error: 'Biometria cancelada ou indisponível. Utilize sua senha para entrar.',
        };
      }

      const cachedProfile: MasterProfile = JSON.parse(storedUserJson);
      const refreshRes = await apiService.refreshSession(tokens.refreshToken);

      if (refreshRes.success && refreshRes.data?.accessToken && refreshRes.data?.refreshToken) {
        await saveAuthTokens(refreshRes.data.accessToken, refreshRes.data.refreshToken);
        setAccessTokenState(refreshRes.data.accessToken);

        const refreshedProfile: MasterProfile = refreshRes.data.user
          ? {
              id: refreshRes.data.user.id,
              username: refreshRes.data.user.username,
              email: refreshRes.data.user.email,
              role: refreshRes.data.user.role || 'USER',
              createdAt: refreshRes.data.user.createdAt || cachedProfile.createdAt,
            }
          : cachedProfile;

        await EncryptedStorage.setItem(STORAGE_KEY_MASTER_USER, JSON.stringify(refreshedProfile));
        setMasterUser(refreshedProfile);
        setJustRegistered(false);
        await loadAccountsForUser(refreshedProfile.id);
        setIsAuthenticated(true);
        setIsLoading(false);
        return { success: true };
      }

      // Se o BFF estava inacessivel (modo offline), permite visualizar o cache local da sessao ja autenticada
      if (refreshRes.isNetworkError) {
        setAccessTokenState(tokens.accessToken);
        setMasterUser({ ...cachedProfile, role: cachedProfile.role || 'USER' });
        setJustRegistered(false);
        await loadAccountsForUser(cachedProfile.id);
        setIsAuthenticated(true);
        setIsLoading(false);
        return { success: true };
      }

      // Se o BFF recusou o refresh token (401/expirado/revogado), limpa os tokens e exige senha
      await clearAuthTokens();
      setIsLoading(false);
      return {
        success: false,
        error: refreshRes.error || 'Sua sessão expirou. Entre novamente com usuário e senha.',
      };
    } catch {
      setIsLoading(false);
      return {
        success: false,
        error: 'Não foi possível validar a biometria. Utilize usuário e senha.',
      };
    }
  };

  /**
   * Conexao de conta de nuvem:
   * - OCI, AWS e GCP: validacao real e persistencia criptografada AES-256-GCM no BFF
   */
  const linkCloudProvider = async (
    provider: SupportedCloud,
    credentials: Record<string, string>,
    enableBiometrics: boolean
  ): Promise<{ success: boolean; error?: string; permissionStatus?: string; hint?: string }> => {
    if (provider === 'AWS' || provider === 'GCP') {
      const defaultRegion =
        provider === 'AWS'
          ? (credentials.region || 'us-east-1').trim()
          : (credentials.zone || credentials.region || 'southamerica-east1-b').trim();

      const endpoint = provider === 'AWS' ? '/aws/connect' : '/gcp/connect';
      const bffBody =
        provider === 'AWS'
          ? {
              accessKeyId: credentials.accessKeyId || '',
              secretAccessKey: credentials.secretAccessKey || '',
              region: defaultRegion,
            }
          : {
              projectId: credentials.projectId || '',
              zone: defaultRegion,
              serviceAccountJson: credentials.serviceAccountJson || '',
            };

      const bffRes = await apiClient.post<{
        success: boolean;
        account?: any;
        error?: string;
      }>(endpoint, bffBody);

      // Limpa imediatamente segredos em memoria
      if (credentials.secretAccessKey) credentials.secretAccessKey = '';
      if (credentials.serviceAccountJson) credentials.serviceAccountJson = '';

      if (!bffRes.ok || !bffRes.data?.success) {
        return {
          success: false,
          error: bffRes.error || `Credenciais ${provider} invalidas.`,
        };
      }

      if (enableBiometrics) {
        try {
          const auth = await Keychain.getGenericPassword({
            service: BIOMETRIC_GATE_SERVICE,
            authenticationPrompt: {
              title: `Biometria (${provider})`,
              subtitle: 'CloudPocket',
              description: `Confirmar digital para ${provider}`,
              cancel: 'Cancelar',
            },
          });
          if (auth && auth.username) {
            await toggleBiometrics(provider, true).catch(() => {});
          }
        } catch {
          // ignora erro biometrico opcional
        }
      }

      if (masterUser?.id) {
        await loadAccountsForUser(masterUser.id);
      }

      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setActiveProvider(provider);

      return {
        success: true,
        permissionStatus: 'OK',
      };
    }

    const res = await apiClient.post<{
      success: boolean;
      account?: OciAccountSummary;
      permissionStatus?: string;
      hint?: string;
      error?: string;
    }>('/oci/accounts', {
      tenancyOcid: credentials.tenancyOcid || credentials.tenancyId || '',
      userOcid: credentials.userOcid || credentials.userId || '',
      fingerprint: credentials.fingerprint || '',
      region: credentials.region || 'sa-saopaulo-1',
      privateKeyPem: credentials.privateKeyPem || '',
      passphrase: credentials.passphrase || undefined,
    });

    // Zera qualquer referencia a chave privada no objeto recebido
    if (credentials.privateKeyPem) {
      credentials.privateKeyPem = '';
    }

    if (!res.ok || !res.data?.success) {
      return {
        success: false,
        error: res.error || 'Falha ao validar credenciais na Oracle Cloud.',
      };
    }

    let bioSuccess = false;
    if (enableBiometrics) {
      try {
        const auth = await Keychain.getGenericPassword({
          service: BIOMETRIC_GATE_SERVICE,
          authenticationPrompt: {
            title: `Ativar Biometria (${provider})`,
            subtitle: 'Proteção adicional no dispositivo',
            description: `Confirme sua digital para proteger o acesso à conta ${provider}`,
            cancel: 'Cancelar',
          },
        });
        bioSuccess = Boolean(auth && auth.username);
      } catch {
        bioSuccess = false;
      }
    }

    if (masterUser?.id) {
      await loadAccountsForUser(masterUser.id);
      if (bioSuccess) {
        await toggleBiometrics('OCI', true);
      }
    }

    return {
      success: true,
      permissionStatus: res.data.permissionStatus,
      hint: res.data.hint,
    };
  };

  /**
   * Ativa o modo de demonstracao Instance Principal para o OWNER_USERNAME
   */
  const activateOwnerDemoAccount = async (): Promise<{ success: boolean; error?: string }> => {
    const res = await apiClient.post<{ success: boolean; error?: string }>('/oci/accounts/demo', {});
    if (!res.ok || !res.data?.success) {
      return {
        success: false,
        error: res.error || 'Não foi possível ativar a conta da VM.',
      };
    }
    if (masterUser?.id) {
      await loadAccountsForUser(masterUser.id);
    }
    return { success: true };
  };

  /**
   * Alterna biometria local por provedor para o usuario autenticado
   */
  const toggleBiometrics = async (provider: SupportedCloud, enabled: boolean): Promise<boolean> => {
    if (!masterUser?.id) return false;
    try {
      if (enabled) {
        const auth = await Keychain.getGenericPassword({
          service: BIOMETRIC_GATE_SERVICE,
          authenticationPrompt: {
            title: `Ativar Biometria (${provider})`,
            subtitle: 'Autenticação segura',
            description: 'Confirme sua digital para ativar o bloqueio biométrico',
            cancel: 'Cancelar',
          },
        }).catch(() => false as const);
        if (!auth || !auth.username) return false;
      }

      const updated = {
        ...cloudAccounts,
        [provider]: {
          ...cloudAccounts[provider],
          biometricsEnabled: enabled,
        },
      };

      setCloudAccounts(updated);
      await AsyncStorage.setItem(
        getCloudAccountsStorageKey(masterUser.id),
        JSON.stringify(updated)
      );
      return true;
    } catch {
      return false;
    }
  };

  /**
   * Desconecta conta de nuvem no BFF (DELETE /api/oci/accounts/:id) e limpa estado local
   */
  const unlinkCloudProvider = async (
    provider: SupportedCloud,
    accountId?: string
  ): Promise<boolean> => {
    try {
      if (provider === 'OCI') {
        const targetId = accountId || cloudAccounts.OCI.id || activeOciAccountId;
        if (targetId) {
          const delRes = await apiClient.delete(`/oci/accounts/${encodeURIComponent(targetId)}`);
          if (!delRes.ok && !delRes.isNetworkError) {
            return false;
          }
        }
      } else {
        await apiClient.delete(`/accounts/provider/${encodeURIComponent(provider)}`).catch(() => {});
      }

      const updated: Record<SupportedCloud, CloudCredentialConfig> = {
        ...cloudAccounts,
        [provider]: createEmptyAccountsState()[provider],
      };

      setCloudAccounts(updated);
      if (provider === 'OCI') {
        setOciAccountsList((prev) =>
          accountId ? prev.filter((a) => a.id !== accountId) : []
        );
        setActiveOciAccountId(null);
      }

      if (masterUser?.id) {
        await AsyncStorage.setItem(
          getCloudAccountsStorageKey(masterUser.id),
          JSON.stringify(updated)
        );
      }

      if (activeProvider === provider) {
        const remaining = (['OCI', 'AWS', 'GCP'] as SupportedCloud[]).find(
          (c) => c !== provider && updated[c]?.isConfigured
        );
        if (remaining) {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setActiveProvider(remaining);
        }
      }

      return true;
    } catch {
      return false;
    }
  };

  /**
   * Comuta o provedor ativo entre os provedores realmente conectados pelo usuario
   */
  const switchActiveProvider = async (provider: SupportedCloud): Promise<boolean> => {
    const targetConfig = cloudAccounts[provider];
    if (!targetConfig?.isConfigured) {
      return false;
    }

    if (activeProvider === provider) {
      return true;
    }

    const lastUnlocked = unlockedClouds[provider] || 0;
    const isWithinSessionWindow = Date.now() - lastUnlocked < BIOMETRIC_REAUTH_WINDOW_MS;

    if (targetConfig.biometricsEnabled && !isWithinSessionWindow) {
      try {
        const credentials = await Keychain.getGenericPassword({
          service: BIOMETRIC_GATE_SERVICE,
          authenticationPrompt: {
            title: `Acesso à Nuvem: ${provider}`,
            subtitle: 'Validação biométrica de segurança',
            description: `Confirme sua digital para acessar os dados de ${provider}`,
            cancel: 'Cancelar',
          },
        });

        if (!credentials || !credentials.username) {
          return false;
        }
        setUnlockedClouds((prev) => ({ ...prev, [provider]: Date.now() }));
      } catch {
        return false;
      }
    }

    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setActiveProvider(provider);
    return true;
  };

  /**
   * Logout comum ("Sair da Conta"):
   * Limpa apenas o estado de sessao ativa em memoria e o accessToken volatil,
   * preservando o vinculo biometrico e o refreshToken no Keychain local para
   * permitir reentrada imediata com "Entrar com Biometria" na LoginScreen.
   */
  const logoutMaster = async (): Promise<void> => {
    await clearVolatileAccessToken();
    setMasterUser(null);
    setAccessTokenState('');
    setCloudAccounts(createEmptyAccountsState());
    setOciAccountsList([]);
    setActiveOciAccountId(null);
    setUnlockedClouds({ OCI: 0, AWS: 0, GCP: 0 });
    setIsOwnerUser(false);
    setJustRegistered(false);
    setIsAuthenticated(false);
  };

  const logout = () => {
    logoutMaster();
  };

  /**
   * Revoga explicitamente o vinculo biometrico e os tokens persistidos no Keychain deste aparelho.
   */
  const revokeBiometricsOnDevice = async (): Promise<boolean> => {
    try {
      const tokens = await getAuthTokens();
      if (tokens?.refreshToken) {
        await apiService.logoutSession(tokens.refreshToken).catch(() => {});
      }

      await Keychain.resetGenericPassword({ service: BIOMETRIC_GATE_SERVICE }).catch(() => {});
      await Keychain.resetGenericPassword({ service: PASSWORDLESS_KEYCHAIN_SERVICE }).catch(() => {});
      await AsyncStorage.removeItem(PASSWORDLESS_META_STORAGE_KEY).catch(() => {});
      if (passwordlessDeviceId) {
        await apiService.revokePasswordlessDevice(passwordlessDeviceId).catch(() => {});
      }
      setPasswordlessDeviceId(null);
      setPasswordlessIdentifier(null);
      await purgeKeychainForActiveSessionOnly(accessTokenState);
      await EncryptedStorage.removeItem(STORAGE_KEY_MASTER_USER).catch(() => {});

      const updated: Record<SupportedCloud, CloudCredentialConfig> = {
        OCI: { ...cloudAccounts.OCI, biometricsEnabled: false },
        AWS: { ...cloudAccounts.AWS, biometricsEnabled: false },
        GCP: { ...cloudAccounts.GCP, biometricsEnabled: false },
      };
      setCloudAccounts(updated);

      if (masterUser?.id) {
        await AsyncStorage.setItem(
          getCloudAccountsStorageKey(masterUser.id),
          JSON.stringify(updated)
        ).catch(() => {});
      }

      return true;
    } catch (err) {
      console.warn('[AuthContext] Erro ao revogar biometria no aparelho:', err);
      return false;
    }
  };

  /**
   * US16 - Seguranca Step-Up para Acoes Criticas (STOP e REBOOT):
   * Solicita validacao biometrica nativa quando disponivel no aparelho;
   * caso o dispositivo nao tenha biometria cadastrada, faz fallback gracioso
   * para confirmacao explicita ja realizada pelo usuario no modal, nunca travando o fluxo.
   */
  const verifyStepUpBiometrics = async (
    actionDescription: string
  ): Promise<{ ok: boolean; method: 'BIOMETRIC' | 'FALLBACK_CONFIRM'; cancelled?: boolean }> => {
    if (!biometricAvailableOnDevice) {
      return { ok: true, method: 'FALLBACK_CONFIRM' };
    }

    try {
      const supported = await Keychain.getSupportedBiometryType().catch(() => null);
      if (!supported) {
        return { ok: true, method: 'FALLBACK_CONFIRM' };
      }

      const gate = await Keychain.getGenericPassword({
        service: BIOMETRIC_GATE_SERVICE,
        authenticationPrompt: {
          title: 'Confirmacao de Seguranca',
          subtitle: 'Operacao critica em instancia',
          description: actionDescription,
          cancel: 'Cancelar',
        },
      });

      if (gate && gate.username) {
        return { ok: true, method: 'BIOMETRIC' };
      }
      // Caso o marcador biometrico ainda nao esteja gravado, permite fallback confirmado no modal
      return { ok: true, method: 'FALLBACK_CONFIRM' };
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('cancel') || msg.includes('user canceled') || msg.includes('negative')) {
        return { ok: false, method: 'BIOMETRIC', cancelled: true };
      }
      return { ok: true, method: 'FALLBACK_CONFIRM' };
    }
  };

  // Sessao sem valores fabricados: role vem do BFF (padrao USER) e 2FA permanece false ate ser implementado
  const session: UserSession | null =
    isAuthenticated && masterUser
      ? {
          userId: masterUser.id,
          email: masterUser.email,
          name: masterUser.username,
          role: masterUser.role || 'USER',
          token: accessTokenState,
          refreshToken: '',
          twoFactorEnabled: false,
          twoFactorVerified: false,
          biometricEnabled: biometricAvailableOnDevice,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        }
      : null;

  return (
    <AuthContext.Provider
      value={{
        masterUser,
        cloudAccounts,
        ociAccountsList,
        activeOciAccountId,
        setActiveOciAccountId,
        activeProvider,
        connectedProviders,
        hasConnectedClouds,
        justRegistered,
        clearJustRegistered: () => setJustRegistered(false),
        isOwnerUser,
        isAuthenticated,
        isLoading,
        session,
        registerMasterAccount,
        registerPasswordlessAccount,
        requestAccountRecovery,
        confirmAccountRecovery,
        refreshCloudAccounts,
        linkCloudProvider,
        activateOwnerDemoAccount,
        toggleBiometrics,
        unlinkCloudProvider,
        switchActiveProvider,
        loginMaster,
        loginWithBiometrics,
        hasPasswordlessDevice,
        passwordlessDeviceId,
        passwordlessIdentifier,
        getSecurityStatus,
        enrollPasswordlessBiometrics,
        revokePasswordlessBiometrics,
        loginPasswordless,
        setupTwoFactor,
        verifyTwoFactorSetup,
        disableTwoFactor,
        validateTwoFactorLogin,
        logoutMaster,
        logout,
        revokeBiometricsOnDevice,
        verifyStepUpBiometrics,
        hasStoredCredentials: Boolean(masterUser),
        storedCredentials: null,
        selectedLoginProvider: activeProvider,
        setSelectedLoginProvider: (p: CloudProvider) => {
          switchActiveProvider(p);
        },
        verifyTwoFactorToken: async () => false,
        clearStoredCredentials: async () => {
          const uid = masterUser?.id;
          await clearAuthTokens();
          await Keychain.resetGenericPassword({ service: BIOMETRIC_GATE_SERVICE }).catch(() => {});
          await EncryptedStorage.clear().catch(() => {});
          await clearUserScopedLocalData(uid);
          setMasterUser(null);
          setAccessTokenState('');
          setJustRegistered(false);
          setIsAuthenticated(false);
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextData => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser utilizado dentro de um AuthProvider');
  }
  return context;
};
