import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MegapayConfig } from '../../payment/providers/megapay/megapay.config';
import { resolveEsimChargeLimitConfig } from '../../esim/esim-charge-limit.rules';
import { evaluateEsimSale, esimSaleFlagsFromRuntime } from '../../esim/esim-policy';
import { evaluatePaypalCheckoutReady, paypalCredentialStatus } from '../../payment/providers/paypal/paypal.rules';
import { SepayConfig } from '../../payment/providers/sepay/sepay.config';
import { splitStoredSepaySecrets } from '../../payment/providers/sepay/sepay-settings.split';
import { EsaleConfig } from '../../provider/adapters/esale/esale.config';
import {
  SETTINGS_KEYS,
  DEFAULT_PAYMENT_METHODS,
  StoredPaymentGateway,
  StoredPaymentMethod,
  StoredProviderEsale,
  StoredProviderEsimGo,
  StoredProviderAiralo,
  StoredPaymentPaypal,
  StoredOrder,
  StoredPaymentRuntime,
  StoredPaymentGatewayRuntime,
  StoredPaymentStrategy,
  StoredPaymentFeeBearer,
  StoredPaymentFeeBearerMode,
  DEFAULT_PAYMENT_FEE_BEARER,
  DEFAULT_PAYMENT_GATEWAY_RUNTIME,
  DEFAULT_PAYMENT_STRATEGY,
  StoredSmtp,
  StoredSystem,
  StoredTelegram,
  StoredTurnstile,
  DEFAULT_MAINTENANCE_MODULES,
  createDefaultMaintenanceConfig,
  StoredMaintenance,
  MaintenanceMode,
  AUDIT_LOG_RETENTION_DAYS_DEFAULT,
  isEsimMegapayMethodCode,
  isEsimSepayMethodCode,
} from '../entities/settings.constants';
import {
  DEFAULT_PAYMENT_GATEWAY,
  MvpPaymentGatewayCode,
  MVP_PAYMENT_GATEWAYS,
} from '../entities/payment-gateway.strategy';
import {
  normalizeMethodCode,
  normalizeStoredPaymentMethod,
} from '../../payment/entities/payment-method.constants';
import { SettingsEncryptionService } from './settings-encryption.service';
import { SettingsRepository } from '../repositories/settings.repository';
import { normalizePem } from './pem.util';

export interface ResolvedSmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
  fromName?: string;
  secure: boolean;
}

function isMeaningfulStored(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.keys(value as Record<string, unknown>).length > 0;
}

@Injectable()
export class SettingsStoreService implements OnModuleInit {
  private readonly cache = new Map<string, unknown>();
  private loadPromise: Promise<void> | null = null;

  constructor(
    private readonly repository: SettingsRepository,
    private readonly encryption: SettingsEncryptionService,
    private readonly configService: ConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.reload();
  }

  async reload(): Promise<void> {
    this.cache.clear();
    this.loadPromise = this.loadFromDatabase();
    await this.loadPromise;
  }

  private async loadFromDatabase(): Promise<void> {
    const rows = await this.repository.findAll();
    for (const row of rows) {
      this.cache.set(row.key, row.value);
    }
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loadPromise) {
      await this.loadPromise;
    }
  }

  getStored<T>(key: string): T | null {
    const value = this.cache.get(key);
    return (value as T) ?? null;
  }

  hasDbSetting(key: string): boolean {
    return isMeaningfulStored(this.cache.get(key));
  }

  async getRawStored<T>(key: string): Promise<T | null> {
    await this.ensureLoaded();
    return this.getStored<T>(key);
  }

  /** Reads one key straight from the DB for settings written outside SettingsStore. */
  async getFreshStored<T>(key: string): Promise<T | null> {
    const row = await this.repository.findByKey(key);
    return (row?.value as T | null | undefined) ?? null;
  }

  decryptField(enc?: string): string | undefined {
    if (!enc) return undefined;
    try {
      return this.encryption.decrypt(enc);
    } catch {
      return undefined;
    }
  }

  resolveMegapayConfig(): MegapayConfig {
    const stored = this.getStored<StoredPaymentGateway>(
      SETTINGS_KEYS.PAYMENT_MEGAPAY,
    );
    const merchantId =
      stored?.merchantId ??
      this.configService.get<string>('megapay.merchantId');
    const secretKey =
      (stored?.secretKeyEnc
        ? this.decryptField(stored.secretKeyEnc)
        : undefined) ?? this.configService.get<string>('megapay.secretKey');
    const endpoint =
      stored?.endpoint ?? this.configService.get<string>('megapay.endpoint');
    const returnUrl =
      stored?.returnUrl ??
      this.configService.get<string>('megapay.returnUrl') ??
      this.configService.get<string>('appPublicUrl') ??
      'http://localhost/checkout/result';
    const webhookSecret =
      (stored?.webhookSecretEnc
        ? this.decryptField(stored.webhookSecretEnc)
        : undefined) ??
      this.configService.get<string>('megapay.webhookSecret') ??
      '';
    const bankCode =
      stored?.bankCode ??
      this.configService.get<string>('megapay.bankCode') ??
      'WOORIBANK';

    const notifyFromDb = stored?.notifyPublicKeyEnc
      ? this.decryptField(stored.notifyPublicKeyEnc)
      : undefined;
    const notifyFromEnv = this.configService.get<string>('megapay.notifyPublicKey');
    // Legacy: some ops pasted RSA PEM into webhookSecret — only use if it looks like PEM.
    const notifyFromWebhook =
      webhookSecret.includes('BEGIN') ? webhookSecret : undefined;
    const notifyPublicKey =
      normalizePem(notifyFromDb) ??
      normalizePem(notifyFromEnv) ??
      normalizePem(notifyFromWebhook) ??
      '';

    const pgEncodeKey =
      (stored?.pgEncodeKeyEnc
        ? this.decryptField(stored.pgEncodeKeyEnc)
        : undefined) ??
      this.configService.get<string>('megapay.pgEncodeKey') ??
      secretKey;
    const pgMerchantId =
      stored?.pgMerchantId ??
      this.configService.get<string>('megapay.pgMerchantId') ??
      merchantId ??
      '';
    const pgRefundPassword =
      (stored?.pgRefundPasswordEnc
        ? this.decryptField(stored.pgRefundPasswordEnc)
        : undefined) ??
      this.configService.get<string>('megapay.pgRefundPassword') ??
      '';
    const pgEnvironmentRaw =
      stored?.pgEnvironment ??
      this.configService.get<string>('megapay.pgEnvironment') ??
      'sandbox';
    const pgEnvironment =
      pgEnvironmentRaw === 'production' ? 'production' : 'sandbox';
    const reqDomain =
      stored?.reqDomain ??
      this.configService.get<string>('megapay.reqDomain') ??
      this.configService.get<string>('appPublicUrl') ??
      'https://cardon.vn';

    const hasDepositCode =
      !!merchantId && !!secretKey && !!endpoint && !!notifyPublicKey;
    const hasPgLayer =
      !!(pgMerchantId || merchantId) && !!(pgEncodeKey || secretKey);

    if (!hasDepositCode && !hasPgLayer) {
      throw new Error(
        'MegaPay is not configured. Set merchantId + (DepositCode: secretKey/endpoint/notifyPublicKey) and/or (PG: pgEncodeKey).',
      );
    }

    const callbackUrl =
      stored?.callbackUrl ??
      this.configService.get<string>('megapay.callbackUrl') ??
      this.buildMegapayCallbackUrl();

    return {
      merchantId: merchantId!,
      pgMerchantId: pgMerchantId || merchantId!,
      secretKey: secretKey ?? pgEncodeKey ?? '',
      pgEncodeKey: pgEncodeKey || secretKey || '',
      pgRefundPassword,
      pgEnvironment,
      endpoint: (endpoint ?? '').replace(/\/$/, ''),
      returnUrl,
      webhookSecret: webhookSecret || 'depositcode-rsa',
      callbackUrl,
      bankCode,
      notifyPublicKey,
      reqDomain: reqDomain.replace(/\/$/, ''),
    };
  }

  isMegapayConfigured(): boolean {
    try {
      this.resolveMegapayConfig();
      return true;
    } catch {
      return false;
    }
  }

  getMegapayAdminView(): Record<string, unknown> {
    const stored = this.getStored<StoredPaymentGateway>(
      SETTINGS_KEYS.PAYMENT_MEGAPAY,
    );
    let config: MegapayConfig | null = null;
    try {
      config = this.resolveMegapayConfig();
    } catch {
      config = null;
    }

    const notifyPlain =
      (stored?.notifyPublicKeyEnc
        ? this.decryptField(stored.notifyPublicKeyEnc)
        : undefined) ??
      this.configService.get<string>('megapay.notifyPublicKey') ??
      config?.notifyPublicKey;

    return {
      enabled: stored?.enabled ?? false,
      environment: stored?.environment ?? 'production',
      merchantId: config?.merchantId ?? stored?.merchantId ?? '',
      pgMerchantId: config?.pgMerchantId ?? stored?.pgMerchantId ?? '',
      endpoint: config?.endpoint ?? stored?.endpoint ?? '',
      returnUrl: config?.returnUrl ?? stored?.returnUrl ?? '',
      callbackUrl: config?.callbackUrl ?? stored?.callbackUrl ?? '',
      webhookUrl: stored?.webhookUrl ?? config?.callbackUrl ?? '',
      bankCode: config?.bankCode ?? stored?.bankCode ?? '',
      secretKey: this.encryption.maskSecret(config?.secretKey),
      webhookSecret: this.encryption.maskSecret(config?.webhookSecret),
      notifyPublicKey: this.encryption.maskSecret(notifyPlain),
      pgEncodeKey: this.encryption.maskSecret(config?.pgEncodeKey),
      pgRefundPassword: this.encryption.maskSecret(config?.pgRefundPassword),
      pgEnvironment: config?.pgEnvironment ?? stored?.pgEnvironment ?? 'sandbox',
      reqDomain: config?.reqDomain ?? stored?.reqDomain ?? '',
      configured: !!config,
      depositCodeReady: !!(
        (config?.merchantId || stored?.merchantId) &&
        (config?.secretKey || stored?.secretKeyEnc) &&
        (config?.endpoint || stored?.endpoint) &&
        notifyPlain
      ),
      pgLayerReady: !!(
        (config?.pgMerchantId || config?.merchantId || stored?.pgMerchantId || stored?.merchantId) &&
        (config?.pgEncodeKey || config?.secretKey || stored?.pgEncodeKeyEnc || stored?.secretKeyEnc)
      ),
      pgRefundReady: !!(
        config?.pgRefundPassword || stored?.pgRefundPasswordEnc
      ),
      source: this.hasDbSetting(SETTINGS_KEYS.PAYMENT_MEGAPAY)
        ? 'database'
        : 'environment',
    };
  }

  private readSepaySecrets(stored: StoredPaymentGateway | null) {
    const split = splitStoredSepaySecrets({
      integrationMode: stored?.integrationMode,
      hmacSecret: stored?.webhookSecretEnc
        ? this.decryptField(stored.webhookSecretEnc)
        : undefined,
      ipnSecret: stored?.ipnSecretEnc
        ? this.decryptField(stored.ipnSecretEnc)
        : undefined,
    });
    return {
      apiKey:
        (stored?.apiKeyEnc
          ? this.decryptField(stored.apiKeyEnc)
          : undefined) ?? this.configService.get<string>('sepay.apiKey'),
      hmacSecret:
        split.hmacSecret ??
        this.configService.get<string>('sepay.hmacSecret') ??
        this.configService.get<string>('sepay.webhookSecret'),
      merchantSecret:
        (stored?.secretKeyEnc
          ? this.decryptField(stored.secretKeyEnc)
          : undefined) ??
        this.configService.get<string>('sepay.merchantSecretKey') ??
        this.configService.get<string>('sepay.secretKey'),
      ipnSecret:
        split.ipnSecret ??
        this.configService.get<string>('sepay.ipnSecretKey'),
    };
  }

  /** Bank transfer QR for agent deposits and retail failover. Does not read the eSIM IPN secret. */
  resolveSepayConfig(): SepayConfig {
    const stored = this.getStored<StoredPaymentGateway>(
      SETTINGS_KEYS.PAYMENT_SEPAY,
    );
    const secrets = this.readSepaySecrets(stored);
    const bankAccount =
      stored?.bankAccount ??
      this.configService.get<string>('sepay.bankAccount');
    const bankCode =
      stored?.bankCode ?? this.configService.get<string>('sepay.bankCode');
    const accountName =
      stored?.accountName ??
      this.configService.get<string>('sepay.accountName');
    const qrTemplate =
      stored?.qrTemplate ??
      this.configService.get<string>('sepay.qrTemplate') ??
      'compact';

    if (
      (!secrets.apiKey && !secrets.hmacSecret) ||
      !bankAccount ||
      !bankCode ||
      !accountName
    ) {
      throw new Error(
        'SePay is not configured. Set bank account + HMAC webhook secret (or API key) in Admin / SEPAY_* env.',
      );
    }

    return {
      mode: 'legacy_qr',
      apiKey: secrets.apiKey || undefined,
      webhookSecret: secrets.hmacSecret || undefined,
      bankAccount,
      bankCode,
      accountName,
      qrTemplate,
    };
  }

  /** Payment Gateway credentials for eSIM. Empty fields stay empty; this does not throw. */
  resolveSepayPaymentGateway(): {
    enabled: boolean;
    merchantId?: string;
    merchantSecretKey?: string;
    ipnSecretKey?: string;
    environment: 'sandbox' | 'production';
    paymentMethod: 'BANK_TRANSFER' | 'NAPAS_BANK_TRANSFER';
    publicUrl: string;
  } {
    const stored = this.getStored<StoredPaymentGateway>(
      SETTINGS_KEYS.PAYMENT_SEPAY,
    );
    const secrets = this.readSepaySecrets(stored);
    const publicUrl =
      this.configService.get<string>('appPublicUrl') ??
      this.getStored<{ publicUrl?: string }>(SETTINGS_KEYS.SYSTEM)?.publicUrl ??
      'https://cardon.vn';
    return {
      enabled: stored ? stored.enabled !== false : true,
      merchantId:
        stored?.merchantId ?? this.configService.get<string>('sepay.merchantId'),
      merchantSecretKey: secrets.merchantSecret,
      ipnSecretKey: secrets.ipnSecret,
      environment:
        stored?.environment === 'sandbox' ||
        this.configService.get<string>('sepay.environment') === 'sandbox'
          ? 'sandbox'
          : 'production',
      paymentMethod: stored?.paymentMethod ?? 'BANK_TRANSFER',
      publicUrl: publicUrl.replace(/\/$/, ''),
    };
  }

  isSepayConfigured(): boolean {
    try {
      this.resolveSepayConfig();
      return true;
    } catch {
      return false;
    }
  }

  /** Customer-facing payment options — no gateway branding, no secrets. */
  getPublicPaymentMethods(): Array<{
    methodCode: string;
    displayName: string;
    description: string;
    iconUrl: string | null;
    logoUrl: string | null;
    enabled: boolean;
    esimEnabled: boolean;
    percentageFee: number;
    fixedFee: number;
    gatewayCode: string;
  }> {
    return this.resolvePublicPaymentMethods().map((method) => ({
      methodCode: method.methodCode,
      displayName: method.displayName,
      description: method.description ?? '',
      iconUrl: method.iconUrl ?? null,
      logoUrl: method.logoUrl ?? null,
      enabled: method.enabled === true,
      esimEnabled: this.isMethodEsimArmed(method),
      percentageFee: method.percentageFee,
      fixedFee: method.fixedFee,
      gatewayCode: method.gatewayCode,
    }));
  }

  getPaymentMethodsAdminView(): StoredPaymentMethod[] {
    return this.mergePaymentMethodsConfig();
  }

  /**
   * Retail fee bearer only. Default MERCHANT_ABSORBED (prod-safe).
   * eSIM checkout must not call this for charge amounts.
   */
  resolvePaymentFeeBearerMode(): StoredPaymentFeeBearerMode {
    const stored = this.getStored<StoredPaymentFeeBearer>(SETTINGS_KEYS.PAYMENT_FEE_BEARER);
    if (stored?.mode === 'CUSTOMER_GROSS_UP') return 'CUSTOMER_GROSS_UP';
    return DEFAULT_PAYMENT_FEE_BEARER.mode ?? 'MERCHANT_ABSORBED';
  }

  /** Storefront display flag for the soft «Phí dịch vụ» line. Default OFF. */
  resolveShowServiceFeeLine(): boolean {
    const stored = this.getStored<StoredPaymentFeeBearer>(SETTINGS_KEYS.PAYMENT_FEE_BEARER);
    return stored?.showServiceFeeLine === true;
  }

  getPaymentFeeBearerAdminView(): {
    mode: StoredPaymentFeeBearerMode;
    showServiceFeeLine: boolean;
    source: 'database' | 'default';
  } {
    const hasDb = this.hasDbSetting(SETTINGS_KEYS.PAYMENT_FEE_BEARER);
    return {
      mode: this.resolvePaymentFeeBearerMode(),
      showServiceFeeLine: this.resolveShowServiceFeeLine(),
      source: hasDb ? 'database' : 'default',
    };
  }

  resolvePaymentMethod(methodCode: string): StoredPaymentMethod | null {
    const normalized = normalizeMethodCode(methodCode);
    const match = this.resolvePublicPaymentMethods().find(
      (method) => method.methodCode === normalized && method.enabled,
    );
    return match ?? null;
  }

  /** eSIM order create — SePay VIETQR / MegaPay VNPAYQR|ZALOPAY when esimEnabled. */
  resolveEsimPaymentMethod(methodCode: string): StoredPaymentMethod | null {
    const normalized = normalizeMethodCode(methodCode);
    const match = this.resolvePublicPaymentMethods().find(
      (method) => method.methodCode === normalized && this.isMethodEsimArmed(method),
    );
    return match ?? null;
  }

  /** MegaPay method codes armed for eSIM VN (gateway configured + esimEnabled). */
  listEsimMegapayMethodCodes(): string[] {
    return this.mergePaymentMethodsConfig()
      .filter(
        (method) =>
          method.gatewayCode === 'MEGAPAY' &&
          method.esimEnabled === true &&
          isEsimMegapayMethodCode(method.methodCode) &&
          this.isGatewayPubliclyEnabled(
            SETTINGS_KEYS.PAYMENT_MEGAPAY,
            () => this.isMegapayConfigured(),
          ),
      )
      .map((method) => method.methodCode);
  }

  /** SePay method codes armed for eSIM VN (Payment Gateway creds + esimEnabled). */
  listEsimSepayMethodCodes(): string[] {
    const gateway = this.resolveSepayPaymentGateway();
    const pgReady =
      gateway.enabled === true &&
      Boolean(gateway.merchantId?.trim()) &&
      Boolean(gateway.merchantSecretKey?.trim());
    if (!pgReady) return [];
    return this.mergePaymentMethodsConfig()
      .filter(
        (method) =>
          method.gatewayCode === 'SEPAY' &&
          method.esimEnabled === true &&
          isEsimSepayMethodCode(method.methodCode),
      )
      .map((method) => method.methodCode);
  }

  /** True when SePay PG is configured and at least one SePay eSIM method is armed. */
  isSepayEsimArmed(): boolean {
    return this.listEsimSepayMethodCodes().length > 0;
  }

  private isMethodEsimArmed(method: StoredPaymentMethod): boolean {
    if (method.gatewayCode === 'SEPAY') {
      return method.esimEnabled === true && isEsimSepayMethodCode(method.methodCode);
    }
    if (method.gatewayCode === 'PAYPAL') return method.enabled === true;
    if (method.gatewayCode === 'MEGAPAY') {
      return method.esimEnabled === true && isEsimMegapayMethodCode(method.methodCode);
    }
    return false;
  }

  private resolvePublicPaymentMethods(): StoredPaymentMethod[] {
    const megapayOk = this.isGatewayPubliclyEnabled(
      SETTINGS_KEYS.PAYMENT_MEGAPAY,
      () => this.isMegapayConfigured(),
    );
    const sepayOk = this.isGatewayPubliclyEnabled(
      SETTINGS_KEYS.PAYMENT_SEPAY,
      () => this.isSepayConfigured(),
    );
    const methods = this.mergePaymentMethodsConfig().filter((method) => {
      if (method.gatewayCode === 'SEPAY') {
        if (!sepayOk) return false;
        // Retail-enabled OR eSIM-armed VIETQR (even when retail toggle is off).
        if (method.enabled) return true;
        return method.esimEnabled === true && isEsimSepayMethodCode(method.methodCode);
      }
      if (method.gatewayCode === 'MEGAPAY') {
        if (!megapayOk) return false;
        // Retail-enabled OR eSIM-armed VNPAYQR/ZALOPAY (even when retail toggle is off).
        if (method.enabled) return true;
        return method.esimEnabled === true && isEsimMegapayMethodCode(method.methodCode);
      }
      return false;
    });
    const paypal = this.paypalPublicMethod();
    if (paypal) methods.push(paypal);
    return methods;
  }

  /** Shown only when PayPal eSIM checkout is explicitly armed. Default is hidden. */
  private paypalPublicMethod(): StoredPaymentMethod | null {
    const ready = evaluatePaypalCheckoutReady(this.resolvePaypalConfig());
    if (!ready.ok) return null;
    return {
      gatewayCode: 'PAYPAL',
      methodCode: 'PAYPAL',
      displayName: 'PayPal',
      description: 'USD',
      iconUrl: null,
      logoUrl: null,
      settlementType: 'GATEWAY_SETTLEMENT',
      enabled: true,
      percentageFee: 0,
      fixedFee: 0,
    };
  }

  private mergePaymentMethodsConfig(): StoredPaymentMethod[] {
    const stored = this.getStored<{ methods?: Array<Partial<StoredPaymentMethod> & { code?: string; name?: string; gateway?: string }> }>(
      SETTINGS_KEYS.PAYMENT_METHODS,
    );
    const configured = Array.isArray(stored?.methods) ? stored.methods : [];
    const byMethodCode = new Map<string, StoredPaymentMethod>();
    const obsoleteRawCodes = new Set([
      'ATM',
      'VISA',
      'WALLET',
      'MEGAPAY_ATM',
      'MEGAPAY_VISA',
      'MEGAPAY_WALLET',
      'BANK_GATEWAY',
    ]);

    for (const defaults of DEFAULT_PAYMENT_METHODS) {
      byMethodCode.set(defaults.methodCode, { ...defaults });
    }

    for (const item of configured) {
      const rawCode = String(item.methodCode ?? item.code ?? '')
        .trim()
        .toUpperCase();
      if (obsoleteRawCodes.has(rawCode)) {
        continue;
      }
      const normalized = normalizeStoredPaymentMethod(item);
      if (!normalized) continue;
      byMethodCode.set(normalized.methodCode, normalized);
    }

    return DEFAULT_PAYMENT_METHODS.map(
      (defaults) => byMethodCode.get(defaults.methodCode) ?? { ...defaults },
    );
  }

  private isGatewayPubliclyEnabled(
    key: string,
    isConfigured: () => boolean,
  ): boolean {
    if (!isConfigured()) return false;
    if (!this.hasDbSetting(key)) return true;
    const stored = this.getStored<StoredPaymentGateway>(key);
    return Boolean(stored?.enabled);
  }

  getSepayAdminView(): Record<string, unknown> {
    const stored = this.getStored<StoredPaymentGateway>(
      SETTINGS_KEYS.PAYMENT_SEPAY,
    );
    const secrets = this.readSepaySecrets(stored);
    const gateway = this.resolveSepayPaymentGateway();
    let vietQrReady = false;
    try {
      this.resolveSepayConfig();
      vietQrReady = true;
    } catch {
      vietQrReady = false;
    }
    const pgReady = Boolean(
      gateway.merchantId && gateway.merchantSecretKey && gateway.ipnSecretKey,
    );

    return {
      enabled: stored?.enabled ?? false,
      environment: gateway.environment,
      integrationMode: 'legacy_qr' as const,
      merchantId: gateway.merchantId ?? '',
      paymentMethod: gateway.paymentMethod,
      bankAccount: stored?.bankAccount ?? this.configService.get<string>('sepay.bankAccount') ?? '',
      bankCode: stored?.bankCode ?? this.configService.get<string>('sepay.bankCode') ?? '',
      accountName: stored?.accountName ?? this.configService.get<string>('sepay.accountName') ?? '',
      qrTemplate: stored?.qrTemplate ?? this.configService.get<string>('sepay.qrTemplate') ?? 'compact',
      webhookUrl: this.resolveSepayWebhookUrl(stored?.webhookUrl),
      apiKey: this.encryption.maskSecret(secrets.apiKey),
      secretKey: this.encryption.maskSecret(secrets.merchantSecret),
      webhookSecret: this.encryption.maskSecret(secrets.hmacSecret),
      ipnSecret: this.encryption.maskSecret(secrets.ipnSecret),
      configured: vietQrReady,
      pgConfigured: pgReady,
      source: this.hasDbSetting(SETTINGS_KEYS.PAYMENT_SEPAY)
        ? 'database'
        : 'environment',
      effectiveCheckoutHost:
        gateway.environment === 'sandbox'
          ? 'pay-sandbox.sepay.vn'
          : 'pay.sepay.vn',
      runtimeHint:
        'VietQR dùng cho nạp đại lý và cổng dự phòng bán lẻ. Payment Gateway dùng cho eSIM.',
    };
  }

  resolveEsaleConfig(): EsaleConfig {
    const stored = this.getStored<StoredProviderEsale>(
      SETTINGS_KEYS.PROVIDER_ESALE,
    );
    const cardApiUrl =
      stored?.cardApiUrl ??
      this.configService.get<string>('esale.cardApiUrl') ??
      this.configService.get<string>('esale.apiUrl');
    const topupApiUrl =
      stored?.topupApiUrl ??
      this.configService.get<string>('esale.topupApiUrl');
    const agencyCode =
      stored?.agencyCode ??
      this.configService.get<string>('esale.agencyCode') ??
      this.configService.get<string>('esale.partnerId');
    const clientCode =
      stored?.clientCode ?? this.configService.get<string>('esale.clientCode');
    const secretKey =
      (stored?.secretKeyEnc
        ? this.decryptField(stored.secretKeyEnc)
        : undefined) ??
      this.configService.get<string>('esale.secretKey') ??
      this.configService.get<string>('esale.partnerKey');
    const privateKeyPem = normalizePem(
      (stored?.privateKeyEnc
        ? this.decryptField(stored.privateKeyEnc)
        : undefined) ?? this.configService.get<string>('esale.privateKey'),
    );
    const esalePublicKeyPem = normalizePem(
      (stored?.publicKeyEnc
        ? this.decryptField(stored.publicKeyEnc)
        : undefined) ?? this.configService.get<string>('esale.publicKey'),
    );

    if (
      !cardApiUrl ||
      !topupApiUrl ||
      !agencyCode ||
      !clientCode ||
      !secretKey ||
      !privateKeyPem
    ) {
      throw new Error(
        'eSale is not configured. Set ESALE_* env vars or configure in Admin Settings.',
      );
    }

    return {
      environment: stored?.environment ?? 'production',
      cardApiUrl: cardApiUrl.replace(/\/$/, '') + '/',
      topupApiUrl: topupApiUrl.replace(/\/$/, '') + '/',
      agencyCode,
      clientCode,
      secretKey,
      privateKeyPem,
      esalePublicKeyPem,
      timeoutMs:
        stored?.timeoutMs ??
        this.configService.get<number>('esale.timeoutMs') ??
        30_000,
      defaultCardType:
        this.configService.get<string>('esale.defaultCardType') ?? 'Card',
      verifyResponseSignature:
        this.configService.get<boolean>('esale.verifyResponseSignature') ??
        !!esalePublicKeyPem,
    };
  }

  isEsaleConfigured(): boolean {
    try {
      this.resolveEsaleConfig();
      return true;
    } catch {
      return false;
    }
  }

  getEsaleAdminView(): Record<string, unknown> {
    const stored = this.getStored<StoredProviderEsale>(
      SETTINGS_KEYS.PROVIDER_ESALE,
    );
    let config: EsaleConfig | null = null;
    try {
      config = this.resolveEsaleConfig();
    } catch {
      config = null;
    }

    return {
      enabled: stored?.enabled ?? false,
      environment: stored?.environment ?? 'production',
      cardApiUrl: config?.cardApiUrl ?? stored?.cardApiUrl ?? '',
      topupApiUrl: config?.topupApiUrl ?? stored?.topupApiUrl ?? '',
      agencyCode: config?.agencyCode ?? stored?.agencyCode ?? '',
      clientCode: config?.clientCode ?? stored?.clientCode ?? '',
      timeoutMs: config?.timeoutMs ?? stored?.timeoutMs ?? 30_000,
      secretKey: this.encryption.maskSecret(config?.secretKey),
      privateKey: config?.privateKeyPem ? '***********' : undefined,
      publicKey: config?.esalePublicKeyPem ? '***********' : undefined,
      configured: !!config,
      source: this.hasDbSetting(SETTINGS_KEYS.PROVIDER_ESALE)
        ? 'database'
        : 'environment',
    };
  }

  resolveEsimGoCredentials(): { apiKey: string; baseUrl: string } {
    const stored = this.getStored<StoredProviderEsimGo>(SETTINGS_KEYS.PROVIDER_ESIM_GO);
    let storedKey = '';
    if (stored?.apiKeyEnc) {
      try {
        storedKey = this.decryptField(stored.apiKeyEnc)?.trim() ?? '';
      } catch {
        storedKey = '';
      }
    }
    const apiKey = storedKey || (this.configService.get<string>('esimGo.apiKey') ?? '').trim();
    const configuredBase = this.configService.get<string>('esimGo.baseUrl')?.trim() ?? '';
    const baseUrl = configuredBase.startsWith('https://api.esim-go.com')
      ? configuredBase.replace(/\/$/, '')
      : 'https://api.esim-go.com/v2.5';
    return { apiKey, baseUrl };
  }

  getEsimGoAdminView(): Record<string, unknown> {
    const credentials = this.resolveEsimGoCredentials();
    return {
      providerCode: 'ESIM_GO',
      baseUrl: credentials.baseUrl,
      apiKey: this.encryption.maskSecret(credentials.apiKey || undefined),
      configured: credentials.apiKey !== '',
      deprecated: true,
      source: this.hasDbSetting(SETTINGS_KEYS.PROVIDER_ESIM_GO) ? 'database' : 'environment',
    };
  }

  resolveAiraloCredentials(): { clientId: string; clientSecret: string; baseUrl: string } {
    const stored = this.getStored<StoredProviderAiralo>(SETTINGS_KEYS.PROVIDER_AIRALO);
    let clientId = '';
    let clientSecret = '';
    if (stored?.clientIdEnc) {
      try {
        clientId = this.decryptField(stored.clientIdEnc)?.trim() ?? '';
      } catch {
        clientId = '';
      }
    }
    if (stored?.clientSecretEnc) {
      try {
        clientSecret = this.decryptField(stored.clientSecretEnc)?.trim() ?? '';
      } catch {
        clientSecret = '';
      }
    }
    if (!clientId) {
      clientId = (this.configService.get<string>('airalo.clientId') ?? '').trim();
    }
    if (!clientSecret) {
      clientSecret = (this.configService.get<string>('airalo.clientSecret') ?? '').trim();
    }
    const configuredBase =
      stored?.baseUrl?.trim() ||
      this.configService.get<string>('airalo.baseUrl')?.trim() ||
      'https://partners-api.airalo.com';
    const baseUrl = normalizeAiraloBaseUrl(configuredBase);
    return { clientId, clientSecret, baseUrl };
  }

  resolveAiraloAccountMode(): 'sandbox' | 'production' {
    const stored = this.getStored<StoredProviderAiralo>(SETTINGS_KEYS.PROVIDER_AIRALO);
    if (stored?.accountMode === 'production') return 'production';
    if (stored?.accountMode === 'sandbox') return 'sandbox';
    const fromEnv = (this.configService.get<string>('airalo.accountMode') ?? '').trim().toLowerCase();
    return fromEnv === 'production' ? 'production' : 'sandbox';
  }

  resolveAiraloUsdVndRate(): number {
    const stored = this.getStored<StoredProviderAiralo>(SETTINGS_KEYS.PROVIDER_AIRALO);
    const rate = Number(stored?.usdVndRate);
    return Number.isFinite(rate) && rate >= 10_000 ? rate : 26_000;
  }

  getAiraloAdminView(): Record<string, unknown> {
    const credentials = this.resolveAiraloCredentials();
    return {
      providerCode: 'AIRALO',
      apiVersion: 'v2',
      baseUrl: credentials.baseUrl,
      clientId: this.encryption.maskSecret(credentials.clientId || undefined),
      clientSecret: this.encryption.maskSecret(credentials.clientSecret || undefined),
      usdVndRate: this.resolveAiraloUsdVndRate(),
      accountMode: this.resolveAiraloAccountMode(),
      configured: credentials.clientId !== '' && credentials.clientSecret !== '',
      source: this.hasDbSetting(SETTINGS_KEYS.PROVIDER_AIRALO) ? 'database' : 'environment',
    };
  }

  resolvePaypalConfig(): {
    esimEnabled: boolean;
    clientId: string;
    clientSecret: string;
    webhookId: string;
    mode: 'sandbox' | 'live';
  } {
    const stored = this.getStored<StoredPaymentPaypal>(SETTINGS_KEYS.PAYMENT_PAYPAL);
    let clientId = '';
    let clientSecret = '';
    let webhookId = '';
    if (stored?.clientIdEnc) {
      try {
        clientId = this.decryptField(stored.clientIdEnc)?.trim() ?? '';
      } catch {
        clientId = '';
      }
    }
    if (stored?.clientSecretEnc) {
      try {
        clientSecret = this.decryptField(stored.clientSecretEnc)?.trim() ?? '';
      } catch {
        clientSecret = '';
      }
    }
    if (!clientId) {
      clientId = (this.configService.get<string>('paypal.clientId') ?? '').trim();
    }
    if (!clientSecret) {
      clientSecret = (this.configService.get<string>('paypal.clientSecret') ?? '').trim();
    }
    if (stored?.webhookIdEnc) {
      try {
        webhookId = this.decryptField(stored.webhookIdEnc)?.trim() ?? '';
      } catch {
        webhookId = '';
      }
    }
    if (!webhookId) {
      webhookId = (this.configService.get<string>('paypal.webhookId') ?? '').trim();
    }
    const modeFromStore = stored?.mode === 'live' ? 'live' : stored?.mode === 'sandbox' ? 'sandbox' : null;
    const modeFromEnv = this.configService.get<string>('paypal.mode') === 'live' ? 'live' : 'sandbox';
    const mode = modeFromStore ?? modeFromEnv;
    // ENV is the hard kill switch (production-env.rules). DB cannot arm PayPal eSIM alone.
    const envArmed = this.configService.get<boolean>('paypal.esimEnabled') === true;
    const storeArmed =
      typeof stored?.esimEnabled === 'boolean'
        ? stored.esimEnabled === true
        : false;
    const esimEnabled = envArmed && storeArmed;
    return { esimEnabled, clientId, clientSecret, webhookId, mode };
  }

  getPaypalAdminView(): Record<string, unknown> {
    const config = this.resolvePaypalConfig();
    const stored = this.getStored<StoredPaymentPaypal>(SETTINGS_KEYS.PAYMENT_PAYPAL);
    const system = this.resolveSystemConfig();
    const sale = evaluateEsimSale(
      esimSaleFlagsFromRuntime(
        (key) => this.configService.get(key),
        system.customerEsimEnabled === true,
      ),
    );
    const connectionStatus = paypalCredentialStatus({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      webhookId: config.webhookId,
      lastProbeOk: stored?.lastProbe ? stored.lastProbe.ok : null,
    });
    return {
      gatewayCode: 'PAYPAL',
      esimEnabled: config.esimEnabled === true,
      mode: config.mode,
      environmentLabel: config.mode === 'live' ? 'LIVE' : 'SANDBOX',
      clientId: this.encryption.maskSecret(config.clientId || undefined),
      clientSecret: this.encryption.maskSecret(config.clientSecret || undefined),
      webhookId: this.encryption.maskSecret(config.webhookId || undefined),
      configured: connectionStatus === 'CONFIGURED',
      connectionStatus,
      liveReady:
        config.mode === 'live' &&
        config.clientId !== '' &&
        config.clientSecret !== '' &&
        config.webhookId !== '',
      paypalEsimEnabled: config.esimEnabled === true,
      customerEsimEnabled: system.customerEsimEnabled === true,
      salesOpen: sale.ok === true,
      flagChangeSupported: false,
      source: this.hasDbSetting(SETTINGS_KEYS.PAYMENT_PAYPAL) ? 'database' : 'environment',
      note: 'Chỉ dùng cho eSIM quốc tế (USD). Không áp dụng thẻ game / nạp cước. Ba cờ bán không đổi từ trang này.',
    };
  }

  resolveSmtpConfig(): ResolvedSmtpConfig | null {
    const stored = this.getStored<StoredSmtp>(SETTINGS_KEYS.SMTP);
    const host = stored?.host ?? this.configService.get<string>('smtp.host');
    if (!host) return null;

    const port =
      stored?.port ?? this.configService.get<number>('smtp.port') ?? 587;
    const user = stored?.username ?? this.configService.get<string>('smtp.user');
    const pass =
      (stored?.passwordEnc
        ? this.decryptField(stored.passwordEnc)
        : undefined) ?? this.configService.get<string>('smtp.pass');
    const from =
      stored?.from ??
      this.configService.get<string>('smtp.from') ??
      this.configService.get<string>('smtp.fromEmail') ??
      'noreply@cardon.vn';
    const fromName =
      stored?.fromName ?? this.configService.get<string>('smtp.fromName');
    const secure =
      stored?.secure ??
      this.configService.get<boolean>('smtp.secure') ??
      false;

    return { host, port, user, pass, from, fromName, secure };
  }

  getSmtpAdminView(): Record<string, unknown> {
    const stored = this.getStored<StoredSmtp>(SETTINGS_KEYS.SMTP);
    let resolved: ResolvedSmtpConfig | null = null;
    try {
      resolved = this.resolveSmtpConfig();
    } catch {
      resolved = null;
    }

    return {
      enabled: stored?.enabled ?? !!resolved,
      host: resolved?.host ?? stored?.host ?? '',
      port: resolved?.port ?? stored?.port ?? 587,
      username: resolved?.user ?? stored?.username ?? '',
      password: this.encryption.maskSecret(resolved?.pass),
      from: resolved?.from ?? stored?.from ?? '',
      fromName: resolved?.fromName ?? stored?.fromName ?? '',
      secure: resolved?.secure ?? stored?.secure ?? false,
      configured: !!resolved,
      source: this.hasDbSetting(SETTINGS_KEYS.SMTP) ? 'database' : 'environment',
    };
  }

  resolveSystemConfig(): StoredSystem {
    const stored = this.getStored<StoredSystem>(SETTINGS_KEYS.SYSTEM);
    const envMode = this.configService.get<string>('agent.registrationMode');
    const allowedModes = ['INVITE_ONLY', 'PUBLIC_APPROVAL', 'DISABLED'] as const;
    const agentRegistrationMode =
      envMode && (allowedModes as readonly string[]).includes(envMode)
        ? (envMode as (typeof allowedModes)[number])
        : (stored?.agentRegistrationMode ?? 'INVITE_ONLY');

    return {
      siteName: stored?.siteName ?? 'CardOn.vn',
      publicUrl:
        stored?.publicUrl ?? this.configService.get<string>('appPublicUrl') ?? '',
      providerLowBalanceThreshold:
        stored?.providerLowBalanceThreshold ??
        this.configService.get<number>('provider.lowBalanceThreshold') ??
        500_000,
      agentLowBalanceThreshold:
        stored?.agentLowBalanceThreshold ??
        this.configService.get<number>('agent.lowBalanceThreshold') ??
        100_000,
      agentRegistrationMode,
      customerTopupEnabled: stored?.customerTopupEnabled ?? false,
      customerDataEnabled: stored?.customerDataEnabled ?? false,
      customerEsimEnabled: stored?.customerEsimEnabled === true,
      esimMaxChargeAmountVnd: stored?.esimMaxChargeAmountVnd,
      esimMaxChargeAmountUsd: stored?.esimMaxChargeAmountUsd,
      auditLogRetentionDays:
        stored?.auditLogRetentionDays ?? AUDIT_LOG_RETENTION_DAYS_DEFAULT,
      agentDepositMinAmount:
        stored?.agentDepositMinAmount ??
        this.configService.get<number>('agent.depositMinAmount') ??
        5_000_000,
      agentDepositMaxAmount:
        stored?.agentDepositMaxAmount ??
        this.configService.get<number>('agent.depositMaxAmount') ??
        300_000_000,
    };
  }

  /** Effective per-transaction agent deposit limits (VND integers). */
  resolveAgentDepositLimits(): { minAmount: number; maxAmount: number } {
    const system = this.resolveSystemConfig();
    let minAmount = Math.floor(Number(system.agentDepositMinAmount ?? 5_000_000));
    let maxAmount = Math.floor(Number(system.agentDepositMaxAmount ?? 300_000_000));
    if (!Number.isFinite(minAmount) || minAmount < 10_000) minAmount = 10_000;
    if (!Number.isFinite(maxAmount) || maxAmount > 500_000_000) {
      maxAmount = 500_000_000;
    }
    if (maxAmount < minAmount) {
      maxAmount = minAmount;
    }
    return { minAmount, maxAmount };
  }

  getSystemAdminView(): Record<string, unknown> {
    const resolved = this.resolveSystemConfig();
    const chargeLimits = this.resolveEsimChargeLimits();
    const salesOpen =
      evaluateEsimSale(
        esimSaleFlagsFromRuntime(
          (key) => this.configService.get(key),
          resolved.customerEsimEnabled === true,
        ),
      ).ok === true;
    return {
      ...resolved,
      envEsimEnabled: this.configService.get<boolean>('esim.enabled') === true,
      salesOpen,
      esimMaxChargeAmountVnd: chargeLimits.maxVnd,
      esimMaxChargeAmountUsd: chargeLimits.maxUsd,
      source: this.hasDbSetting(SETTINGS_KEYS.SYSTEM) ? 'database' : 'environment',
    };
  }

  /**
   * Sanitized eSIM per-order charge ceilings. Invalid/missing → defaults (never silent 0).
   * Explicit 0 remains 0 (limit off for that currency setting).
   */
  resolveEsimChargeLimits(): { maxVnd: number; maxUsd: number } {
    const system = this.resolveSystemConfig();
    return resolveEsimChargeLimitConfig({
      esimMaxChargeAmountVnd: system.esimMaxChargeAmountVnd,
      esimMaxChargeAmountUsd: system.esimMaxChargeAmountUsd,
    });
  }

  resolveOrderConfig(): StoredOrder {
    const stored = this.getStored<StoredOrder>(SETTINGS_KEYS.ORDER);
    return {
      guestMaxOrderAmount: stored?.guestMaxOrderAmount ?? 0,
      customerMaxOrderAmount: stored?.customerMaxOrderAmount ?? 0,
    };
  }

  getOrderAdminView(): Record<string, unknown> {
    return {
      ...this.resolveOrderConfig(),
      source: this.hasDbSetting(SETTINGS_KEYS.ORDER) ? 'database' : 'environment',
    };
  }

  resolveTelegramConfig(): StoredTelegram | null {
    const stored = this.getStored<StoredTelegram>(SETTINGS_KEYS.TELEGRAM);
    if (!stored?.enabled) return null;
    const token = stored.botTokenEnc
      ? this.decryptField(stored.botTokenEnc)
      : this.configService.get<string>('telegram.botToken');
    const chatId = stored.chatId ?? this.configService.get<string>('telegram.chatId');
    if (!token || !chatId) return null;
    return { enabled: true, botTokenEnc: token, chatId };
  }

  getTelegramAdminView(): Record<string, unknown> {
    const stored = this.getStored<StoredTelegram>(SETTINGS_KEYS.TELEGRAM) ?? {};
    const token = stored.botTokenEnc
      ? this.decryptField(stored.botTokenEnc)
      : undefined;
    return {
      enabled: stored.enabled ?? false,
      chatId: stored.chatId ?? '',
      botToken: this.encryption.maskSecret(token),
      source: this.hasDbSetting(SETTINGS_KEYS.TELEGRAM) ? 'database' : 'environment',
    };
  }

  /**
   * Resolve Turnstile for runtime verify / public widget.
   * DB fields win when present; otherwise ENV fallback (KeyOn-style hybrid).
   */
  resolveTurnstile(): {
    enabled: boolean;
    siteKey: string;
    secretKey: string;
    allowedHostnames: string;
    source: 'database' | 'environment' | 'mixed' | 'none';
    ready: boolean;
  } {
    const stored = this.getStored<StoredTurnstile>(SETTINGS_KEYS.TURNSTILE) ?? {};
    const hasDb = this.hasDbSetting(SETTINGS_KEYS.TURNSTILE);
    const adminSite = (stored.siteKey ?? '').trim();
    const adminSecret = stored.secretKeyEnc
      ? (this.decryptField(stored.secretKeyEnc)?.trim() ?? '')
      : '';
    const envEnabled = this.configService.get<boolean>('turnstile.enabled') === true;
    const envSite = (this.configService.get<string>('turnstile.siteKey') ?? '').trim()
      || (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim()
      || (process.env.WEB_NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '').trim();
    const envSecret = (this.configService.get<string>('turnstile.secretKey') ?? '').trim();
    const envHosts = (this.configService.get<string>('turnstile.allowedHostnames') ?? '').trim();

    const siteKey = adminSite || envSite;
    const secretKey = adminSecret || envSecret;
    const allowedHostnames = (stored.allowedHostnames ?? '').trim() || envHosts;
    const enabled = hasDb ? stored.enabled === true : envEnabled;

    const fromAdmin = Boolean(adminSite || adminSecret || hasDb);
    const fromEnv = Boolean(envSite || envSecret || envEnabled);
    let source: 'database' | 'environment' | 'mixed' | 'none' = 'none';
    if (fromAdmin && fromEnv) source = 'mixed';
    else if (fromAdmin) source = 'database';
    else if (fromEnv) source = 'environment';

    return {
      enabled,
      siteKey,
      secretKey,
      allowedHostnames,
      source,
      ready: Boolean(enabled && siteKey && secretKey),
    };
  }

  getTurnstileAdminView(): Record<string, unknown> {
    const stored = this.getStored<StoredTurnstile>(SETTINGS_KEYS.TURNSTILE) ?? {};
    const resolved = this.resolveTurnstile();
    const secretConfigured = Boolean(
      stored.secretKeyEnc || (this.configService.get<string>('turnstile.secretKey') ?? '').trim(),
    );
    return {
      enabled: resolved.enabled,
      siteKey: stored.siteKey ?? resolved.siteKey ?? '',
      secretKey: this.encryption.maskSecret(
        stored.secretKeyEnc ? this.decryptField(stored.secretKeyEnc) : undefined,
      ),
      secretConfigured,
      allowedHostnames:
        (stored.allowedHostnames ?? '').trim() ||
        (this.configService.get<string>('turnstile.allowedHostnames') ?? ''),
      ready: resolved.ready,
      source: this.hasDbSetting(SETTINGS_KEYS.TURNSTILE)
        ? resolved.source === 'mixed'
          ? 'mixed'
          : 'database'
        : resolved.source === 'none'
          ? 'environment'
          : resolved.source,
    };
  }

  /** Public storefront — site key only when enabled+configured. Never secret. */
  getTurnstilePublicClient(): { enabled: boolean; siteKey: string | null } {
    const resolved = this.resolveTurnstile();
    if (!resolved.ready) return { enabled: false, siteKey: null };
    return { enabled: true, siteKey: resolved.siteKey };
  }

  resolvePaymentRuntime(): StoredPaymentRuntime {
    return { defaultGateway: this.resolveDefaultPaymentGateway() };
  }

  resolveDefaultPaymentGateway(): MvpPaymentGatewayCode {
    const ordered = this.resolveOrderedPaymentGateways().filter((g) => g.enabled);
    return ordered[0]?.code ?? DEFAULT_PAYMENT_GATEWAY;
  }

  resolveOrderedPaymentGateways(): Array<{
    code: MvpPaymentGatewayCode;
    label: string;
    priority: number;
    enabled: boolean;
    displayName: string;
  }> {
    return MVP_PAYMENT_GATEWAYS.map((gateway) => {
      const runtime = this.resolvePaymentGatewayRuntime(gateway.code);
      return {
        code: gateway.code,
        label: gateway.label,
        priority: runtime.priority ?? DEFAULT_PAYMENT_GATEWAY_RUNTIME[gateway.code].priority ?? 99,
        enabled: Boolean(runtime.enabled),
        displayName: runtime.displayName ?? gateway.label,
      };
    }).sort((a, b) => a.priority - b.priority);
  }

  /** Enabled gateways sorted by priority ASC — lowest priority number is tried first. */
  resolvePaymentGatewaySelectionOrder(): MvpPaymentGatewayCode[] {
    return this.resolveOrderedPaymentGateways()
      .filter((gateway) => gateway.enabled)
      .map((gateway) => gateway.code);
  }

  resolvePaymentStrategy(): StoredPaymentStrategy {
    return {
      defaultGateway: this.resolveDefaultPaymentGateway(),
    };
  }

  private resolveLegacyGatewayPriority(code: MvpPaymentGatewayCode): number | null {
    const strategy = this.getStored<StoredPaymentStrategy>(SETTINGS_KEYS.PAYMENT_STRATEGY);
    if (strategy?.primaryGateway) {
      if (code === strategy.primaryGateway) return 1;
      if (code === strategy.failoverGateway) return 2;
      return code === strategy.primaryGateway ? 1 : 2;
    }

    const legacy = this.getStored<StoredPaymentRuntime>(SETTINGS_KEYS.PAYMENT_RUNTIME);
    const legacyGateway = legacy?.defaultGateway;
    if (legacyGateway === 'MEGAPAY' || legacyGateway === 'SEPAY') {
      return code === legacyGateway ? 1 : 2;
    }

    return null;
  }

  resolvePaymentGatewayRuntime(code: MvpPaymentGatewayCode): StoredPaymentGatewayRuntime {
    const key =
      code === 'MEGAPAY'
        ? SETTINGS_KEYS.PAYMENT_GATEWAY_MEGAPAY
        : SETTINGS_KEYS.PAYMENT_GATEWAY_SEPAY;
    const stored = this.getStored<StoredPaymentGatewayRuntime>(key);
    const defaults = DEFAULT_PAYMENT_GATEWAY_RUNTIME[code];
    const credentials =
      code === 'MEGAPAY'
        ? this.getStored<StoredPaymentGateway>(SETTINGS_KEYS.PAYMENT_MEGAPAY)
        : this.getStored<StoredPaymentGateway>(SETTINGS_KEYS.PAYMENT_SEPAY);
    const legacyPriority = this.resolveLegacyGatewayPriority(code);
    const priority =
      stored?.priority != null && stored.priority > 0
        ? stored.priority
        : legacyPriority ?? defaults.priority ?? 99;

    return {
      ...defaults,
      ...stored,
      priority,
      enabled: resolveGatewayEnabled(stored?.enabled, credentials?.enabled, defaults.enabled),
    };
  }

  getPaymentStrategyAdminView(): Record<string, unknown> {
    const ordered = this.resolveOrderedPaymentGateways();
    const gateways = ordered.map((gateway) => ({
      code: gateway.code,
      label: gateway.label,
      priority: gateway.priority,
      enabled: gateway.enabled,
      displayName: gateway.displayName,
      runtime: {
        ...this.resolvePaymentGatewayRuntime(gateway.code),
        source: this.hasDbSetting(
          gateway.code === 'MEGAPAY'
            ? SETTINGS_KEYS.PAYMENT_GATEWAY_MEGAPAY
            : SETTINGS_KEYS.PAYMENT_GATEWAY_SEPAY,
        )
          ? 'database'
          : 'environment',
      },
    }));

    return {
      defaultGateway: this.resolveDefaultPaymentGateway(),
      gateways,
      selectionOrder: this.resolvePaymentGatewaySelectionOrder(),
      source: this.hasDbSetting(SETTINGS_KEYS.PAYMENT_STRATEGY)
        ? 'database'
        : this.hasDbSetting(SETTINGS_KEYS.PAYMENT_RUNTIME)
          ? 'database'
          : 'environment',
    };
  }

  getPaymentGatewayRuntimeAdminView(code: MvpPaymentGatewayCode): Record<string, unknown> {
    const key =
      code === 'MEGAPAY'
        ? SETTINGS_KEYS.PAYMENT_GATEWAY_MEGAPAY
        : SETTINGS_KEYS.PAYMENT_GATEWAY_SEPAY;
    return {
      code,
      ...this.resolvePaymentGatewayRuntime(code),
      source: this.hasDbSetting(key) ? 'database' : 'environment',
    };
  }

  getPaymentRuntimeAdminView(): Record<string, unknown> {
    return {
      defaultGateway: this.resolveDefaultPaymentGateway(),
      source: this.hasDbSetting(SETTINGS_KEYS.PAYMENT_STRATEGY)
        ? 'database'
        : this.hasDbSetting(SETTINGS_KEYS.PAYMENT_RUNTIME)
          ? 'database'
          : 'environment',
    };
  }

  private resolveSepayWebhookUrl(stored?: string): string {
    const saved = stored?.trim() ?? '';
    const publicUrl = (
      this.configService.get<string>('appPublicUrl') ??
      this.getStored<{ publicUrl?: string }>(SETTINGS_KEYS.SYSTEM)?.publicUrl ??
      ''
    ).replace(/\/$/, '');
    const computed = publicUrl
      ? `${publicUrl}/api/v1/payments/webhook/sepay`
      : '';
    if (!saved) return computed;
    const runningLocal = /localhost|127\.0\.0\.1/i.test(publicUrl);
    if (runningLocal && /cardon\.vn/i.test(saved)) {
      return computed || saved;
    }
    return saved;
  }

  private buildMegapayCallbackUrl(): string {
    const publicUrl = this.configService.get<string>('appPublicUrl');
    const apiPrefix = this.configService.get<string>('app.apiPrefix') ?? 'api/v1';
    if (!publicUrl) {
      throw new Error(
        'MEGAPAY_CALLBACK_URL or APP_PUBLIC_URL must be set for MegaPay callback_url',
      );
    }
    return `${publicUrl.replace(/\/$/, '')}/${apiPrefix}/payments/webhook/megapay`;
  }

  resolveMaintenanceConfig(): StoredMaintenance & { mode: MaintenanceMode } {
    const stored = this.getStored<StoredMaintenance>(SETTINGS_KEYS.MAINTENANCE);
    const defaults = createDefaultMaintenanceConfig();
    const mode = (stored?.mode ?? defaults.mode ?? 'OFF') as MaintenanceMode;
    return {
      ...defaults,
      ...stored,
      mode,
      modules: { ...DEFAULT_MAINTENANCE_MODULES, ...defaults.modules, ...stored?.modules },
      banner: { ...defaults.banner, ...stored?.banner },
      schedule: { ...defaults.schedule, ...stored?.schedule },
      partner: { ...defaults.partner, ...stored?.partner },
      customerPage: { ...defaults.customerPage, ...stored?.customerPage },
      history: stored?.history ?? [],
    };
  }

  mergeMaintenanceConfig(partial: Partial<StoredMaintenance>): StoredMaintenance & { mode: MaintenanceMode } {
    const current = this.resolveMaintenanceConfig();
    const next = {
      ...current,
      ...partial,
      modules: { ...current.modules, ...partial.modules },
      banner: { ...current.banner, ...partial.banner },
      schedule: { ...current.schedule, ...partial.schedule },
      partner: { ...current.partner, ...partial.partner },
      customerPage: { ...current.customerPage, ...partial.customerPage },
    };
    this.cache.set(SETTINGS_KEYS.MAINTENANCE, next);
    return next;
  }

  getMaintenanceAdminView(): Record<string, unknown> {
    const resolved = this.resolveMaintenanceConfig();
    return {
      ...resolved,
      source: this.hasDbSetting(SETTINGS_KEYS.MAINTENANCE) ? 'database' : 'environment',
    };
  }
}

const DEAD_AIRALO_HOSTS = new Set(['sandbox-partners-api.airalo.com']);
const DEFAULT_AIRALO_BASE_URL = 'https://partners-api.airalo.com';

/** Retired sandbox hostname no longer resolves. Sandbox is now an Airalo account mode. */
export function normalizeAiraloBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/$/, '');
  try {
    const host = new URL(trimmed).hostname.toLowerCase();
    if (DEAD_AIRALO_HOSTS.has(host)) return DEFAULT_AIRALO_BASE_URL;
  } catch {
    return DEFAULT_AIRALO_BASE_URL;
  }
  return trimmed || DEFAULT_AIRALO_BASE_URL;
}

export function isRetiredAiraloSandboxHost(value: string): boolean {
  try {
    return DEAD_AIRALO_HOSTS.has(new URL(value.trim()).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Runtime enabled AND credential toggle (Admin off MegaPay/SePay credentials forces gateway off). */
function resolveGatewayEnabled(
  storedEnabled: boolean | undefined,
  credentialsEnabled: boolean | undefined,
  defaultEnabled: boolean | undefined,
): boolean {
  if (credentialsEnabled === false) return false;
  if (storedEnabled !== undefined) return Boolean(storedEnabled);
  if (credentialsEnabled !== undefined) return Boolean(credentialsEnabled);
  return Boolean(defaultEnabled);
}
