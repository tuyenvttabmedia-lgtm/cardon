import { Injectable, Logger } from '@nestjs/common';
import { TelegramNotificationService } from '../../notification/providers/telegram-notification.service';
import { SettingsStoreService } from '../../settings/services/settings-store.service';

const ALERT_COOLDOWN_MS = 30 * 60 * 1000;

@Injectable()
export class EInvoiceAlertService {
  private readonly logger = new Logger(EInvoiceAlertService.name);
  private readonly lastSent = new Map<string, number>();

  constructor(
    private readonly settingsStore: SettingsStoreService,
    private readonly telegram: TelegramNotificationService,
  ) {}

  async alert(key: string, text: string): Promise<void> {
    this.logger.warn(`[einvoice] ${text}`);
    const last = this.lastSent.get(key) ?? 0;
    if (Date.now() - last < ALERT_COOLDOWN_MS) return;
    this.lastSent.set(key, Date.now());
    const config = this.settingsStore.resolveTelegramConfig();
    if (!config?.botTokenEnc || !config.chatId) return;
    await this.telegram.sendMessage(config.botTokenEnc, config.chatId, `🧾 <b>Hóa đơn MISA</b>\n${escapeHtml(text)}`);
  }
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
