import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditTargetType, Prisma } from '@prisma/client';
import { AuditService } from '../../auth/audit.service';
import { SETTINGS_AUDIT_ACTION } from '../../settings/entities/settings.constants';
import { SettingsRepository } from '../../settings/repositories/settings.repository';
import { SettingsEncryptionService } from '../../settings/services/settings-encryption.service';
import { SettingsStoreService } from '../../settings/services/settings-store.service';
import { UpdateEInvoiceSettingsDto } from '../dto/einvoice.dto';
import {
  EINVOICE_LINES,
  EINVOICE_SETTINGS_KEY,
  EInvoiceLineConfig,
  ResolvedEInvoiceSettings,
  StoredEInvoiceSettings,
  missingCredentialFields,
  resolveEInvoiceSettings,
} from '../entities/einvoice-settings';

const EINVOICE_PAUSE_KEY = 'state.einvoice.pause';
const EINVOICE_RECONCILE_KEY = 'state.einvoice.reconcile';

export interface EInvoicePauseState {
  paused: boolean;
  until: string | null;
  reason: string | null;
}

/**
 * Reads settings straight from system_settings on every call: the worker process
 * has its own SettingsStore cache and would not see admin edits made via the API.
 */
@Injectable()
export class EInvoiceSettingsService {
  constructor(
    private readonly repository: SettingsRepository,
    private readonly encryption: SettingsEncryptionService,
    private readonly audit: AuditService,
    private readonly store: SettingsStoreService,
  ) {}

  async getStored(): Promise<StoredEInvoiceSettings> {
    const row = await this.repository.findByKey(EINVOICE_SETTINGS_KEY);
    return (row?.value as StoredEInvoiceSettings | null) ?? {};
  }

  async resolve(): Promise<ResolvedEInvoiceSettings> {
    return resolveEInvoiceSettings(await this.getStored(), (enc) => this.decrypt(enc));
  }

  /** Pause lives in the DB because the worker sets it and the API (admin) reads/clears it. */
  async getPause(): Promise<EInvoicePauseState> {
    const row = await this.repository.findByKey(EINVOICE_PAUSE_KEY);
    const value = row?.value as { until?: string; reason?: string } | null;
    const until = value?.until ? Date.parse(value.until) : 0;
    return until > Date.now()
      ? { paused: true, until: new Date(until).toISOString(), reason: value?.reason ?? null }
      : { paused: false, until: null, reason: null };
  }

  async setPause(until: Date, reason: string): Promise<void> {
    await this.repository.upsert(EINVOICE_PAUSE_KEY, { until: until.toISOString(), reason: reason.slice(0, 500) });
  }

  async clearPause(): Promise<void> {
    await this.repository.upsert(EINVOICE_PAUSE_KEY, {});
  }

  async getReconcileStamp(): Promise<string | null> {
    const row = await this.repository.findByKey(EINVOICE_RECONCILE_KEY);
    const value = row?.value as { date?: string } | null;
    return value?.date ?? null;
  }

  async setReconcileStamp(date: string): Promise<void> {
    await this.repository.upsert(EINVOICE_RECONCILE_KEY, { date });
  }

  async getAdminView() {
    const stored = await this.getStored();
    const resolved = resolveEInvoiceSettings(stored, (enc) => this.decrypt(enc));
    return {
      enabled: resolved.enabled,
      dryRun: resolved.dryRun,
      issueMode: resolved.issueMode,
      baseUrl: resolved.baseUrl,
      clientId: resolved.clientId,
      clientSecret: this.encryption.maskSecret(resolved.clientSecret || undefined),
      clientSecretConfigured: resolved.clientSecret !== '',
      taxCode: resolved.taxCode,
      username: resolved.username,
      password: this.encryption.maskSecret(resolved.password || undefined),
      passwordConfigured: resolved.password !== '',
      signType: resolved.signType,
      invSeries: resolved.invSeries,
      invTemplateNo: resolved.invTemplateNo,
      sendEmail: resolved.sendEmail,
      showOrderCode: resolved.showOrderCode,
      buyerFullName: resolved.buyerFullName,
      paymentMethodName: resolved.paymentMethodName,
      startFrom: resolved.startFrom,
      lines: resolved.lines,
      missing: missingCredentialFields(resolved),
    };
  }

  async update(adminId: string, dto: UpdateEInvoiceSettingsDto) {
    const current = await this.getStored();
    const lines: StoredEInvoiceSettings['lines'] = { ...(current.lines ?? {}) };
    for (const line of EINVOICE_LINES) {
      const patch = dto.lines?.[line];
      if (patch) {
        lines[line] = { ...(lines[line] ?? {}), ...stripUndefined(patch) } as Partial<EInvoiceLineConfig>;
      }
    }

    const enabled = dto.enabled ?? current.enabled ?? false;
    const issueMode = dto.issueMode ?? current.issueMode ?? 'DRAFT';
    const invTemplateNo = dto.invTemplateNo !== undefined ? dto.invTemplateNo.trim() : current.invTemplateNo;
    if (issueMode === 'PUBLISH' && !String(invTemplateNo ?? '').trim()) {
      throw new BadRequestException('Phát hành thật cần mẫu số InvTemplateNo (thường là 1). Giữ chế độ chỉ tạo nháp cho đến khi điền mẫu số.');
    }
    const next: StoredEInvoiceSettings = {
      ...current,
      enabled,
      dryRun: dto.dryRun ?? current.dryRun ?? true,
      issueMode,
      baseUrl: dto.baseUrl !== undefined ? dto.baseUrl.trim() : current.baseUrl,
      clientId: dto.clientId !== undefined ? dto.clientId.trim() : current.clientId,
      clientSecretEnc: this.mergeSecret(dto.clientSecret, current.clientSecretEnc),
      taxCode: dto.taxCode !== undefined ? dto.taxCode.trim() : current.taxCode,
      username: dto.username !== undefined ? dto.username.trim() : current.username,
      passwordEnc: this.mergeSecret(dto.password, current.passwordEnc),
      signType: dto.signType ?? current.signType ?? 2,
      invSeries: dto.invSeries !== undefined ? dto.invSeries.trim().toUpperCase() : current.invSeries,
      invTemplateNo,
      sendEmail: dto.sendEmail ?? current.sendEmail ?? true,
      showOrderCode: dto.showOrderCode ?? current.showOrderCode ?? true,
      buyerFullName: dto.buyerFullName !== undefined ? dto.buyerFullName.trim() : current.buyerFullName,
      paymentMethodName:
        dto.paymentMethodName !== undefined ? dto.paymentMethodName.trim() : current.paymentMethodName,
      startFrom: this.nextStartFrom(dto.startFrom, current.startFrom, enabled),
      lines,
    };

    await this.repository.upsert(EINVOICE_SETTINGS_KEY, next as Prisma.InputJsonValue);
    await this.store.reload();
    await this.audit.recordEvent({
      actorId: adminId,
      action: SETTINGS_AUDIT_ACTION,
      targetType: AuditTargetType.USER,
      targetId: adminId,
      metadata: {
        settingKey: EINVOICE_SETTINGS_KEY,
        updatedFields: Object.keys(dto),
        enabled: next.enabled,
        dryRun: next.dryRun,
        issueMode: next.issueMode,
        startFrom: next.startFrom ?? null,
      },
    });
    return this.getAdminView();
  }

  /** Admin may schedule the cut-over; otherwise the first switch-on fixes it. */
  private nextStartFrom(requested: string | undefined, current: string | undefined, enabled: boolean) {
    if (requested) return new Date(requested).toISOString();
    const kept = requested === '' ? undefined : current;
    return kept ?? (enabled ? new Date().toISOString() : undefined);
  }

  async recordAction(adminId: string, orderId: string, action: string, metadata: Record<string, unknown>): Promise<void> {
    await this.audit.recordEvent({
      actorId: adminId,
      action: `EINVOICE_${action}`,
      targetType: AuditTargetType.ORDER,
      targetId: orderId,
      metadata,
    });
  }

  private mergeSecret(plain: string | undefined, currentEnc: string | undefined): string | undefined {
    if (plain === undefined) return currentEnc;
    const trimmed = plain.trim();
    if (!trimmed || /^\*{8}/.test(trimmed)) return currentEnc;
    return this.encryption.encrypt(trimmed);
  }

  private decrypt(enc?: string): string | undefined {
    if (!enc) return undefined;
    try {
      return this.encryption.decrypt(enc);
    } catch {
      return undefined;
    }
  }
}

function stripUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}
