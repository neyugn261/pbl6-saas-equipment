import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  POLICY_CAUSES,
  validWarrantyPolicy,
  type PolicyCause,
} from '@pbl6/event-contracts';
import { invalid, conflict } from '../common/errors';

export class PartChoice {
  @IsUUID() partId: string;
  @IsInt() @Min(1) @Max(9999) quantity: number;
}
export class OnsiteInput {
  @IsInt() @Min(0) version: number;
  @IsIn([
    'diagnose',
    'sign',
    'reject',
    'revise',
    'sync',
    'start-repair',
    'reorder',
    'review',
  ])
  action: string;
  @IsOptional() @IsIn(POLICY_CAUSES) cause?: PolicyCause;
  @IsOptional() @IsIn(['COVERED', 'CHARGE', 'REVIEW']) decision?: string;
  @IsOptional() @IsString() @MaxLength(2000) diagnosis?: string;
  @IsOptional() @IsString() @MaxLength(2000) plan?: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsOptional() @IsUUID() signatureId?: string;
  @IsOptional() @IsBoolean() consent?: boolean;
  @IsOptional() @IsString() @MaxLength(150) signer?: string;
  @IsOptional() @IsString() @MaxLength(150) title?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique((line: PartChoice) =>
    typeof line?.partId === 'string' ? line.partId.toLowerCase() : null,
  )
  @ValidateNested({ each: true })
  @Type(() => PartChoice)
  parts?: PartChoice[];
}
export type CatalogPart = {
  id: string;
  sku: string;
  name: string;
  standardPrice: string | null;
  currency: string;
  status: string;
};
export function price(
  parts: PartChoice[],
  catalog: CatalogPart[],
  covered: boolean,
) {
  const lines = parts.map(({ partId, quantity }) => {
    const part = catalog.find((item) => item.id === partId.toLowerCase());
    if (
      !part ||
      part.status !== 'ACTIVE' ||
      (!covered && (part.standardPrice == null || part.currency !== 'VND'))
    )
      throw invalid(
        'PART_UNAVAILABLE',
        'Linh kiện chưa có giá hoặc đã ngừng sử dụng.',
      );
    const unitPrice = covered ? 0 : Number(part.standardPrice);
    if (!Number.isSafeInteger(unitPrice) || unitPrice < 0)
      throw invalid('INVALID_PRICE', 'Đơn giá không hợp lệ.');
    return {
      partId: part.id,
      sku: part.sku,
      name: part.name,
      quantity,
      unitPrice,
    };
  });
  const labor = covered ? 0 : 100000;
  const total = lines.reduce((n, l) => n + l.unitPrice * l.quantity, labor);
  if (!Number.isSafeInteger(total))
    throw invalid('INVALID_TOTAL', 'Tổng tiền vượt giới hạn.');
  return { lines, labor, total };
}
export function checkDiagnosis(
  input: OnsiteInput,
  warranty: string,
  policy: unknown,
) {
  if (
    !input.diagnosis?.trim() ||
    !input.plan?.trim() ||
    !input.decision ||
    !input.cause
  )
    throw invalid('MISSING_DIAGNOSIS', 'Cần nhập chẩn đoán và phương án.');
  if (input.decision === 'REVIEW') return;
  const covered = input.decision === 'COVERED';
  const active = warranty === 'IN_WARRANTY';
  const seller =
    policy &&
    typeof policy === 'object' &&
    'schema' in policy &&
    policy.schema === 'seller-warranty.v1' &&
    'status' in policy &&
    policy.status === 'YES' &&
    'terms' in policy &&
    policy.terms;
  if (
    input.cause === 'UNKNOWN' ||
    (covered && !active) ||
    (policy && !seller && !validWarrantyPolicy(policy)) ||
    (active &&
      validWarrantyPolicy(policy) &&
      policy.coveredCauses.includes(input.cause) !== covered)
  )
    throw invalid(
      'CHECK_COVERAGE',
      'Đối chiếu nguyên nhân với điều khoản hoặc chuyển quản lý xem xét.',
    );
}
export type Proposal = ReturnType<typeof price> & {
  revision: number;
  diagnosis: string;
  plan: string;
  decision: string;
  cause: string;
  evidence: string[];
  signed?: {
    signatureId: string;
    signer: string;
    title: string;
    phone: string;
    at: string;
    consent: string;
  };
  rejected?: string;
};
export type Visit = {
  version: number;
  step: string;
  warranty: string;
  policy: unknown;
  history: { action: string; by: string; at: string; reason?: string }[];
  proposal?: Proposal;
  previous?: Proposal[];
  key?: string;
  warehouseId?: string;
  priorTickets?: { id: string; requestNo: string }[];
  demand?: PartChoice[];
  ticket?: {
    id: string;
    requestNo: string;
    fulfillmentStatus: string;
    status?: string;
    lines: {
      partId: string;
      quantityRequested: string;
      quantityIssued: string;
    }[];
  };
};
export function assertStep(v: Visit, input: OnsiteInput) {
  const steps: Record<string, string[]> = {
    diagnose: ['DIAGNOSIS'],
    sign: ['QUOTE'],
    reject: ['QUOTE'],
    review: ['REVIEW'],
    revise: ['QUOTE', 'REJECTED', 'READY', 'REPAIR'],
    sync: ['SUBMITTING', 'WAITING'],
    'start-repair': ['READY'],
    reorder: ['REORDER'],
  };
  if (input.version !== v.version || !steps[input.action]?.includes(v.step))
    throw conflict(
      'VISIT_CHANGED',
      'Hồ sơ đã thay đổi. Tải lại trước khi tiếp tục.',
    );
}

/** Subtract only supplies still held on this WO, including confirmed use. */
export function remainingDemand(
  requested: PartChoice[],
  issued: { partId: string; quantityOutstanding: string }[],
) {
  return requested.flatMap(({ partId, quantity }) => {
    const held = issued
      .filter((row) => row.partId === partId)
      .reduce((sum, row) => sum + Number(row.quantityOutstanding), 0);
    const needed = quantity - held;
    if (!Number.isFinite(needed))
      throw invalid('INVALID_QUANTITY', 'Không xác định được số lượng đã cấp.');
    return needed > 0 ? [{ partId, quantity: Number(needed.toFixed(2)) }] : [];
  });
}
