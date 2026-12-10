import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import {
  isEmailPolicyEnabled,
  parseEmailDomainAllowlist,
} from '../common/email-policy/email-policy';

function loadMegapayNotifyPublicKey(): string | undefined {
  const inline = process.env.MEGAPAY_NOTIFY_PUBLIC_KEY;
  if (inline?.trim()) {
    return inline.replace(/\\n/g, '\n');
  }
  const keyPath =
    process.env.MEGAPAY_NOTIFY_PUBLIC_KEY_PATH ??
    resolve(process.cwd(), 'secrets', 'megapay-notify-public.pem');
  if (existsSync(keyPath)) {
    return readFileSync(keyPath, 'utf8');
  }
  // Fallback: PEM mistakenly stored in webhook secret
  const wh = process.env.MEGAPAY_WEBHOOK_SECRET;
  if (wh?.includes('BEGIN PUBLIC KEY')) {
    return wh.replace(/\\n/g, '\n');
  }
  return undefined;
}

export default () => ({
  app: {
    env: process.env.APP_ENV ?? 'development',
    role: process.env.APP_ROLE ?? 'all',
    port: parseInt(process.env.PORT ?? '3000', 10),
    workerHealthPort: parseInt(process.env.WORKER_HEALTH_PORT ?? '3001', 10),
    apiPrefix: process.env.API_PREFIX ?? 'api/v1',
    buildVersion: process.env.BUILD_VERSION ?? '6035.2 AGENT REGISTRATION & KYC CENTER',
    webInternalUrl: process.env.WEB_INTERNAL_URL,
    webRevalidateSecret: process.env.WEB_REVALIDATE_SECRET,
    adminInternalUrl: process.env.ADMIN_INTERNAL_URL,
    corsOrigins: process.env.CORS_ORIGINS?.split(',').map((o) => o.trim()).filter(Boolean) ?? [],
    workerHeartbeatRequired: process.env.WORKER_HEARTBEAT_REQUIRED === 'true',
    /**
     * Express trust proxy hops (nginx → API). Default 1.
     * Set 0 only for direct local without reverse proxy.
     */
    trustProxyHops: parseInt(process.env.TRUST_PROXY_HOPS ?? '1', 10),
  },
  database: {
    url: process.env.DATABASE_URL,
  },
  redis: {
    url: process.env.REDIS_URL,
  },
  /**
   * W1 registration email deny-list. Default ON when EMAIL_POLICY_ENABLED unset.
   * allowlist bypasses disposable domains only — never RFC reserved.
   */
  emailPolicy: {
    enabled: isEmailPolicyEnabled(process.env.EMAIL_POLICY_ENABLED),
    allowlist: parseEmailDomainAllowlist(process.env.EMAIL_DOMAIN_ALLOWLIST),
  },
  abuseRateLimit: {
    enabled: process.env.ABUSE_RATE_LIMIT_ENABLED !== 'false',
    redisUrl: process.env.REDIS_ABUSE_URL || undefined,
    commandTimeoutMs: parseInt(process.env.ABUSE_REDIS_COMMAND_TIMEOUT_MS ?? '500', 10),
    supportOpenCapEnabled: process.env.SUPPORT_OPEN_CAP_ENABLED !== 'false',
    supportOpenCap: parseInt(process.env.SUPPORT_OPEN_CAP ?? '5', 10),
  },
  /**
   * Auto-close idle support tickets (OPEN/PROCESSING). Default OFF.
   * Idle = no messages from customer or staff within idleDays.
   */
  supportAutoClose: {
    enabled: process.env.SUPPORT_AUTO_CLOSE_ENABLED === 'true',
    idleDays: parseInt(process.env.SUPPORT_AUTO_CLOSE_IDLE_DAYS ?? '14', 10),
    intervalMs: parseInt(
      process.env.SUPPORT_AUTO_CLOSE_INTERVAL_MS ?? String(6 * 60 * 60 * 1000),
      10,
    ),
    batchSize: parseInt(process.env.SUPPORT_AUTO_CLOSE_BATCH ?? '50', 10),
  },
  /**
   * W3 Cloudflare Turnstile. Default OFF until secrets + FE site key are configured.
   * When enabled: fail-closed on missing secret, CF timeout/network/5xx, Redis replay errors.
   */
  turnstile: {
    enabled: process.env.TURNSTILE_ENABLED === 'true',
    siteKey:
      process.env.TURNSTILE_SITE_KEY ||
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
      process.env.WEB_NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
      undefined,
    secretKey: process.env.TURNSTILE_SECRET_KEY || undefined,
    allowedHostnames: process.env.TURNSTILE_ALLOWED_HOSTNAMES ?? '',
    timeoutMs: parseInt(process.env.TURNSTILE_TIMEOUT_MS ?? '4000', 10),
    maxAgeSec: parseInt(process.env.TURNSTILE_MAX_AGE_SEC ?? '300', 10),
    replayEnabled: process.env.TURNSTILE_REPLAY_ENABLED !== 'false',
  },
  jwt: {
    secret: process.env.JWT_SECRET,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
  },
  encryption: {
    key: process.env.ENCRYPTION_KEY,
  },
  appPublicUrl: process.env.APP_PUBLIC_URL,
  backup: {
    enabled: process.env.BACKUP_ENABLED === 'true',
    dir: process.env.BACKUP_DIR ?? 'backups',
  },
  partnerPublicUrl: process.env.PARTNER_PUBLIC_URL ?? 'http://partner.localhost',
  megapay: {
    merchantId: process.env.MEGAPAY_MERCHANT_ID,
    secretKey: process.env.MEGAPAY_SECRET_KEY,
    /** PG encodeKey (V1.4.6) — falls back to secretKey when unset */
    pgEncodeKey: process.env.MEGAPAY_PG_ENCODE_KEY,
    pgMerchantId: process.env.MEGAPAY_PG_MERCHANT_ID,
    pgRefundPassword: process.env.MEGAPAY_PG_REFUND_PASSWORD,
    pgEnvironment: process.env.MEGAPAY_PG_ENVIRONMENT ?? 'sandbox',
    reqDomain: process.env.MEGAPAY_REQ_DOMAIN,
    endpoint: process.env.MEGAPAY_ENDPOINT,
    returnUrl: process.env.MEGAPAY_RETURN_URL,
    webhookSecret: process.env.MEGAPAY_WEBHOOK_SECRET,
    callbackUrl: process.env.MEGAPAY_CALLBACK_URL,
    bankCode: process.env.MEGAPAY_BANK_CODE ?? 'WOORIBANK',
    notifyPublicKey: loadMegapayNotifyPublicKey(),
  },
  sepay: {
    apiKey: process.env.SEPAY_API_KEY,
    webhookSecret: process.env.SEPAY_WEBHOOK_SECRET,
    hmacSecret: process.env.SEPAY_HMAC_SECRET,
    bankAccount: process.env.SEPAY_BANK_ACCOUNT,
    bankCode: process.env.SEPAY_BANK_CODE,
    accountName: process.env.SEPAY_ACCOUNT_NAME,
    qrTemplate: process.env.SEPAY_QR_TEMPLATE ?? 'compact',
    merchantId: process.env.SEPAY_MERCHANT_ID ?? process.env.SEPAY_PG_MERCHANT_ID,
    merchantSecretKey:
      process.env.SEPAY_MERCHANT_SECRET_KEY ?? process.env.SEPAY_PG_SECRET_KEY,
    ipnSecretKey: process.env.SEPAY_IPN_SECRET_KEY ?? process.env.SEPAY_PG_IPN_SECRET,
    environment: process.env.SEPAY_ENVIRONMENT ?? process.env.SEPAY_PG_ENVIRONMENT,
  },
  provider: {
    lowBalanceThreshold: parseInt(
      process.env.PROVIDER_LOW_BALANCE_THRESHOLD ?? '500000',
      10,
    ),
  },
  agent: {
    lowBalanceThreshold: parseInt(
      process.env.AGENT_LOW_BALANCE_THRESHOLD ?? '100000',
      10,
    ),
    registrationMode: process.env.AGENT_REGISTRATION_MODE,
  },
  smtp: {
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT ?? '587', 10),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS ?? process.env.SMTP_PASSWORD,
    from: process.env.SMTP_FROM ?? process.env.SMTP_FROM_EMAIL ?? 'noreply@cardon.vn',
    fromName: process.env.SMTP_FROM_NAME,
    secure: process.env.SMTP_SECURE === 'true',
  },
  media: {
    uploadRoot: process.env.MEDIA_UPLOAD_ROOT ?? 'uploads',
    maxBytes: parseInt(process.env.MEDIA_MAX_BYTES ?? String(5 * 1024 * 1024), 10),
    generateWebp: process.env.CMS_MEDIA_GENERATE_WEBP === 'true',
  },
  notification: {
    adminAlertEmail: process.env.ADMIN_ALERT_EMAIL,
  },
  esim: {
    /** Sales gate. Default off. Admin settings cannot turn this on by themselves. */
    enabled: process.env.ESIM_ENABLED === 'true',
    /** mock unless the string is exactly "live". Not stored in admin settings. */
    providerMode: process.env.ESIM_PROVIDER_MODE === 'live' ? 'live' : 'mock',
    /** Arms Airalo HTTP for this process. Mock card and phone flows do not read it. */
    liveArm: process.env.ESIM_LIVE_ARM === 'true',
  },
  /** @deprecated eSIM Go removed from runtime. Kept only for local cleanup scripts. */
  esimGo: {
    baseUrl: process.env.ESIM_GO_BASE_URL?.trim() || 'https://api.esim-go.com/v2.5',
    apiKey: process.env.ESIM_GO_API_KEY ?? '',
  },
  airalo: {
    baseUrl: process.env.AIRALO_BASE_URL?.trim() || 'https://partners-api.airalo.com',
    clientId: process.env.AIRALO_CLIENT_ID ?? '',
    clientSecret: process.env.AIRALO_CLIENT_SECRET ?? '',
    accountMode: process.env.AIRALO_ACCOUNT_MODE === 'production' ? 'production' : 'sandbox',
    /** Partner brand name for eSIMs Cloud share pages (optional). */
    brandSettingsName: process.env.AIRALO_BRAND_SETTINGS_NAME?.trim() || '',
    /** Shared secret appended as ?token= on low-data webhook opt-in URL. */
    webhookSecret: process.env.AIRALO_WEBHOOK_SECRET?.trim() || '',
    /** Prefer DNS-only host for Airalo probes (bypasses CF bot fight). */
    webhookPublicBaseUrl:
      process.env.AIRALO_WEBHOOK_PUBLIC_BASE_URL?.trim() ||
      process.env.APP_PUBLIC_URL?.trim() ||
      '',
  },
  paypal: {
    /** Feature flag. Default off. Cards/topup never read this. */
    esimEnabled: process.env.PAYPAL_ESIM_ENABLED === 'true',
    clientId: process.env.PAYPAL_CLIENT_ID ?? '',
    clientSecret: process.env.PAYPAL_CLIENT_SECRET ?? '',
    webhookId: process.env.PAYPAL_WEBHOOK_ID ?? '',
    mode: process.env.PAYPAL_MODE === 'live' ? 'live' : 'sandbox',
  },
  esale: {
    useMock: process.env.ESALE_USE_MOCK === 'true',
    cardApiUrl: process.env.ESALE_API_URL_CARD ?? process.env.ESALE_API_URL,
    topupApiUrl: process.env.ESALE_API_URL_TOPUP,
    agencyCode: process.env.ESALE_AGENCY_CODE ?? process.env.ESALE_PARTNER_ID,
    clientCode: process.env.ESALE_CLIENT_CODE,
    secretKey: process.env.ESALE_SECRET_KEY ?? process.env.ESALE_PARTNER_KEY,
    privateKey: process.env.ESALE_PRIVATE_KEY,
    publicKey: process.env.ESALE_PUBLIC_KEY,
    timeoutMs: parseInt(process.env.ESALE_TIMEOUT_MS ?? '30000', 10),
    defaultCardType: process.env.ESALE_DEFAULT_CARD_TYPE ?? 'Card',
    verifyResponseSignature:
      process.env.ESALE_VERIFY_RESPONSE_SIGNATURE !== 'false',
  },
  /**
   * Stability pack step 2 — re-dispatch PAID+PENDING via existing fulfillment queue.
   * Default OFF; enable only after observing stuck-order alerts.
   */
  fulfillmentSweeper: {
    enabled: process.env.PAID_PENDING_FULFILLMENT_SWEEPER_ENABLED === 'true',
    graceMs: parseInt(
      process.env.PAID_PENDING_FULFILLMENT_SWEEPER_GRACE_MS ?? String(2 * 60 * 1000),
      10,
    ),
    intervalMs: parseInt(
      process.env.PAID_PENDING_FULFILLMENT_SWEEPER_INTERVAL_MS ?? String(60 * 1000),
      10,
    ),
    batchSize: parseInt(
      process.env.PAID_PENDING_FULFILLMENT_SWEEPER_BATCH ?? '20',
      10,
    ),
  },
});
