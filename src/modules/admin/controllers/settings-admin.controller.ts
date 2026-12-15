import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  SystemActivityEventCategory,
  SystemActivityEventType,
  SystemActivitySeverity,
  SystemActivitySource,
  SystemAuditAction,
  SystemAuditResource,
  UserRole,
} from '@prisma/client';
import { Request } from 'express';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { Audit } from '../../audit-log/decorators/audit.decorator';
import { AuditSnapshotKey } from '../../audit-log/entities/audit-log.constants';
import { ActivityEventDispatcher } from '../../activity-event/activity-event-dispatcher.service';
import { activityContextFromRequest } from '../../activity-log/utils/activity-context.util';
import { SettingsStoreService } from '../../settings/services/settings-store.service';
import {
  TestSmtpDto,
  UpdatePaymentGatewayDto,
  UpdatePaymentMethodsDto,
  UpdatePaymentFeeBearerDto,
  UpdatePaymentRuntimeDto,
  UpdatePaymentStrategyDto,
  UpdatePaymentGatewayRuntimeDto,
  UpdateProviderEsaleDto,
  UpdateProviderAiraloDto,
  UpdateAiraloPackageLifecycleDto,
  UpdatePaymentPaypalDto,
  UpdateProviderEsimGoDto,
  UpdateSmtpSettingsDto,
  UpdateSystemSettingsDto,
  UpdateOrderSettingsDto,
  UpdateTelegramSettingsDto,
  UpdateTurnstileSettingsDto,
  CreateFxRateDto,
} from '../dto/settings.dto';
import { SettingsAdminService } from '../services/settings-admin.service';
import { FxRateService } from '../../fx/fx-rate.service';

@Controller('admin/settings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPER_ADMIN)
export class SettingsAdminController {
  constructor(
    private readonly settingsAdminService: SettingsAdminService,
    private readonly activityDispatcher: ActivityEventDispatcher,
    private readonly settingsStore: SettingsStoreService,
    private readonly fxRates: FxRateService,
  ) {}

  @Get('fx-rates')
  listFxRates() {
    return this.fxRates.list();
  }

  @Post('fx-rates')
  @Audit({ resource: SystemAuditResource.PRICING, action: SystemAuditAction.CREATE, resourceName: 'fx-rate' })
  createFxRate(@Body() dto: CreateFxRateDto) {
    return this.fxRates.createDraft(dto);
  }

  @Post('fx-rates/:id/publish')
  @Audit({
    resource: SystemAuditResource.PRICING,
    action: SystemAuditAction.UPDATE,
    resourceIdParam: 'id',
    resourceName: 'fx-rate',
  })
  publishFxRate(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.fxRates.publish(id, user.id);
  }

  @Post('fx-rates/:id/approve')
  @Audit({
    resource: SystemAuditResource.PRICING,
    action: SystemAuditAction.UPDATE,
    resourceIdParam: 'id',
    resourceName: 'fx-rate',
  })
  approveFxRate(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.fxRates.approve(id, user.id);
  }

  @Post('fx-rates/:id/reject')
  @Audit({
    resource: SystemAuditResource.PRICING,
    action: SystemAuditAction.UPDATE,
    resourceIdParam: 'id',
    resourceName: 'fx-rate',
  })
  rejectFxRate(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.fxRates.reject(id, user.id);
  }

  @Get('payment/megapay')
  getMegapay() {
    return this.settingsAdminService.getPaymentMegapay();
  }

  @Put('payment/megapay')
  @Audit({
    resource: SystemAuditResource.PAYMENT_GATEWAY,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PAYMENT_MEGAPAY,
    detectEnableDisable: true,
  })
  updateMegapay(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePaymentGatewayDto,
  ) {
    return this.settingsAdminService.updatePaymentMegapay(user.id, dto);
  }

  @Get('payment/sepay')
  getSepay() {
    return this.settingsAdminService.getPaymentSepay();
  }

  @Put('payment/sepay')
  @Audit({
    resource: SystemAuditResource.PAYMENT_GATEWAY,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PAYMENT_SEPAY,
    detectEnableDisable: true,
  })
  updateSepay(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePaymentGatewayDto,
  ) {
    return this.settingsAdminService.updatePaymentSepay(user.id, dto);
  }

  @Get('payment/methods')
  getPaymentMethods() {
    return this.settingsAdminService.getPaymentMethods();
  }

  @Put('payment/methods')
  @Audit({
    resource: SystemAuditResource.PAYMENT_GATEWAY,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PAYMENT_METHODS,
  })
  updatePaymentMethods(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePaymentMethodsDto,
  ) {
    return this.settingsAdminService.updatePaymentMethods(user.id, dto);
  }

  @Get('payment/fee-bearer')
  getPaymentFeeBearer() {
    return this.settingsAdminService.getPaymentFeeBearer();
  }

  @Put('payment/fee-bearer')
  @Audit({
    resource: SystemAuditResource.PAYMENT_GATEWAY,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PAYMENT_METHODS,
  })
  updatePaymentFeeBearer(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePaymentFeeBearerDto,
  ) {
    return this.settingsAdminService.updatePaymentFeeBearer(user.id, dto);
  }

  @Post('payment/reload')
  reloadPayment() {
    return this.settingsAdminService.reloadAll();
  }

  @Get('payment/runtime')
  getPaymentRuntime() {
    return this.settingsAdminService.getPaymentRuntime();
  }

  @Put('payment/runtime')
  @Audit({
    resource: SystemAuditResource.PAYMENT_GATEWAY,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PAYMENT_RUNTIME,
  })
  updatePaymentRuntime(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePaymentRuntimeDto,
  ) {
    return this.settingsAdminService.updatePaymentRuntime(user.id, dto);
  }

  @Get('payment/strategy')
  getPaymentStrategy() {
    return this.settingsAdminService.getPaymentStrategy();
  }

  @Put('payment/strategy')
  @Audit({
    resource: SystemAuditResource.PAYMENT_GATEWAY,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PAYMENT_STRATEGY,
    detectEnableDisable: true,
  })
  updatePaymentStrategy(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePaymentStrategyDto,
  ) {
    return this.settingsAdminService.updatePaymentStrategy(user.id, dto);
  }

  @Get('payment/gateways/:code/runtime')
  getPaymentGatewayRuntime(@Param('code') code: 'MEGAPAY' | 'SEPAY') {
    return this.settingsAdminService.getPaymentGatewayRuntime(code);
  }

  @Put('payment/gateways/:code/runtime')
  @Audit({
    resource: SystemAuditResource.PAYMENT_GATEWAY,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PAYMENT_GATEWAY_RUNTIME,
    resourceIdParam: 'code',
    detectEnableDisable: true,
  })
  updatePaymentGatewayRuntime(
    @CurrentUser() user: AuthenticatedUser,
    @Param('code') code: 'MEGAPAY' | 'SEPAY',
    @Body() dto: UpdatePaymentGatewayRuntimeDto,
  ) {
    return this.settingsAdminService.updatePaymentGatewayRuntime(user.id, code, dto);
  }

  @Get('provider/esale')
  getEsale() {
    return this.settingsAdminService.getProviderEsale();
  }

  @Put('provider/esale')
  @Audit({
    resource: SystemAuditResource.PROVIDER,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PROVIDER_ESALE,
    detectEnableDisable: true,
  })
  updateEsale(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProviderEsaleDto,
  ) {
    return this.settingsAdminService.updateProviderEsale(user.id, dto);
  }

  @Get('provider/esim-go')
  getEsimGo() {
    return this.settingsAdminService.getProviderEsimGo();
  }

  @Put('provider/esim-go')
  @Audit({
    resource: SystemAuditResource.PROVIDER,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PROVIDER_ESIM_GO,
    detectEnableDisable: false,
  })
  updateEsimGo(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProviderEsimGoDto,
  ) {
    return this.settingsAdminService.updateProviderEsimGo(user.id, dto);
  }

  @Post('provider/esim-go/test-catalogue')
  testEsimGoCatalogue() {
    return this.settingsAdminService.testEsimGoCatalogue();
  }

  @Get('provider/airalo')
  getAiralo() {
    return this.settingsAdminService.getProviderAiralo();
  }

  @Put('provider/airalo')
  @Audit({
    resource: SystemAuditResource.PROVIDER,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PROVIDER_AIRALO,
    detectEnableDisable: false,
  })
  updateAiralo(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateProviderAiraloDto,
  ) {
    return this.settingsAdminService.updateProviderAiralo(user.id, dto);
  }

  @Post('provider/airalo/test-catalogue')
  testAiraloCatalogue() {
    return this.settingsAdminService.testAiraloCatalogue();
  }

  @Get('provider/airalo/catalogue')
  listAiraloCatalogue() {
    return this.settingsAdminService.listAiraloCatalogue();
  }

  @Post('provider/airalo/import')
  importAiraloCatalogue() {
    return this.settingsAdminService.importAiraloCatalogue();
  }

  @Post('provider/airalo/opt-in-low-data')
  optInAiraloLowData() {
    return this.settingsAdminService.optInAiraloLowDataWebhook();
  }

  @Patch('provider/airalo/packages/:id')
  setAiraloPackageLifecycle(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAiraloPackageLifecycleDto,
  ) {
    return this.settingsAdminService.setAiraloPackageLifecycle(id, dto);
  }

  @Get('payment/paypal')
  getPaypal() {
    return this.settingsAdminService.getPaymentPaypal();
  }

  @Put('payment/paypal')
  @Audit({
    resource: SystemAuditResource.PAYMENT_GATEWAY,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.PAYMENT_PAYPAL,
    detectEnableDisable: true,
  })
  updatePaypal(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdatePaymentPaypalDto,
  ) {
    return this.settingsAdminService.updatePaymentPaypal(user.id, dto);
  }

  @Post('payment/paypal/test-connection')
  testPaypal(@CurrentUser() user: AuthenticatedUser) {
    return this.settingsAdminService.testPaypalConnection(user.id);
  }

  @Post('provider/esale/test-connection')
  testEsaleConnection() {
    return this.settingsAdminService.testEsaleConnection();
  }

  @Post('provider/esale/check-balance')
  checkEsaleBalance() {
    return this.settingsAdminService.checkEsaleBalance();
  }

  @Post('provider/esale/sync-products')
  async syncEsaleProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ) {
    const ctx = activityContextFromRequest(req);
    try {
      const result = await this.settingsAdminService.syncEsaleProducts();
      this.activityDispatcher.dispatch({
        eventType: SystemActivityEventType.PROVIDER_SYNC,
        eventCategory: SystemActivityEventCategory.PROVIDER,
        severity: SystemActivitySeverity.SUCCESS,
        source: SystemActivitySource.ADMIN,
        resource: 'provider',
        resourceDisplay: 'eSale',
        title: 'Provider Sync',
        description: 'Manual eSale product sync completed',
        performedBy: user.id,
        performedEmail: user.email,
        performedRole: user.role,
        ipAddress: ctx.ipAddress ?? null,
        userAgent: ctx.userAgent ?? null,
        correlationId: ctx.correlationId ?? null,
        metadata: { result: result as unknown as Record<string, unknown> },
      });
      return result;
    } catch (error) {
      this.activityDispatcher.dispatch({
        eventType: SystemActivityEventType.PROVIDER_SYNC_FAILED,
        eventCategory: SystemActivityEventCategory.PROVIDER,
        severity: SystemActivitySeverity.ERROR,
        source: SystemActivitySource.ADMIN,
        resource: 'provider',
        resourceDisplay: 'eSale',
        title: 'Provider Sync Failed',
        description: error instanceof Error ? error.message : 'Sync failed',
        performedBy: user.id,
        performedEmail: user.email,
        performedRole: user.role,
        ipAddress: ctx.ipAddress ?? null,
        userAgent: ctx.userAgent ?? null,
        correlationId: ctx.correlationId ?? null,
      });
      throw error;
    }
  }

  @Get('smtp')
  getSmtp() {
    return this.settingsAdminService.getSmtp();
  }

  @Put('smtp')
  @Audit({
    resource: SystemAuditResource.SMTP,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.SMTP,
    detectEnableDisable: true,
  })
  updateSmtp(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateSmtpSettingsDto,
  ) {
    return this.settingsAdminService.updateSmtp(user.id, dto);
  }

  @Post('smtp/test')
  async testSmtp(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: TestSmtpDto,
    @Req() req: Request,
  ) {
    const ctx = activityContextFromRequest(req);
    const smtp = this.settingsStore.getSmtpAdminView();
    const host = String(smtp.host ?? 'smtp');
    const started = Date.now();

    this.activityDispatcher.dispatch({
      eventType: SystemActivityEventType.SMTP_TEST,
      eventCategory: SystemActivityEventCategory.EMAIL,
      severity: SystemActivitySeverity.INFO,
      source: SystemActivitySource.ADMIN,
      resource: 'smtp',
      resourceDisplay: host,
      title: 'SMTP Test',
      description: `Testing SMTP to ${dto.to}`,
      performedBy: user.id,
      performedEmail: user.email,
      performedRole: user.role,
      ipAddress: ctx.ipAddress ?? null,
      userAgent: ctx.userAgent ?? null,
      correlationId: ctx.correlationId ?? null,
      metadata: { to: dto.to, host },
    });

    try {
      const result = await this.settingsAdminService.testSmtp(user.id, dto);
      const latencyMs = Date.now() - started;
      this.activityDispatcher.dispatch({
        eventType: SystemActivityEventType.SMTP_SUCCESS,
        eventCategory: SystemActivityEventCategory.EMAIL,
        severity: SystemActivitySeverity.SUCCESS,
        source: SystemActivitySource.ADMIN,
        resource: 'smtp',
        resourceDisplay: host,
        title: 'SMTP Success',
        description: `Latency ${latencyMs} ms`,
        performedBy: user.id,
        performedEmail: user.email,
        performedRole: user.role,
        ipAddress: ctx.ipAddress ?? null,
        userAgent: ctx.userAgent ?? null,
        correlationId: ctx.correlationId ?? null,
        metadata: { latencyMs, messageId: result.messageId },
      });
      return result;
    } catch (error) {
      this.activityDispatcher.dispatch({
        eventType: SystemActivityEventType.SMTP_FAILED,
        eventCategory: SystemActivityEventCategory.EMAIL,
        severity: SystemActivitySeverity.ERROR,
        source: SystemActivitySource.ADMIN,
        resource: 'smtp',
        resourceDisplay: host,
        title: 'SMTP Failed',
        description: error instanceof Error ? error.message : 'SMTP test failed',
        performedBy: user.id,
        performedEmail: user.email,
        performedRole: user.role,
        ipAddress: ctx.ipAddress ?? null,
        userAgent: ctx.userAgent ?? null,
        correlationId: ctx.correlationId ?? null,
      });
      throw error;
    }
  }

  @Get('system')
  getSystem() {
    return this.settingsAdminService.getSystem();
  }

  @Put('system')
  @Audit({
    resource: SystemAuditResource.FEATURE_FLAG,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.SYSTEM,
    detectEnableDisable: true,
  })
  updateSystem(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateSystemSettingsDto,
  ) {
    return this.settingsAdminService.updateSystem(user.id, dto);
  }

  @Get('order')
  getOrder() {
    return this.settingsAdminService.getOrder();
  }

  @Put('order')
  @Audit({
    resource: SystemAuditResource.SETTING,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.ORDER,
  })
  updateOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateOrderSettingsDto,
  ) {
    return this.settingsAdminService.updateOrder(user.id, dto);
  }

  @Get('telegram')
  getTelegram() {
    return this.settingsAdminService.getTelegram();
  }

  @Put('telegram')
  @Audit({
    resource: SystemAuditResource.SETTING,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.TELEGRAM,
    detectEnableDisable: true,
  })
  updateTelegram(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateTelegramSettingsDto,
  ) {
    return this.settingsAdminService.updateTelegram(user.id, dto);
  }

  @Get('turnstile')
  getTurnstile() {
    return this.settingsAdminService.getTurnstile();
  }

  @Put('turnstile')
  @Audit({
    resource: SystemAuditResource.SETTING,
    action: SystemAuditAction.UPDATE,
    snapshot: AuditSnapshotKey.TURNSTILE,
    detectEnableDisable: true,
  })
  updateTurnstile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateTurnstileSettingsDto,
  ) {
    return this.settingsAdminService.updateTurnstile(user.id, dto);
  }

  @Post('reload')
  reloadAll() {
    return this.settingsAdminService.reloadAll();
  }
}
