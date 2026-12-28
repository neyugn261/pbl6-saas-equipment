import { equipmentWhere } from '../equipment/equipment-scope';
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Equipment, EquipmentQrCode, Prisma } from '../generated/prisma/client.js';
import { type DataScope } from '@pbl6/auth';
import { PrismaService } from '../prisma/prisma.service';
import { auditContext, changedFields } from '../history/audit';

const missingEquipment = () =>
  new NotFoundException({
    code: 'EQUIPMENT_NOT_FOUND',
    message: 'Equipment not found',
  });
const missingQr = () =>
  new NotFoundException({ code: 'QR_NOT_FOUND', message: 'QR code not found' });

export const newQrToken = () => randomBytes(32).toString('base64url');

// Called for a newly inserted device or after locking it and handling any existing code.
export async function createEquipmentQr(
  tx: Prisma.TransactionClient,
  equipment: Equipment,
  { actorId, roles, token, publicBranchId }: {
    actorId: string;
    roles: readonly string[];
    token: string;
    publicBranchId: string | null;
  },
  previous: EquipmentQrCode | null = null,
) {
  const qr = await tx.equipmentQrCode.create({
    data: {
      tenantId: equipment.tenantId,
      equipmentId: equipment.id,
      token,
      publicEnabled: !previous || previous.publicEnabled || previous.publicEquipmentVersion === null,
      publicEquipmentVersion: equipment.snapshotVersion,
      publicBranchId,
    },
  });
  await tx.equipmentHistory.create({
    data: {
      tenantId: equipment.tenantId,
      equipmentId: equipment.id,
      ...auditContext(equipment, actorId, roles),
      changes: changedFields(
        { activeQrId: previous?.id ?? null, publicEnabled: previous?.publicEnabled ?? null },
        { activeQrId: qr.id, publicEnabled: qr.publicEnabled },
      ),
      eventType: previous ? 'QR_REPRINTED' : 'QR_CREATED',
      referenceType: 'QR_CODE',
      referenceId: qr.id,
    },
  });
  return qr;
}

@Injectable()
export class QrRepository {
  constructor(private readonly prisma: PrismaService) {}

  async current(scope: DataScope, equipmentId: string) {
    const equipment = await this.prisma.equipment.findFirst({
      where: { ...equipmentWhere(scope), id: equipmentId },
      select: {
        status: true,
        qrCodes: {
          where: { tenantId: scope.tenantId },
          orderBy: [{ revokedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }, { id: 'asc' }],
          take: 1,
        },
      },
    });
    if (!equipment) throw missingEquipment();
    return { equipmentStatus: equipment.status, qr: equipment.qrCodes[0] ?? null };
  }

  async issue(
    scope: DataScope,
    equipmentId: string,
    actorId: string,
    token: string,
    roles: readonly string[] = [],
    routing?: { snapshotVersion: number; branchId: string },
    onlyIfMissing = false,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM equipments WHERE tenant_id = ${scope.tenantId}::uuid AND id = ${equipmentId}::uuid FOR UPDATE`;
      const equipment = await tx.equipment.findFirst({
        where: { ...equipmentWhere(scope), id: equipmentId },
      });
      if (!equipment) throw missingEquipment();
      if (equipment.status === 'RETIRED') {
        throw new ConflictException({
          code: 'EQUIPMENT_RETIRED',
          message: 'Retired equipment cannot receive a new QR code',
        });
      }
      const previous = await tx.equipmentQrCode.findFirst({
        where: {
          tenantId: scope.tenantId,
          equipmentId,
          revokedAt: null,
        },
      });
      if (previous && onlyIfMissing)
        throw new HttpException(
          { code: 'QR_ALREADY_ACTIVE', message: 'Equipment already has an active QR code' },
          HttpStatus.PRECONDITION_FAILED,
        );
      if (previous) {
        await tx.equipmentQrCode.update({
          where: { id: previous.id },
          data: { revokedAt: new Date() },
        });
      }
      const branchId = routing?.snapshotVersion === equipment.snapshotVersion ? routing.branchId : null;
      return createEquipmentQr(tx, equipment, { actorId, roles, token, publicBranchId: branchId }, previous);
    });
  }

  async revoke(
    scope: DataScope,
    equipmentId: string,
    actorId: string,
    roles: readonly string[] = [],
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM equipments WHERE tenant_id = ${scope.tenantId}::uuid AND id = ${equipmentId}::uuid FOR UPDATE`;
      const equipment = await tx.equipment.findFirst({
        where: { ...equipmentWhere(scope), id: equipmentId },
      });
      if (!equipment) throw missingEquipment();
      const active = await tx.equipmentQrCode.findFirst({
        where: {
          tenantId: scope.tenantId,
          equipmentId,
          revokedAt: null,
        },
      });
      if (!active) return;
      await tx.equipmentQrCode.update({
        where: { id: active.id },
        data: { revokedAt: new Date() },
      });
      await tx.equipmentHistory.create({
        data: {
          tenantId: scope.tenantId,
          equipmentId,
          ...auditContext(equipment, actorId, roles),
          changes: changedFields(
            { activeQrId: active.id },
            { activeQrId: null },
          ),
          eventType: 'QR_REVOKED',
          referenceType: 'QR_CODE',
          referenceId: active.id,
        },
      });
    });
  }

  memberList(scope:DataScope, sites:string[]) {
    return this.prisma.equipment.findMany({
      where:{...equipmentWhere(scope),customerSiteId:{in:sites}},
      select:{id:true,customerSiteId:true,assetCode:true,displayName:true,serialNumber:true,status:true,model:{select:{name:true}},
        registration:{select:{status:true,importedCommitment:true}}},
      orderBy:{assetCode:'asc'},
    });
  }

  async resolve(scope: DataScope, token: string) {
    const qr = await this.prisma.equipmentQrCode.findFirst({
      where: {
        tenantId: scope.tenantId,
        token,
        revokedAt: null,
      },
    });
    if (!qr) throw missingQr();
    const equipment = await this.prisma.equipment.findFirst({
      where: {
        ...equipmentWhere(scope),
        ...(scope.customerSiteId ? {customerSiteId:scope.customerSiteId} : {}),
        id: qr.equipmentId,
      },
    });
    if (!equipment) throw missingQr();
    return equipment;
  }
}
