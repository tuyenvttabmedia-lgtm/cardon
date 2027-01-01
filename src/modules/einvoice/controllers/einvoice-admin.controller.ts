import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Response } from 'express';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { FINANCE_PERMISSIONS } from '../../finance/entities/finance.constants';
import { vietnamCalendarRange } from '../../finance/utils/finance-date-range.util';
import {
  CorrectEInvoiceDto,
  EInvoiceDateRangeQueryDto,
  ListEInvoicesQueryDto,
  PreviewEInvoiceDto,
  ResolveEInvoiceDto,
  TestDraftFlowDto,
  UpdateEInvoiceSettingsDto,
} from '../dto/einvoice.dto';
import { EInvoiceRepository } from '../repositories/einvoice.repository';
import { EInvoiceIssuerService } from '../services/einvoice-issuer.service';
import { EInvoiceSettingsService } from '../services/einvoice-settings.service';

@Controller('admin/einvoice')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class EInvoiceAdminController {
  constructor(
    private readonly settings: EInvoiceSettingsService,
    private readonly issuer: EInvoiceIssuerService,
    private readonly repository: EInvoiceRepository,
  ) {}

  @Get('settings')
  @Roles(UserRole.SUPER_ADMIN)
  getSettings() {
    return this.settings.getAdminView();
  }

  @Put('settings')
  @Roles(UserRole.SUPER_ADMIN)
  updateSettings(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateEInvoiceSettingsDto) {
    return this.issuer.updateSettings(user.id, dto);
  }

  @Post('test-connection')
  @Roles(UserRole.SUPER_ADMIN)
  testConnection() {
    return this.issuer.testConnection();
  }

  @Post('test-draft-flow')
  @Roles(UserRole.SUPER_ADMIN)
  testDraftFlow(@Body() dto: TestDraftFlowDto) {
    return this.issuer.runDraftTestFlow(dto.orderCode);
  }

  @Post('resume')
  @Roles(UserRole.SUPER_ADMIN)
  resume() {
    return this.issuer.resume();
  }

  @Get('summary')
  @Permissions(FINANCE_PERMISSIONS.VIEW)
  async summary(@Query() query: EInvoiceDateRangeQueryDto) {
    const range = optionalDateRange(query);
    const [counts, totals, settings, pause] = await Promise.all([
      this.repository.countByStatus(range),
      this.repository.issuedTotals(range),
      this.settings.resolve(),
      this.issuer.getPauseState(),
    ]);
    return {
      enabled: settings.enabled,
      dryRun: settings.dryRun,
      issueMode: settings.issueMode,
      startFrom: settings.startFrom,
      pause,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
      totals,
    };
  }

  @Get('gaps')
  @Permissions(FINANCE_PERMISSIONS.VIEW)
  gaps() {
    return this.issuer.listGaps();
  }

  @Get('documents')
  @Permissions(FINANCE_PERMISSIONS.VIEW)
  async list(@Query() query: ListEInvoicesQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const result = await this.repository.list({
      status: query.status,
      q: query.q,
      taxStatus: query.taxStatus,
      range: optionalDateRange(query),
      page,
      pageSize,
    });
    return { ...result, page, pageSize };
  }

  @Get('documents/:id')
  @Permissions(FINANCE_PERMISSIONS.VIEW)
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.repository.findById(id);
  }

  @Get('documents/:id/pdf')
  @Permissions(FINANCE_PERMISSIONS.VIEW)
  async pdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const file = await this.issuer.downloadPdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${file.fileName}"`);
    res.send(file.data);
  }

  @Post('preview')
  @Permissions(FINANCE_PERMISSIONS.VIEW)
  preview(@Body() dto: PreviewEInvoiceDto) {
    return this.issuer.previewForOrderCode(dto.orderCode);
  }

  @Post('enqueue')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  enqueue(@Body() dto: PreviewEInvoiceDto) {
    return this.issuer.enqueueOrder(dto.orderCode);
  }

  @Post('documents/:id/requeue')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  requeue(@Param('id', ParseUUIDPipe) id: string) {
    return this.issuer.requeue(id);
  }

  @Get('documents/:id/correction')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  correctionForm(@Param('id', ParseUUIDPipe) id: string) {
    return this.issuer.correctionForm(id);
  }

  @Put('documents/:id/correction')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  correct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CorrectEInvoiceDto,
  ) {
    return this.issuer.correct(id, dto, user.id);
  }

  @Post('documents/:id/resolve')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  resolve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveEInvoiceDto,
  ) {
    return this.issuer.resolveManually(id, dto, user.id);
  }

  @Delete('documents/:id')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.issuer.remove(id, user.id);
  }

  @Post('documents/:id/reopen-draft')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  reopenDraft(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.issuer.reopenDraft(id, user.id);
  }

  @Post('documents/:id/draft')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  draft(@Param('id', ParseUUIDPipe) id: string) {
    return this.issuer.draftNow(id);
  }

  @Post('documents/:id/publish')
  @Permissions(FINANCE_PERMISSIONS.MANAGE)
  publish(@Param('id', ParseUUIDPipe) id: string) {
    return this.issuer.publishNow(id);
  }

  @Post('documents/:id/refresh-status')
  @Permissions(FINANCE_PERMISSIONS.VIEW)
  refreshStatus(@Param('id', ParseUUIDPipe) id: string) {
    return this.issuer.refreshStatus(id);
  }
}

function optionalDateRange(query: EInvoiceDateRangeQueryDto) {
  if (!query.dateFrom && !query.dateTo) return undefined;
  if (!query.dateFrom || !query.dateTo) {
    throw new BadRequestException('Cần cả dateFrom và dateTo');
  }
  return vietnamCalendarRange(query.dateFrom, query.dateTo);
}
