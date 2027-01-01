import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  Max,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { EInvoiceDocumentStatus } from '@prisma/client';

export class EInvoiceLineConfigDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsIn([0, 5, 8, 10])
  vatRatePct?: number;

  @IsOptional()
  @IsString()
  @Matches(/^(\d{4}-\d{2}-\d{2})?$/, { message: 'vatRateUntil phải dạng yyyy-MM-dd hoặc để trống' })
  vatRateUntil?: string;

  @IsOptional()
  @IsIn([0, 5, 8, 10])
  vatRateAfterPct?: number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  unitName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  goodsNameTemplate?: string;
}

export class EInvoiceLinesDto {
  @IsOptional() @ValidateNested() @Type(() => EInvoiceLineConfigDto) PHONE_CARD?: EInvoiceLineConfigDto;
  @IsOptional() @ValidateNested() @Type(() => EInvoiceLineConfigDto) GAME_CARD?: EInvoiceLineConfigDto;
  @IsOptional() @ValidateNested() @Type(() => EInvoiceLineConfigDto) TOPUP?: EInvoiceLineConfigDto;
  @IsOptional() @ValidateNested() @Type(() => EInvoiceLineConfigDto) DATA?: EInvoiceLineConfigDto;
  @IsOptional() @ValidateNested() @Type(() => EInvoiceLineConfigDto) ESIM?: EInvoiceLineConfigDto;
}

export class UpdateEInvoiceSettingsDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  @Matches(/^(https:\/\/[^\s]+)?$/, { message: 'baseUrl phải là https' })
  baseUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  clientSecret?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  taxCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  password?: string;

  @IsOptional()
  @IsIn(['DRAFT', 'PUBLISH'])
  issueMode?: 'DRAFT' | 'PUBLISH';

  @IsOptional()
  @IsIn([2, 5])
  signType?: number;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  invSeries?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  invTemplateNo?: string;

  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  showOrderCode?: boolean;

  /** ISO timestamp of the cut-over. Empty string clears it while auto-issue is off. */
  @IsOptional()
  @ValidateIf((dto: UpdateEInvoiceSettingsDto) => dto.startFrom !== '')
  @IsISO8601()
  startFrom?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  buyerFullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  paymentMethodName?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => EInvoiceLinesDto)
  lines?: EInvoiceLinesDto;
}

export class EInvoiceDateRangeQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dateFrom phải dạng yyyy-MM-dd' })
  dateFrom?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dateTo phải dạng yyyy-MM-dd' })
  dateTo?: string;
}

export class ListEInvoicesQueryDto extends EInvoiceDateRangeQueryDto {
  @IsOptional()
  @IsIn(Object.values(EInvoiceDocumentStatus))
  status?: EInvoiceDocumentStatus;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(4)
  taxStatus?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class PreviewEInvoiceDto {
  @IsString()
  @MaxLength(64)
  orderCode!: string;
}

export class CorrectEInvoiceDto {
  @IsOptional()
  @IsIn(['consumer', 'company'])
  buyerKind?: 'consumer' | 'company';

  @ValidateIf((dto: CorrectEInvoiceDto) => dto.buyerKind === 'company')
  @IsString()
  @MaxLength(255)
  companyName?: string;

  @ValidateIf((dto: CorrectEInvoiceDto) => dto.buyerKind === 'company')
  @IsString()
  @MaxLength(64)
  taxCode?: string;

  @ValidateIf((dto: CorrectEInvoiceDto) => dto.buyerKind === 'company')
  @IsString()
  @MaxLength(400)
  address?: string;

  @ValidateIf((dto: CorrectEInvoiceDto) => dto.buyerKind === 'company')
  @IsEmail()
  @MaxLength(50, { message: 'Email nhận hóa đơn tối đa 50 ký tự' })
  invoiceEmail?: string;

  /** yyyy-MM-dd override; empty string returns to the delivery date. */
  @IsOptional()
  @Matches(/^(\d{4}-\d{2}-\d{2})?$/, { message: 'invDate phải dạng yyyy-MM-dd' })
  invDate?: string;

  /** Spreads the amount the customer paid across the goods lines. */
  @IsOptional()
  @IsBoolean()
  reallocate?: boolean;
}

export class ResolveEInvoiceDto {
  @IsIn(['MANUAL_HANDLED', 'CANCELLED'])
  resolution!: 'MANUAL_HANDLED' | 'CANCELLED';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  invNo?: string;
}

export class TestDraftFlowDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  orderCode?: string;
}
