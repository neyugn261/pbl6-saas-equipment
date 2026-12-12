import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { toPage, toSkipTake } from '@pbl6/service-kit';
import { conflict, notFound, unprocessable } from '../common/errors';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ContractFilter, ContractTermsDto, CreateContractDto, ListContractsDto, RenewContractDto,
} from './dto/contract.dto';
import { TenantsService } from './tenants.service';
import { SubscriptionsService, presentPeriod } from './subscriptions.service';

export const CONTRACT_FILE_LIMIT = 2 * 1024 * 1024;
export type ContractFile = { originalname: string; buffer: Buffer };
const includeContract = {
  attachment: { select: { name: true } },
  tenant: { select: { name: true, code: true } },
} satisfies Prisma.TenantContractInclude;
type Contract = Prisma.TenantContractGetPayload<{ include: typeof includeContract }>;

function todayInVietnam() {
  return new Date(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
}

function present(row: Contract, today: Date) {
  const status = row.terminated ? 'TERMINATED'
    : row.startsOn > today ? 'UPCOMING'
    : row.endsOn < today ? 'EXPIRED' : 'ACTIVE';
  return {
    ...row,
    signedOn: row.signedOn.toISOString().slice(0, 10),
    startsOn: row.startsOn.toISOString().slice(0, 10),
    endsOn: row.endsOn.toISOString().slice(0, 10),
    status,
  };
}

function statusFilter(status: ContractFilter | undefined, today: Date): Prisma.TenantContractWhereInput {
  const upcoming = { terminated: false, startsOn: { gt: today } };
  const active = { terminated: false, startsOn: { lte: today }, endsOn: { gte: today } };
  switch (status) {
    case 'UPCOMING': return upcoming;
    case 'ACTIVE': return active;
    case 'EXPIRED': return { terminated: false, endsOn: { lt: today } };
    case 'TERMINATED': return { terminated: true };
    case 'EXPIRING':
      return { ...active, endsOn: { gte: today, lte: new Date(+today + 30 * 86_400_000) } };
    default: return {};
  }
}

function terms(input: ContractTermsDto) {
  const { signedOn, startsOn, endsOn, platformRepresentative, vendorRepresentative, plan, scope, limits, support } = input;
  if (endsOn < startsOn) throw unprocessable('INVALID_CONTRACT_DATES', 'End date must be on or after the start date');
  return {
    signedOn: new Date(signedOn),
    startsOn: new Date(startsOn),
    endsOn: new Date(endsOn),
    platformRepresentative, vendorRepresentative, plan, scope, limits, support,
  };
}

function attachment(file?: ContractFile) {
  if (!file) return undefined;
  if (file.buffer.length > CONTRACT_FILE_LIMIT || file.buffer.subarray(0, 5).toString() !== '%PDF-')
    throw unprocessable('INVALID_CONTRACT_FILE', 'Select a PDF file up to 2 MB');
  const name = Array.from(file.originalname, char => {
    const code = char.charCodeAt(0);
    return code < 32 || code === 127 || char === '/' || char === '\\' ? '_' : char;
  }).slice(0, 200).join('');
  return { create: { name, content: new Uint8Array(file.buffer) } };
}

@Injectable()
export class TenantContractsService {
  constructor(private readonly db: PrismaService, private readonly tenants: TenantsService,
    private readonly subscriptions: SubscriptionsService) {}

  async list(query: ListContractsDto, tenantId?: string) {
    if (tenantId) await this.tenants.get(tenantId);
    const today = todayInVietnam();
    const periods = await this.db.subscriptionPeriod.findMany({ where: { tenantId: tenantId ?? query.tenantId },
      orderBy: { startsOn: 'asc' }, take: 10001 });
    if (periods.length > 10000) throw new ServiceUnavailableException({ code: 'CONTRACT_SCOPE_TOO_LARGE', message: 'Narrow the tenant filter' });
    const commercialKeys = [...new Map(periods.map(p => [`${p.tenantId}:${p.contractNumber}`, { tenantId: p.tenantId, number: p.contractNumber }])).values()];
    const expiry = new Date(+today + 31 * 86400000);
    const active = periods.filter(p => !p.cancelled && p.primary && !p.terminatedAt && p.startsOn <= today && p.endsExclusive > today);
    const expiringKeys = active.filter(p => p.endsExclusive <= expiry && !periods.some(next =>
      next.tenantId === p.tenantId && next.contractNumber === p.contractNumber && next.primary && !next.cancelled &&
      !next.terminatedAt && +next.startsOn === +p.endsExclusive)).map(p => ({ tenantId: p.tenantId, number: p.contractNumber }));
    const where: Prisma.TenantContractWhereInput = {
      tenantId: tenantId ?? query.tenantId, tenant: { deletedAt: null }, current: true,
      ...(query.planId ? { subscriptionPeriod: { planId: query.planId } } : {}),
      ...(query.status === 'EXPIRING' ? { AND: [{ OR: [
        ...(expiringKeys.length ? [{ OR: expiringKeys }] : []),
        { ...statusFilter('EXPIRING', today), ...(commercialKeys.length ? { NOT: { OR: commercialKeys } } : {}) },
      ] }] } : statusFilter(query.status, today)),
      ...(query.q ? { OR: [{ number: { contains: query.q, mode: 'insensitive' } }, { tenant: { name: { contains: query.q, mode: 'insensitive' } } }] } : {}),
    };
    if (query.endsFrom || query.endsTo) {
      if (query.endsFrom && query.endsTo && query.endsFrom > query.endsTo) throw unprocessable('INVALID_DATE_FILTER', 'End-date range is reversed');
      where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { endsOn: { ...(query.endsFrom ? { gte: new Date(query.endsFrom) } : {}), ...(query.endsTo ? { lte: new Date(query.endsTo) } : {}) } }];
    }
    const [rows, total] = await this.db.$transaction([
      this.db.tenantContract.findMany({
        where, ...toSkipTake(query), orderBy: [{ endsOn: 'asc' }, { id: 'asc' }], include: includeContract,
      }),
      this.db.tenantContract.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return toPage(rows.map(row => ({ ...present(row, today),
      commercial: periods.find(p => p.sourceRevisionId === row.id) ? presentPeriod(periods.find(p => p.sourceRevisionId === row.id)!) : null,
      effectivePeriod: active.find(p => p.tenantId === row.tenantId && p.contractNumber === row.number) ?
        presentPeriod(active.find(p => p.tenantId === row.tenantId && p.contractNumber === row.number)!) : null,
    })), total, query);
  }

  async history(tenantId: string, id: string) {
    const contract = await this.load(tenantId, id);
    const rows = await this.db.tenantContract.findMany({
      where: { tenantId, number: contract.number }, orderBy: { revision: 'desc' }, include: includeContract,
    });
    const periods = await this.db.subscriptionPeriod.findMany({ where: { sourceRevisionId: { in: rows.map(row => row.id) } } });
    return rows.map(row => ({ ...present(row, todayInVietnam()), commercial: periods.find(p => p.sourceRevisionId === row.id) ? presentPeriod(periods.find(p => p.sourceRevisionId === row.id)!) : null }));
  }

  async create(tenantId: string, input: CreateContractDto, recordedBy: string, file?: ContractFile) {
    await this.tenants.get(tenantId);
    return this.db.$transaction(tx => this.createWithin(tx, tenantId, input, recordedBy, file));
  }

  async createWithin(tx: Prisma.TransactionClient, tenantId: string, input: CreateContractDto, recordedBy: string, file?: ContractFile) {
    await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
    const row = await tx.tenantContract.create({
      data: {
        tenantId, number: input.number.toUpperCase(), recordedBy, ...terms(input), attachment: attachment(file),
      },
      include: includeContract,
    });
    await this.subscriptions.sign(tx, tenantId, row.number, row.id, input, false);
    await tx.platformAudit.create({ data: { actorId: recordedBy, tenantId, action: 'CONTRACT_CREATED',
      targetId: row.id, targetType: 'CONTRACT', after: { number: row.number, revision: row.revision } } });
    return present(row, todayInVietnam());
  }

  renew(tenantId: string, id: string, input: RenewContractDto, recordedBy: string, file?: ContractFile) {
    return this.revise(tenantId, id, recordedBy, input.reason, terms(input), file, input);
  }

  terminate(tenantId: string, id: string, reason: string, recordedBy: string) {
    return this.revise(tenantId, id, recordedBy, reason);
  }

  private async revise(
    tenantId: string, id: string, recordedBy: string, reason: string,
    renewal?: ReturnType<typeof terms>, file?: ContractFile, commercial?: ContractTermsDto,
  ) {
    const nextAttachment = attachment(file);
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM tenant_contracts WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
      const old = await tx.tenantContract.findFirst({ where: { id, tenantId, tenant: { deletedAt: null } } });
      if (!old) throw notFound('CONTRACT_NOT_FOUND', 'Contract not found');
      if (!old.current || old.terminated)
        throw conflict('CONTRACT_VERSION_CHANGED', 'Reload the current contract before updating it');
      if (renewal && !commercial?.planId && await tx.subscriptionPeriod.count({ where: { tenantId, contractNumber: old.number } }))
        throw unprocessable('PLAN_REQUIRED', 'Commercial renewals require a currently offered plan');
      if (renewal && renewal.endsOn <= old.endsOn)
        throw unprocessable('INVALID_CONTRACT_RENEWAL', 'The renewal must extend the end date');
      await tx.tenantContract.update({ where: { id }, data: { current: false } });
      const { id: previousId, createdAt: _createdAt, ...previous } = old;
      const previousFile = nextAttachment ? null : await tx.tenantContractAttachment.findUnique({
        where: { contractId: previousId }, select: { name: true, content: true },
      });
      const row = await tx.tenantContract.create({
        data: {
          ...previous, ...renewal, current: true, revision: old.revision + 1, recordedBy, reason,
          terminated: !renewal,
          attachment: nextAttachment ?? (previousFile ? { create: previousFile } : undefined),
        },
        include: includeContract,
      });
      if (commercial) await this.subscriptions.sign(tx, tenantId, row.number, row.id, commercial, true);
      else {
        const now = new Date();
        const today = todayInVietnam();
        await tx.subscriptionPeriod.updateMany({ where: { tenantId, contractNumber: row.number,
          cancelled: false, startsOn: { gt: today } }, data: { cancelled: true, terminatedAt: now } });
        await tx.subscriptionPeriod.updateMany({ where: { tenantId, contractNumber: row.number,
          cancelled: false, startsOn: { lte: today }, endsExclusive: { gt: today }, terminatedAt: null }, data: { terminatedAt: now } });
      }
      await tx.platformAudit.create({ data: { actorId: recordedBy, tenantId,
        action: renewal ? 'CONTRACT_RENEWED' : 'CONTRACT_TERMINATED', targetId: row.id, targetType: 'CONTRACT', reason,
        before: { revision: old.revision }, after: { revision: row.revision, terminated: row.terminated } } });
      return present(row, todayInVietnam());
    });
  }

  async download(tenantId: string, id: string) {
    await this.load(tenantId, id);
    const file = await this.db.tenantContractAttachment.findUnique({ where: { contractId: id } });
    if (!file) throw notFound('CONTRACT_FILE_NOT_FOUND', 'Contract attachment not found');
    return file;
  }

  private async load(tenantId: string, id: string) {
    const row = await this.db.tenantContract.findFirst({ where: { id, tenantId, tenant: { deletedAt: null } } });
    if (!row) throw notFound('CONTRACT_NOT_FOUND', 'Contract not found');
    return row;
  }
}
