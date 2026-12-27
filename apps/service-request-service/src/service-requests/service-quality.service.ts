import {
  Inject,
  Optional,
  ServiceUnavailableException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  assertBranchAccess,
  branchWhere,
  dataScope,
  type Principal,
} from '@pbl6/auth';
import { ASSET_CLIENT, type AssetClient } from '../asset/asset-client';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client.js';
import {
  CostRevisionInput,
  FeedbackInput,
  ServiceBusinessQuery,
} from './service-quality.dto';

type Feedback = {
  id: string;
  rating: number;
  comment: string;
  createdAt: Date;
};
type CostRecord = {
  version: number;
  reason: string;
  items: unknown;
  totalAmount: string;
  createdAt: Date;
  actorId: string;
};
const feedbackColumns = Prisma.sql`id,rating,comment,created_at AS "createdAt"`;
const costColumns = Prisma.sql`version,reason,items,total_amount::text AS "totalAmount",created_at AS "createdAt",actor_id AS "actorId"`;
@Injectable()
export class ServiceQualityService {
  constructor(
    private readonly db: PrismaService,
    @Optional() @Inject(ASSET_CLIENT) private readonly assets?: AssetClient,
  ) {}
  async request(p: Principal, id: string) {
    const scope = dataScope(p);
    if (p.userType === 'CUSTOMER' && !p.roles.includes('CUSTOMER_ADMIN'))
      throw new ForbiddenException();
    const row = await this.db.serviceRequest.findFirst({
      where: {
        tenantId: scope.tenantId,
        id,
        ...(scope.customerId
          ? { customerId: scope.customerId }
          : branchWhere(p)),
      },
    });
    if (!row)
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Không tìm thấy hồ sơ trong phạm vi tài khoản.',
      });
    return row;
  }
  async feedback(p: Principal, id: string) {
    const row = await this.request(p, id);
    const records = await this.db.$queryRaw<
      Feedback[]
    >`SELECT ${feedbackColumns} FROM service_feedback WHERE tenant_id=${row.tenantId}::uuid AND request_id=${id}::uuid`;
    return {
      feedback: records[0] ?? null,
      canSubmit:
        p.userType === 'CUSTOMER' &&
        p.roles.includes('CUSTOMER_ADMIN') &&
        row.status === 'CLOSED' &&
        !records.length,
    };
  }
  async submitFeedback(p: Principal, id: string, input: FeedbackInput) {
    if (p.userType !== 'CUSTOMER' || !p.roles.includes('CUSTOMER_ADMIN'))
      throw new ForbiddenException();
    const row = await this.request(p, id);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM service_requests WHERE tenant_id=${row.tenantId}::uuid AND id=${id}::uuid FOR UPDATE`;
      const current = await tx.serviceRequest.findFirst({
        where: {
          id,
          tenantId: row.tenantId,
          customerId: p.customerId!,
          status: 'CLOSED',
        },
      });
      if (!current)
        throw new ConflictException({
          code: 'FEEDBACK_NOT_READY',
          message: 'Chỉ đánh giá hồ sơ đã đóng và xác nhận kết quả.',
        });
      const old = await tx.$queryRaw<
        Feedback[]
      >`SELECT ${feedbackColumns} FROM service_feedback WHERE request_id=${id}::uuid AND tenant_id=${row.tenantId}::uuid`;
      if (old.length) {
        if (
          old[0].rating === input.rating &&
          old[0].comment === (input.comment ?? '')
        )
          return old[0];
        throw new ConflictException({
          code: 'FEEDBACK_EXISTS',
          message: 'Khách hàng đã đánh giá hồ sơ này.',
        });
      }
      const [created] = await tx.$queryRaw<
        Feedback[]
      >`INSERT INTO service_feedback(tenant_id,request_id,customer_id,actor_id,rating,comment) VALUES(${row.tenantId}::uuid,${id}::uuid,${row.customerId}::uuid,${p.userId}::uuid,${input.rating},${input.comment ?? ''}) RETURNING ${feedbackColumns}`;
      return created;
    });
  }
  private staff(p: Principal) {
    if (
      p.userType !== 'TENANT_STAFF' ||
      !p.roles.some((r) => r === 'TENANT_ADMIN' || r === 'SERVICE_MANAGER')
    )
      throw new ForbiddenException();
  }
  async costs(p: Principal, id: string) {
    this.staff(p);
    const row = await this.request(p, id);
    const history = await this.db.$queryRaw<
      CostRecord[]
    >`SELECT ${costColumns} FROM service_cost_revisions WHERE tenant_id=${row.tenantId}::uuid AND request_id=${id}::uuid ORDER BY version DESC`;
    return { current: history[0] ?? null, history, currency: 'VND' };
  }
  async saveCosts(p: Principal, id: string, input: CostRevisionInput) {
    this.staff(p);
    const row = await this.request(p, id);
    const items = input.items.map((x) => ({
      ...x,
      description: x.description.trim(),
      amount: (BigInt(x.unitCost) * BigInt(x.quantity)).toString(),
    }));
    const total = items.reduce((sum, x) => sum + BigInt(x.amount), 0n);
    if (total > 999999999999999999n)
      throw new BadRequestException('Tổng chi phí vượt giới hạn.');
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM service_requests WHERE tenant_id=${row.tenantId}::uuid AND id=${id}::uuid FOR UPDATE`;
      const current = await tx.serviceRequest.findFirst({
        where: { tenantId: row.tenantId, id, ...branchWhere(p) },
      });
      if (!current) throw new NotFoundException();
      const versions = await tx.$queryRaw<
        { version: number }[]
      >`SELECT version FROM service_cost_revisions WHERE tenant_id=${row.tenantId}::uuid AND request_id=${id}::uuid ORDER BY version DESC LIMIT 1`;
      if ((versions[0]?.version ?? 0) !== input.version)
        throw new ConflictException({
          code: 'COST_VERSION_CONFLICT',
          message:
            'Chi phí đã được cập nhật ở phiên khác. Tải lại trước khi sửa.',
        });
      const [record] = await tx.$queryRaw<
        CostRecord[]
      >`INSERT INTO service_cost_revisions(tenant_id,request_id,version,actor_id,reason,items,total_amount) VALUES(${row.tenantId}::uuid,${id}::uuid,${input.version + 1},${p.userId}::uuid,${input.reason.trim()},${JSON.stringify(items)}::jsonb,${total.toString()}::numeric) RETURNING ${costColumns}`;
      return record;
    });
  }
  async business(p: Principal, q: ServiceBusinessQuery) {
    this.staff(p);
    const { tenantId } = dataScope(p);
    if (q.branchId) assertBranchAccess(p, q.branchId);
    if (q.from && q.to && q.from > q.to)
      throw new BadRequestException('Khoảng ngày không hợp lệ.');
    const filters: Prisma.Sql[] = [Prisma.sql`r.tenant_id=${tenantId}::uuid`];
    if (q.branchId) filters.push(Prisma.sql`r.branch_id=${q.branchId}::uuid`);
    const scopedBranch = branchWhere(p).branchId;
    if (scopedBranch)
      filters.push(Prisma.sql`r.branch_id=${scopedBranch}::uuid`);
    if (q.customerId)
      filters.push(Prisma.sql`r.customer_id=${q.customerId}::uuid`);
    if (q.q)
      filters.push(
        Prisma.sql`(r.request_no ILIKE ${'%' + q.q + '%'} OR r.title ILIKE ${'%' + q.q + '%'})`,
      );
    // One scoped set for all pages, distribution, branch ratings and totals.
    if (q.from)
      filters.push(
        Prisma.sql`r.created_at>=${new Date(q.from + 'T00:00:00+07:00')}`,
      );
    if (q.to)
      filters.push(
        Prisma.sql`r.created_at<${new Date(Date.parse(q.to + 'T00:00:00+07:00') + 86400000)}`,
      );
    if (q.categoryId) {
      if (!this.assets) throw new ServiceUnavailableException();
      const ids = await this.assets.searchEquipmentIds(
        '',
        p.accessToken,
        undefined,
        q.categoryId,
      );
      filters.push(Prisma.sql`r.equipment_id=ANY(${ids}::uuid[])`);
    }
    if (q.equipmentId)
      filters.push(Prisma.sql`r.equipment_id=${q.equipmentId}::uuid`);
    if (q.serviceType === 'incidents')
      filters.push(
        Prisma.sql`r.type IN ('REPAIR','WARRANTY') AND r.status NOT IN ('REJECTED','CANCELLED')`,
      );
    else if (q.serviceType) filters.push(Prisma.sql`r.type=${q.serviceType}`);
    const rating =
      q.rating === 'rated'
        ? Prisma.sql`rating IS NOT NULL`
        : q.rating === 'low'
          ? Prisma.sql`rating BETWEEN 1 AND 2`
          : q.rating
            ? Prisma.sql`rating=${Number(q.rating)}`
            : Prisma.sql`true`;
    const column =
      q.sort === 'approved'
        ? Prisma.sql`"approvedAmount"::numeric`
        : q.sort === 'internal'
          ? Prisma.sql`"internalCost"::numeric`
          : q.sort === 'rating'
            ? Prisma.sql`rating`
            : q.sort === 'feedback'
              ? Prisma.sql`"feedbackAt"`
              : q.sort === 'number'
                ? Prisma.sql`"requestNo"`
                : Prisma.sql`"createdAt"`;
    const order = Prisma.sql`${column} ${q.direction === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`} NULLS LAST,id`;
    if (q.cost === 'approved') filters.push(Prisma.sql`e.id IS NOT NULL`);
    if (q.cost === 'recorded') filters.push(Prisma.sql`c.id IS NOT NULL`);
    if (q.cost === 'missing') filters.push(Prisma.sql`c.id IS NULL`);
    const [report] = await this.db.$queryRaw<
      {
        items: Record<string, unknown>[];
        total: number;
        summary: Record<string, unknown>;
      }[]
    >`
      WITH eligible AS (
        SELECT r.id,r.type,r.request_no AS "requestNo",r.title,r.status,r.customer_id AS "customerId",
          r.equipment_id AS "equipmentId",r.branch_id AS "branchId",r.created_at AS "createdAt",
          f.rating,f.comment AS "feedbackComment",f.created_at AS "feedbackAt",
          c.total_amount::text AS "internalCost",c.version AS "costVersion",c.items AS "costItems",
          e.id AS "estimateId",e.revision_no AS "estimateRevision",e.total_amount::text AS "approvedAmount",
          e.responded_at AS "approvedAt",r.resolution_result
        FROM service_requests r
        LEFT JOIN service_feedback f ON f.tenant_id=r.tenant_id AND f.request_id=r.id
        LEFT JOIN LATERAL(SELECT * FROM service_cost_revisions WHERE tenant_id=r.tenant_id AND request_id=r.id ORDER BY version DESC LIMIT 1)c ON true
        LEFT JOIN LATERAL(SELECT * FROM cost_estimates WHERE tenant_id=r.tenant_id AND request_id=r.id AND status='APPROVED' ORDER BY revision_no DESC LIMIT 1)e ON true
        WHERE ${Prisma.join(filters, ' AND ')}
      ), scoped AS (SELECT * FROM eligible WHERE ${rating}),
      repeated AS (
        SELECT "equipmentId",count(*) AS count FROM eligible WHERE type IN ('REPAIR','WARRANTY')
        AND status NOT IN ('REJECTED','CANCELLED') GROUP BY "equipmentId" HAVING count(*)>1
        ORDER BY count(*) DESC,"equipmentId" LIMIT 5
      ), page_rows AS (
        SELECT * FROM scoped ORDER BY ${order} LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}
      ), ratings AS (
        SELECT "branchId",round(avg(rating),2) AS average,count(*) AS count
        FROM scoped WHERE rating IS NOT NULL GROUP BY "branchId"
      )
      SELECT count(*)::int AS total,
        COALESCE((SELECT jsonb_agg((to_jsonb(p)-'resolution_result') || jsonb_build_object('estimateParts',
          (SELECT jsonb_agg(jsonb_build_object('description',description,'quantity',quantity,'amount',amount::text) ORDER BY id)
           FROM cost_estimate_items WHERE tenant_id=${tenantId}::uuid AND estimate_id=p."estimateId" AND item_type='PART'))
          ORDER BY ${order}) FROM page_rows p),'[]'::jsonb) AS items,
        jsonb_build_object(
          'eligibleCount',(SELECT count(*) FROM eligible WHERE status='CLOSED'),
          'ratedCount',(SELECT count(rating) FROM eligible WHERE status='CLOSED'),
          'lowCount',(SELECT count(*) FROM eligible WHERE rating BETWEEN 1 AND 2),
          'repeated',coalesce((SELECT jsonb_agg(t ORDER BY count DESC,"equipmentId") FROM repeated t),'[]'::jsonb),
          'openRequestCount',count(*) FILTER(WHERE status NOT IN ('CLOSED','CANCELLED','REJECTED','RESOLVED')),
          'unresolvedCount',count(*) FILTER(WHERE resolution_result IN ('UNRESOLVED','PARTIALLY_RESOLVED')),
          'feedbackCount',count(rating),'averageRating',round(avg(rating),2)::text,
          'approvedCount',count("estimateId"),'approvedAmount',coalesce(sum("approvedAmount"::numeric),0)::text,
          'internalCost',coalesce(sum("internalCost"::numeric),0)::text,
          'distribution',jsonb_build_array(count(*) FILTER(WHERE rating=1),count(*) FILTER(WHERE rating=2),
            count(*) FILTER(WHERE rating=3),count(*) FILTER(WHERE rating=4),count(*) FILTER(WHERE rating=5)),
          'branchRatings',coalesce((SELECT jsonb_agg(b) FROM ratings b),'[]'::jsonb)
        ) AS summary FROM scoped`;
    return { ...report, page: q.page, pageSize: q.pageSize };
  }
  async customerCounts(p: Principal, ids: string[]) {
    this.staff(p);
    const where = {
      tenantId: dataScope(p).tenantId,
      ...branchWhere(p),
      customerId: { in: ids },
    };
    const [open, history] = await Promise.all([
      this.db.serviceRequest.groupBy({
        by: ['customerId'],
        where: {
          ...where,
          status: { notIn: ['CLOSED', 'CANCELLED', 'REJECTED', 'RESOLVED'] },
        },
        _count: true,
      }),
      this.db.serviceRequest.groupBy({
        by: ['customerId'],
        where,
        _max: { createdAt: true },
      }),
    ]);
    return Object.fromEntries(
      ids.map((id) => [
        id,
        {
          openCount: open.find((x) => x.customerId === id)?._count ?? 0,
          lastRequestAt:
            history.find((x) => x.customerId === id)?._max.createdAt ?? null,
        },
      ]),
    );
  }
}
