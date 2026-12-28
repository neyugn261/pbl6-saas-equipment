import { EquipmentScoped, equipmentScope, equipmentWhere } from './equipment-scope';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  dataScope,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import {
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import {
  ORGANIZATION_CLIENT,
  type OrganizationClient,
} from '../organization/organization-client';
import { auditContext, changedFields } from '../history/audit';
class ResponsibilityInput {
  @IsOptional() @IsUUID() soldBranchId?: string | null;
  @IsOptional() @IsUUID() serviceBranchId?: string | null;
  @IsISO8601() updatedAt!: string;
  @IsString() @Matches(/\S/) @MaxLength(1000) reason!: string;
}
@Controller('equipment/:id/responsibility')
@AllowUserTypes('TENANT_STAFF')
@EquipmentScoped()
export class EquipmentResponsibilityController {
  constructor(
    private readonly db: PrismaService,
    @Inject(ORGANIZATION_CLIENT)
    private readonly organization: OrganizationClient,
  ) {}
  @Get()
  @RequirePermissions('equipment:read')
  async view(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const eq = await this.db.equipment.findFirst({
      where: { ...equipmentWhere(equipmentScope(p)), id },
    });
    if (!eq) throw new NotFoundException();
    const site = await this.organization.getSite(
      eq.customerId,
      eq.customerSiteId,
      eq.locationId ?? undefined,
      p,
    );
    const candidate =
      eq.serviceBranchId ?? site?.defaultServicingBranchId ?? eq.soldBranchId;
    const ids = [eq.soldBranchId, eq.serviceBranchId, candidate].filter(
      (x): x is string => !!x,
    );
    const branches = Object.fromEntries(
      await Promise.all(
        [...new Set(ids)].map(
          async (key) =>
            [key, await this.organization.getBranch?.(key, p)] as const,
        ),
      ),
    );
    return {
      soldBranchId: eq.soldBranchId,
      serviceBranchId: eq.serviceBranchId,
      effectiveBranchId:
        candidate && branches[candidate]?.status === 'ACTIVE'
          ? candidate
          : null,
      source: eq.serviceBranchId
        ? 'EQUIPMENT'
        : site?.defaultServicingBranchId
          ? 'SITE'
          : eq.soldBranchId
            ? 'SALE'
            : 'NONE',
      branches,
      updatedAt: eq.updatedAt.toISOString(),
      canEdit: p.roles.includes('TENANT_ADMIN'),
      retired: eq.status === 'RETIRED',
    };
  }
  @Put()
  @RequirePermissions('branch:manage')
  async save(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ResponsibilityInput,
  ) {
    const tenantId = dataScope(p).tenantId;
    const existing = await this.db.equipment.findFirst({
      where: { tenantId, id },
    });
    if (!existing) throw new NotFoundException();
    for (const key of [
      input.soldBranchId === existing.soldBranchId ? null : input.soldBranchId,
      input.serviceBranchId,
    ].filter((x): x is string => !!x)) {
      const branch = await this.organization.getBranch?.(key, p);
      if (!branch || branch.status !== 'ACTIVE')
        throw new BadRequestException({
          code: 'BRANCH_NOT_ACTIVE',
          message: 'Chọn chi nhánh đang hoạt động trong doanh nghiệp.',
        });
    }
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM equipments WHERE tenant_id=${tenantId}::uuid AND id=${id}::uuid FOR UPDATE`;
      const eq = await tx.equipment.findFirst({ where: { id, tenantId } });
      if (!eq) throw new NotFoundException();
      if (eq.status === 'RETIRED')
        throw new ConflictException('Thiết bị đã ngừng sử dụng.');
      if (eq.updatedAt.toISOString() !== input.updatedAt)
        throw new ConflictException(
          'Hồ sơ đã thay đổi. Tải lại trước khi lưu.',
        );
      if (
        eq.soldBranchId &&
        input.soldBranchId !== undefined &&
        eq.soldBranchId !== input.soldBranchId
      )
        throw new ConflictException(
          'Chi nhánh bán đã ghi nhận được giữ làm lịch sử gốc.',
        );
      const next = {
        soldBranchId: input.soldBranchId ?? eq.soldBranchId,
        serviceBranchId:
          input.serviceBranchId === undefined
            ? eq.serviceBranchId
            : input.serviceBranchId,
      };
      if (
        next.soldBranchId === eq.soldBranchId &&
        next.serviceBranchId === eq.serviceBranchId
      )
        return;
      const updated = await tx.equipment.update({ where: { id }, data: next });
      await tx.equipmentHistory.create({
        data: {
          tenantId,
          equipmentId: id,
          eventType: 'RESPONSIBILITY_CHANGED',
          referenceType: 'EQUIPMENT',
          referenceId: id,
          ...auditContext(updated, p.userId, p.roles),
          changes: {
            fields: changedFields(
              {
                soldBranchId: eq.soldBranchId,
                serviceBranchId: eq.serviceBranchId,
              },
              next,
            ),
            reason: input.reason.trim(),
          },
        },
      });
    });
    return this.view(p, id);
  }
}
