/**
 * CloudWatch Dashboard BFF - Despachante Opcional Firebase Cloud Messaging (US17)
 *  - Utiliza google-auth-library (ja instalada para GCP) para autenticar na API FCM HTTP v1
 *    caso FIREBASE_SERVICE_ACCOUNT_PATH esteja definida no servidor.
 *  - Quando nao configurada, falha silenciosamente para entrega via API/Polling nativo Android.
 */

const fs = require('fs');
const path = require('path');
const { GoogleAuth } = require('google-auth-library');
const { pool } = require('./db');

let cachedFcmAuth = null;
let cachedProjectId = null;

function resolveFirebaseServiceAccount() {
  const configuredPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '').trim();
  if (!configuredPath) return null;

  try {
    const absPath = path.isAbsolute(configuredPath)
      ? configuredPath
      : path.resolve(process.cwd(), configuredPath);
    if (!fs.existsSync(absPath)) return null;

    const raw = fs.readFileSync(absPath, 'utf8');
    const json = JSON.parse(raw);
    if (!json.project_id || !json.client_email || !json.private_key) return null;
    return json;
  } catch (_err) {
    return null;
  }
}

async function dispatchAlertPushIfConfigured(userId, alertEvent) {
  const sa = resolveFirebaseServiceAccount();
  if (!sa) {
    return { dispatched: false, mode: 'POLLING_DELIVERY' };
  }

  try {
    const tokensRes = await pool.query(
      'SELECT token FROM device_tokens WHERE user_id = $1;',
      [userId]
    );
    const tokens = tokensRes.rows.map((r) => r.token).filter(Boolean);
    if (tokens.length === 0) {
      return { dispatched: false, mode: 'NO_DEVICE_TOKENS' };
    }

    if (!cachedFcmAuth || cachedProjectId !== sa.project_id) {
      cachedProjectId = sa.project_id;
      cachedFcmAuth = new GoogleAuth({
        credentials: {
          client_email: sa.client_email,
          private_key: sa.private_key,
        },
        projectId: sa.project_id,
        scopes: ['https://www.googleapis.com/auth/firebase.messaging'],
      });
    }

    const client = await cachedFcmAuth.getClient();
    const fcmUrl = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
      sa.project_id
    )}/messages:send`;

    let sent = 0;
    for (const deviceToken of tokens) {
      if (String(deviceToken).startsWith('local-notifee-')) continue;
      try {
        await client.request({
          url: fcmUrl,
          method: 'POST',
          data: {
            message: {
              token: deviceToken,
              notification: {
                title: alertEvent.title,
                body: alertEvent.message,
              },
              android: {
                priority: 'high',
                notification: {
                  channel_id: 'critical_alerts',
                  sound: 'default',
                },
              },
              data: {
                alertId: String(alertEvent.id || ''),
                severity: String(alertEvent.severity || 'CRITICAL'),
                provider: String(alertEvent.provider || 'OCI'),
                instanceId: String(alertEvent.instance_id || ''),
              },
            },
          },
          timeout: 6000,
        });
        sent++;
      } catch (_tokenErr) {
        // Ignora token expirado individualmente
      }
    }

    return { dispatched: sent > 0, sent, mode: 'FCM_HTTP_V1' };
  } catch (_err) {
    return { dispatched: false, mode: 'POLLING_DELIVERY' };
  }
}

module.exports = {
  dispatchAlertPushIfConfigured,
};
