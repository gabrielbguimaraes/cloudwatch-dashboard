![CloudPocket](docs/cloudpocket-banner.png)

# CloudPocket — Multi-Cloud Operations & Telemetry

**FATEC Sao Jose dos Campos — 4o Semestre de Desenvolvimento de Software Multiplataforma (DSM)**  
**Aluno:** Joao Gabriel Barros Guimaraes (RA: 1461392411007)  
**Orientacao:** Prof. Dr. Eng. Gerson Penha  

Aplicativo Android nativo multiusuario (**1:N**) desenvolvido em **React Native + TypeScript** com **Backend-for-Frontend (BFF) em Node.js/Express + PostgreSQL**, projetado para autenticacao biometrica **100% sem senha (No-Password + TOTP 2FA)**, monitoramento, operacao remota, gestao **Docker Hub**, estimativa **FinOps** e auditoria executiva de infraestruturas **Oracle Cloud Infrastructure (OCI)**, **Amazon Web Services (AWS)** e **Google Cloud Platform (GCP)**.

---

## Visao Arquitetural Consolidada (Entrega Final — Sprint 3)

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                 CLOUDPOCKET APP (React Native 0.74 + TypeScript + Kotlin)         │
│  ┌────────────────────┐ ┌────────────────────┐ ┌───────────────┐ ┌──────────────┐ │
│  │ Painel Multi-Cloud │ │ Metricas & Docker  │ │ Alertas US17  │ │ Auditoria    │ │
│  │ • Todos/OCI/AWS/GCP│ │ • Start/Stop/Reboot│ │ • Notifee +   │ │ • SLA & PDF  │ │
│  │ • 100% No-Password │ │ • Docker Hub v2 API│ │   Canal High  │ │ • FinOps US$ │ │
│  └─────────┬──────────┘ └─────────┬──────────┘ └───────┬───────┘ └──────┬───────┘ │
│            └──────────────────────┴──────────┬─────────┴────────────────┘         │
│                                              ▼                                    │
│     apiClient (JWT 15m + Refresh 7d no Android Keystore + HMAC-SHA256 Biometria)  │
└──────────────────────────────────────────────┼────────────────────────────────────┘
                                               │ HTTPS / TLS (Caddy Reverse Proxy)
                                               ▼
┌───────────────────────────────────────────────────────────────────────────────────┐
│              CLOUDPOCKET BFF (Node.js + Express + PostgreSQL cloudwatch_db)       │
│  • Seguranca: Helmet, CORS restrito, Rate Limit, Zod, Anti-SSRF, AES-256-GCM      │
│  • Auth: Cadastro/Login 100% Sem Senha, Recuperacao 2 etapas e 2FA TOTP (RFC6238) │
│  • FinOps & Docker Hub: /api/finops/estimate + /api/dockerhub/* (Repos/Tags/PATs) │
│  • Tabelas: master_users, biometric_devices, auth_challenges, cloud_accounts,     │
│             dockerhub_accounts, audit_logs, alert_rules, alert_events             │
└──────────────┬───────────────────────────────┬─────────────────────────────┬──────┘
               │ oci-* SDK                     │ @aws-sdk/client-ec2 & CW    │ OAuth2 GCE/Monitoring
               ▼                               ▼                             ▼
      Oracle Cloud (OCI)              Amazon Web Services            Google Cloud Platform
```

---

## Product Backlog Completo (100% Concluido — US01 a US18)

### Sprint 1 — Fundacao Mobile, Cofre Seguro & Hardware Nativo

| ID | Historia de Usuario | Status |
| :---: | :--- | :---: |
| **US01** | Login seguro com biometria nativa Android vinculada ao `react-native-keychain` e sessao persistente no logout comum | **Concluido** |
| **US02** | Pareamento rapido de conta OCI sem digitacao manual de OCIDs (comando via OCI Cloud Shell + parser `~/.oci/config`) | **Concluido** |
| **US03** | Sugestao contextual de regiao/datacenter mais proximo via GPS nativo com fallback seguro | **Concluido** |
| **US04** | Validacao sintatica e criptografica rigorosa de credenciais antes da persistencia | **Concluido** |
| **US05** | Semaforo visual de integridade operacional alimentado por metricas de saude | **Concluido** |
| **US06** | Provisionamento demonstrativo controlado em provedores auxiliares para simulacao de cenarios | **Concluido** |
| **US07** | Fixacao (Pin) de servidores prioritarios no topo do painel isolada por usuario | **Concluido** |
| **US08** | Exportacao nativa de relatorio individual de telemetria em formato A4 (`.pdf`) via Android `PdfDocument` | **Concluido** |

### Sprint 2 — Multiusuario 1:N, Pareamento Cloud Shell & Telemetria Real OCI

| ID | Historia de Usuario | Status |
| :---: | :--- | :---: |
| **US09** | Vinculo multiusuario (1:N) de contas OCI com criptografia AES-256-GCM no PostgreSQL e fallback Instance Principal | **Concluido** |
| **US10** | Descoberta automatica de VMs reais na OCI (shape, OCPUs, memoria, estado e IPs publico/privado) | **Concluido** |
| **US11** | Coleta de series temporais reais de CPU e Memoria via OCI Monitoring (`oci_computeagent`) | **Concluido** |
| **US12** | Graficos temporais (`1h`, `24h`, `7d`) com sobreposicao CPU vs RAM e resiliencia Offline-First (`LIVE` / `CACHE`) | **Concluido** |
| **US13** | Central de eventos de auditoria da OCI, sondagem ativa de portas TCP, inspetor Docker com restart real e terminal SSH | **Concluido** |

### Sprint 3 — Multi-Cloud Unificado (AWS/GCP), Operacao Remota, Alertas & Auditoria SLA

| ID | Historia de Usuario | Status |
| :---: | :--- | :---: |
| **US14** | Integracao Multi-Cloud real com **Amazon Web Services (AWS)** via `@aws-sdk/client-ec2` e `@aws-sdk/client-cloudwatch`, com pareamento em 1 comando via AWS CloudShell | **Concluido** |
| **US15** | Integracao Multi-Cloud real com **Google Cloud Platform (GCP)** via OAuth2 Service Account (`google-auth-library`), Compute Engine e Cloud Monitoring, com pareamento em 1 comando via Cloud Shell | **Concluido** |
| **US16** | Controles operacionais remotos de ciclo de vida (**Iniciar**, **Reiniciar** e **Parar**) em OCI, AWS e GCP com confirmacao Step-Up biometrica e gravacao obrigatoria em `audit_logs` | **Concluido** |
| **US17** | Motor de regras de alerta em segundo plano no BFF (60s) e notificacoes nativas de alta prioridade na barra do Android (`@notifee/react-native` + `POST_NOTIFICATIONS`) com som e vibracao | **Concluido** |
| **US18** | Painel comparativo de SLA Multi-Cloud, trilha cronologica de auditoria rastreavel por `trace_id` e exportacao consolidada executiva em **PDF (A4)** | **Concluido** |

---

## Novos Endpoints do BFF (Sprint 3)

Todas as rotas autenticadas exigem `Authorization: Bearer <accessToken>` e retornam `x-trace-id` + `x-response-time-ms`:

| Metodo e Rota | Descricao |
| :--- | :--- |
| `GET /api/accounts` | Lista todas as contas vinculadas do usuario (`OCI`, `AWS` e `GCP`) sem expor chaves |
| `DELETE /api/accounts/provider/:provider` | Remove a conta `AWS` ou `GCP` vinculada ao usuario |
| `POST /api/aws/pairing` / `GET /p/aws/:code` | Gera comando 1-clique `curl ... \| bash` e entrega script automatizado para AWS CloudShell |
| `POST /api/aws/pair/:code` / `GET /api/aws/pairing/:id/status` | Valida credenciais AWS via SDK, cifra em AES-256-GCM e confirma sessao de pareamento |
| `POST /api/aws/connect` | Valida e cifra credenciais AWS reais manualmente (`accessKeyId`, `secretAccessKey`, `region`) |
| `GET /api/aws/instances` | Lista instancias EC2 reais + media recente de `CPUUtilization` |
| `GET /api/aws/metrics/:instanceId` | Retorna serie temporal (`1h`, `24h`, `7d`) do AWS CloudWatch |
| `POST /api/gcp/pairing` / `GET /p/gcp/:code` | Gera comando 1-clique `curl ... \| bash` e entrega script `gcloud` para Google Cloud Shell |
| `POST /api/gcp/pair/:code` / `GET /api/gcp/pairing/:id/status` | Valida Service Account via Google OAuth2 (com retry IAM), tolera projetos sem billing (403) e confirma sessao de pareamento |
| `POST /api/gcp/connect` | Valida `projectId`, `zone` e `serviceAccountJson` OAuth2 reais do GCP e cifra em AES-256-GCM |
| `GET /api/gcp/instances` | Lista instancias em todas as zonas via Compute Engine `aggregated/instances` + Cloud Monitoring |
| `GET /api/gcp/metrics/:instanceId` | Retorna serie temporal (`1h`, `24h`, `7d`) do Cloud Monitoring |
| `POST /api/instances/:provider/:instanceId/action` | Executa `START`, `STOP` ou `REBOOT` na nuvem correspondente e grava em `audit_logs` |
| `GET /api/alerts` | Lista alertas recentes (`alert_events`) e contagem de pendentes (`unreadCount`) |
| `PATCH /api/alerts/:id/ack` | Marca um alerta como reconhecido/lido |
| `GET /api/alerts/rules` / `POST /api/alerts/rules` | Lista e atualiza limiares de CPU %, Memoria % e Queda (`STATUS`) |
| `POST /api/alerts/register-device` | Registra token do dispositivo Android em `device_tokens` |
| `POST /api/alerts/test` | Gera alerta critico imediato para validacao ao vivo na barra de notificacoes |
| `GET /api/audit/logs` | Retorna historico paginado de `audit_logs` filtravel por provedor (`ALL`, `OCI`, `AWS`, `GCP`) |
| `GET /api/audit/sla-summary` | Consolida SLA %, total de recursos, incidentes criticos (24h) e acoes operacionais |
| `POST /api/audit/export-event` | Registra evento `EXPORT_REPORT` (`PDF`) na trilha de auditoria |
| `GET /api/observability/health` | Telemetria interna do BFF: status do PostgreSQL, taxa de sucesso, latencia media/p50/p95 e ultimo `trace_id` |
| `POST /api/auth/register-passwordless` | Cadastro 100% sem senha vinculando biometria do aparelho (`biometric_devices`) |
| `POST /api/auth/recovery/request` / `confirm` | Recuperacao de acesso sem senha em 2 etapas (codigo 6 digitos ou backup 2FA) |
| `GET /api/auth/security-status` | Retorna status de Passwordless, 2FA (TOTP), dispositivos registrados e backup codes restantes |
| `POST /api/auth/passwordless/enroll` / `DELETE /enroll/:deviceId` | Registra ou revoga dispositivo biometrico (segredo cifrado AES-256-GCM em `biometric_devices`) |
| `POST /api/auth/passwordless/challenge` / `verify` | Fluxo Challenge-Response HMAC-SHA256 com `nonce` de uso unico (2 min, anti-replay) |
| `POST /api/auth/2fa/setup` / `verify-setup` / `disable` | Configura TOTP RFC 6238 (issuer `CloudPocket`, Base32 + `otpauth://` + 6 backup codes) |
| `POST /api/auth/2fa/validate-login` | Conclui login validando `tempToken` (`scope=2fa_pending`) + TOTP ou backup code |
| `GET /api/dockerhub/status` / `POST /connect` / `DELETE /disconnect` | Vincula conta Docker Hub via `/v2/auth/token` (ou `/v2/users/login/`) com cofre AES-256-GCM |
| `GET / POST /api/dockerhub/repositories` | Lista repositorios (publicos e privados) e cria novos repositorios Docker Hub |
| `GET / DELETE /api/dockerhub/repositories/:ns/:repo/tags` | Lista tags/arquiteturas de imagens e remove tags autenticadas |
| `GET / POST / PATCH / DELETE /api/dockerhub/access-tokens` | Gerencia Personal Access Tokens (PATs) do Docker Hub com selecao de escopos |
| `GET /api/finops/estimate` | Calcula estimativa mensal de custos (`730h`, US$) por shape OCI/AWS/GCP e Free Tier |

---

## Atualizacao do PostgreSQL e Deploy na VM OCI

Ao iniciar o BFF (`index.js`), a funcao `initDatabase()` aplica automaticamente (`ALTER TABLE ... ADD COLUMN IF NOT EXISTS` e `CREATE TABLE IF NOT EXISTS`) todas as tabelas do **CloudPocket** (`audit_logs`, `alert_rules`, `alert_events`, `device_tokens`, `biometric_devices`, `auth_challenges` e `dockerhub_accounts`):

```bash
cd ~/cloudwatch-bff
# Sincronize package.json, index.js, ociClient.js, awsService.js, gcpService.js, fcmDispatcher.js, totpService.js e dockerhubService.js
npm install --omit=dev
pm2 restart cloudwatch-api
```

---

## Validacao, Testes e Build Android

```bash
# 1. Checagem estatica TypeScript
npx tsc --noEmit

# 2. Validacao de requisitos mobile, criptografia, multi-cloud, PDF-only e politica zero-emoji
node test-validation.js

# 3. Suite de seguranca BFF, isolamento A/B, AWS/GCP, Start/Stop/Reboot, Alertas e Observabilidade
node cloudwatch-bff/test-oci.js

# 4. Compilacao Android
cd android && ./gradlew assembleDebug
```
