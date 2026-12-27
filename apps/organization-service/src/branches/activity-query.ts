import { ActivityWindow } from '@pbl6/service-kit';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
export class ActivityQuery extends ActivityWindow {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsString() @MaxLength(80) action?: string;
  @IsOptional()
  @IsIn(['staff', 'branch', 'equipment', 'policy', 'stock', 'subscription'])
  group?: string;
}
export type Entry = {
  id: string;
  actorId: string | null;
  occurredAt: string;
  action: string;
  targetId: string;
  targetName?: string;
  branchId?: string;
  warehouseId?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason?: string | null;
};
