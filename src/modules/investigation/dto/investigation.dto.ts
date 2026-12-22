import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  InvestigationChannel,
  InvestigationOutcome,
  InvestigationReportKind,
  InvestigationRequestType,
  InvestigationStatus,
} from '@prisma/client';

export class CreateInvestigationDto {
  @IsUUID()
  orderId!: string;

  @IsUUID()
  paymentId!: string;

  @IsOptional()
  @IsEnum(InvestigationChannel)
  channel?: InvestigationChannel;

  @IsOptional()
  @IsEnum(InvestigationRequestType)
  requestType?: InvestigationRequestType;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  counterpartyName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  counterpartyRequestCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  counterpartyRequestBody?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  reason?: string;

  @IsOptional()
  @IsDateString()
  receivedAt?: string;

  @IsOptional()
  @IsDateString()
  dueAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  bankName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  bankFtRef?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  note?: string;
}

export class PatchInvestigationDraftDto {
  @IsOptional()
  @IsEnum(InvestigationChannel)
  channel?: InvestigationChannel;

  @IsOptional()
  @IsEnum(InvestigationRequestType)
  requestType?: InvestigationRequestType;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  counterpartyName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  counterpartyRequestCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  counterpartyRequestBody?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  reason?: string;

  @IsOptional()
  @IsDateString()
  receivedAt?: string | null;

  @IsOptional()
  @IsDateString()
  dueAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  bankName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  bankFtRef?: string | null;

  @IsOptional()
  @IsUUID()
  assigneeUserId?: string | null;
}

export class TransitionInvestigationDto {
  @IsEnum(InvestigationStatus)
  toStatus!: InvestigationStatus;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @IsOptional()
  @IsEnum(InvestigationOutcome)
  outcome?: InvestigationOutcome;
}

export class ListInvestigationsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  q?: string;

  @IsOptional()
  @IsEnum(InvestigationStatus)
  status?: InvestigationStatus;

  @IsOptional()
  @IsEnum(InvestigationChannel)
  channel?: InvestigationChannel;

  @IsOptional()
  @IsUUID()
  orderId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  skip?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  take?: number;
}

export class InvestigationStatsQueryDto {
  /** 0 = all time. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([0, 7, 30, 90, 365])
  days?: number;
}

export class LookupInvestigationQueryDto {
  @IsString()
  @MaxLength(128)
  q!: string;
}

export class PatchReconcileNoteDto {
  @IsString()
  @MaxLength(64)
  fieldKey!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  staffNote?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  bankValue?: string | null;
}

export class CreateReportVersionDto {
  @IsOptional()
  @IsEnum(InvestigationReportKind)
  kind?: InvestigationReportKind;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  note?: string;
}

export class RecordSendDto {
  @IsUUID()
  versionId!: string;

  @IsString()
  @MaxLength(255)
  recipient!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  channel?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  counterpartyRequestCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @IsOptional()
  @IsDateString()
  sentAt?: string;

  @IsOptional()
  @IsBoolean()
  autoWaitResponse?: boolean;
}

export class AddBankEvidenceDto {
  @IsIn(['GATEWAY_CAPTURE', 'BANK_STATEMENT'])
  kind!: 'GATEWAY_CAPTURE' | 'BANK_STATEMENT';

  @IsObject()
  rawPayload!: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  normalized?: Record<string, unknown>;

  @IsString()
  @MaxLength(255)
  sourceLabel!: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  rawStorageKey?: string;
}

export class CompleteInvestigationDto {
  @IsEnum(InvestigationOutcome)
  outcome!: InvestigationOutcome;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class CreateInvestigationFromOrderDto {
  @ValidateNested()
  @Type(() => CreateInvestigationDto)
  @IsOptional()
  body?: never;

  @IsOptional()
  @IsUUID()
  paymentId?: string;

  @IsOptional()
  @IsEnum(InvestigationChannel)
  channel?: InvestigationChannel;

  @IsOptional()
  @IsEnum(InvestigationRequestType)
  requestType?: InvestigationRequestType;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  counterpartyName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  counterpartyRequestCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  counterpartyRequestBody?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  reason?: string;

  @IsOptional()
  @IsDateString()
  receivedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  bankName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  bankFtRef?: string;
}
