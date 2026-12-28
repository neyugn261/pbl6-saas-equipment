import { REFERENCES, type ReferencesClient } from '../references/references.client';
import { hydrateVisit } from './visit-warranty';
import { randomUUID } from 'node:crypto';
import {
  Get,
  Inject,
  Header,
  Body,
  Controller,
  ForbiddenException,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import {
  dataScope,
  branchWhere,
  AllowUserTypes,
  BranchScoped, SiteManagerAccess,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { ServiceHttpClient } from '@pbl6/service-kit';
import { Prisma } from '../generated/prisma/client.js';
import { conflict, invalid } from '../common/errors';
import { WorkOrderWorkflowRepository } from './workflow.repository';
import { isCurrentTechnician } from './work-order-policy';
import {
  OnsiteInput,
  assertStep,
  remainingDemand,
  checkDiagnosis,
  price,
  type Visit,
  type CatalogPart,
  type PartChoice,
} from './onsite';

@BranchScoped()
@Controller('work-orders/:id/onsite')
@AllowUserTypes('TENANT_STAFF')
export class OnsiteController {
  constructor(
    @Inject(REFERENCES) private readonly refs: ReferencesClient,
    private readonly repo: WorkOrderWorkflowRepository,
    private readonly config: ConfigService,
  ) {}
  private inventory() {
    const baseUrl = this.config.get<string>('INVENTORY_SERVICE_URL');
    if (!baseUrl) throw new ServiceUnavailableException('Chưa kết nối kho.');
    return new ServiceHttpClient({ name: 'inventory-service', baseUrl });
  }
  private async catalog(
    p: Principal,
    parts: PartChoice[],
    equipmentId: string,
  ) {
    if (!parts.length) return [];
    const equipment = await this.refs.equipment(equipmentId, p.accessToken);
    if (!equipment?.modelId)
      throw invalid('MODEL_REQUIRED', 'Không xác định được model thiết bị.');
    return (
      await this.inventory().get<{ items: CatalogPart[] }>('/parts', {
        accessToken: p.accessToken,
        query: {
          compatibleModelId: equipment.modelId,
          ids: parts.map((l) => l.partId).join(','),
          pageSize: 50,
        },
      })
    ).items;
  }
  @Post()
  @RequirePermissions('work_order:read')
  async update(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: OnsiteInput,
  ) {
    const result = await this.repo.change(p, id, async ({ tx, order, now }) => {
      const v = order.onsite as unknown as Visit;
      const assignment = order.assignments[0];
      if (
        !v ||
        order.status !== 'IN_PROGRESS' ||
        assignment?.status !== 'ACCEPTED' ||
        (input.action === 'review'
          ? !p.permissions.has('service_request:review')
          : !isCurrentTechnician(p, assignment.technician.userId))
      )
        throw new ForbiddenException();
      assertStep(v, input);
      const at = now.toISOString();
      const q = v.proposal;
      switch (input.action) {
        case 'diagnose': {
          await hydrateVisit(this.refs, p.accessToken, order);
          checkDiagnosis(input, v.warranty, v.policy);
          const parts = input.parts ?? [];
          const covered = input.decision === 'COVERED';
          const evidence = await tx.workOrderAttachment.findMany({
            where: {
              tenantId: order.tenantId,
              workOrderId: id,
              uploadedBy: p.userId,
              deletedAt: null,
              verifiedAt: { not: null },
              mimeType: { startsWith: 'image/' },
              NOT: { fileName: { startsWith: 'signature-' } },
            },
            select: { id: true },
          });
          if (
            (covered || input.decision === 'CHARGE') &&
            parts.length &&
            !input.warehouseId
          ) {
            throw invalid('WAREHOUSE_REQUIRED', 'Chọn kho xử lý linh kiện.');
          }
          v.proposal = {
            revision: (v.previous?.length ?? 0) + 1,
            diagnosis: input.diagnosis!.trim(),
            plan: input.plan!.trim(),
            cause: input.cause!,
            decision: input.decision!,
            evidence: evidence.map((e) => e.id),
            ...price(
              parts,
              await this.catalog(p, parts,order.equipmentId),
              covered || input.decision === 'REVIEW',
            ),
          };
          v.step =
            input.decision === 'REVIEW'
              ? 'REVIEW'
              : covered
                ? parts.length
                  ? 'SUBMITTING'
                  : 'READY'
                : 'QUOTE';
          break;
        }
        case 'sign': {
          if (
            !input.signer?.trim() ||
            !input.title?.trim() ||
            !input.phone?.trim() ||
            !input.consent ||
            !input.signatureId
          )
            throw invalid(
              'CONSENT_REQUIRED',
              'Cần thông tin người đại diện, đồng thuận và chữ ký.',
            );
          const signature = await tx.workOrderAttachment.findFirst({
            where: {
              id: input.signatureId,
              tenantId: order.tenantId,
              workOrderId: id,
              uploadedBy: p.userId,
              deletedAt: null,
              verifiedAt: { not: null },
              mimeType: 'image/png',
              fileName: { startsWith: 'signature-quote-' },
            },
          });
          if (
            !signature ||
            v.previous?.some((old) => old.signed?.signatureId === signature.id)
          )
            throw invalid('SIGNATURE_INVALID', 'Chữ ký không hợp lệ.');
          const current = price(
            q!.lines,
            await this.catalog(p, q!.lines,order.equipmentId),
            false,
          );
          if (
            current.lines.some(
              (line, i) => line.unitPrice !== q!.lines[i].unitPrice,
            )
          )
            throw conflict(
              'PRICE_CHANGED',
              'Giá đã đổi. Lập lại báo giá để khách xem và ký.',
            );
          q!.signed = {
            signatureId: signature.id,
            signer: input.signer.trim(),
            title: input.title.trim(),
            phone: input.phone.trim(),
            at,
            consent:
              'Tôi có thẩm quyền và đồng ý với phương án, chi phí sửa chữa.',
          };
          v.step = q!.lines.length ? 'SUBMITTING' : 'READY';
          break;
        }
        case 'reject':
          if (!input.reason?.trim())
            throw invalid('REASON_REQUIRED', 'Nhập lý do từ chối.');
          q!.rejected = input.reason.trim();
          v.step = 'REJECTED';
          break;
        case 'review':
        case 'revise':
          if (input.action === 'review' && !input.reason?.trim())
            throw invalid('REASON_REQUIRED', 'Nhập hướng xử lý.');
          if (v.ticket) {
            v.priorTickets = [
              ...(v.priorTickets ?? []),
              { id: v.ticket.id, requestNo: v.ticket.requestNo },
            ];
            delete v.ticket;
          }
          delete v.demand;
          delete v.key;
          v.previous = [...(v.previous ?? []), q!];
          delete v.proposal;
          v.step = 'DIAGNOSIS';
          break;
        case 'reorder':
          if (!input.warehouseId)
            throw invalid('WAREHOUSE_REQUIRED', 'Chọn kho xử lý linh kiện.');
          v.priorTickets = [
            ...(v.priorTickets ?? []),
            { id: v.ticket!.id, requestNo: v.ticket!.requestNo },
          ];
          delete v.ticket;
          delete v.key;
          v.step = 'SUBMITTING';
          v.warehouseId = input.warehouseId;
          break;
        case 'start-repair':
          v.step = 'REPAIR';
          break;
        case 'sync':
          break;
      }
      if (input.action === 'diagnose') {
        if (input.warehouseId) v.warehouseId = input.warehouseId;
        else delete v.warehouseId;
      }
      if (v.step === 'SUBMITTING' && !v.key) {
        const requested = v.proposal!.lines;
        // A migrated order may already have stock issued without a ticket.
        const issued = await this.inventory().get<
          { partId: string; quantityOutstanding: string }[]
        >('/work-orders/' + id + '/parts', { accessToken: p.accessToken });
        v.demand = remainingDemand(requested, issued);
        if (!v.demand.length) v.step = 'READY';
      }
      if (v.step === 'SUBMITTING') {
        v.key ??= randomUUID();
        if (!v.warehouseId && input.warehouseId)
          v.warehouseId = input.warehouseId;
      }
      v.version++;
      v.history.push({
        action: input.action,
        by: p.userId,
        at,
        ...(input.reason ? { reason: input.reason } : {}),
      });
      await tx.workOrder.update({
        where: { id },
        data: { onsite: v as unknown as Prisma.InputJsonValue },
      });
      return v;
    });
    if (!['SUBMITTING', 'WAITING'].includes(result.step)) return result;
    // Inventory reads WO assignment back via HTTP. Release the WO lock before sending.
    const inventory = this.inventory();
    const options = { accessToken: p.accessToken, idempotencyKey: result.key };
    const ticket = result.ticket
      ? await inventory.get<NonNullable<Visit['ticket']>>(
          '/part-requests/' + result.ticket.id,
          options,
        )
      : await inventory.post<NonNullable<Visit['ticket']>>(
          '/work-orders/' + id + '/part-requests',
          {
            warehouseId: result.warehouseId,
            reason: 'Phương án tại hiện trường #' + result.proposal!.revision,
            lines: result.demand!.map((l) => ({
              partId: l.partId,
              quantity: String(l.quantity),
            })),
          },
          options,
        );
    return this.repo.change(p, id, async ({ tx, order }) => {
      const current = order.onsite as unknown as Visit;
      if (
        current.version !== result.version ||
        order.status !== 'IN_PROGRESS' ||
        !isCurrentTechnician(p, order.assignments[0]?.technician.userId)
      )
        throw conflict('VISIT_CHANGED', 'Tải lại hồ sơ.');
      current.ticket = {
        id: ticket.id,
        requestNo: ticket.requestNo,
        status: ticket.status,
        fulfillmentStatus: ticket.fulfillmentStatus,
        lines: ticket.lines.map(
          ({ partId, quantityRequested, quantityIssued }) => ({
            partId,
            quantityRequested,
            quantityIssued,
          }),
        ),
      };
      current.step =
        ticket.fulfillmentStatus === 'FULLY_ISSUED'
          ? 'READY'
          : ticket.status && ticket.status !== 'OPEN'
            ? 'REORDER'
            : 'WAITING';
      current.version++;
      await tx.workOrder.update({
        where: { id },
        data: { onsite: current as unknown as Prisma.InputJsonValue },
      });
      return current;
    });
  }
}

@BranchScoped()
@Controller('onsite-requests')
@SiteManagerAccess('service_request:read')
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
export class VisitSummaryController {
  constructor(private readonly db: PrismaService) {}
  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('service_request:read')
  async read(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const scope = dataScope(p);
    const manager =
      p.userType === 'TENANT_STAFF' &&
      p.permissions.has('service_request:review');
    if (!manager && (p.userType !== 'CUSTOMER' || !scope.customerId))
      throw new ForbiddenException();
    const rows = await this.db.workOrder.findMany({
      where: {
        tenantId: scope.tenantId,
        serviceRequestId: id,
        ...(manager ? branchWhere(p) : { customerId: scope.customerId! }),
        ...(scope.customerSiteId ? { customerSiteId: scope.customerSiteId } : {}),
        onsite: { not: Prisma.DbNull },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, workOrderNo: true, status: true, onsite: true },
    });
    return {
      items: rows.map((row) => {
        const v = row.onsite as unknown as Visit;
        const q = v.proposal;
        return {
          id: row.id,
          number: row.workOrderNo,
          status: row.status,
          step: v.step,
          version: v.version,
          history: v.history.map((e) => ({ action: e.action, at: e.at })),
          ...(v.ticket ? { requestNo: v.ticket.requestNo } : {}),
          ...(manager
            ? {
                diagnosis: q?.diagnosis,
                previous: v.previous?.map((old) => ({
                  revision: old.revision,
                  total: old.total,
                  signedAt: old.signed?.at,
                })),
              }
            : {}),
          ...(q && (manager || q.signed || q.decision === 'COVERED')
            ? {
                plan: q.plan,
                revision: q.revision,
                signedAt: q.signed?.at,
                lines: q.lines.map(({ name, quantity, unitPrice }) => ({
                  name,
                  quantity,
                  unitPrice,
                })),
                total: q.total,
                labor: q.labor,
              }
            : {}),
        };
      }),
    };
  }
}
