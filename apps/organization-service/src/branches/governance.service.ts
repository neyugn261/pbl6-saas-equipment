import { conflict } from '../common/errors';
import { ActivityQuery, type Entry } from './activity-query';
import {
  activityWindow,
  auditFields,
  DisplayNameLookup,
  toSkipTake,
} from '@pbl6/service-kit';
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ServiceUnavailableException,
  ConflictException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Principal, requireTenantId } from '@pbl6/auth';
import { ServiceHttpClient } from '@pbl6/service-kit';
import { PrismaService } from '../prisma/prisma.service';
import { enqueueSiteRouting } from '../sites/site-routing';
type Impact = {
  orders: number;
  requests: number;
  stock: number;
  pending: number;
  plans: number;
  equipment: number;
  parts: number;
  low: number;
  equipmentRows: { id: string; assetCode: string }[];
};
type Duties = {
  jobs: { id: string; title: string; scheduledStart: string | null }[];
  appointments: number;
  parts: { id: string; name: string; qty: number }[];
};
@Injectable()
export class GovernanceService {
  constructor(
    private db: PrismaService,
    private config: ConfigService,
  ) {}
  private scope(p: Principal) {
    if (!p.roles.includes('TENANT_ADMIN')) throw new ForbiddenException();
    return requireTenantId(p);
  }
  protected async read<T>(p: Principal, key: string, path: string) {
    this.scope(p);
    try {
      return await new ServiceHttpClient({
        name: key.toLowerCase() + '-service',
        baseUrl: this.config.getOrThrow<string>(key + '_SERVICE_URL'),
      }).get<T>(path, { accessToken: p.accessToken });
    } catch {
      throw new ServiceUnavailableException(
        'Chưa kiểm tra được dữ liệu từ ' + key + '. Vui lòng thử lại.',
      );
    }
  }
  async impact(p: Principal, id: string) {
    const tenantId = this.scope(p),
      suffix = '/tenant-review/branch/' + id;
    if (
      !(await this.db.branch.findFirst({
        where: { tenantId, id, deletedAt: null },
      }))
    )
      throw new NotFoundException('Không tìm thấy chi nhánh.');
    const [wo, sr, stock, plans, assets, sites, staff] = await Promise.all([
      this.read<Pick<Impact, 'orders'>>(
        p,
        'WORKORDER',
        '/work-orders' + suffix,
      ),
      this.read<Pick<Impact, 'requests'>>(
        p,
        'SERVICE_REQUEST',
        '/service-requests' + suffix,
      ),
      this.read<Pick<Impact, 'stock' | 'pending' | 'parts' | 'low'>>(
        p,
        'INVENTORY',
        suffix,
      ),
      this.read<Pick<Impact, 'plans'>>(
        p,
        'MAINTENANCE',
        '/maintenance-plans' + suffix,
      ),
      this.read<Pick<Impact, 'equipment' | 'equipmentRows'>>(
        p,
        'ASSET',
        '/equipment' + suffix,
      ),
      this.db.customerSite.count({
        where: { tenantId, defaultServicingBranchId: id, deletedAt: null },
      }),
      this.db.branchUserAssignment.count({ where: { tenantId, branchId: id } }),
    ]);
    return { ...wo, ...sr, ...stock, ...plans, ...assets, sites, staff };
  }
  async assertClear(p: Principal, id: string) {
    const x = await this.impact(p, id);
    if (
      [
        x.orders,
        x.requests,
        x.stock,
        x.pending,
        x.plans,
        x.equipment,
        x.sites,
        x.staff,
      ].some((n) => n !== 0)
    )
      throw conflict(
        'BRANCH_IN_USE',
        'Chi nhánh còn trách nhiệm. Mở Tổng quan chi nhánh để kiểm tra và bàn giao trước.',
      );
  }
  async duties(p: Principal, id: string) {
    const suffix = '/tenant-review/staff/' + id;
    const [jobs, parts] = await Promise.all([
      this.read<Pick<Duties, 'jobs' | 'appointments'>>(
        p,
        'WORKORDER',
        '/work-orders' + suffix,
      ),
      this.read<Pick<Duties, 'parts'>>(p, 'INVENTORY', suffix),
    ]);
    return { ...jobs, ...parts };
  }
  async checkMove(
    p: Principal,
    userId: string,
    branchId: string,
    primary: boolean,
    remove = false,
  ) {
    const previous = await this.db.branchUserAssignment.findFirst({
      where: { tenantId: this.scope(p), userId, isPrimary: true },
    });
    if (
      !previous ||
      (!remove && (!primary || previous.branchId === branchId)) ||
      (remove && previous.branchId !== branchId)
    )
      return;
    const x = await this.duties(p, userId);
    if (x.jobs.length || x.parts.length)
      throw new ConflictException(
        'Cần bàn giao lệnh đang mở và đối soát vật tư trước khi chuyển chi nhánh.',
      );
  }
  async move(p: Principal, id: string, target: string) {
    const tenantId = this.scope(p);
    if (id === target)
      throw new ConflictException('Vui lòng chọn chi nhánh khác.');
    return this.db.$transaction(
      async (tx) => {
        const branches = await tx.branch.findMany({
          where: { tenantId, id: { in: [id, target] }, deletedAt: null },
        });
        if (
          branches.length !== 2 ||
          !branches.some((b) => b.id === target && b.status === 'ACTIVE')
        )
          throw new ConflictException('Chi nhánh nhận phải đang hoạt động.');
        const sites = await tx.customerSite.findMany({
          where: { tenantId, deletedAt: null, defaultServicingBranchId: id },
          select: { id: true },
        });
        for (const site of sites) {
          const changed = await tx.customerSite.update({
            where: { id: site.id, tenantId, defaultServicingBranchId: id },
            data: {
              defaultServicingBranchId: target,
              routingVersion: { increment: 1 },
            },
          });
          await enqueueSiteRouting(tx, changed);
        }
        await tx.platformAudit.create({
          data: {
            tenantId,
            actorId: p.userId,
            targetId: id,
            targetType: 'BRANCH',
            action: 'SITE_TRANSFER',
            before: { branchId: id },
            after: { branchId: target, count: sites.length },
          },
        });
        return { count: sites.length };
      },
      { isolationLevel: 'Serializable', timeout: 30000 },
    );
  }
  async invitations(p:Principal) {
    const tenantId=this.scope(p);
    const branches=await this.db.branch.findMany({where:{tenantId,deletedAt:null,status:'ACTIVE'},select:{id:true,name:true},orderBy:{name:'asc'}});
    const primary=await this.db.branchUserAssignment.findMany({
      where:{tenantId,isPrimary:true,branchId:{in:branches.map(b=>b.id)}},select:{userId:true,branchId:true}});
    const map=new Map(primary.map(a=>[a.userId,a.branchId]));
    const items:{id:string;branchId:string|null}[]=[];
    for(let page=1;;page++){
      const result=await this.read<{items:{id:string}[];total:number}>(p,'IDENTITY','/users/staff-invitations?pageSize=100&page='+page);
      items.push(...result.items.map(row=>({...row,branchId:map.get(row.id)??null})));
      if(!result.items.length||page*100>=result.total)break;
    }
    return {branches,items};
  }
  async staff(p: Principal) {
    const tenantId = this.scope(p);
    const assignments = await this.db.branchUserAssignment.findMany({
      where: { tenantId, branch: { deletedAt: null, status: 'ACTIVE' } },
      select: { userId: true, branchId: true, isPrimary: true },
    });
    type Member = {
      id: string;
      fullName: string;
      email: string;
      roles: string[];
      status: string;
      userType: string;
    };
    const items: Member[] = [];
    for (let page = 1; ; page++) {
      const result = await this.read<{ items: Member[]; total: number }>(
        p,
        'IDENTITY',
        '/users?pageSize=100&userType=TENANT_STAFF&page=' + page,
      );
      items.push(
        ...result.items
          .filter((x) => x.userType === 'TENANT_STAFF')
          .map(({ id, fullName, email, roles, status, userType }) => ({
            id,
            fullName,
            email,
            roles,
            status,
            userType,
          })),
      );
      if (!result.items.length || page * 100 >= result.total) break;
    }
    return items.map((x) => ({
      ...x,
      assignments: assignments.filter((a) => a.userId === x.id),
    }));
  }
  async events(p: Principal, q: ActivityQuery, userId?: string) {
    const tenantId = this.scope(p),
      asOf = q.asOf ?? new Date().toISOString(),
      range = activityWindow(Object.assign(q, { asOf }));
    const sources = [
      ['staff', 'IDENTITY', '/roles/tenant-events'],
      ['stock', 'INVENTORY', '/tenant-review/events'],
      ['stock', 'INVENTORY', '/tenant-review/decisions'],
      ['stock', 'INVENTORY', '/tenant-review/adjustments'],
      ['equipment', 'ASSET', '/equipment/tenant-review/events'],
      ['policy', 'ASSET', '/equipment/tenant-review/models'],
      ['policy', 'MAINTENANCE', '/maintenance-plans/tenant-review/events'],
    ].filter(
      ([group]) =>
        (!userId || group === 'staff') && (!q.group || q.group === group),
    );
    const missing = new Set<string>();
    const remote = await Promise.all(
      sources.map(async ([group, key, path]) => {
        const items: Entry[] = [];
        try {
          for (let page = 1; ; page++) {
            const params = new URLSearchParams({
              from: q.from,
              to: q.to,
              asOf,
              page: String(page),
              pageSize: '100',
              ...(q.actorId ? { actorId: q.actorId } : {}),
            });
            const batch = await this.read<Entry[]>(p, key, path + '?' + params);
            items.push(...batch);
            if (batch.length < 100) break;
          }
        } catch {
          missing.add(key);
        }
        return items.map((x) => ({ ...x, group }));
      }),
    );
    const groups: Record<string, string[]> = {
      staff: ['STAFF_BRANCH', 'STAFF_REMOVE'],
      branch: [
        'SITE_TRANSFER',
        'BRANCH_CREATED',
        'BRANCH_UPDATED',
        'BRANCH_REMOVED',
        'BRANCH_STATUS',
      ],
      subscription: [
        'CONTRACT_AMENDED',
        'PRIMARY_PERIOD_CONFIRMED',
        'LEGACY_TERMS_CONFIRMED',
        'UPGRADE_REQUEST_CREATED',
        'UPGRADE_REQUEST_CANCELLED',
        'UPGRADE_REQUEST_PROCESSING',
        'UPGRADE_REQUEST_APPROVED',
        'UPGRADE_REQUEST_REJECTED',
        'UPGRADE_REQUEST_COMPLETED',
        'UPGRADE_REQUEST_APPLIED',
      ],
    };
    const actions = Object.entries(groups)
      .filter(
        ([g]) => (!userId || g === 'staff') && (!q.group || g === q.group),
      )
      .flatMap(([, a]) => a);
    const [local, branches, plans] = await Promise.all([
      this.db.platformAudit.findMany({
        where: {
          tenantId,
          occurredAt: range,
          actorId: q.actorId,
          targetId: userId,
          action: { in: actions },
        },
        select: {
          id: true,
          actorId: true,
          occurredAt: true,
          action: true,
          targetId: true,
          before: true,
          after: true,
          reason: true,
        },
      }),
      this.db.branch.findMany({
        where: { tenantId },
        select: { id: true, name: true },
      }),
      this.db.subscriptionPlan.findMany({ select: { id: true, name: true } }),
    ]);
    const planNames = new Map(plans.map((x) => [x.id, x.name]));
    const branchNames = new Map(branches.map((b) => [b.id, b.name]));
    const rows: (Entry & { group: string })[] = [
      ...remote.flat(),
      ...local.map((r) => {
        const group = Object.keys(groups).find((k) =>
          groups[k].includes(r.action),
        )!;
        const clean = (v: unknown) =>
          auditFields(
            v,
            group === 'subscription'
              ? [
                  'number',
                  'revision',
                  'plan',
                  'startsOn',
                  'status',
                  'effectiveOn',
                  'targetPlanId',
                  'planId',
                  'primary',
                ]
              : [
                  'branchId',
                  'name',
                  'address',
                  'phone',
                  'email',
                  'status',
                  'count',
                ],
          );
        const after = clean(r.after),
          before = clean(r.before);
        return {
          ...r,
          group,
          occurredAt: r.occurredAt.toISOString(),
          before,
          after,
          reason:
            group === 'subscription' && r.action !== 'UPGRADE_REQUEST_CREATED'
              ? null
              : r.reason,
        };
      }),
    ].filter((r) => !userId || r.targetId === userId);
    const ids = (field: string) => [
      ...new Set(
        rows
          .flatMap((r) => [r.before?.[field], r.after?.[field]])
          .filter(
            (v): v is string =>
              typeof v === 'string' && /^[a-f0-9-]{36}$/i.test(v),
          ),
      ),
    ];
    const [users, sites, locations] = await Promise.all([
      new DisplayNameLookup({
        identity: this.config.get<string>('IDENTITY_SERVICE_URL'),
      }).lookup(
        'users',
        rows.flatMap((r) => [
          r.actorId,
          r.group === 'staff' ? r.targetId : null,
        ]),
        p,
      ),
      this.db.customerSite.findMany({
        where: { tenantId, id: { in: ids('customerSiteId') } },
        select: { id: true, name: true },
      }),
      this.db.location.findMany({
        where: { tenantId, id: { in: ids('locationId') } },
        select: { id: true, name: true },
      }),
    ]);
    const places = new Map([...sites, ...locations].map((x) => [x.id, x.name]));
    const models = new Map<string, string>();
    const modelIds = [
      ...new Set(
        rows
          .filter((r) => r.action.startsWith('POLICY_'))
          .map((r) => r.targetId),
      ),
    ];
    for (let i = 0; i < modelIds.length; i += 100) {
      try {
        const batch = await this.read<
          { id: string; name: string; modelCode: string }[]
        >(
          p,
          'ASSET',
          '/equipment/tenant-review/names?ids=' +
            modelIds.slice(i, i + 100).join(','),
        );
        for (const model of batch)
          models.set(model.id, model.modelCode + ' · ' + model.name);
      } catch {
        missing.add('ASSET');
      }
    }
    const resolve = (v: Entry['before']) =>
      Object.fromEntries(
        Object.entries(v ?? {}).map(([k, x]) => [
          k,
          typeof x === 'string'
            ? (branchNames.get(x) ?? places.get(x) ?? planNames.get(x) ?? x)
            : x,
        ]),
      );
    const search = (v: string) =>
      v
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd');
    const term = search(q.q?.trim() ?? '');
    const filtered = rows.flatMap((r) => {
      const branchIds = [
        r.branchId,
        r.after?.branchId,
        r.before?.branchId,
        r.after?.serviceBranchId,
        r.before?.serviceBranchId,
        r.after?.soldBranchId,
        r.before?.soldBranchId,
        r.group === 'branch' ? r.targetId : null,
      ].filter((v): v is string => typeof v === 'string');
      if (q.branchId && !branchIds.includes(q.branchId)) return [];
      const before = resolve(r.before),
        after = resolve(r.after);
      const actorName = r.actorId
        ? (users.get(r.actorId)?.name ?? 'Chưa rõ người thực hiện')
        : 'Hệ thống';
      const targetName =
        r.targetName ||
        users.get(r.targetId)?.name ||
        branchNames.get(r.targetId) ||
        models.get(r.targetId) ||
        String(
          after.targetPlanId ??
            after.planId ??
            after.number ??
            after.code ??
            after.name ??
            before.name ??
            '',
        );
      const branchName = branchNames.get(branchIds[0]) ?? '';
      if (
        term &&
        !search(
          [targetName, actorName, branchName, r.targetId, r.reason].join(' '),
        ).includes(term)
      )
        return [];
      return [{ ...r, branchName, actorName, targetName, before, after }];
    });
    const options = [...new Set(filtered.map((r) => r.action))].sort();
    const sorted = filtered
      .filter((r) => !q.action || r.action === q.action)
      .sort(
        (a, b) =>
          b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id),
      );
    const { skip, take } = toSkipTake(q);
    return {
      items: sorted.slice(skip, skip + take),
      total: sorted.length,
      options,
      missing: [...missing],
      asOf,
    };
  }
}
