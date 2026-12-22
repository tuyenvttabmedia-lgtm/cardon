import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  Max,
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

export class ListEInvoicesQueryDto {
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

export class TestDraftFlowDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  orderCode?: string;
}
