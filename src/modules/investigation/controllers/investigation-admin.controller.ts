import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { createReadStream } from 'node:fs';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { PermissionsGuard } from '../../auth/guards/permissions.guard';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import {
  AddBankEvidenceDto,
  CompleteInvestigationDto,
  CreateInvestigationDto,
  CreateInvestigationFromOrderDto,
  CreateReportVersionDto,
  InvestigationStatsQueryDto,
  ListInvestigationsQueryDto,
  LookupInvestigationQueryDto,
  PatchInvestigationDraftDto,
  PatchReconcileNoteDto,
  RecordSendDto,
  TransitionInvestigationDto,
} from '../dto/investigation.dto';
import { INVESTIGATION_PERMISSIONS } from '../entities/investigation.constants';
import { InvestigationService } from '../services/investigation.service';

@Controller('admin/investigations')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class InvestigationAdminController {
  constructor(private readonly service: InvestigationService) {}

  @Get()
  @Permissions(INVESTIGATION_PERMISSIONS.READ)
  list(@CurrentUser() user: AuthenticatedUser, @Query() query: ListInvestigationsQueryDto) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.list(query);
  }

  /** Must stay above `:idOrCode`. */
  @Get('stats')
  @Permissions(INVESTIGATION_PERMISSIONS.READ)
  stats(@CurrentUser() user: AuthenticatedUser, @Query() query: InvestigationStatsQueryDto) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.stats(query.days ?? 30);
  }

  @Get('lookup')
  @Permissions(INVESTIGATION_PERMISSIONS.READ)
  lookup(@CurrentUser() user: AuthenticatedUser, @Query() query: LookupInvestigationQueryDto) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.lookup(query.q);
  }

  @Get(':idOrCode')
  @Permissions(INVESTIGATION_PERMISSIONS.READ)
  get(@CurrentUser() user: AuthenticatedUser, @Param('idOrCode') idOrCode: string) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.get(idOrCode);
  }

  @Post()
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateInvestigationDto) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.create(user.id, dto);
  }

  @Patch(':idOrCode')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  patchDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Body() dto: PatchInvestigationDraftDto,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.patchDraft(idOrCode, dto);
  }

  @Post(':idOrCode/open')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  open(@CurrentUser() user: AuthenticatedUser, @Param('idOrCode') idOrCode: string) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.open(idOrCode, user.id);
  }

  @Post(':idOrCode/transition')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  transition(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Body() dto: TransitionInvestigationDto,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.transition(idOrCode, user.id, dto);
  }

  @Post(':idOrCode/complete')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Body() dto: CompleteInvestigationDto,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.complete(idOrCode, user.id, dto);
  }

  @Post(':idOrCode/cancel')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Body() body: { note?: string },
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.cancel(idOrCode, user.id, body?.note);
  }

  /** Hard-delete DRAFT or CANCELLED only. Opened cases must be cancelled first. */
  @Delete(':idOrCode')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  remove(@CurrentUser() user: AuthenticatedUser, @Param('idOrCode') idOrCode: string) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.deleteCase(idOrCode, user.id);
  }

  @Post(':idOrCode/reconcile/recompute')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  recompute(@CurrentUser() user: AuthenticatedUser, @Param('idOrCode') idOrCode: string) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.recomputeReconcile(idOrCode);
  }

  @Patch(':idOrCode/reconcile')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  patchReconcile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Body() dto: PatchReconcileNoteDto,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.patchReconcileNote(idOrCode, dto);
  }

  @Post(':idOrCode/bank-evidence')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  addBankEvidence(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Body() dto: AddBankEvidenceDto,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.addBankEvidence(idOrCode, user.id, dto);
  }

  @Post(':idOrCode/reports')
  @Permissions(INVESTIGATION_PERMISSIONS.EXPORT)
  createReport(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Body() dto: CreateReportVersionDto,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.createReportVersion(idOrCode, user.id, dto);
  }

  /**
   * Bypass ResponseInterceptor JSON wrap — same pattern as e-invoice PDF.
   * `@Res()` without passthrough sends raw bytes so Acrobat can open the file.
   */
  @Get(':idOrCode/reports/:versionId/download')
  @Permissions(INVESTIGATION_PERMISSIONS.EXPORT)
  async downloadReport(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Param('versionId') versionId: string,
    @Res() res: Response,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    const opened = await this.service.openReportDownload(idOrCode, versionId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${opened.fileName}"`);
    res.setHeader('X-Content-SHA256', opened.sha256);
    // Re-open stream in case caller already consumed; prefer absolute path pipe.
    createReadStream(opened.absolutePath).pipe(res);
  }

  @Post(':idOrCode/send')
  @Permissions(INVESTIGATION_PERMISSIONS.SEND)
  recordSend(
    @CurrentUser() user: AuthenticatedUser,
    @Param('idOrCode') idOrCode: string,
    @Body() dto: RecordSendDto,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.recordSend(idOrCode, user.id, dto);
  }
}

@Controller('admin/orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class InvestigationOrderController {
  constructor(private readonly service: InvestigationService) {}

  @Post(':orderId/investigations')
  @Permissions(INVESTIGATION_PERMISSIONS.WRITE)
  createFromOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId') orderId: string,
    @Body() dto: CreateInvestigationFromOrderDto,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.createFromOrder(user.id, orderId, dto);
  }

  @Get(':orderId/investigations')
  @Permissions(INVESTIGATION_PERMISSIONS.READ)
  listForOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('orderId') orderId: string,
  ) {
    this.service.assertNotSupportForbidden(user.role);
    return this.service.list({ orderId, skip: 0, take: 50 });
  }
}
