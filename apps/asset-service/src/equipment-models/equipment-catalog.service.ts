import { createHash } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { dataScope, type Principal } from '@pbl6/auth';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateCatalogItemDto } from './dto/create-catalog-item.dto';

const normalizedCode = (prefix: string, name: string) => {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const hash = createHash('sha256')
    .update(name)
    .digest('hex')
    .slice(0, 10)
    .toUpperCase();
  return `${prefix}-${slug ? slug.slice(0, 36) : hash}`.slice(0, 50);
};

@Injectable()
export class EquipmentCatalogService {
  constructor(private readonly db: PrismaService) {}

  async summary(p: Principal) {
    const where = { tenantId: dataScope(p).tenantId };
    const [manufacturers, categories, models] = await this.db.$transaction([
      this.db.equipmentManufacturer.count({ where }),
      this.db.equipmentCategory.count({ where }),
      this.db.equipmentModel.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { manufacturers, categories, models };
  }

  async manufacturers(p: Principal, q?: string) {
    const tenantId = dataScope(p).tenantId;
    return this.db.equipmentManufacturer.findMany({
      where: {
        tenantId,
        ...(q?.trim()
          ? {
              OR: [
                { code: { contains: q.trim(), mode: 'insensitive' } },
                { name: { contains: q.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
      take: 500,
    });
  }

  async categories(p: Principal, q?: string, manufacturerId?: string) {
    const tenantId = dataScope(p).tenantId;
    return this.db.equipmentCategory.findMany({
      where: {
        tenantId,
        ...(manufacturerId
          ? { models: { some: { tenantId, manufacturerId } } }
          : {}),
        ...(q?.trim()
          ? {
              OR: [
                { code: { contains: q.trim(), mode: 'insensitive' } },
                { name: { contains: q.trim(), mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
      take: 500,
    });
  }

  async createManufacturer(p: Principal, input: CreateCatalogItemDto) {
    return this.db.equipmentManufacturer.create({
      data: {
        tenantId: dataScope(p).tenantId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
      },
    });
  }

  async createCategory(p: Principal, input: CreateCatalogItemDto) {
    return this.db.equipmentCategory.create({
      data: {
        tenantId: dataScope(p).tenantId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
      },
    });
  }

  async resolveManufacturer(
    p: Principal,
    input: { code?: string; name: string },
  ) {
    const tenantId = dataScope(p).tenantId;
    const code = input.code?.trim().toUpperCase();
    if (code) {
      const row = await this.db.equipmentManufacturer.findFirst({
        where: { tenantId, code, status: 'ACTIVE' },
      });
      if (!row)
        throw new NotFoundException({
          code: 'MANUFACTURER_NOT_FOUND',
          message: 'Manufacturer code was not found in this tenant',
        });
      return row;
    }
    const name = input.name.trim();
    let row = await this.db.equipmentManufacturer.findFirst({
      where: { tenantId, name, status: 'ACTIVE' },
    });
    if (row) return row;
    let generated = normalizedCode('MFG', name);
    row = await this.db.equipmentManufacturer.findFirst({
      where: { tenantId, code: generated },
    });
    if (row && row.name !== name) {
      const suffix = createHash('sha256')
        .update(name)
        .digest('hex')
        .slice(0, 10)
        .toUpperCase();
      generated = `${generated.slice(0, 39)}-${suffix}`;
      row = await this.db.equipmentManufacturer.findFirst({
        where: { tenantId, code: generated },
      });
    }
    return (
      row ??
      this.db.equipmentManufacturer.create({
        data: { tenantId, code: generated, name },
      })
    );
  }

  async resolveCategory(p: Principal, input: { code?: string; name?: string }) {
    const tenantId = dataScope(p).tenantId;
    const code = input.code?.trim().toUpperCase();
    if (code) {
      const row = await this.db.equipmentCategory.findFirst({
        where: { tenantId, code, status: 'ACTIVE' },
      });
      if (!row)
        throw new NotFoundException({
          code: 'CATEGORY_NOT_FOUND',
          message: 'Category code was not found in this tenant',
        });
      return row;
    }
    const name = input.name?.trim() || 'Chưa phân loại';
    let row = await this.db.equipmentCategory.findFirst({
      where: { tenantId, name, status: 'ACTIVE' },
    });
    if (row) return row;
    const unclassified = !input.name?.trim();
    let generated = unclassified ? 'UNCLASSIFIED' : normalizedCode('CAT', name);
    row = await this.db.equipmentCategory.findFirst({
      where: { tenantId, code: generated },
    });
    if (row && row.name !== name) {
      const suffix = createHash('sha256')
        .update(name)
        .digest('hex')
        .slice(0, 10)
        .toUpperCase();
      generated = `${generated.slice(0, 39)}-${suffix}`;
      row = await this.db.equipmentCategory.findFirst({
        where: { tenantId, code: generated },
      });
    }
    return (
      row ??
      this.db.equipmentCategory.create({
        data: { tenantId, code: generated, name, reviewRequired: unclassified },
      })
    );
  }
}
