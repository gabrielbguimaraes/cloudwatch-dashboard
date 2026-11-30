/**
 * CloudPocket BFF - Integracao Completa Docker Hub API v2
 *  - Autenticacao via /v2/auth/token (PAT / OAT / Password) com fallback /v2/users/login/
 *  - Credenciais cifradas em AES-256-GCM no PostgreSQL (dockerhub_accounts)
 *  - Repositorios (namespaces, criacao), Tags (listagem, arquiteturas, exclusao) e Chaves PAT (access-tokens)
 */

const crypto = require('crypto');
const { pool } = require('./db');
const { encryptCredentials, decryptCredentials } = require('./ociClient');

const DOCKER_HUB_BASE = 'https://hub.docker.com/v2';

function makeDockerHubError(message, statusCode = 502, code = 'DOCKERHUB_ERROR') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

async function parseJsonSafe(res) {
  const text = await res.text().catch(() => '');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function authenticateDockerHub(username, secret) {
  const cleanUser = String(username || '').trim();
  const cleanSecret = String(secret || '').trim();
  if (!cleanUser || !cleanSecret) {
    throw makeDockerHubError('Informe Docker ID e senha/PAT do Docker Hub.', 400, 'DOCKERHUB_VALIDATION');
  }

  // Tentativa 1: endpoint oficial moderno /v2/auth/token
  try {
    const tokenRes = await fetch(`${DOCKER_HUB_BASE}/auth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        identifier: cleanUser,
        secret: cleanSecret,
      }),
    });
    const tokenData = await parseJsonSafe(tokenRes);
    const jwt = tokenData.access_token || tokenData.token;
    if (tokenRes.ok && jwt) {
      return {
        username: cleanUser,
        token: jwt,
        authMode: cleanSecret.startsWith('dckr_pat_') ? 'PAT' : 'PASSWORD',
      };
    }
  } catch (_err) {
    // fallback abaixo para /v2/users/login/
  }

  // Tentativa 2: endpoint /v2/users/login/ (aceita senha ou PAT)
  const loginRes = await fetch(`${DOCKER_HUB_BASE}/users/login/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      username: cleanUser,
      password: cleanSecret,
    }),
  });
  const loginData = await parseJsonSafe(loginRes);
  const jwt = loginData.token || loginData.access_token;
  if (!loginRes.ok || !jwt) {
    const detail = loginData.detail || loginData.message || 'Credenciais invalidas no Docker Hub.';
    throw makeDockerHubError(detail, 401, 'DOCKERHUB_AUTH_FAILED');
  }

  return {
    username: cleanUser,
    token: jwt,
    authMode: cleanSecret.startsWith('dckr_pat_') ? 'PAT' : 'PASSWORD',
  };
}

async function connectDockerHubAccount(userId, username, secret) {
  const authResult = await authenticateDockerHub(username, secret);
  const encryptedSecret = encryptCredentials({
    username: authResult.username,
    secret: String(secret || '').trim(),
  });

  const existing = await pool.query(
    'SELECT id FROM dockerhub_accounts WHERE user_id = $1 LIMIT 1;',
    [userId]
  );

  if (existing.rows.length > 0) {
    await pool.query(
      `UPDATE dockerhub_accounts
       SET username = $1, encrypted_secret = $2, updated_at = NOW()
       WHERE user_id = $3;`,
      [authResult.username, encryptedSecret, userId]
    );
  } else {
    const id = `dh-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    await pool.query(
      `INSERT INTO dockerhub_accounts (id, user_id, username, encrypted_secret, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW());`,
      [id, userId, authResult.username, encryptedSecret]
    );
  }

  return {
    connected: true,
    username: authResult.username,
    authMode: authResult.authMode,
  };
}

async function getDockerHubStatus(userId) {
  const res = await pool.query(
    `SELECT id, username, created_at, updated_at
     FROM dockerhub_accounts
     WHERE user_id = $1
     LIMIT 1;`,
    [userId]
  );

  if (res.rows.length === 0) {
    return {
      connected: false,
      username: null,
      updatedAt: null,
    };
  }

  const row = res.rows[0];
  return {
    connected: true,
    username: row.username,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

async function disconnectDockerHubAccount(userId) {
  await pool.query('DELETE FROM dockerhub_accounts WHERE user_id = $1;', [userId]);
  return { connected: false };
}

async function getDockerHubAuthContext(userId, required = true) {
  const res = await pool.query(
    'SELECT username, encrypted_secret FROM dockerhub_accounts WHERE user_id = $1 LIMIT 1;',
    [userId]
  );

  if (res.rows.length === 0) {
    if (required) {
      throw makeDockerHubError(
        'Conecte sua conta Docker Hub para executar esta acao.',
        401,
        'DOCKERHUB_NOT_CONNECTED'
      );
    }
    return null;
  }

  const decrypted = decryptCredentials(res.rows[0].encrypted_secret) || {};
  const username = decrypted.username || res.rows[0].username;
  const secret = decrypted.secret;
  if (!username || !secret) {
    if (required) {
      throw makeDockerHubError(
        'Credenciais Docker Hub corrompidas. Reconecte sua conta.',
        401,
        'DOCKERHUB_NOT_CONNECTED'
      );
    }
    return null;
  }

  return await authenticateDockerHub(username, secret);
}

async function listRepositories(userId, targetUsername) {
  const authCtx = await getDockerHubAuthContext(userId, false).catch(() => null);
  const cleanTarget = String(targetUsername || (authCtx && authCtx.username) || '').trim();
  if (!cleanTarget) {
    throw makeDockerHubError('Informe um usuario ou namespace do Docker Hub.', 400, 'DOCKERHUB_USERNAME_REQUIRED');
  }

  const useOwnNamespace =
    Boolean(authCtx && authCtx.token) &&
    authCtx.username.toLowerCase() === cleanTarget.toLowerCase();

  const url = useOwnNamespace
    ? `${DOCKER_HUB_BASE}/namespaces/${encodeURIComponent(cleanTarget)}/repositories?page_size=25`
    : `${DOCKER_HUB_BASE}/repositories/${encodeURIComponent(cleanTarget)}/?page_size=25`;

  const headers = { Accept: 'application/json' };
  if (authCtx && authCtx.token) {
    headers.Authorization = `Bearer ${authCtx.token}`;
  }

  const res = await fetch(url, { method: 'GET', headers });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw makeDockerHubError(
      data.message || data.detail || `Docker Hub retornou HTTP ${res.status} para '${cleanTarget}'.`,
      res.status === 404 ? 404 : 502,
      'DOCKERHUB_REPO_LIST_FAILED'
    );
  }

  const rawList = Array.isArray(data.results) ? data.results : [];
  const repositories = rawList.map((r) => ({
    name: r.name,
    namespace: r.namespace || cleanTarget,
    description: r.description || '',
    pullCount: Number(r.pull_count || 0),
    starCount: Number(r.star_count || 0),
    lastUpdated: r.last_updated || null,
    isPrivate: Boolean(r.is_private),
    repositoryType: r.repository_type || 'image',
  }));

  return {
    username: cleanTarget,
    authenticated: useOwnNamespace,
    repositories,
  };
}

async function createRepository(userId, { name, description = '', isPrivate = false }) {
  const authCtx = await getDockerHubAuthContext(userId, true);
  const cleanName = String(name || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,120}$/.test(cleanName)) {
    throw makeDockerHubError(
      'Nome de repositorio invalido. Use apenas letras minusculas, numeros, ponto, hifen ou sublinhado.',
      400,
      'DOCKERHUB_INVALID_REPO_NAME'
    );
  }

  const res = await fetch(`${DOCKER_HUB_BASE}/repositories/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${authCtx.token}`,
    },
    body: JSON.stringify({
      namespace: authCtx.username,
      name: cleanName,
      description: String(description || '').slice(0, 100),
      is_private: Boolean(isPrivate),
      registry: 'docker',
    }),
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw makeDockerHubError(
      data.message || data.detail || `Falha ao criar repositorio (${res.status}).`,
      res.status >= 400 && res.status < 500 ? res.status : 502,
      'DOCKERHUB_CREATE_REPO_FAILED'
    );
  }

  return {
    name: data.name || cleanName,
    namespace: data.namespace || authCtx.username,
    description: data.description || description,
    isPrivate: Boolean(data.is_private ?? isPrivate),
    pullCount: Number(data.pull_count || 0),
    starCount: Number(data.star_count || 0),
    lastUpdated: data.last_updated || new Date().toISOString(),
  };
}

async function listRepositoryTags(userId, namespace, repo) {
  const cleanNs = String(namespace || '').trim();
  const cleanRepo = String(repo || '').trim();
  if (!cleanNs || !cleanRepo) {
    throw makeDockerHubError('Namespace e repositorio sao obrigatorios.', 400, 'DOCKERHUB_INVALID_TARGET');
  }

  const authCtx = await getDockerHubAuthContext(userId, false).catch(() => null);
  const headers = { Accept: 'application/json' };
  if (authCtx && authCtx.token) {
    headers.Authorization = `Bearer ${authCtx.token}`;
  }

  const url = `${DOCKER_HUB_BASE}/namespaces/${encodeURIComponent(cleanNs)}/repositories/${encodeURIComponent(cleanRepo)}/tags?page_size=25`;
  const res = await fetch(url, { method: 'GET', headers });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw makeDockerHubError(
      data.message || data.detail || `Falha ao consultar tags (${res.status}).`,
      res.status >= 400 && res.status < 500 ? res.status : 502,
      'DOCKERHUB_TAGS_FAILED'
    );
  }

  const rawTags = Array.isArray(data.results) ? data.results : [];
  const tags = rawTags.map((t) => ({
    name: t.name,
    fullSize: Number(t.full_size || 0),
    lastUpdated: t.last_updated || null,
    tagStatus: t.tag_status || 'active',
    images: Array.isArray(t.images)
      ? t.images.map((img) => ({
          architecture: img.architecture || 'amd64',
          os: img.os || 'linux',
          digest: img.digest || null,
          size: Number(img.size || 0),
        }))
      : [],
  }));

  return {
    namespace: cleanNs,
    repository: cleanRepo,
    tags,
  };
}

async function deleteRepositoryTag(userId, namespace, repo, tag) {
  const authCtx = await getDockerHubAuthContext(userId, true);
  const cleanNs = String(namespace || '').trim();
  const cleanRepo = String(repo || '').trim();
  const cleanTag = String(tag || '').trim();

  const url = `${DOCKER_HUB_BASE}/namespaces/${encodeURIComponent(cleanNs)}/repositories/${encodeURIComponent(cleanRepo)}/tags/${encodeURIComponent(cleanTag)}/`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${authCtx.token}`,
    },
  });

  if (!res.ok && res.status !== 204) {
    const data = await parseJsonSafe(res);
    throw makeDockerHubError(
      data.message || data.detail || `Falha ao excluir tag ${cleanTag} (${res.status}).`,
      res.status >= 400 && res.status < 500 ? res.status : 502,
      'DOCKERHUB_DELETE_TAG_FAILED'
    );
  }

  return { deleted: true, namespace: cleanNs, repository: cleanRepo, tag: cleanTag };
}

function handlePatAuthRestriction(status, data) {
  if (status === 401 || status === 403) {
    return makeDockerHubError(
      'O Docker Hub exige login com a senha da conta (nao PAT) para listar, criar ou gerenciar chaves de acesso via API.',
      403,
      'DOCKERHUB_PAT_REQUIRES_PASSWORD'
    );
  }
  return makeDockerHubError(
    data.message || data.detail || `Docker Hub retornou HTTP ${status} para chaves de acesso.`,
    status >= 400 && status < 500 ? status : 502,
    'DOCKERHUB_PAT_FAILED'
  );
}

async function listAccessTokens(userId) {
  const authCtx = await getDockerHubAuthContext(userId, true);
  const res = await fetch(`${DOCKER_HUB_BASE}/access-tokens?page_size=25`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${authCtx.token}`,
    },
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw handlePatAuthRestriction(res.status, data);
  }

  const rawList = Array.isArray(data.results) ? data.results : [];
  return {
    username: authCtx.username,
    tokens: rawList.map((t) => ({
      uuid: t.uuid,
      tokenLabel: t.token_label || t.description || 'Access Token',
      scopes: Array.isArray(t.scopes) ? t.scopes : [],
      isActive: Boolean(t.is_active),
      createdAt: t.generated_at || t.created_at || null,
      lastUsed: t.last_used || null,
      expiresAt: t.expires_at || null,
    })),
  };
}

async function createAccessToken(userId, { tokenLabel, scopes, expiresAt }) {
  const authCtx = await getDockerHubAuthContext(userId, true);
  const cleanLabel = String(tokenLabel || '').trim();
  const cleanScopes = Array.isArray(scopes) && scopes.length > 0 ? scopes : ['repo:read'];
  if (!cleanLabel) {
    throw makeDockerHubError('Informe um rotulo para a nova chave.', 400, 'DOCKERHUB_TOKEN_LABEL_REQUIRED');
  }

  const bodyPayload = {
    token_label: cleanLabel,
    scopes: cleanScopes,
  };
  if (expiresAt) {
    bodyPayload.expires_at = expiresAt;
  }

  const res = await fetch(`${DOCKER_HUB_BASE}/access-tokens`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${authCtx.token}`,
    },
    body: JSON.stringify(bodyPayload),
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw handlePatAuthRestriction(res.status, data);
  }

  return {
    uuid: data.uuid,
    tokenLabel: data.token_label || cleanLabel,
    scopes: Array.isArray(data.scopes) ? data.scopes : cleanScopes,
    token: data.token || null,
    isActive: Boolean(data.is_active ?? true),
    expiresAt: data.expires_at || null,
    createdAt: data.generated_at || new Date().toISOString(),
  };
}

async function updateAccessToken(userId, uuid, { tokenLabel, isActive }) {
  const authCtx = await getDockerHubAuthContext(userId, true);
  const patchBody = {};
  if (typeof tokenLabel === 'string' && tokenLabel.trim()) {
    patchBody.token_label = tokenLabel.trim();
  }
  if (typeof isActive === 'boolean') {
    patchBody.is_active = isActive;
  }

  const res = await fetch(`${DOCKER_HUB_BASE}/access-tokens/${encodeURIComponent(uuid)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${authCtx.token}`,
    },
    body: JSON.stringify(patchBody),
  });

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw handlePatAuthRestriction(res.status, data);
  }

  return {
    uuid: data.uuid || uuid,
    tokenLabel: data.token_label || tokenLabel,
    scopes: Array.isArray(data.scopes) ? data.scopes : [],
    isActive: Boolean(data.is_active),
  };
}

async function deleteAccessToken(userId, uuid) {
  const authCtx = await getDockerHubAuthContext(userId, true);
  const res = await fetch(`${DOCKER_HUB_BASE}/access-tokens/${encodeURIComponent(uuid)}`, {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${authCtx.token}`,
    },
  });

  if (!res.ok && res.status !== 204) {
    const data = await parseJsonSafe(res);
    throw handlePatAuthRestriction(res.status, data);
  }

  return { deleted: true, uuid };
}

module.exports = {
  authenticateDockerHub,
  connectDockerHubAccount,
  getDockerHubStatus,
  disconnectDockerHubAccount,
  listRepositories,
  createRepository,
  listRepositoryTags,
  deleteRepositoryTag,
  listAccessTokens,
  createAccessToken,
  updateAccessToken,
  deleteAccessToken,
};
