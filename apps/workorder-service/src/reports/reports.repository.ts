import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

interface WorkOrderCounts {
  insights: Record<string, unknown>;
  daily: { day: string; created: number; completed: number }[];
  branches: {
    branchId: string | null;
    created: number;
    completed: number;
    open: number;
    byStatus: Record<
      'finished' | 'working' | 'waiting' | 'paused' | 'cancelled',
      number
    > | null;
  }[];
  createdCount: bigint;
  createdByStatus: Record<string, number>;
  completedCount: bigint;
}

export interface RawTechnicianKpiRow {
  technicianId: string;
  employeeCode: string;
  userId: string;
  branchId: string;
  status: string;
  completedCount: bigint | number;
  resolvedRepairCount: bigint | number;
  eligibleRepairCount: bigint | number;
  onTimeCount: bigint | number;
  scheduledCount: bigint | number;
  firstTimeFixCount: bigint | number;
  totalDurationHours: number | string | null;
  durationCount: bigint | number;
  repairCount: bigint | number;
  warrantyCount: bigint | number;
  maintenanceCount: bigint | number;
  inspectionCount: bigint | number;
}

export interface RawTechnicianWorkOrderRow {
  id: string;
  workOrderNo: string;
  title: string;
  type: string;
  priority: string;
  status: string;
  customerId: string;
  equipmentId: string;
  branchId: string | null;
  scheduledStart: Date | string | null;
  scheduledEnd: Date | string | null;
  startedAt: Date | string | null;
  completedAt: Date | string;
  durationHours: number | null;
  isOnTime: boolean | null;
  reportResult: string | null;
  isFirstTimeFix: boolean | null;
}

@Injectable()
export class ReportsRepository {
  constructor(private readonly db: PrismaService) {}
  async overview(
    tenantId: string,
    from: string,
    to: string,
    branchId: string | null,
  ) {
    const trend = await this.db.$queryRaw<
      { month: string; created: number; completed: number }[]
    >`
      WITH events AS (
        SELECT to_char(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS month,1 AS created,0 AS completed
        FROM work_orders WHERE tenant_id=${tenantId}::uuid AND created_at>=${from}::timestamptz AND created_at<${to}::timestamptz AND (${branchId}::uuid IS NULL OR branch_id=${branchId}::uuid)
        UNION ALL
        SELECT to_char(completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM'),0,1
        FROM work_orders WHERE tenant_id=${tenantId}::uuid AND status='COMPLETED' AND completed_at>=${from}::timestamptz AND completed_at<${to}::timestamptz AND (${branchId}::uuid IS NULL OR branch_id=${branchId}::uuid)
      ) SELECT month,sum(created)::int AS created,sum(completed)::int AS completed FROM events GROUP BY month ORDER BY month`;
    const outcomes = await this.db.$queryRaw<
      { result: string; count: number }[]
    >`
      SELECT r.result,count(*)::int AS count FROM work_orders w JOIN service_reports r ON r.tenant_id=w.tenant_id AND r.work_order_id=w.id
      WHERE w.tenant_id=${tenantId}::uuid AND w.status='COMPLETED' AND w.type IN ('REPAIR','WARRANTY') AND w.completed_at>=${from}::timestamptz AND w.completed_at<${to}::timestamptz AND (${branchId}::uuid IS NULL OR w.branch_id=${branchId}::uuid)
      GROUP BY r.result ORDER BY r.result`;
    const branches = await this.db.$queryRaw<
      {
        branchId: string | null;
        created: number;
        completed: number;
        open: number;
      }[]
    >`
      SELECT branch_id AS "branchId",count(*)::int AS created,count(*) FILTER(WHERE status='COMPLETED')::int AS completed,count(*) FILTER(WHERE status NOT IN ('COMPLETED','CANCELLED'))::int AS open
      FROM work_orders WHERE tenant_id=${tenantId}::uuid AND created_at>=${from}::timestamptz AND created_at<${to}::timestamptz AND (${branchId}::uuid IS NULL OR branch_id=${branchId}::uuid)
      GROUP BY branch_id ORDER BY count(*) DESC,branch_id`;
    return { trend, outcomes, branches };
  }

  async records(
    tenant: string,
    from: string,
    to: string,
    branch: string | null,
    metric: string,
    page: number,
    equipment?: string,
    unallocated = false,
  ) {
    const [result] = await this.db.$queryRaw<
      { items: unknown[]; total: number }[]
    >`
      WITH matched AS (
        SELECT w.id,w.work_order_no AS "workOrderNo",w.title,w.status,w.equipment_id AS "equipmentId",
          w.created_at AS "createdAt",w.completed_at AS "completedAt"
        FROM work_orders w
        WHERE w.tenant_id=${tenant}::uuid AND (${branch}::uuid IS NULL OR w.branch_id=${branch}::uuid)
        AND (NOT ${unallocated}::boolean OR w.branch_id IS NULL)
        AND (${equipment ?? null}::uuid IS NULL OR w.equipment_id=${equipment ?? null}::uuid)
        AND CASE WHEN ${metric}::text IN ('completed','RESOLVED','PARTIALLY_RESOLVED','UNRESOLVED')
          THEN w.status='COMPLETED' AND w.completed_at>=${from}::timestamptz AND w.completed_at<${to}::timestamptz
            AND (${metric}::text='completed' OR (w.type IN ('REPAIR','WARRANTY') AND EXISTS(
              SELECT 1 FROM service_reports r WHERE r.tenant_id=w.tenant_id AND r.work_order_id=w.id AND r.result=${metric})))
          ELSE w.created_at>=${from}::timestamptz AND w.created_at<${to}::timestamptz AND CASE ${metric}::text
            WHEN 'created' THEN true WHEN 'open' THEN w.status NOT IN ('CANCELLED','COMPLETED')
            WHEN 'finished' THEN w.status='COMPLETED' WHEN 'cancelled' THEN w.status='CANCELLED'
            WHEN 'waiting' THEN w.status IN ('CREATED','ASSIGNED') WHEN 'paused' THEN w.status='ON_HOLD'
            WHEN 'working' THEN w.status IN ('ACCEPTED','TRAVELLING','IN_PROGRESS')
            ELSE w.type=${metric} END END
      )
      SELECT count(*)::int AS total,coalesce((SELECT jsonb_agg(t ORDER BY "createdAt" DESC,id) FROM
       (SELECT * FROM matched ORDER BY "createdAt" DESC,id LIMIT 20 OFFSET ${(page - 1) * 20})t),'[]'::jsonb) AS items FROM matched`;
    return { ...result, page, pageSize: 20 };
  }

  async summary(
    tenantId: string,
    from: string,
    to: string,
    branchId: string | null = null,
  ) {
    // One SQL statement = one MVCC snapshot for all three independent counts.
    // Parameterized canonical UTC strings retain the DB's microsecond precision.
    const [row] = await this.db.$queryRaw<WorkOrderCounts[]>`
      WITH created AS (
        SELECT status,type,branch_id,created_at AS at_time FROM work_orders
        WHERE tenant_id = ${tenantId}::uuid AND (${branchId}::uuid IS NULL OR branch_id = ${branchId}::uuid)
          AND created_at >= ${from}::timestamptz AND created_at < ${to}::timestamptz
      ), finished AS (
        SELECT w.id,w.type,w.completed_at,w.created_at,r.result
        FROM work_orders w LEFT JOIN service_reports r ON r.work_order_id=w.id AND r.tenant_id=w.tenant_id
        WHERE w.tenant_id=${tenantId}::uuid AND (${branchId}::uuid IS NULL OR w.branch_id=${branchId}::uuid)
          AND w.status='COMPLETED' AND w.completed_at>=${from}::timestamptz AND w.completed_at<${to}::timestamptz
      ), events AS (
        SELECT branch_id, at_time, 1 AS created, 0 AS completed,
          (status NOT IN ('CANCELLED','COMPLETED'))::int AS pending FROM created
        UNION ALL
        SELECT branch_id,completed_at,0,1,0 FROM work_orders
        WHERE tenant_id=${tenantId}::uuid AND (${branchId}::uuid IS NULL OR branch_id=${branchId}::uuid)
          AND status='COMPLETED' AND completed_at>=${from}::timestamptz AND completed_at<${to}::timestamptz
      ), daily AS (
        SELECT to_char(at_time AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS day,
          sum(created) AS created,sum(completed) AS completed FROM events GROUP BY 1
      ), branch_totals AS (
        SELECT branch_id AS "branchId",sum(created) AS created,sum(completed) AS completed,
          sum(pending) AS "open" FROM events GROUP BY branch_id
      ), breakdown AS (
        SELECT branch_id,
          count(*) FILTER(WHERE status='COMPLETED') AS finished,
          count(*) FILTER(WHERE status IN ('ACCEPTED','TRAVELLING','IN_PROGRESS')) AS working,
          count(*) FILTER(WHERE status IN ('CREATED','ASSIGNED')) AS waiting,
          count(*) FILTER(WHERE status='ON_HOLD') AS paused,
          count(*) FILTER(WHERE status='CANCELLED') AS cancelled
        FROM created GROUP BY branch_id
      ), branches AS (
        SELECT t.*,to_jsonb(d)-'branch_id' AS "byStatus" FROM branch_totals t
        LEFT JOIN breakdown d ON d.branch_id IS NOT DISTINCT FROM t."branchId"
      ), status_counts AS (
        SELECT status,count(*) AS total FROM created GROUP BY status
      )
      SELECT jsonb_build_object(
        'hours',(SELECT round(avg(extract(epoch from (completed_at-created_at))/3600),1) FROM finished WHERE completed_at>=created_at),
        'outcomes',coalesce((SELECT jsonb_object_agg(result,n) FROM (SELECT result,count(*) n FROM finished WHERE type IN ('REPAIR','WARRANTY') AND result IS NOT NULL GROUP BY result)t),'{}'::jsonb),
        'types',coalesce((SELECT jsonb_object_agg(type,n) FROM (SELECT type,count(*) n FROM created GROUP BY type)t),'{}'::jsonb)
      ) AS insights,(SELECT count(*) FROM created) AS "createdCount",
        COALESCE((SELECT jsonb_object_agg(status,total) FROM status_counts),'{}'::jsonb) AS "createdByStatus",
        COALESCE((SELECT sum(completed) FROM events),0)::bigint AS "completedCount",
        COALESCE((SELECT jsonb_agg(d ORDER BY day) FROM daily d),'[]'::jsonb) AS daily,
        COALESCE((SELECT jsonb_agg(b ORDER BY created DESC,"branchId") FROM branches b),'[]'::jsonb) AS branches
    `;
    return row;
  }

  async technicianKpi(
    tenantId: string,
    from: string,
    to: string,
    branchId: string | null = null,
    technicianId: string | null = null,
  ): Promise<RawTechnicianKpiRow[]> {
    return this.db.$queryRaw<RawTechnicianKpiRow[]>`
      WITH eligible_techs AS (
        SELECT
          t.id AS "technicianId",
          t.employee_code AS "employeeCode",
          t.user_id AS "userId",
          t.branch_id AS "branchId",
          t.status
        FROM technicians t
        WHERE t.tenant_id = ${tenantId}::uuid
          AND (${branchId}::uuid IS NULL OR t.branch_id = ${branchId}::uuid)
          AND (${technicianId}::uuid IS NULL OR t.id = ${technicianId}::uuid)
      ),
      completed_wos AS (
        SELECT
          wo.id AS work_order_id,
          wo.type,
          wo.scheduled_end,
          wo.created_at,
          wo.started_at,
          wo.completed_at,
          wo.replaces_work_order_id,
          COALESCE(sr.technician_id, ca.technician_id) AS technician_id,
          sr.result AS report_result
        FROM work_orders wo
        LEFT JOIN service_reports sr
          ON sr.tenant_id = wo.tenant_id AND sr.work_order_id = wo.id
        LEFT JOIN LATERAL (
          SELECT a.technician_id
          FROM work_order_assignments a
          WHERE a.tenant_id = wo.tenant_id AND a.work_order_id = wo.id AND a.status = 'COMPLETED'
          ORDER BY a.assigned_at DESC
          LIMIT 1
        ) ca ON true
        WHERE wo.tenant_id = ${tenantId}::uuid
          AND wo.status = 'COMPLETED'
          AND wo.completed_at >= ${from}::timestamptz
          AND wo.completed_at < ${to}::timestamptz
          AND (${branchId}::uuid IS NULL OR wo.branch_id = ${branchId}::uuid)
      )
      SELECT
        t."technicianId",
        t."employeeCode",
        t."userId",
        t."branchId",
        t.status,
        COUNT(cw.work_order_id) AS "completedCount",
        COUNT(CASE WHEN cw.type IN ('REPAIR', 'WARRANTY') AND cw.report_result = 'RESOLVED' THEN 1 END) AS "resolvedRepairCount",
        COUNT(CASE WHEN cw.type IN ('REPAIR', 'WARRANTY') AND cw.report_result IN ('RESOLVED', 'PARTIALLY_RESOLVED', 'UNRESOLVED') THEN 1 END) AS "eligibleRepairCount",
        COUNT(CASE WHEN cw.scheduled_end IS NOT NULL AND cw.completed_at <= cw.scheduled_end THEN 1 END) AS "onTimeCount",
        COUNT(CASE WHEN cw.scheduled_end IS NOT NULL THEN 1 END) AS "scheduledCount",
        COUNT(CASE WHEN cw.type IN ('REPAIR', 'WARRANTY') AND cw.report_result = 'RESOLVED' AND cw.replaces_work_order_id IS NULL THEN 1 END) AS "firstTimeFixCount",
        COALESCE(SUM(CASE WHEN cw.completed_at IS NOT NULL THEN EXTRACT(EPOCH FROM (cw.completed_at - COALESCE(cw.started_at, cw.created_at))) / 3600.0 END), 0)::float AS "totalDurationHours",
        COUNT(CASE WHEN cw.completed_at IS NOT NULL THEN 1 END) AS "durationCount",
        COUNT(CASE WHEN cw.type = 'REPAIR' THEN 1 END) AS "repairCount",
        COUNT(CASE WHEN cw.type = 'WARRANTY' THEN 1 END) AS "warrantyCount",
        COUNT(CASE WHEN cw.type = 'MAINTENANCE' THEN 1 END) AS "maintenanceCount",
        COUNT(CASE WHEN cw.type = 'INSPECTION' THEN 1 END) AS "inspectionCount"
      FROM eligible_techs t
      LEFT JOIN completed_wos cw ON cw.technician_id = t."technicianId"
      GROUP BY t."technicianId", t."employeeCode", t."userId", t."branchId", t.status
      ORDER BY t."employeeCode" ASC;
    `;
  }

  async technicianWorkOrders(
    tenantId: string,
    technicianId: string,
    from: string,
    to: string,
    branchId: string | null = null,
  ): Promise<RawTechnicianWorkOrderRow[]> {
    return this.db.$queryRaw<RawTechnicianWorkOrderRow[]>`
      SELECT
        wo.id,
        wo.work_order_no AS "workOrderNo",
        wo.title,
        wo.type,
        wo.priority,
        wo.status,
        wo.customer_id AS "customerId",
        wo.equipment_id AS "equipmentId",
        wo.branch_id AS "branchId",
        wo.scheduled_start AS "scheduledStart",
        wo.scheduled_end AS "scheduledEnd",
        wo.started_at AS "startedAt",
        wo.completed_at AS "completedAt",
        ROUND((EXTRACT(EPOCH FROM (wo.completed_at - COALESCE(wo.started_at, wo.created_at))) / 3600.0)::numeric, 2)::float AS "durationHours",
        CASE
          WHEN wo.scheduled_end IS NOT NULL THEN (wo.completed_at <= wo.scheduled_end)
          ELSE NULL
        END AS "isOnTime",
        sr.result AS "reportResult",
        CASE
          WHEN wo.type IN ('REPAIR', 'WARRANTY') AND sr.result = 'RESOLVED' AND wo.replaces_work_order_id IS NULL THEN true
          WHEN wo.type IN ('REPAIR', 'WARRANTY') AND sr.result IS NOT NULL THEN false
          ELSE NULL
        END AS "isFirstTimeFix"
      FROM work_orders wo
      LEFT JOIN service_reports sr
        ON sr.tenant_id = wo.tenant_id AND sr.work_order_id = wo.id
      LEFT JOIN LATERAL (
        SELECT a.technician_id
        FROM work_order_assignments a
        WHERE a.tenant_id = wo.tenant_id AND a.work_order_id = wo.id AND a.status = 'COMPLETED'
        ORDER BY a.assigned_at DESC
        LIMIT 1
      ) ca ON true
      WHERE wo.tenant_id = ${tenantId}::uuid
        AND wo.status = 'COMPLETED'
        AND COALESCE(sr.technician_id, ca.technician_id) = ${technicianId}::uuid
        AND wo.completed_at >= ${from}::timestamptz
        AND wo.completed_at < ${to}::timestamptz
        AND (${branchId}::uuid IS NULL OR wo.branch_id = ${branchId}::uuid)
      ORDER BY wo.completed_at DESC;
    `;
  }

  async findTechnician(tenantId: string, technicianId: string) {
    return this.db.technician.findFirst({
      where: { tenantId, id: technicianId },
      select: {
        id: true,
        employeeCode: true,
        userId: true,
        branchId: true,
      },
    });
  }
}
