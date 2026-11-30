/**
 * CloudPocket - Servico de Autenticacao, Passwordless e 2FA (TOTP) com o BFF
 */

import { API_BASE_URL } from '../config/env';
import apiClient from './apiClient';
import type { MasterProfile } from '../types/auth';

export const API_URL = API_BASE_URL;

export interface AuthSuccessPayload {
  accessToken?: string;
  refreshToken?: string;
  expiresIn?: number;
  user?: MasterProfile;
  requires2FA?: boolean;
  tempToken?: string;
  authMethod?: string;
  usedBackupCode?: boolean;
}

export interface PasswordlessAuthSuccessPayload extends AuthSuccessPayload {
  deviceId?: string;
  deviceSecret?: string;
}

export interface RecoveryRequestPayload {
  success: boolean;
  deliveryHint?: string;
  recoveryCode?: string;
  devCode?: string;
  expiresInSeconds?: number;
}

export interface EnrolledBiometricDevice {
  id: string;
  deviceId: string;
  deviceName: string;
  createdAt: string;
  lastUsedAt?: string | null;
}

export interface SecurityStatusPayload {
  passwordlessEnabled: boolean;
  totpEnabled: boolean;
  backupCodesRemaining: number;
  enrolledDevices: EnrolledBiometricDevice[];
}

export interface TwoFactorSetupPayload {
  secret: string;
  otpauthUrl: string;
  accountName?: string;
  issuer?: string;
}

export interface ApiResponse<T = any> {
  success: boolean;
  status?: number;
  code?: string;
  data?: T;
  error?: string;
  isNetworkError?: boolean;
}

export const apiService = {
  async registerMaster(
    username: string,
    email: string,
    password: string
  ): Promise<ApiResponse<AuthSuccessPayload>> {
    const res = await apiClient.post<AuthSuccessPayload>(
      '/auth/register',
      { username, email, password },
      { skipAuth: true }
    );

    if (!res.ok || !res.data?.accessToken || !res.data?.refreshToken || !res.data?.user) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        isNetworkError: res.isNetworkError,
        error: res.error || 'Nao foi possivel criar a conta no servidor.',
      };
    }

    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async registerPasswordless(params: {
    username: string;
    email: string;
    deviceId: string;
    deviceName: string;
  }): Promise<ApiResponse<PasswordlessAuthSuccessPayload>> {
    const res = await apiClient.post<PasswordlessAuthSuccessPayload>(
      '/auth/register-passwordless',
      params,
      { skipAuth: true }
    );

    if (!res.ok || !res.data?.accessToken || !res.data?.refreshToken || !res.data?.user) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        isNetworkError: res.isNetworkError,
        error: res.error || 'Nao foi possivel criar a conta sem senha no servidor.',
      };
    }

    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async requestAccountRecovery(identifier: string): Promise<ApiResponse<RecoveryRequestPayload>> {
    const res = await apiClient.post<RecoveryRequestPayload>(
      '/auth/recovery/request',
      { identifier },
      { skipAuth: true }
    );

    if (!res.ok || !res.data?.success) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        isNetworkError: res.isNetworkError,
        error: res.error || 'Nao foi possivel gerar o codigo de recuperacao.',
      };
    }

    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async confirmAccountRecovery(params: {
    identifier: string;
    code: string;
    deviceId: string;
    deviceName: string;
  }): Promise<ApiResponse<PasswordlessAuthSuccessPayload>> {
    const res = await apiClient.post<PasswordlessAuthSuccessPayload>(
      '/auth/recovery/confirm',
      params,
      { skipAuth: true }
    );

    if (!res.ok || !res.data?.accessToken || !res.data?.refreshToken || !res.data?.user) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        isNetworkError: res.isNetworkError,
        error: res.error || 'Codigo de recuperacao invalido ou expirado.',
      };
    }

    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async loginMaster(
    username: string,
    password: string
  ): Promise<ApiResponse<AuthSuccessPayload>> {
    const res = await apiClient.post<AuthSuccessPayload>(
      '/auth/login',
      { username, password },
      { skipAuth: true }
    );

    if (res.ok && res.data?.requires2FA && res.data?.tempToken) {
      return {
        success: true,
        status: res.status,
        data: res.data,
      };
    }

    if (!res.ok || !res.data?.accessToken || !res.data?.refreshToken || !res.data?.user) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        isNetworkError: res.isNetworkError,
        error: res.error || 'Credenciais invalidas ou servidor indisponivel.',
      };
    }

    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async refreshSession(refreshToken: string): Promise<ApiResponse<AuthSuccessPayload>> {
    const res = await apiClient.post<AuthSuccessPayload>(
      '/auth/refresh',
      { refreshToken },
      { skipAuth: true }
    );

    if (!res.ok || !res.data?.accessToken || !res.data?.refreshToken) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        isNetworkError: res.isNetworkError,
        error: res.error || 'Sessao expirada. Utilize Recuperar acesso para vincular novamente.',
      };
    }

    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async logoutSession(refreshToken?: string): Promise<void> {
    await apiClient.post('/auth/logout', refreshToken ? { refreshToken } : {}).catch(() => {});
  },

  async getSecurityStatus(): Promise<ApiResponse<SecurityStatusPayload>> {
    const res = await apiClient.get<SecurityStatusPayload & { success: boolean }>(
      '/auth/security-status'
    );
    if (!res.ok || !res.data?.success) {
      return {
        success: false,
        status: res.status,
        error: res.error || 'Nao foi possivel carregar status de seguranca.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: {
        passwordlessEnabled: Boolean(res.data.passwordlessEnabled),
        totpEnabled: Boolean(res.data.totpEnabled),
        backupCodesRemaining: Number(res.data.backupCodesRemaining || 0),
        enrolledDevices: Array.isArray(res.data.enrolledDevices) ? res.data.enrolledDevices : [],
      },
    };
  },

  async enrollPasswordlessDevice(params: {
    deviceId: string;
    deviceName: string;
    deviceSecret?: string;
  }): Promise<
    ApiResponse<{
      deviceId: string;
      deviceName: string;
      deviceSecret: string;
      enrolledAt: string;
    }>
  > {
    const res = await apiClient.post<{
      success: boolean;
      deviceId: string;
      deviceName: string;
      deviceSecret: string;
      enrolledAt: string;
    }>('/auth/passwordless/enroll', params);

    if (!res.ok || !res.data?.success || !res.data?.deviceSecret) {
      return {
        success: false,
        status: res.status,
        error: res.error || 'Falha ao ativar login sem senha no servidor.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async revokePasswordlessDevice(deviceId: string): Promise<ApiResponse<{ passwordlessEnabled: boolean }>> {
    const res = await apiClient.delete<{ success: boolean; passwordlessEnabled: boolean }>(
      `/auth/passwordless/enroll/${encodeURIComponent(deviceId)}`
    );
    if (!res.ok || !res.data?.success) {
      return {
        success: false,
        status: res.status,
        error: res.error || 'Falha ao revogar dispositivo biometrico.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async requestPasswordlessChallenge(
    identifier: string,
    deviceId: string
  ): Promise<ApiResponse<{ challengeId: string; nonce: string; expiresInSeconds: number }>> {
    const res = await apiClient.post<{
      success: boolean;
      challengeId: string;
      nonce: string;
      expiresInSeconds: number;
    }>(
      '/auth/passwordless/challenge',
      { identifier, deviceId },
      { skipAuth: true }
    );

    if (!res.ok || !res.data?.success || !res.data?.challengeId || !res.data?.nonce) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        error: res.error || 'Dispositivo nao habilitado para login biometrico.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async verifyPasswordlessChallenge(
    challengeId: string,
    deviceId: string,
    signature: string
  ): Promise<ApiResponse<AuthSuccessPayload>> {
    const res = await apiClient.post<AuthSuccessPayload & { success: boolean }>(
      '/auth/passwordless/verify',
      { challengeId, deviceId, signature },
      { skipAuth: true }
    );

    if (res.ok && res.data?.requires2FA && res.data?.tempToken) {
      return {
        success: true,
        status: res.status,
        data: res.data,
      };
    }

    if (!res.ok || !res.data?.accessToken || !res.data?.refreshToken || !res.data?.user) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        error: res.error || 'Falha na verificacao criptografica biometrica.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async setupTwoFactor(): Promise<ApiResponse<TwoFactorSetupPayload>> {
    const res = await apiClient.post<TwoFactorSetupPayload & { success: boolean }>(
      '/auth/2fa/setup',
      {}
    );
    if (!res.ok || !res.data?.success || !res.data?.secret) {
      return {
        success: false,
        status: res.status,
        error: res.error || 'Nao foi possivel iniciar a configuracao 2FA.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async verifyTwoFactorSetup(code: string): Promise<ApiResponse<{ enabled: boolean; backupCodes: string[] }>> {
    const res = await apiClient.post<{
      success: boolean;
      enabled: boolean;
      backupCodes: string[];
    }>('/auth/2fa/verify-setup', { code });

    if (!res.ok || !res.data?.success) {
      return {
        success: false,
        status: res.status,
        error: res.error || 'Codigo TOTP invalido.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async disableTwoFactor(code: string): Promise<ApiResponse<{ enabled: boolean }>> {
    const res = await apiClient.post<{ success: boolean; enabled: boolean }>(
      '/auth/2fa/disable',
      { code }
    );
    if (!res.ok || !res.data?.success) {
      return {
        success: false,
        status: res.status,
        error: res.error || 'Codigo invalido para desativar 2FA.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },

  async validateTwoFactorLogin(
    tempToken: string,
    code: string
  ): Promise<ApiResponse<AuthSuccessPayload>> {
    const res = await apiClient.post<AuthSuccessPayload & { success: boolean }>(
      '/auth/2fa/validate-login',
      { tempToken, code },
      { skipAuth: true }
    );

    if (!res.ok || !res.data?.accessToken || !res.data?.refreshToken || !res.data?.user) {
      return {
        success: false,
        status: res.status,
        code: res.code,
        error: res.error || 'Codigo 2FA invalido ou expirado.',
      };
    }
    return {
      success: true,
      status: res.status,
      data: res.data,
    };
  },
};

export default apiService;
