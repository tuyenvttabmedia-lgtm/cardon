import { Controller, Get } from '@nestjs/common';
import { SettingsStoreService } from '../../settings/services/settings-store.service';

@Controller('payment-methods')
export class PaymentMethodsController {
  constructor(private readonly settingsStore: SettingsStoreService) {}

  @Get()
  listPaymentMethods() {
    return {
      methods: this.settingsStore.getPublicPaymentMethods(),
      /** Retail only. eSIM clients must ignore this for charge amounts. */
      feeBearerMode: this.settingsStore.resolvePaymentFeeBearerMode(),
      /** Display-only: storefront shows «Phí dịch vụ» when sell > face. Default false. */
      showServiceFeeLine: this.settingsStore.resolveShowServiceFeeLine(),
    };
  }
}
