/**
 * CloudWatch Dashboard BFF - Suite de Testes de Seguranca, Isolamento Multi-Usuario e Validacao OCI
 * Fase 2 (Item 7):
 *  - Registra dois usuarios de teste (User A e User B) e valida conflito 409 e bloqueio 401 sem token
 *  - Verifica rotacao de refresh token e bloqueio de reuso
 *  - Verifica isolamento estrito entre User A e User B (sessoes, contas, demo owner, anti-SSRF)
 *  - Verifica inspecao do script de Cloud Shell, exigencia de HTTPS em producao e uso unico do codigo de pareamento
 *  - Verifica que credenciais invalidas (fingerprint errado e usuario inexistente na OCI) sao rejeitadas
 *    sem salvar nada em cloud_accounts e sem marcar a OCI como conectada.
 *
 * Uso:
 *   node cloudwatch-bff/test-oci.js
 */

const assert = require('assert');
const crypto = require('crypto');

// Configura variaveis efemeras de teste caso .env local nao exista (zero segredos reais hardcoded)
process.env.NODE_ENV = 'development';
process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || crypto.randomBytes(32).toString('hex');
process.env.CREDENTIALS_ENC_KEY =
  process.env.CREDENTIALS_ENC_KEY || crypto.randomBytes(32).toString('hex');
process.env.OWNER_USERNAME = process.env.OWNER_USERNAME || 'owner_vm_admin_only';
process.env.PAIRING_PROPAGATION_RETRIES = '0';
process.env.AWS_PROPAGATION_RETRIES = '0';
process.env.AWS_PROPAGATION_DELAY_MS = '0';
process.env.GCP_PROPAGATION_RETRIES = '0';
process.env.GCP_PROPAGATION_DELAY_MS = '0';

const dbModule = require('./db');

/**
 * Caso o PostgreSQL nao esteja rodando na maquina local de desenvolvimento/CI,
 * injeta um adaptador SQL em memoria fiel as tabelas do BFF para permitir validacao HTTP ponta a ponta.
 * Quando PostgreSQL esta acessivel (ex.: VM OCI), executa diretamente no banco real e limpa os registros de teste ao final.
 */
function createInMemoryPgPool() {
  const tables = {
    master_users: [],
    refresh_tokens: [],
    cloud_accounts: [],
    oci_pairing_sessions: [],
    audit_logs: [],
    alert_rules: [],
    alert_events: [],
    device_tokens: [],
    biometric_devices: [],
    auth_challenges: [],
    dockerhub_accounts: [],
  };
  let autoIdSeq = 1;

  async function executeQuery(sqlRaw, params = []) {
    const sql = sqlRaw.replace(/\s+/g, ' ').trim();

    if (
      sql.startsWith('BEGIN') ||
      sql.startsWith('COMMIT') ||
      sql.startsWith('ROLLBACK') ||
      sql.includes('CREATE TABLE') ||
      sql.includes('CREATE INDEX') ||
      sql.includes('ALTER TABLE')
    ) {
      return { rows: [], rowCount: 0 };
    }

    // master_users: busca conflito no register
    if (
      sql.includes('FROM master_users') &&
      sql.includes('LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)')
    ) {
      const u = String(params[0] || '').toLowerCase();
      const e = String(params[1] || '').toLowerCase();
      const found = tables.master_users.filter(
        (r) => r.username.toLowerCase() === u || r.email.toLowerCase() === e
      );
      return { rows: found.slice(0, 1), rowCount: found.length ? 1 : 0 };
    }

    // master_users: login por username ou email
    if (
      sql.includes('FROM master_users') &&
      sql.includes('LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($1)')
    ) {
      const u = String(params[0] || '').toLowerCase();
      const found = tables.master_users.filter(
        (r) => r.username.toLowerCase() === u || r.email.toLowerCase() === u
      );
      return { rows: found.slice(0, 1), rowCount: found.length ? 1 : 0 };
    }

    // master_users: busca por id
    if (sql.includes('FROM master_users WHERE id = $1')) {
      const found = tables.master_users.filter((r) => r.id === params[0]);
      return { rows: found.slice(0, 1), rowCount: found.length ? 1 : 0 };
    }

    // master_users: insert
    if (sql.startsWith('INSERT INTO master_users')) {
      const [id, username, email, password_hash] = params;
      const conflict = tables.master_users.some(
        (r) =>
          r.username.toLowerCase() === username.toLowerCase() ||
          r.email.toLowerCase() === email.toLowerCase()
      );
      if (conflict) {
        const err = new Error('duplicate key value violates unique constraint');
        err.code = '23505';
        throw err;
      }
      const row = {
        id,
        username,
        email,
        password_hash,
        role: 'USER',
        totp_secret_encrypted: null,
        totp_enabled: false,
        totp_backup_codes_hash: null,
        passwordless_enabled: sql.includes("'USER', TRUE"),
        created_at: new Date(),
        last_login: new Date(),
      };
      tables.master_users.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE master_users SET last_login')) {
      return { rows: [], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE master_users SET passwordless_enabled = TRUE')) {
      const u = tables.master_users.find((r) => r.id === params[0]);
      if (u) u.passwordless_enabled = true;
      return { rows: [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE master_users SET passwordless_enabled = $1 WHERE id = $2')) {
      const u = tables.master_users.find((r) => r.id === params[1]);
      if (u) u.passwordless_enabled = Boolean(params[0]);
      return { rows: [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE master_users SET totp_secret_encrypted = $1, totp_enabled = FALSE')) {
      const u = tables.master_users.find((r) => r.id === params[1]);
      if (u) {
        u.totp_secret_encrypted = params[0];
        u.totp_enabled = false;
      }
      return { rows: [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE master_users SET totp_enabled = TRUE, totp_backup_codes_hash = $1')) {
      const u = tables.master_users.find((r) => r.id === params[1]);
      if (u) {
        u.totp_enabled = true;
        u.totp_backup_codes_hash = params[0];
      }
      return { rows: [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE master_users SET totp_enabled = FALSE, totp_secret_encrypted = NULL')) {
      const u = tables.master_users.find((r) => r.id === params[0]);
      if (u) {
        u.totp_enabled = false;
        u.totp_secret_encrypted = null;
        u.totp_backup_codes_hash = null;
      }
      return { rows: [], rowCount: u ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE master_users SET totp_backup_codes_hash = $1 WHERE id = $2')) {
      const u = tables.master_users.find((r) => r.id === params[1]);
      if (u) u.totp_backup_codes_hash = params[0];
      return { rows: [], rowCount: u ? 1 : 0 };
    }

    // biometric_devices
    if (sql.includes('FROM biometric_devices WHERE user_id = $1 AND device_id = $2')) {
      const found = tables.biometric_devices.find(
        (d) => d.user_id === params[0] && d.device_id === params[1]
      );
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.includes('FROM biometric_devices WHERE user_id = $1')) {
      const list = tables.biometric_devices.filter((d) => d.user_id === params[0]);
      return { rows: list, rowCount: list.length };
    }

    if (sql.startsWith('INSERT INTO biometric_devices')) {
      const [id, user_id, device_id, device_name, device_secret_encrypted] = params;
      const row = {
        id,
        user_id,
        device_id,
        device_name,
        device_secret_encrypted,
        created_at: new Date(),
        last_used_at: new Date(),
      };
      tables.biometric_devices.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE biometric_devices SET device_name = $1')) {
      const [device_name, device_secret_encrypted, id, user_id] = params;
      const d = tables.biometric_devices.find((x) => x.id === id && x.user_id === user_id);
      if (d) {
        d.device_name = device_name;
        d.device_secret_encrypted = device_secret_encrypted;
        d.last_used_at = new Date();
      }
      return { rows: [], rowCount: d ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE biometric_devices SET last_used_at = NOW()')) {
      const d = tables.biometric_devices.find((x) => x.id === params[0]);
      if (d) d.last_used_at = new Date();
      return { rows: [], rowCount: d ? 1 : 0 };
    }

    if (sql.startsWith('DELETE FROM biometric_devices WHERE user_id = $1 AND device_id = $2')) {
      const before = tables.biometric_devices.length;
      tables.biometric_devices = tables.biometric_devices.filter(
        (d) => !(d.user_id === params[0] && d.device_id === params[1])
      );
      return { rows: [], rowCount: before - tables.biometric_devices.length };
    }

    // auth_challenges
    if (sql.startsWith('INSERT INTO auth_challenges')) {
      const isRecoveryLiteral = sql.includes("'RECOVERY_CODE'");
      const id = params[0];
      const user_id = params[1];
      const device_id = isRecoveryLiteral ? 'RECOVERY_CODE' : params[2];
      const nonce = isRecoveryLiteral ? params[2] : params[3];
      const expires_at = isRecoveryLiteral ? params[3] : params[4];
      const row = {
        id,
        user_id,
        device_id,
        nonce,
        used: false,
        expires_at: new Date(expires_at),
        created_at: new Date(),
      };
      tables.auth_challenges.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.includes("device_id = 'RECOVERY_CODE'")) {
      const list = tables.auth_challenges
        .filter((c) => c.user_id === params[0] && c.device_id === 'RECOVERY_CODE' && !c.used)
        .reverse();
      return { rows: list, rowCount: list.length };
    }

    if (sql.includes('FROM auth_challenges WHERE id = $1 AND device_id = $2')) {
      const found = tables.auth_challenges.find(
        (c) => c.id === params[0] && c.device_id === params[1]
      );
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE auth_challenges SET used = TRUE WHERE id = $1')) {
      const c = tables.auth_challenges.find((x) => x.id === params[0]);
      if (c) c.used = true;
      return { rows: [], rowCount: c ? 1 : 0 };
    }

    // refresh_tokens: insert
    if (sql.startsWith('INSERT INTO refresh_tokens')) {
      const [id, user_id, token_hash, expires_at] = params;
      const row = {
        id,
        user_id,
        token_hash,
        expires_at: new Date(expires_at),
        revoked_at: null,
        replaced_by_hash: null,
        created_at: new Date(),
      };
      tables.refresh_tokens.push(row);
      return { rows: [row], rowCount: 1 };
    }

    // refresh_tokens: join com master_users
    if (sql.includes('FROM refresh_tokens rt JOIN master_users u')) {
      const hash = params[0];
      const rt = tables.refresh_tokens.find((r) => r.token_hash === hash);
      if (!rt) return { rows: [], rowCount: 0 };
      const u = tables.master_users.find((x) => x.id === rt.user_id);
      if (!u) return { rows: [], rowCount: 0 };
      return {
        rows: [
          {
            id: rt.id,
            user_id: rt.user_id,
            expires_at: rt.expires_at,
            revoked_at: rt.revoked_at,
            username: u.username,
            email: u.email,
            role: u.role,
            created_at: u.created_at,
          },
        ],
        rowCount: 1,
      };
    }

    if (sql.startsWith('UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_hash = $1 WHERE id = $2')) {
      const rt = tables.refresh_tokens.find((r) => r.id === params[1]);
      if (rt) {
        rt.revoked_at = new Date();
        rt.replaced_by_hash = params[0];
      }
      return { rows: [], rowCount: rt ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1')) {
      let count = 0;
      for (const rt of tables.refresh_tokens) {
        if (rt.user_id === params[0] && rt.revoked_at === null) {
          rt.revoked_at = new Date();
          count++;
        }
      }
      return { rows: [], rowCount: count };
    }

    if (sql.startsWith('UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1')) {
      const rt = tables.refresh_tokens.find((r) => r.token_hash === params[0] && r.revoked_at === null);
      if (rt) rt.revoked_at = new Date();
      return { rows: [], rowCount: rt ? 1 : 0 };
    }

    // oci_pairing_sessions: insert
    if (sql.startsWith('INSERT INTO oci_pairing_sessions')) {
      const [id, user_id, code_hash, expires_at] = params;
      const provider = sql.includes("'AWS'")
        ? 'AWS'
        : sql.includes("'GCP'")
          ? 'GCP'
          : 'OCI';
      const row = {
        id,
        user_id,
        code_hash,
        provider,
        status: 'PENDING',
        account_id: null,
        tenancy_name: null,
        region: null,
        instance_count: null,
        permission_status: null,
        error_code: null,
        error_message: null,
        expires_at: new Date(expires_at),
        used_at: null,
        created_at: new Date(),
      };
      tables.oci_pairing_sessions.push(row);
      return { rows: [row], rowCount: 1 };
    }

    // oci_pairing_sessions: select by code_hash
    if (sql.includes('FROM oci_pairing_sessions WHERE code_hash = $1')) {
      const found = tables.oci_pairing_sessions.find((s) => s.code_hash === params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    // oci_pairing_sessions: select by id and user_id
    if (sql.includes('FROM oci_pairing_sessions WHERE id = $1 AND user_id = $2')) {
      const requiredProv = sql.includes("provider = 'AWS'")
        ? 'AWS'
        : sql.includes("provider = 'GCP'")
          ? 'GCP'
          : null;
      const found = tables.oci_pairing_sessions.find(
        (s) =>
          s.id === params[0] &&
          s.user_id === params[1] &&
          (!requiredProv || (s.provider || 'OCI') === requiredProv)
      );
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE oci_pairing_sessions SET used_at = NOW() WHERE id = $1')) {
      const s = tables.oci_pairing_sessions.find((x) => x.id === params[0]);
      if (s) s.used_at = new Date();
      return { rows: [], rowCount: s ? 1 : 0 };
    }

    if (sql.includes("UPDATE oci_pairing_sessions SET status = 'COMPLETED'") || sql.includes("UPDATE oci_pairing_sessions SET status = 'CONNECTED'")) {
      const id = params[params.length - 1];
      const s = tables.oci_pairing_sessions.find((x) => x.id === id);
      if (s) {
        s.status = sql.includes("'COMPLETED'") ? 'COMPLETED' : 'CONNECTED';
        s.account_id = params[0];
        s.tenancy_name = params[1];
        s.region = params[2];
        s.instance_count = params[3];
        s.permission_status = sql.includes("'OK'") ? 'OK' : params[4];
      }
      return { rows: [], rowCount: s ? 1 : 0 };
    }

    if (sql.includes("UPDATE oci_pairing_sessions SET status = 'FAILED'")) {
      const [errCode, errMsg, id] = params;
      const s = tables.oci_pairing_sessions.find((x) => x.id === id);
      if (s) {
        s.status = 'FAILED';
        s.error_code = errCode;
        s.error_message = errMsg;
      }
      return { rows: [], rowCount: s ? 1 : 0 };
    }

    if (sql.includes("UPDATE oci_pairing_sessions SET status = 'EXPIRED'")) {
      const s = tables.oci_pairing_sessions.find((x) => x.id === params[0]);
      if (s) s.status = 'EXPIRED';
      return { rows: [], rowCount: s ? 1 : 0 };
    }

    if (sql === 'SELECT 1 AS ok;' || sql === 'SELECT 1;') {
      return { rows: [{ ok: 1 }], rowCount: 1 };
    }

    // cloud_accounts: select & insert & update & delete
    if (sql.includes('FROM cloud_accounts') && sql.includes('WHERE master_user_id = $1')) {
      let list = tables.cloud_accounts.filter((a) => a.master_user_id === params[0]);
      if (sql.includes("provider = 'OCI'")) {
        list = list.filter((a) => a.provider === 'OCI');
      } else if (sql.includes("provider = 'AWS'")) {
        list = list.filter((a) => a.provider === 'AWS');
      } else if (sql.includes("provider = 'GCP'")) {
        list = list.filter((a) => a.provider === 'GCP');
      }
      if (sql.includes('AND account_identifier = $2')) {
        list = list.filter((a) => a.account_identifier === params[1]);
      }
      return { rows: list, rowCount: list.length };
    }

    if (sql.includes('FROM cloud_accounts') && sql.includes('WHERE id = $1 AND master_user_id = $2')) {
      const found = tables.cloud_accounts.find(
        (a) => a.id === params[0] && a.master_user_id === params[1]
      );
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO cloud_accounts')) {
      if (sql.includes("VALUES ($1, $2, 'AWS'") || sql.includes("VALUES ($1, $2, 'GCP'")) {
        const provider = sql.includes("'AWS'") ? 'AWS' : 'GCP';
        const hasPermParam = sql.includes('permission_status, encrypted_credentials') && sql.includes('$8');
        const id = params[0];
        const master_user_id = params[1];
        const account_identifier = params[2];
        const tenancy_name = params[3];
        const region = params[4];
        const subscribed_regions = params[5];
        const permission_status = hasPermParam ? params[6] : 'OK';
        const encrypted_credentials = hasPermParam ? params[7] : params[6];
        const row = {
          id,
          master_user_id,
          provider,
          auth_mode: 'USER_API_KEY',
          account_identifier,
          tenancy_name,
          region,
          subscribed_regions: JSON.parse(subscribed_regions || '[]'),
          permission_status,
          encrypted_credentials,
          biometrics_enabled: false,
          created_at: new Date(),
        };
        tables.cloud_accounts.push(row);
        return { rows: [row], rowCount: 1 };
      }

      const isIpMode = sql.includes("'INSTANCE_PRINCIPAL'");
      const [
        id,
        master_user_id,
        account_identifier,
        tenancy_name,
        region,
        subscribed_regions,
        permission_status,
        encrypted_credentials,
      ] = params;
      const row = {
        id,
        master_user_id,
        provider: 'OCI',
        auth_mode: isIpMode ? 'INSTANCE_PRINCIPAL' : 'USER_API_KEY',
        account_identifier,
        tenancy_name,
        region,
        subscribed_regions: JSON.parse(subscribed_regions || '[]'),
        permission_status: isIpMode ? 'OK' : permission_status,
        encrypted_credentials: isIpMode ? params[6] : encrypted_credentials,
        biometrics_enabled: false,
        created_at: new Date(),
      };
      tables.cloud_accounts.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE cloud_accounts SET auth_mode = $1, account_identifier = $2')) {
      const [auth_mode, account_identifier, tenancy_name, region, subscribed_regions, encrypted_credentials, id, uid] = params;
      const target = tables.cloud_accounts.find((a) => a.id === id && a.master_user_id === uid);
      if (target) {
        target.auth_mode = auth_mode;
        target.account_identifier = account_identifier;
        target.tenancy_name = tenancy_name;
        target.region = region;
        target.subscribed_regions = JSON.parse(subscribed_regions || '[]');
        target.encrypted_credentials = encrypted_credentials;
      }
      return { rows: target ? [target] : [], rowCount: target ? 1 : 0 };
    }

    if (sql.startsWith("UPDATE cloud_accounts SET auth_mode = 'USER_API_KEY'")) {
      const hasPermParam = sql.includes('permission_status = $5');
      const [account_identifier, tenancy_name, region, subscribed_regions] = params;
      const permission_status = hasPermParam ? params[4] : 'OK';
      const encrypted_credentials = hasPermParam ? params[5] : params[4];
      const id = hasPermParam ? params[6] : params[5];
      const uid = hasPermParam ? params[7] : params[6];
      const target = tables.cloud_accounts.find((a) => a.id === id && a.master_user_id === uid);
      if (target) {
        target.auth_mode = 'USER_API_KEY';
        target.account_identifier = account_identifier;
        target.tenancy_name = tenancy_name;
        target.region = region;
        target.subscribed_regions = JSON.parse(subscribed_regions || '[]');
        target.permission_status = permission_status;
        target.encrypted_credentials = encrypted_credentials;
      }
      return { rows: target ? [target] : [], rowCount: target ? 1 : 0 };
    }

    if (sql.startsWith('DELETE FROM cloud_accounts WHERE id = $1 AND master_user_id = $2')) {
      const idx = tables.cloud_accounts.findIndex(
        (a) => a.id === params[0] && a.master_user_id === params[1]
      );
      if (idx === -1) return { rows: [], rowCount: 0 };
      const [removed] = tables.cloud_accounts.splice(idx, 1);
      return { rows: [{ id: removed.id }], rowCount: 1 };
    }

    if (sql.startsWith('DELETE FROM cloud_accounts WHERE master_user_id = $1 AND provider = $2')) {
      const before = tables.cloud_accounts.length;
      const deleted = tables.cloud_accounts.filter(
        (a) => a.master_user_id === params[0] && a.provider === params[1]
      );
      tables.cloud_accounts = tables.cloud_accounts.filter(
        (a) => !(a.master_user_id === params[0] && a.provider === params[1])
      );
      return { rows: deleted.map((d) => ({ id: d.id })), rowCount: before - tables.cloud_accounts.length };
    }

    // audit_logs
    if (sql.startsWith('INSERT INTO audit_logs')) {
      const [user_id, provider, instance_id, instance_name, action, status, details, trace_id] = params;
      const row = {
        id: autoIdSeq++,
        user_id,
        provider,
        instance_id,
        instance_name,
        action,
        status,
        details,
        trace_id,
        created_at: new Date(),
      };
      tables.audit_logs.unshift(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.includes('COUNT(*)::int AS total FROM audit_logs WHERE user_id = $1')) {
      const total = tables.audit_logs.filter((l) => l.user_id === params[0]).length;
      return { rows: [{ total }], rowCount: 1 };
    }

    if (sql.includes('FROM audit_logs WHERE user_id = $1')) {
      let list = tables.audit_logs.filter((l) => l.user_id === params[0]);
      if (sql.includes('AND provider = $2')) {
        list = list.filter((l) => l.provider === params[1]);
        list = list.slice(params[3] || 0, (params[3] || 0) + (params[2] || 30));
      } else {
        list = list.slice(params[2] || 0, (params[2] || 0) + (params[1] || 30));
      }
      return { rows: list, rowCount: list.length };
    }

    // alert_rules
    if (sql.startsWith('INSERT INTO alert_rules')) {
      const [user_id, provider, metric, threshold, enabled] = params;
      const row = {
        id: autoIdSeq++,
        user_id,
        provider,
        metric,
        threshold,
        enabled,
        created_at: new Date(),
      };
      tables.alert_rules.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.includes('FROM alert_rules WHERE user_id = $1 AND metric = $2 AND provider = $3')) {
      const found = tables.alert_rules.find(
        (r) => r.user_id === params[0] && r.metric === params[1] && r.provider === params[2]
      );
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith('UPDATE alert_rules')) {
      if (params.length === 4) {
        const [threshold, enabled, id, user_id] = params;
        const target = tables.alert_rules.find((r) => r.id === id && r.user_id === user_id);
        if (target) {
          target.threshold = threshold;
          target.enabled = enabled;
        }
        return { rows: target ? [target] : [], rowCount: target ? 1 : 0 };
      }
      const [provider, metric, threshold, enabled, id, user_id] = params;
      const target = tables.alert_rules.find((r) => r.id === id && r.user_id === user_id);
      if (target) {
        target.provider = provider;
        target.metric = metric;
        target.threshold = threshold;
        target.enabled = enabled;
      }
      return { rows: target ? [target] : [], rowCount: target ? 1 : 0 };
    }

    if (sql.includes('FROM alert_rules WHERE user_id = $1')) {
      const list = tables.alert_rules.filter((r) => r.user_id === params[0]);
      return { rows: list, rowCount: list.length };
    }

    // alert_events
    if (sql.startsWith('INSERT INTO alert_events')) {
      let severity = 'CRITICAL';
      let title;
      let message;
      if (sql.includes("'CRITICAL'")) {
        title = params[4];
        message = params[5];
      } else {
        severity = params[4];
        title = params[5];
        message = params[6];
      }
      const row = {
        id: autoIdSeq++,
        user_id: params[0],
        provider: params[1],
        instance_id: params[2],
        instance_name: params[3],
        severity,
        title,
        message,
        acknowledged: false,
        created_at: new Date(),
      };
      tables.alert_events.unshift(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.includes('COUNT(*)::int AS total FROM alert_events WHERE user_id = $1')) {
      const total = tables.alert_events.filter(
        (e) => e.user_id === params[0] && e.severity === 'CRITICAL'
      ).length;
      return { rows: [{ total }], rowCount: 1 };
    }

    if (sql.includes('FROM alert_events WHERE user_id = $1')) {
      const list = tables.alert_events.filter((e) => e.user_id === params[0]);
      return { rows: list, rowCount: list.length };
    }

    if (sql.startsWith('UPDATE alert_events SET acknowledged = TRUE')) {
      const target = tables.alert_events.find(
        (e) => e.id === Number(params[0]) && e.user_id === params[1]
      );
      if (target) target.acknowledged = true;
      return { rows: target ? [target] : [], rowCount: target ? 1 : 0 };
    }

    // device_tokens
    if (sql.startsWith('INSERT INTO device_tokens')) {
      const [user_id, token, platform] = params;
      const existing = tables.device_tokens.find((d) => d.user_id === user_id && d.token === token);
      if (existing) {
        existing.platform = platform;
        existing.updated_at = new Date();
        return { rows: [existing], rowCount: 1 };
      }
      const row = { id: autoIdSeq++, user_id, token, platform, updated_at: new Date() };
      tables.device_tokens.push(row);
      return { rows: [row], rowCount: 1 };
    }

    // dockerhub_accounts
    if (sql.includes('FROM dockerhub_accounts WHERE user_id = $1')) {
      const found = tables.dockerhub_accounts.find((d) => d.user_id === params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO dockerhub_accounts')) {
      const [id, user_id, username, encrypted_secret] = params;
      const row = {
        id,
        user_id,
        username,
        encrypted_secret,
        created_at: new Date(),
        updated_at: new Date(),
      };
      tables.dockerhub_accounts.push(row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.startsWith('UPDATE dockerhub_accounts SET username = $1')) {
      const [username, encrypted_secret, user_id] = params;
      const found = tables.dockerhub_accounts.find((d) => d.user_id === user_id);
      if (found) {
        found.username = username;
        found.encrypted_secret = encrypted_secret;
        found.updated_at = new Date();
      }
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }

    if (sql.startsWith('DELETE FROM dockerhub_accounts WHERE user_id = $1')) {
      const before = tables.dockerhub_accounts.length;
      tables.dockerhub_accounts = tables.dockerhub_accounts.filter((d) => d.user_id !== params[0]);
      return { rows: [], rowCount: before - tables.dockerhub_accounts.length };
    }

    return { rows: [], rowCount: 0 };
  }

  return {
    tables,
    query: executeQuery,
    connect: async () => ({
      query: executeQuery,
      release: () => {},
    }),
    end: async () => {},
  };
}

function generateTestRsaKeyAndFingerprint() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const md5Hex = crypto.createHash('md5').update(publicKey).digest('hex').toLowerCase();
  const fingerprint = md5Hex.match(/.{1,2}/g).join(':');
  return { privateKeyPem: privateKey, fingerprint };
}

async function runTests() {
  console.log('\n==============================================================');
  console.log('🛡️  CLOUDWATCH BFF — TESTES DE SEGURANÇA, ISOLAMENTO E OCI SDK');
  console.log('==============================================================\n');

  let usingRealPostgres = false;
  let memoryAdapter = null;

  try {
    await dbModule.pool.query('SELECT 1;');
    usingRealPostgres = true;
    console.log('✓ Banco de dados: Conectado ao PostgreSQL real.');
  } catch (_pgErr) {
    memoryAdapter = createInMemoryPgPool();
    dbModule.pool.query = memoryAdapter.query;
    dbModule.pool.connect = memoryAdapter.connect;
    console.log('✓ Banco de dados: PostgreSQL local offline — executando com adaptador transacional em memória.');
  }

  const {
    encryptCredentials,
    decryptCredentials,
    parsePrivateKeyAndComputeFingerprint,
  } = require('./ociClient');

  // 1. Teste de criptografia AES-256-GCM (iv:tag:cipher + deteccao de adulteracao)
  console.log('\n1. Verificando criptografia AES-256-GCM (iv:tag:cipher):');
  const secretSample = {
    tenancyOcid: 'ocid1.tenancy.oc1..aaaaaaaasampletenancy1234567890',
    privateKeyPem: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----',
  };
  const c1 = encryptCredentials(secretSample);
  const c2 = encryptCredentials(secretSample);
  assert.notStrictEqual(c1, c2, 'IV aleatório deve produzir ciphertexts distintos para o mesmo payload');
  assert.strictEqual(c1.split(':').length, 3, 'Formato deve ser iv:tag:cipher');
  assert.ok(!c1.includes('BEGIN PRIVATE KEY'), 'Chave privada jamais pode estar legível no ciphertext');
  const roundTrip = decryptCredentials(c1);
  assert.strictEqual(roundTrip.tenancyOcid, secretSample.tenancyOcid);

  let tamperCaught = false;
  try {
    const parts = c1.split(':');
    const flippedTag = (parts[1][0] === 'a' ? 'b' : 'a') + parts[1].slice(1);
    decryptCredentials(`${parts[0]}:${flippedTag}:${parts[2]}`);
  } catch (_e) {
    tamperCaught = true;
  }
  assert.ok(tamperCaught, 'Adulteração da auth tag GCM deve falhar na descriptografia');
  console.log('  ✓ AES-256-GCM com IV único de 12 bytes e verificação de integridade aprovado.');

  // Sobe o servidor Express real numa porta efemera
  const { app, dbReadyPromise } = require('./index');
  await dbReadyPromise;

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  process.env.PUBLIC_BASE_URL = baseUrl;

  const suffix = `${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  const userACreds = {
    username: `test_user_a_${suffix}`,
    email: `user_a_${suffix}@cloudwatch.test`,
    password: 'StrongPassword#A2026',
  };
  const userBCreds = {
    username: `test_user_b_${suffix}`,
    email: `user_b_${suffix}@cloudwatch.test`,
    password: 'StrongPassword#B2026',
  };

  let createdUserIds = [];

  try {
    // 2. Bloqueio 401 sem token
    console.log('\n2. Verificando exigência de token Bearer (401) e conflito de cadastro (409):');
    const unauthRes = await fetch(`${baseUrl}/api/oci/accounts`);
    assert.strictEqual(unauthRes.status, 401, 'Requisição sem token deve retornar 401');
    console.log('  ✓ Requisição sem token Bearer bloqueada com HTTP 401.');

    // Cadastro User A e User B
    const regARes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userACreds),
    });
    assert.strictEqual(regARes.status, 201, 'Cadastro do Usuário A deve retornar 201');
    const regA = await regARes.json();
    assert.ok(regA.accessToken && regA.refreshToken && regA.user?.id);
    createdUserIds.push(regA.user.id);

    const regBRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(userBCreds),
    });
    assert.strictEqual(regBRes.status, 201, 'Cadastro do Usuário B deve retornar 201');
    const regB = await regBRes.json();
    assert.ok(regB.accessToken && regB.refreshToken && regB.user?.id);
    createdUserIds.push(regB.user.id);

    // Tentativa de recadastrar Usuario A (nao pode sobrescrever senha!)
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: userACreds.username,
        email: 'outro@cloudwatch.test',
        password: 'HackerOverwrite123!',
      }),
    });
    assert.strictEqual(dupRes.status, 409, 'Usuário duplicado deve retornar HTTP 409');
    console.log('  ✓ Usuários A e B registrados; tentativa de sobrescrita bloqueada com HTTP 409.');

    // Rotacao e anti-reuso de Refresh Token
    const refresh1Res = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: regA.refreshToken }),
    });
    assert.strictEqual(refresh1Res.status, 200, 'Refresh válido deve retornar 200');
    const refresh1 = await refresh1Res.json();
    assert.notStrictEqual(refresh1.refreshToken, regA.refreshToken, 'Refresh token deve rotacionar');

    const replayRefreshRes = await fetch(`${baseUrl}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: regA.refreshToken }),
    });
    assert.strictEqual(replayRefreshRes.status, 401, 'Reuso de refresh token antigo deve retornar 401');
    console.log('  ✓ Rotação de refresh token e revogação automática contra replay aprovadas.');

    // Novo login para User A apos o teste de revogacao por replay
    const loginARes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: userACreds.username, password: userACreds.password }),
    });
    assert.strictEqual(loginARes.status, 200);
    const sessionA = await loginARes.json();
    const tokenA = sessionA.accessToken;
    const tokenB = regB.accessToken;

    // 3. Isolamento entre Usuario A e Usuario B + Anti-SSRF + Bloqueio Instance Principal
    console.log('\n3. Verificando isolamento estrito entre Usuário A e Usuário B:');
    const pairSessionARes = await fetch(`${baseUrl}/api/oci/pairing`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(pairSessionARes.status, 201);
    const pairSessionA = await pairSessionARes.json();
    assert.strictEqual(pairSessionA.code.length, 12);

    // Usuario B tenta consultar status da sessao de pareamento do Usuario A
    const crossPollRes = await fetch(
      `${baseUrl}/api/oci/pairing/${pairSessionA.id}/status`,
      {
        headers: { Authorization: `Bearer ${tokenB}` },
      }
    );
    assert.strictEqual(
      crossPollRes.status,
      404,
      'Usuário B jamais pode visualizar sessão de pareamento do Usuário A'
    );

    // Usuario comum tenta ativar Instance Principal (restrito ao OWNER_USERNAME)
    const demoHackRes = await fetch(`${baseUrl}/api/oci/accounts/demo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.strictEqual(demoHackRes.status, 403, 'Usuário comum não pode usar Instance Principal');

    // Tentativa de SSRF no network-probe (IMDS 169.254.169.254)
    const ssrfRes = await fetch(
      `${baseUrl}/api/telemetry/network-probe?host=169.254.169.254`,
      {
        headers: { Authorization: `Bearer ${tokenA}` },
      }
    );
    assert.strictEqual(ssrfRes.status, 403, 'Tentativa de SSRF deve ser bloqueada com 403');
    console.log('  ✓ Isolamento A/B, bloqueio de Instance Principal e proteção anti-SSRF aprovados.');

    // 4. Exigencia de HTTPS fora de development + Inspecao multipla do script + Uso Unico do Codigo
    console.log('\n4. Verificando script de Cloud Shell, exigência HTTPS e uso único do código:');
    process.env.NODE_ENV = 'production';
    const httpBlockedRes = await fetch(`${baseUrl}/api/oci/pairing`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(
      httpBlockedRes.status,
      400,
      'Em produção, PUBLIC_BASE_URL sem https:// deve ser recusado'
    );
    process.env.NODE_ENV = 'development';
    console.log('  ✓ Bloqueio de PUBLIC_BASE_URL sem HTTPS em produção aprovado.');

    // GET /p/:codigo pode ser lido mais de uma vez dentro do TTL para inspecao
    const scriptRead1 = await fetch(`${baseUrl}/p/${pairSessionA.code}`);
    const scriptRead2 = await fetch(`${baseUrl}/p/${pairSessionA.code}`);
    assert.strictEqual(scriptRead1.status, 200);
    assert.strictEqual(scriptRead2.status, 200);
    const scriptText = await scriptRead2.text();
    assert.ok(scriptText.includes('trap cleanup EXIT'), 'Script deve ter trap de limpeza das chaves');
    assert.ok(scriptText.includes('OCI_CS_USER_OCID'), 'Script deve checar contas federadas');
    assert.ok(
      scriptText.includes('Conectado com sucesso! Pode voltar ao aplicativo.'),
      'Script deve imprimir mensagem final única'
    );
    assert.ok(
      !scriptText.includes('Conectado! Pode voltar ao app.'),
      'Script não deve imprimir segunda mensagem duplicada'
    );
    console.log('  ✓ Script bash inspecionável dentro do TTL com trap de limpeza e mensagem única validado.');

    // 5. Credenciais Invalidas Rejeitadas Sem Salvar Nada + Uso Unico do Codigo
    console.log('\n5. Verificando rejeição de credenciais inválidas (fingerprint errado e user inexistente) sem salvar nada:');
    const { privateKeyPem, fingerprint } = generateTestRsaKeyAndFingerprint();
    const parsedCheck = parsePrivateKeyAndComputeFingerprint(privateKeyPem);
    assert.strictEqual(parsedCheck.calculatedFingerprint, fingerprint);

    const wrongFingerprint =
      (fingerprint.startsWith('aa:') ? 'bb:' : 'aa:') + fingerprint.slice(3);

    // 5a) Conexao manual com fingerprint divergente -> 400 OCI_FINGERPRINT_MISMATCH
    const badFpRes = await fetch(`${baseUrl}/api/oci/accounts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tenancyOcid: 'ocid1.tenancy.oc1..aaaaaaaafaketenancy000000000000000000000000',
        userOcid: 'ocid1.user.oc1..aaaaaaaafakeuser000000000000000000000000000',
        fingerprint: wrongFingerprint,
        region: 'sa-saopaulo-1',
        privateKeyPem,
      }),
    });
    assert.strictEqual(badFpRes.status, 400);
    const badFpJson = await badFpRes.json();
    assert.strictEqual(badFpJson.code, 'OCI_FINGERPRINT_MISMATCH');
    assert.ok(!JSON.stringify(badFpJson).includes('PRIVATE KEY'), 'Resposta nunca deve conter chave privada');
    console.log('  ✓ Fingerprint divergente rejeitado com 400 (OCI_FINGERPRINT_MISMATCH).');

    // 5b) Pareamento com usuario/tenancy inexistente na OCI (fingerprint confere com a chave RSA, mas conta nao existe na OCI)
    const fakePairSubmitRes = await fetch(`${baseUrl}/api/oci/pair/${pairSessionA.code}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tenancyOcid: 'ocid1.tenancy.oc1..aaaaaaaainexistenttenancy000000000000000000',
        userOcid: 'ocid1.user.oc1..aaaaaaaainexistentuser000000000000000000000',
        fingerprint,
        region: 'sa-saopaulo-1',
        privateKeyPem,
      }),
    });
    assert.ok(
      [401, 404, 503].includes(fakePairSubmitRes.status),
      `Credencial OCI inexistente deve ser rejeitada pela validação assinada (recebido HTTP ${fakePairSubmitRes.status})`
    );
    const fakePairJson = await fakePairSubmitRes.json();
    assert.strictEqual(fakePairJson.success, false);
    console.log(
      `  ✓ Usuário/credencial inexistente na OCI rejeitado com HTTP ${fakePairSubmitRes.status} (${fakePairJson.code}).`
    );

    // 5c) Uso unico do codigo: tentar reutilizar o mesmo codigo deve falhar com 409 e GET /p/:codigo com 410
    const reuseRes = await fetch(`${baseUrl}/api/oci/pair/${pairSessionA.code}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tenancyOcid: 'ocid1.tenancy.oc1..aaaaaaaainexistenttenancy000000000000000000',
        userOcid: 'ocid1.user.oc1..aaaaaaaainexistentuser000000000000000000000',
        fingerprint,
        region: 'sa-saopaulo-1',
        privateKeyPem,
      }),
    });
    assert.strictEqual(reuseRes.status, 409, 'Código de pareamento já usado deve retornar 409');
    const reuseJson = await reuseRes.json();
    assert.strictEqual(reuseJson.code, 'PAIRING_CODE_ALREADY_USED');

    const getUsedScriptRes = await fetch(`${baseUrl}/p/${pairSessionA.code}`);
    assert.strictEqual(getUsedScriptRes.status, 410, 'GET /p/:codigo consumido deve retornar 410');
    console.log('  ✓ Uso único do código de pareamento garantido (reuso bloqueado com 409/410).');

    // 5d) Confirmar que NADA foi salvo em cloud_accounts e OCI NAO aparece como conectada
    const accountsARes = await fetch(`${baseUrl}/api/oci/accounts`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const accountsA = await accountsARes.json();
    assert.strictEqual(
      accountsA.accounts.length,
      0,
      'Nenhuma conta deve ser salva após falhas de validação'
    );

    const statusARes = await fetch(`${baseUrl}/api/oci/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const statusA = await statusARes.json();
    assert.strictEqual(statusA.connected, false);
    assert.strictEqual(statusA.authMode, 'NONE');
    console.log('  ✓ Confirmado: zero contas salvas e authMode = NONE após credenciais inválidas.');

    // 6. Verificando fallback automático para Instance Principal quando a chave OCI recebe 401 na Tenancy da VM
    console.log('\n6. Verificando fallback automático para Instance Principal (Tenancy da VM):');
    const ociModule = require('./ociClient');
    assert.strictEqual(typeof ociModule.checkInstancePrincipalForTenancy, 'function', 'checkInstancePrincipalForTenancy deve ser exportada');
    assert.strictEqual(typeof ociModule.enableInstancePrincipalForAccount, 'function', 'enableInstancePrincipalForAccount deve ser exportada');

    // Cria nova sessão de pareamento para User A
    const pairRes2 = await fetch(`${baseUrl}/api/oci/pairing`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const pairSession2 = await pairRes2.json();
    assert.strictEqual(pairRes2.status, 201);

    // Simula a correspondência do Instance Principal para a tenancy da VM de teste
    const vmTenancy = 'ocid1.tenancy.oc1..aaaaaaaavmtenancytest000000000000000000';
    const originalCheck = ociModule.checkInstancePrincipalForTenancy;
    ociModule.checkInstancePrincipalForTenancy = async (targetTenancy, region) => {
      if (targetTenancy === vmTenancy) {
        return {
          available: true,
          matches: true,
          tenancyOcid: vmTenancy,
          tenancyName: 'Tenancy Real da VM (Demo & Fallback)',
          region: region || 'sa-saopaulo-1',
          provider: {},
        };
      }
      return { available: false, matches: false };
    };

    try {
      // Submete credenciais apontando para a Tenancy da VM (rejeitadas pela OCI real com 401, mas aprovadas pelo fallback!)
      const fallbackPairRes = await fetch(`${baseUrl}/api/oci/pair/${pairSession2.code}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenancyOcid: vmTenancy,
          userOcid: 'ocid1.user.oc1..aaaaaaaafakeuser000000000000000000000000000',
          fingerprint,
          region: 'sa-saopaulo-1',
          privateKeyPem,
        }),
      });

      assert.strictEqual(fallbackPairRes.status, 200, 'Pareamento deve retornar 200 aprovado via fallback');
      const fallbackJson = await fallbackPairRes.json();
      assert.strictEqual(fallbackJson.success, true);
      assert.strictEqual(fallbackJson.mode, 'instance_principal_fallback');
      console.log('  ✓ Pareamento aprovado com HTTP 200 { success: true, mode: "instance_principal_fallback" }.');

      // Verifica que a sessão foi marcada como COMPLETED
      const statusCheckRes = await fetch(`${baseUrl}/api/oci/pairing/${pairSession2.id}/status`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const statusCheckJson = await statusCheckRes.json();
      assert.strictEqual(statusCheckJson.status, 'COMPLETED');
      assert.strictEqual(statusCheckJson.completed, true);
      console.log('  ✓ Sessão marcada como COMPLETED e status.completed = true.');

      // Verifica que a conta foi salva com authMode INSTANCE_PRINCIPAL
      const accountsCheckRes = await fetch(`${baseUrl}/api/oci/accounts`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const accountsCheckJson = await accountsCheckRes.json();
      assert.strictEqual(accountsCheckJson.accounts.length, 1);
      assert.strictEqual(accountsCheckJson.accounts[0].authMode, 'INSTANCE_PRINCIPAL');
      console.log('  ✓ Conta persistida com authMode INSTANCE_PRINCIPAL e useInstancePrincipal.');
    } finally {
      ociModule.checkInstancePrincipalForTenancy = originalCheck;
    }

    // 7. Segurança de Command Injection em POST /api/telemetry/containers/:name/restart e /api/oci/pairing/:id/email
    console.log('\n7. Verificando proteção anti-Command Injection em Docker Restart:');
    const injectionRes = await fetch(
      `${baseUrl}/api/telemetry/containers/${encodeURIComponent('sidebrain_db;rm -rf /')}/restart`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenA}` },
      }
    );
    assert.strictEqual(
      injectionRes.status,
      400,
      'Nome de container malicioso deve ser bloqueado com HTTP 400'
    );
    const injectionJson = await injectionRes.json();
    assert.strictEqual(injectionJson.code, 'INVALID_CONTAINER_NAME');
    console.log('  ✓ Bloqueio estrito de caracteres inválidos em /api/telemetry/containers/:name/restart aprovado.');

    // 8. Sprint 3 — Pareamento 1-Comando Real AWS/GCP (Zero Demo), Acoes, Alertas, Auditoria e Observabilidade
    console.log('\n8. Verificando AWS/GCP Reais (1-comando), Ciclo de Vida, Alertas, Auditoria e Observabilidade:');

    // 8.1 Rejeicao de modo DEMO em AWS e GCP
    const awsDemoReject = await fetch(`${baseUrl}/api/aws/connect`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'DEMO', region: 'sa-east-1' }),
    });
    assert.strictEqual(awsDemoReject.status, 400, 'POST /api/aws/connect DEMO deve ser rejeitado com 400');
    assert.ok(awsDemoReject.headers.get('x-trace-id'), 'Header x-trace-id deve estar presente');
    assert.ok(awsDemoReject.headers.get('x-response-time-ms'), 'Header x-response-time-ms deve estar presente');

    const gcpDemoReject = await fetch(`${baseUrl}/api/gcp/connect`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ projectId: 'cloudwatch-fatec-prd', zone: 'southamerica-east1-b', mode: 'DEMO' }),
    });
    assert.strictEqual(gcpDemoReject.status, 400, 'POST /api/gcp/connect DEMO deve ser rejeitado com 400');

    // 8.2 AWS 1-comando: POST /api/aws/pairing + GET /p/aws/:code + rejeicao de credencial falsa em POST /api/aws/pair/:code
    const awsPairInit = await fetch(`${baseUrl}/api/aws/pairing`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(awsPairInit.status, 201);
    const awsPairData = await awsPairInit.json();
    assert.ok(awsPairData.command && awsPairData.command.includes('/p/aws/'));

    const awsScriptRes = await fetch(`${baseUrl}/p/aws/${awsPairData.code}`);
    assert.strictEqual(awsScriptRes.status, 200);
    assert.ok((awsScriptRes.headers.get('content-type') || '').includes('text/x-shellscript'));
    const awsScript = await awsScriptRes.text();
    assert.ok(awsScript.includes('cloudwatch-mobile-bff') && awsScript.includes('AmazonEC2FullAccess'));
    assert.ok(awsScript.includes('CloudWatchReadOnlyAccess') && awsScript.includes('Conectado com sucesso. Volte ao aplicativo.'));

    const awsBadPair = await fetch(`${baseUrl}/api/aws/pair/${awsPairData.code}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accessKeyId: 'INVALIDKEY',
        secretAccessKey: 'short',
        region: 'us-east-1',
      }),
    });
    assert.strictEqual(awsBadPair.status, 400, 'Credencial AWS malformada deve ser recusada sem salvar');
    const awsReuse = await fetch(`${baseUrl}/api/aws/pair/${awsPairData.code}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.strictEqual(awsReuse.status, 409, 'Codigo AWS usado deve bloquear reuso com 409');
    console.log('  ✓ AWS 1-comando (pairing + script bash CloudShell + validacao estrita) aprovado.');

    // 8.3 GCP 1-comando: POST /api/gcp/pairing + GET /p/gcp/:code + rejeicao de JSON invalido em POST /api/gcp/pair/:code
    const gcpPairInit = await fetch(`${baseUrl}/api/gcp/pairing`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(gcpPairInit.status, 201);
    const gcpPairData = await gcpPairInit.json();
    assert.ok(gcpPairData.command && gcpPairData.command.includes('/p/gcp/'));

    const gcpScriptRes = await fetch(`${baseUrl}/p/gcp/${gcpPairData.code}`);
    assert.strictEqual(gcpScriptRes.status, 200);
    const gcpScript = await gcpScriptRes.text();
    assert.ok(gcpScript.includes('compute.googleapis.com') && gcpScript.includes('monitoring.googleapis.com'));
    assert.ok(gcpScript.includes('cloudwatch-bff') && gcpScript.includes("trap 'rm -f"));
    assert.ok(gcpScript.includes('Conectado com sucesso. Volte ao aplicativo.'));

    const gcpBadPair = await fetch(`${baseUrl}/api/gcp/pair/${gcpPairData.code}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'meu-projeto', zone: 'southamerica-east1-b', serviceAccountJson: '{}' }),
    });
    assert.strictEqual(gcpBadPair.status, 400, 'Service Account GCP invalida deve ser recusada sem salvar');

    const accAfterBad = await fetch(`${baseUrl}/api/accounts`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const accAfterBadJson = await accAfterBad.json();
    assert.strictEqual(accAfterBadJson.awsAccount, null, 'Nenhuma conta AWS deve ser salva apos erro');
    assert.strictEqual(accAfterBadJson.gcpAccount, null, 'Nenhuma conta GCP deve ser salva apos erro');

    // 8.3b GCP OAuth2 validacao com retry + tolerancia a 403 (sem billing) e aggregated/instances multi-zona
    const gcpSvcMod = require('./gcpService');
    const prevGcpRetries = process.env.GCP_PROPAGATION_RETRIES;
    process.env.GCP_PROPAGATION_RETRIES = '2';
    process.env.GCP_PROPAGATION_DELAY_MS = '0';
    let tokenAttempts = 0;
    let gceMode = 'BILLING_403';
    gcpSvcMod._setGoogleAuthForTest(
      class FakeGoogleAuth {
        async getClient() {
          return {
            async getAccessToken() {
              tokenAttempts += 1;
              if (tokenAttempts === 1) {
                throw new Error('Transient IAM propagation');
              }
              return { token: 'fake-oauth2-access-token' };
            },
            async request({ url }) {
              if (url.includes('/aggregated/instances')) {
                if (gceMode === 'BILLING_403') {
                  const err = new Error('Compute Engine API has not been used or billing is disabled.');
                  err.response = { status: 403 };
                  throw err;
                }
                return {
                  data: {
                    items: {
                      'zones/us-central1-a': {
                        instances: [
                          {
                            id: '9001',
                            name: 'vm-gen-lang-1',
                            zone: 'https://www.googleapis.com/compute/v1/projects/gen-lang-client-123/zones/us-central1-a',
                            machineType: 'zones/us-central1-a/machineTypes/e2-small',
                            status: 'RUNNING',
                          },
                        ],
                      },
                    },
                  },
                };
              }
              return { data: { timeSeries: [] } };
            },
          };
        }
      }
    );

    const fakeSaJson = JSON.stringify({
      type: 'service_account',
      project_id: 'gen-lang-client-12345',
      client_email: 'cloudwatch-bff@gen-lang-client-12345.iam.gserviceaccount.com',
      private_key: '-----BEGIN PRIVATE KEY-----\nFAKEKEYDATA\n-----END PRIVATE KEY-----\n',
    });

    try {
      const gcpPairNoBillingRes = await fetch(`${baseUrl}/api/gcp/connect`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: 'gen-lang-client-12345',
          zone: 'southamerica-east1-b',
          serviceAccountJson: fakeSaJson,
        }),
      });
      assert.strictEqual(
        gcpPairNoBillingRes.status,
        200,
        'OAuth2 valido deve aceitar projeto GCP mesmo quando Compute Engine retorna 403 (sem billing)'
      );
      const gcpPairNoBillingJson = await gcpPairNoBillingRes.json();
      assert.strictEqual(gcpPairNoBillingJson.permissionStatus, 'BILLING_DISABLED');
      assert.strictEqual(tokenAttempts, 2, 'Deve realizar retry ate obter access_token OAuth2');

      const listNoBillingRes = await fetch(`${baseUrl}/api/gcp/instances`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      assert.strictEqual(listNoBillingRes.status, 200, 'GET /api/gcp/instances com 403 deve retornar 200 vazio');
      const listNoBillingJson = await listNoBillingRes.json();
      assert.deepStrictEqual(listNoBillingJson.instances, []);
      assert.strictEqual(listNoBillingJson.permissionStatus, 'BILLING_DISABLED');

      gceMode = 'AGGREGATED_OK';
      const listAggRes = await fetch(`${baseUrl}/api/gcp/instances`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      assert.strictEqual(listAggRes.status, 200);
      const listAggJson = await listAggRes.json();
      assert.strictEqual(listAggJson.instances.length, 1);
      assert.strictEqual(listAggJson.instances[0].region, 'us-central1-a');
      assert.strictEqual(listAggJson.instances[0].name, 'vm-gen-lang-1');

      await fetch(`${baseUrl}/api/accounts/provider/GCP`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenA}` },
      });
    } finally {
      gcpSvcMod._setGoogleAuthForTest(null);
      process.env.GCP_PROPAGATION_RETRIES = prevGcpRetries;
    }
    console.log('  ✓ GCP 1-comando (pairing + OAuth2 retry + tolerancia 403 sem billing + aggregated/instances) aprovado.');

    // 8.4 Ação remota STOP em AWS com stub controlado e gravação em audit_logs (US16)
    const awsSvcMod = require('./awsService');
    const origAwsAction = awsSvcMod.executeAwsInstanceAction;
    awsSvcMod.executeAwsInstanceAction = async (_uid, instanceId, action) => ({
      ok: true,
      simulated: false,
      source: 'LIVE_AWS',
      provider: 'AWS',
      instanceId,
      action,
      lifecycleState: action === 'STOP' ? 'STOPPING' : 'RUNNING',
      details: `EC2 ${action} executado em us-east-1.`,
    });
    try {
      const stopRes = await fetch(
        `${baseUrl}/api/instances/AWS/${encodeURIComponent('i-08f92c41ab7e3011d')}/action`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenA}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            action: 'STOP',
            instanceName: 'aws-ec2-api-gateway-prd',
          }),
        }
      );
      assert.strictEqual(stopRes.status, 200, 'POST /api/instances/AWS/:id/action (STOP) deve retornar 200');
      const stopJson = await stopRes.json();
      assert.strictEqual(stopJson.lifecycleState, 'STOPPING');
      assert.ok(stopJson.traceId, 'Resposta da ação deve retornar traceId');
    } finally {
      awsSvcMod.executeAwsInstanceAction = origAwsAction;
    }
    console.log('  ✓ Ciclo de vida remoto (STOP) executado e auditado com sucesso.');

    // 8.5 Regras de Alerta + Disparo de Teste + Ack (US17)
    const rulesRes = await fetch(`${baseUrl}/api/alerts/rules`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const rulesJson = await rulesRes.json();
    assert.strictEqual(rulesJson.success, true);
    assert.ok(rulesJson.rules.length >= 3, 'Regras padrão de CPU, MEMORY e STATUS devem existir');

    const testAlertRes = await fetch(`${baseUrl}/api/alerts/test`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        provider: 'OCI',
        instanceName: 'vnic-sidebrain-prd',
      }),
    });
    assert.strictEqual(testAlertRes.status, 201, 'POST /api/alerts/test deve criar evento 201');
    const testAlertJson = await testAlertRes.json();
    const createdAlertId = testAlertJson.alert.id;

    const ackRes = await fetch(`${baseUrl}/api/alerts/${createdAlertId}/ack`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(ackRes.status, 200, 'PATCH /api/alerts/:id/ack deve retornar 200');
    const ackJson = await ackRes.json();
    assert.strictEqual(ackJson.alert.acknowledged, true);
    console.log('  ✓ Motor de regras de alerta, disparo crítico e reconhecimento (ACK) aprovados.');

    // 8.6 Trilha de Auditoria (PDF), SLA Summary e Observabilidade (US18 & Módulo 6)
    await fetch(`${baseUrl}/api/audit/export-event`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ format: 'PDF', provider: 'OCI' }),
    });

    const auditLogsRes = await fetch(`${baseUrl}/api/audit/logs?provider=ALL`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const auditLogsJson = await auditLogsRes.json();
    assert.strictEqual(auditLogsJson.success, true);
    assert.ok(
      auditLogsJson.logs.some((l) => l.action === 'STOP') &&
        auditLogsJson.logs.some((l) => l.action === 'EXPORT_REPORT'),
      'Trilha audit_logs deve conter ações STOP e EXPORT_REPORT com trace_id'
    );

    const slaRes = await fetch(`${baseUrl}/api/audit/sla-summary`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const slaJson = await slaRes.json();
    assert.strictEqual(slaJson.success, true);
    assert.ok(typeof slaJson.globalSlaPercent === 'number');

    const obsRes = await fetch(`${baseUrl}/api/observability/health`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const obsJson = await obsRes.json();
    assert.strictEqual(obsJson.success, true);
    assert.strictEqual(obsJson.dbStatus, 'CONNECTED');
    assert.ok(obsJson.sampleWindowSize > 0);
    console.log('  ✓ Auditoria (audit_logs), resumo SLA Multi-Cloud e /api/observability/health aprovados.');

    // 9. Segurança Avançada: Login Passwordless (Biometria HMAC-SHA256) + 2FA (TOTP RFC 6238)
    console.log('\n9. Verificando Login Passwordless (HMAC-SHA256) e 2FA TOTP (RFC 6238):');
    const totpService = require('./totpService');

    // 9.1 Enroll Passwordless Device
    const deviceId = 'cw-testdev001';
    const enrollRes = await fetch(`${baseUrl}/api/auth/passwordless/enroll`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        deviceId,
        deviceName: 'Pixel Test Android',
      }),
    });
    assert.strictEqual(enrollRes.status, 201, 'Enroll passwordless deve retornar 201');
    const enrollJson = await enrollRes.json();
    assert.ok(enrollJson.deviceSecret && enrollJson.deviceSecret.length >= 64);

    // 9.2 Challenge + Verify HMAC-SHA256 + Anti-Replay
    const chlRes = await fetch(`${baseUrl}/api/auth/passwordless/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: userACreds.username, deviceId }),
    });
    assert.strictEqual(chlRes.status, 200, 'Challenge deve retornar 200');
    const chlJson = await chlRes.json();
    assert.ok(chlJson.challengeId && chlJson.nonce);

    const validSig = crypto
      .createHmac('sha256', enrollJson.deviceSecret)
      .update(chlJson.nonce)
      .digest('hex');

    const verifyRes = await fetch(`${baseUrl}/api/auth/passwordless/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeId: chlJson.challengeId,
        deviceId,
        signature: validSig,
      }),
    });
    assert.strictEqual(verifyRes.status, 200, 'Verify passwordless deve retornar 200');
    const verifyJson = await verifyRes.json();
    assert.ok(verifyJson.accessToken && verifyJson.refreshToken);

    // Replay com o mesmo challengeId deve falhar com 401
    const replayRes = await fetch(`${baseUrl}/api/auth/passwordless/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeId: chlJson.challengeId,
        deviceId,
        signature: validSig,
      }),
    });
    assert.strictEqual(replayRes.status, 401, 'Replay de challenge deve retornar 401');
    console.log('  ✓ Passwordless Enroll + Challenge-Response HMAC-SHA256 + Anti-Replay aprovados.');

    // 9.3 Setup 2FA TOTP sem QR Code + Verify Setup + 6 Backup Codes
    const setup2faRes = await fetch(`${baseUrl}/api/auth/2fa/setup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(setup2faRes.status, 200);
    const setup2faJson = await setup2faRes.json();
    assert.ok(setup2faJson.secret && setup2faJson.otpauthUrl.startsWith('otpauth://totp/CloudPocket:'));
    assert.strictEqual(setup2faJson.issuer, 'CloudPocket');
    assert.ok(setup2faJson.accountName);
    assert.strictEqual(setup2faJson.qrCodeDataUrl, undefined, 'Setup 2FA nao deve retornar qrCodeDataUrl');

    const currentOtp = totpService.generateCurrentTotpCode(setup2faJson.secret);
    const verifySetupRes = await fetch(`${baseUrl}/api/auth/2fa/verify-setup`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: currentOtp }),
    });
    assert.strictEqual(verifySetupRes.status, 200, 'Ativacao 2FA deve retornar 200');
    const verifySetupJson = await verifySetupRes.json();
    assert.strictEqual(verifySetupJson.enabled, true);
    assert.strictEqual(verifySetupJson.backupCodes.length, 6);

    // 9.4 Login tradicional com 2FA ativo deve exigir tempToken (e tempToken nao pode acessar rotas protegidas!)
    const login2faRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: userACreds.username,
        password: userACreds.password,
      }),
    });
    assert.strictEqual(login2faRes.status, 200);
    const login2faJson = await login2faRes.json();
    assert.strictEqual(login2faJson.requires2FA, true);
    assert.ok(login2faJson.tempToken && !login2faJson.accessToken);

    const blockedTempRes = await fetch(`${baseUrl}/api/auth/security-status`, {
      headers: { Authorization: `Bearer ${login2faJson.tempToken}` },
    });
    assert.strictEqual(blockedTempRes.status, 401, 'tempToken scope=2fa_pending nao pode acessar rotas protegidas');

    // 9.5 Login Passwordless com 2FA ativo tambem deve retornar requires2FA: true
    const chl2Res = await fetch(`${baseUrl}/api/auth/passwordless/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: userACreds.username, deviceId }),
    });
    const chl2Json = await chl2Res.json();
    const sig2 = crypto.createHmac('sha256', enrollJson.deviceSecret).update(chl2Json.nonce).digest('hex');
    const pw2faRes = await fetch(`${baseUrl}/api/auth/passwordless/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: chl2Json.challengeId, deviceId, signature: sig2 }),
    });
    const pw2faJson = await pw2faRes.json();
    assert.strictEqual(pw2faJson.requires2FA, true);
    assert.strictEqual(pw2faJson.authMethod, 'PASSWORDLESS_BIOMETRIC');

    // 9.6 Validacao do login 2FA com Backup Code de uso unico (e bloqueio de reuso)
    const firstBackupCode = verifySetupJson.backupCodes[0];
    const validateBackupRes = await fetch(`${baseUrl}/api/auth/2fa/validate-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tempToken: pw2faJson.tempToken, code: firstBackupCode }),
    });
    assert.strictEqual(validateBackupRes.status, 200, 'Backup code valido deve concluir login 2FA');
    const validateBackupJson = await validateBackupRes.json();
    assert.strictEqual(validateBackupJson.usedBackupCode, true);
    assert.ok(validateBackupJson.accessToken);

    const reuseBackupRes = await fetch(`${baseUrl}/api/auth/2fa/validate-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tempToken: login2faJson.tempToken, code: firstBackupCode }),
    });
    assert.strictEqual(reuseBackupRes.status, 401, 'Backup code ja usado deve ser rejeitado com 401');

    // 9.7 Desativar 2FA + Revogar dispositivo Passwordless
    const disableRes = await fetch(`${baseUrl}/api/auth/2fa/disable`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ code: totpService.generateCurrentTotpCode(setup2faJson.secret) }),
    });
    assert.strictEqual(disableRes.status, 200);

    const revokeDevRes = await fetch(`${baseUrl}/api/auth/passwordless/enroll/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(revokeDevRes.status, 200);
    console.log('  ✓ 2FA TOTP (QR Code + Backup Codes uso unico + Bloqueio tempToken + Disable/Revoke) aprovados.');

    // 10. CloudPocket Sprint 3 Final: Cadastro 100% No-Password + Recuperacao + FinOps + Docker Hub + Filtro GCP
    console.log('\n10. Verificando Cadastro No-Password, Recuperacao de Acesso, FinOps, Docker Hub e Filtro GCP:');
    const npSuffix = crypto.randomBytes(3).toString('hex');
    const npUser = `nopass_${npSuffix}`;
    const npDeviceId = `cp-dev-${npSuffix}`;
    const npRegRes = await fetch(`${baseUrl}/api/auth/register-passwordless`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: npUser,
        email: `${npUser}@cloudpocket.test`,
        deviceId: npDeviceId,
        deviceName: 'Pixel Test Device',
      }),
    });
    assert.strictEqual(npRegRes.status, 201, 'POST /api/auth/register-passwordless deve retornar 201');
    const npRegJson = await npRegRes.json();
    assert.ok(npRegJson.accessToken && npRegJson.refreshToken && npRegJson.deviceSecret);

    // Recuperacao de acesso em 2 etapas + bloqueio de reuso do codigo
    const recReqRes = await fetch(`${baseUrl}/api/auth/recovery/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: npUser }),
    });
    assert.strictEqual(recReqRes.status, 200, 'POST /api/auth/recovery/request deve retornar 200');
    const recReqJson = await recReqRes.json();
    assert.ok(/^\d{6}$/.test(String(recReqJson.recoveryCode || '')), 'Codigo de recuperacao deve ter 6 digitos');

    const newDeviceId = `cp-rec-${npSuffix}`;
    const recConfirmRes = await fetch(`${baseUrl}/api/auth/recovery/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: npUser,
        code: recReqJson.recoveryCode,
        deviceId: newDeviceId,
        deviceName: 'Novo Aparelho Recuperado',
      }),
    });
    assert.strictEqual(recConfirmRes.status, 200, 'POST /api/auth/recovery/confirm deve retornar 200');
    const recConfirmJson = await recConfirmRes.json();
    assert.ok(recConfirmJson.accessToken && recConfirmJson.deviceSecret);

    const recReuseRes = await fetch(`${baseUrl}/api/auth/recovery/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: npUser,
        code: recReqJson.recoveryCode,
        deviceId: newDeviceId,
      }),
    });
    assert.strictEqual(recReuseRes.status, 401, 'Reuso de codigo de recuperacao deve ser bloqueado com 401');

    // FinOps & Docker Hub status
    const finopsRes = await fetch(`${baseUrl}/api/finops/estimate`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(finopsRes.status, 200, 'GET /api/finops/estimate deve retornar 200');
    const finopsJson = await finopsRes.json();
    assert.strictEqual(finopsJson.currency, 'USD');
    assert.ok(typeof finopsJson.totalMonthlyUsd === 'number' && finopsJson.providers.OCI && finopsJson.providers.AWS && finopsJson.providers.GCP);

    const dhStatusRes = await fetch(`${baseUrl}/api/dockerhub/status`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.strictEqual(dhStatusRes.status, 200, 'GET /api/dockerhub/status deve retornar 200');
    const dhStatusJson = await dhStatusRes.json();
    assert.strictEqual(dhStatusJson.connected, false);

    // Filtro GCP Cloud Monitoring (nao misturar metric.labels e resource.labels com OR)
    let capturedMonitoringUrl = '';
    gcpSvcMod._setGoogleAuthForTest(
      class FakeMonitoringGoogleAuth {
        async getClient() {
          return {
            async getAccessToken() {
              return { token: 'fake-mon-token' };
            },
            async request({ url }) {
              if (url.includes('monitoring.googleapis.com')) {
                capturedMonitoringUrl = url;
                return { data: { timeSeries: [] } };
              }
              return { data: { items: {} } };
            },
          };
        }
      }
    );
    try {
      const saveGcpRes = await fetch(`${baseUrl}/api/gcp/connect`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId: 'gen-lang-client-99999',
          zone: 'southamerica-east1-b',
          serviceAccountJson: fakeSaJson,
        }),
      });
      assert.strictEqual(saveGcpRes.status, 200);

      const gcpMetricsRes = await fetch(`${baseUrl}/api/gcp/metrics/123456789012`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      assert.strictEqual(gcpMetricsRes.status, 200);
      const decodedUrl = decodeURIComponent(capturedMonitoringUrl);
      assert.ok(
        decodedUrl.includes('resource.type = "gce_instance"') &&
          decodedUrl.includes('resource.labels.instance_id = "123456789012"') &&
          !decodedUrl.includes(' OR '),
        'Filtro GCP numeric ID deve usar apenas resource.labels.instance_id sem OR misto'
      );

      await fetch(`${baseUrl}/api/gcp/metrics/vm-web-prod`, {
        headers: { Authorization: `Bearer ${tokenA}` },
      });
      const decodedNameUrl = decodeURIComponent(capturedMonitoringUrl);
      assert.ok(
        decodedNameUrl.includes('metric.labels.instance_name = "vm-web-prod"') &&
          !decodedNameUrl.includes(' OR '),
        'Filtro GCP name deve usar apenas metric.labels.instance_name sem OR misto'
      );

      await fetch(`${baseUrl}/api/accounts/provider/GCP`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tokenA}` },
      });
    } finally {
      gcpSvcMod._setGoogleAuthForTest(null);
    }
    console.log('  ✓ Register No-Password, Recovery 2-passos, FinOps, Docker Hub Status e Filtro GCP aprovados.');

    console.log('\n==============================================================');
    console.log('TODOS OS TESTES DE SEGURANCA, MULTI-CLOUD E SPRINT 3 PASSARAM!');
    console.log('==============================================================\n');
  } finally {
    await new Promise((resolve) => server.close(resolve));

    if (usingRealPostgres && createdUserIds.length > 0) {
      await dbModule.pool
        .query('DELETE FROM master_users WHERE id = ANY($1::varchar[]);', [createdUserIds])
        .catch(() => {});
      await dbModule.pool.end().catch(() => {});
    }
  }
}

runTests().catch((err) => {
  console.error('\n❌ FALHA NA SUITE test-oci.js:', err);
  process.exit(1);
});

