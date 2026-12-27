import { randomUUID } from 'node:crypto';
import {reflectStatus} from '../service-requests/issue-events';
import { branchDataScope, branchWhere, assertBranchAccess } from '@pbl6/auth';
import { coveredIncident, estimateAllowed } from './warranty-coverage';
import { followUp, needsFollowUp, nextAction } from './follow-up';
import {
  validWarrantyPolicy,
  type WarrantyPolicyBody,
} from '@pbl6/event-contracts';
import type { WarrantyAssessmentDto } from './dto';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import {
  assertInScope, type PermissionCode,
  type Principal } from '@pbl6/auth';
import { Events, enqueueEvent } from '@pbl6/event-contracts';
import { getCorrelationId } from '@pbl6/service-kit';
import type { Page } from '@pbl6/service-kit';
import { Prisma, type ServiceRequest } from '../generated/prisma/client.js';
import {
  INVENTORY_CLIENT,
  type InventoryClient,
} from '../inventory/inventory-client';
import {
  assertEstimatePricesCurrent,
  enqueueApprovedEstimateParts,
  enqueueWithdrawnEstimateParts,
  type EstimateItemValues,
  loadEstimateCatalogue,
  priceEstimateItems,
} from './estimate-parts';
import {
  ASSET_CLIENT,
  type AssetClient,
  type WarrantyStatus,
} from '../asset/asset-client';
import { PrismaService } from '../prisma/prisma.service';
import {
  type AddCommentDto,
  type InfoResponseAnswerDto,
  type CommentVisibility,
  type CreateServiceRequestDto,
  type CostEstimateInputDto,
  type ListServiceRequestsDto,
  type OptionalReasonDto,
  type RequestPriority,
  type RequestStatus,
  type RequestType,
  REQUEST_STATUSES,
  type UpdateServiceRequestDto,
} from './dto';

type Tx = Prisma.TransactionClient;

const CUSTOMER_CANCEL_STATUSES: RequestStatus[] = [
  'NEW',
  'AWAITING_INFO',
  'AWAITING_CUSTOMER_APPROVAL',
  'COST_REJECTED',
];
const REJECT_STATUSES: RequestStatus[] = ['NEW', 'REVIEWING', 'AWAITING_INFO'];
const PRIORITY_ORDER: RequestPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const MONEY_LIMIT = new Prisma.Decimal('999999999999.99');
const ESTIMATE_EXPIRATION_REASON =
  'Báo giá hết hạn, cần thống nhất lại chi phí.';

type EstimateWithItems = Prisma.CostEstimateGetPayload<{
  include: { items: true };
}>;

type InfoRequest = {
  revision: string;
  items: { id: string; prompt: string; answer: string | null; photoIds: string[] }[];
  completedAt: string | null;
  responded: boolean;
};

function parseInfoRequest(value: Prisma.JsonValue): InfoRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      typeof value.revision !== 'string' || !Array.isArray(value.items)) return null;
  const items = value.items.flatMap(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        typeof item.id !== 'string' || typeof item.prompt !== 'string') return [];
    const photoIds = Array.isArray(item.photoIds)
      ? item.photoIds.filter((id): id is string => typeof id === 'string' && isUUID(id))
      : [];
    return [{ id: item.id, prompt: item.prompt, answer: typeof item.answer === 'string' ? item.answer : null, photoIds }];
  });
  return items.length ? {
    revision: value.revision, items, responded: value.responded === true,
    completedAt: typeof value.completedAt === 'string' ? value.completedAt : null,
  } : null;
}

function currentInfo(request: ServiceRequest, revision: string) {
  const info = parseInfoRequest(request.infoRequest);
  if (!info || info.completedAt || info.revision !== revision) {
    throw new ConflictException({ code: 'INFO_REQUEST_CHANGED', message: 'Thông tin đã thay đổi. Vui lòng tải lại yêu cầu.' });
  }
  return info;
}

function hasPermission(
  principal: Principal,
  permission: PermissionCode,
): boolean {
  return principal.permissions.has(permission);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function publicRequest(request: ServiceRequest) {
  return {
    id: request.id,
    requestNo: request.requestNo,
    branchId: request.branchId,
    customerId: request.customerId,
    equipmentId: request.equipmentId,
    onsite: request.onsite,
    requesterId: request.requesterId,
    type: request.type,
    priority: request.priority,
    title: request.title,
    description: request.description,
    status: request.status,
    resolutionResult: request.resolutionResult,
    resolutionChecklist: request.resolutionChecklist,
    resolutionSummary: request.resolutionSummary,
    resolvedWorkOrderNo: request.resolvedWorkOrderNo,
    resolutionCompletedAt: request.resolutionCompletedAt,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    resolvedAt: request.resolvedAt,
    closedAt: request.closedAt,
  };
}

/**
 * Customers see what they are asked to pay; catalogue references and pricing
 * versions stay internal to staff (ADR 0029).
 */
function publicEstimate(estimate: EstimateWithItems, principal: Principal) {
  const internal = principal.userType !== 'CUSTOMER';
  return {
    id: estimate.id,
    requestId: estimate.requestId,
    revisionNo: estimate.revisionNo,
    currency: estimate.currency.trim(),
    totalAmount: estimate.totalAmount.toFixed(2),
    status: estimate.status,
    validUntil: estimate.validUntil?.toISOString().slice(0, 10) ?? null,
    notes: estimate.notes,
    createdBy: estimate.createdBy,
    respondedBy: estimate.respondedBy,
    respondedAt: estimate.respondedAt,
    items: estimate.items.map((item) => ({
      id: item.id,
      itemType: item.itemType,
      description: item.description,
      quantity: item.quantity.toFixed(2),
      unitPrice: item.unitPrice.toFixed(2),
      amount: item.amount?.toFixed(2) ?? '0.00',
      ...(internal
        ? {
            partId: item.partId,
            partSku: item.partSku,
            partUnit: item.partUnit,
            catalogPricingVersion: item.catalogPricingVersion,
          }
        : {}),
    })),
  };
}

function invalidTransition(from: string, action: string): ConflictException {
  return new ConflictException({
    code: 'INVALID_STATE_TRANSITION',
    message: 'The requested action is not allowed from the current status',
    details: { from, action },
  });
}

function allowedActions(
  request: ServiceRequest,
  principal: Principal,
  estimateStatus: string | null = null,
): string[] {
  const status = request.status as RequestStatus;
  const actions: string[] = [];
  const isCustomer = principal.userType === 'CUSTOMER';
  const canReview = hasPermission(principal, 'service_request:review');
  const canCreate = hasPermission(principal, 'service_request:create');
  const canManageEstimate = !request.onsite && hasPermission(principal, 'cost_estimate:manage');
  const canRespondToEstimate = !request.onsite && hasPermission(
    principal,
    'cost_estimate:respond',
  );
  const canComment =
    hasPermission(principal, 'service_request:read') &&
    (isCustomer ||
      hasPermission(principal, 'service_request:comment_internal'));

  if (canCreate && ['NEW', 'AWAITING_INFO'].includes(status)) {
    actions.push('edit');
  }
  if (status === 'AWAITING_INFO') {
    if (isCustomer && canComment && request.infoRequest) actions.push('submit-info');
    if (canReview) actions.push('request-info', 'confirm-info');
  }
  if (canReview && status === 'NEW') actions.push('review');
  if (canReview && status === 'REVIEWING') {
    actions.push('request-info', 'warranty-check');
    if (!request.onsite && coveredIncident(request)) actions.push('accept');
    if (!request.onsite && estimateStatus === null) actions.push('assess-warranty');
  }
  if (!request.onsite && canReview && status === 'COST_REJECTED' && estimateStatus === null)
    actions.push('assess-warranty');
  if (canReview && REJECT_STATUSES.includes(status)) actions.push('reject');
  if (
    canManageEstimate &&
    ['REVIEWING', 'COST_REJECTED'].includes(status) &&
    estimateStatus === null &&
    request.warrantyCheckResult !== null &&
    estimateAllowed(request)
  ) {
    actions.push('create-estimate');
  }
  if (
    canManageEstimate &&
    estimateStatus === 'DRAFT' &&
    ['REVIEWING', 'COST_REJECTED'].includes(status)
  ) {
    actions.push('edit-estimate', 'delete-estimate', 'send-estimate');
  }
  if (
    canManageEstimate &&
    status === 'AWAITING_CUSTOMER_APPROVAL' &&
    estimateStatus === 'SENT'
  ) {
    actions.push('revise-estimate');
  }
  if (
    isCustomer &&
    canRespondToEstimate &&
    status === 'AWAITING_CUSTOMER_APPROVAL' &&
    estimateStatus === 'SENT'
  ) {
    actions.push('approve-estimate', 'reject-estimate');
  }

  if (isCustomer && CUSTOMER_CANCEL_STATUSES.includes(status)) {
    actions.push('cancel');
  }
  if (principal.roles.includes('CUSTOMER_SITE_MANAGER')) return canComment ? ['add-comment', ...actions.filter(action => action === 'submit-info')] : [];
  if (canComment) actions.push('add-comment');
  if (status === 'RESOLVED' && (isCustomer ? canCreate : canReview)) {
    actions.push('confirm', 'reopen');
  }
  return actions;
}

@Injectable()
export class ServiceRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ASSET_CLIENT) private readonly assets: AssetClient,
    @Inject(INVENTORY_CLIENT) private readonly inventory: InventoryClient,
  ) {}

  private async scopedRequestWhere(principal: Principal, query: ListServiceRequestsDto) {
    const where = this.requestWhere(principal, query);
    const { customerSiteId } = branchDataScope(principal);
    if (customerSiteId && query.siteId && customerSiteId !== query.siteId) throw new NotFoundException();
    const siteId = customerSiteId ?? query.siteId;
    if (!siteId) return where;
    const ids = await this.assets.searchEquipmentIds('', principal.accessToken, siteId);
    return { AND: [where, { equipmentId: { in: ids } }] };
  }

  private requestWhere(
    principal: Principal,
    query: ListServiceRequestsDto,
  ): Prisma.ServiceRequestWhereInput {
    const scope = branchDataScope(principal);
    if (
      query.unallocated === 'true' &&
      (principal.userType !== 'TENANT_STAFF' ||
        !principal.roles.includes('TENANT_ADMIN'))
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only Tenant Admin can read the unallocated queue',
      });
    }
    if (query.followUp && principal.userType !== 'TENANT_STAFF') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Follow-up queue is staff only',
      });
    }

    const statuses = query.status
      ?.split(',')
      .map((status) => status.trim());
    if (
      statuses?.some(
        (status) => !REQUEST_STATUSES.includes(status as RequestStatus),
      )
    ) {
      throw new BadRequestException({
        code: 'INVALID_STATUS_FILTER',
        message: 'One or more request statuses are invalid',
      });
    }
    if (query.equipmentId && query.equipmentIds) {
      throw new BadRequestException({
        code: 'INVALID_EQUIPMENT_FILTER',
        message: 'Use equipmentId or equipmentIds, not both',
      });
    }
    const equipmentIds = query.equipmentIds
      ?.split(',')
      .map((id) => id.trim());
    if (equipmentIds?.some((id) => !isUUID(id))) {
      throw new BadRequestException({
        code: 'INVALID_EQUIPMENT_FILTER',
        message: 'One or more equipment IDs are invalid',
      });
    }

    const createdFrom = query.createdFrom
      ? new Date(query.createdFrom)
      : undefined;
    const createdTo = query.createdTo ? new Date(query.createdTo) : undefined;
    if (
      (createdFrom && !Number.isFinite(createdFrom.getTime())) ||
      (createdTo && !Number.isFinite(createdTo.getTime())) ||
      (createdFrom && createdTo && createdFrom > createdTo)
    ) {
      throw new BadRequestException({
        code: 'INVALID_DATE_FILTER',
        message: 'createdFrom must be earlier than or equal to createdTo',
      });
    }

    if (query.branchId) assertBranchAccess(principal, query.branchId);
    return {
      ...branchWhere(principal),
      ...(principal.userType === 'TENANT_STAFF' && query.branchId
        ? { branchId: query.branchId }
        : {}),
      ...(principal.roles.includes('TENANT_ADMIN') &&
      query.unallocated === 'true'
        ? { branchId: null }
        : {}),
      tenantId: scope.tenantId,
      ...(scope.customerId ? { customerId: scope.customerId } : {}),
      ...(scope.customerId === null && query.customerId
        ? { customerId: query.customerId }
        : {}),
      ...(equipmentIds?.length
        ? { equipmentId: { in: equipmentIds } }
        : query.equipmentId
          ? { equipmentId: query.equipmentId }
          : {}),
      ...(query.priority ? { priority: query.priority } : {}),
      ...(statuses?.length ? { status: { in: statuses } } : {}),
      ...(createdFrom || createdTo
        ? {
            createdAt: {
              ...(createdFrom ? { gte: createdFrom } : {}),
              ...(createdTo ? { lte: createdTo } : {}),
            },
          }
        : {}),
      ...(query.followUp
        ? {
            AND: [
              {
                resolutionResult: query.followUp,
                activeWorkOrderId: null,
                status: {
                  in:
                    query.followUp === 'UNRESOLVED'
                      ? ['ACCEPTED', 'REVIEWING']
                      : ['RESOLVED'],
                },
              },
            ],
          }
        : {}),
      ...(query.q
        ? {
            OR: [
              {
                requestNo: {
                  contains: escapeLike(query.q),
                  mode: 'insensitive',
                },
              },
              { title: { contains: escapeLike(query.q), mode: 'insensitive' } },
            ],
          }
        : {}),
    };
  }

  async list(
    principal: Principal,
    query: ListServiceRequestsDto,
  ): Promise<Page<ReturnType<typeof publicRequest> & { followUp: ReturnType<typeof followUp> }>> {
    const where = await this.scopedRequestWhere(principal, query);
    if (!principal.customerSiteId) await this.reconcileExpiredEstimates(principal);

    const skip = (query.page - 1) * query.pageSize;
    let requests: ServiceRequest[];
    let total: number;
    if (query.sort === 'priority' || query.sort === '-priority') {
      const priorities =
        query.sort === 'priority'
          ? PRIORITY_ORDER
          : [...PRIORITY_ORDER].reverse();
      const counts = await Promise.all(
        priorities.map((priority) =>
          this.prisma.serviceRequest.count({ where: { ...where, priority } }),
        ),
      );
      total = counts.reduce((sum, count) => sum + count, 0);
      requests = [];
      let remainingSkip = skip;
      for (const [index, priority] of priorities.entries()) {
        const count = counts[index];
        if (remainingSkip >= count) {
          remainingSkip -= count;
          continue;
        }
        requests.push(
          ...(await this.prisma.serviceRequest.findMany({
            where: { ...where, priority },
            skip: remainingSkip,
            take: query.pageSize - requests.length,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          })),
        );
        remainingSkip = 0;
        if (requests.length === query.pageSize) break;
      }
    } else {
      [requests, total] = await Promise.all([
        this.prisma.serviceRequest.findMany({
          where,
          skip,
          take: query.pageSize,
          orderBy: this.orderBy(query.sort),
        }),
        this.prisma.serviceRequest.count({ where }),
      ]);
    }

    const followUps = await this.followUps(principal, requests);
    return {
      page: query.page,
      pageSize: query.pageSize,
      total,
      items: requests.map((request) => ({ ...publicRequest(request), followUp: followUps.get(request.id) ?? null })),
    };
  }

  async summary(principal: Principal, query: ListServiceRequestsDto) {
    const where = await this.scopedRequestWhere(principal, query);
    if (!principal.customerSiteId) await this.reconcileExpiredEstimates(principal);
    const groups = await this.prisma.serviceRequest.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    });
    const byStatus = Object.fromEntries(
      REQUEST_STATUSES.map((status) => [status, 0]),
    ) as Record<RequestStatus, number>;
    for (const group of groups) {
      if (REQUEST_STATUSES.includes(group.status as RequestStatus)) {
        byStatus[group.status as RequestStatus] = group._count._all;
      }
    }
    return {
      total: Object.values(byStatus).reduce((total, count) => total + count, 0),
      byStatus,
    };
  }

  async customerReport(principal: Principal, query: ListServiceRequestsDto) {
    if (principal.userType !== 'CUSTOMER') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Customer reports are available only to customer accounts',
      });
    }
    const [page, summary] = await Promise.all([
      this.list(principal, query),
      this.summary(principal, query),
    ]);
    return {
      page: page.page,
      pageSize: page.pageSize,
      total: page.total,
      summary,
      items: page.items.map((request) => ({
        id: request.id,
        requestNo: request.requestNo,
        equipmentId: request.equipmentId,
        type: request.type,
        priority: request.priority,
        title: request.title,
        status: request.status,
        resolutionResult: request.resolutionResult,
        resolutionSummary: request.resolutionSummary,
        resolvedWorkOrderNo: request.resolvedWorkOrderNo,
        resolutionCompletedAt: request.resolutionCompletedAt,
        createdAt: request.createdAt,
        updatedAt: request.updatedAt,
        resolvedAt: request.resolvedAt,
        closedAt: request.closedAt,
      })),
    };
  }

  private async followUps(principal: Principal, requests: ServiceRequest[]) {
    const candidates = principal.userType === 'TENANT_STAFF' ? requests.filter(needsFollowUp) : [];
    const rows = candidates.length ? await this.prisma.workOrderLifecycle.findMany({
      where: { tenantId: principal.tenantId!, requestId: { in: candidates.map((r) => r.id) }, appliedPhase: 'COMPLETED' },
    }) : [];
    return new Map(candidates.map((request) => {
      const projection = followUp(request, rows);
      return [request.id, projection && { ...projection,
        reason: hasPermission(principal, 'service_request:comment_internal') ? projection.reason : null }];
    }));
  }

  async create(principal: Principal, input: CreateServiceRequestDto) {
    const insert=await this.prepareCreation(principal,input);
    const request=await this.prisma.$transaction(insert);
    return this.detail(principal,request.id);
  }

  async prepareCreation(principal: Principal, input: CreateServiceRequestDto, expectedSite?:string) {
    if (
      principal.userType === 'TENANT_STAFF' &&
      principal.roles.includes('SERVICE_MANAGER')
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Service Managers cannot create service requests',
      });
    }
    const scope = branchDataScope(principal);
    const isCustomer = principal.userType === 'CUSTOMER';
    const equipment = await this.assets.getEquipment(
      input.equipmentId,
      principal.accessToken,
    );
    if (!equipment) {
      throw new UnprocessableEntityException({
        code: 'EQUIPMENT_NOT_FOUND',
        message: 'The equipment is not available in the caller scope',
      });
    }
    if (
      equipment.id !== input.equipmentId ||
      !isUUID(equipment.customerId) ||
      !['ACTIVE', 'IN_SERVICE', 'OUT_OF_SERVICE', 'RETIRED'].includes(
        equipment.status,
      )
    ) {
      throw new BadGatewayException({
        code: 'INVALID_UPSTREAM_RESPONSE',
        message: 'Asset Service returned an invalid equipment reference',
      });
    }
    if (equipment.status === 'RETIRED') {
      throw new UnprocessableEntityException({
        code: 'EQUIPMENT_RETIRED',
        message: 'A service request cannot be created for retired equipment',
      });
    }
    const customerId = isCustomer
      ? scope.customerId
      : (input.customerId ?? equipment.customerId);
    if (!customerId) {
      throw new UnprocessableEntityException({
        code: 'CUSTOMER_REQUIRED',
        message: 'A customer is required to create a service request',
      });
    }
    if (equipment.customerId !== customerId) {
      if (isCustomer) {
        throw new NotFoundException({
          code: 'NOT_FOUND',
          message: 'Resource not found',
        });
      }
      throw new UnprocessableEntityException({
        code: 'EQUIPMENT_CUSTOMER_MISMATCH',
        message: 'The equipment does not belong to the supplied customer',
      });
    }

    if (scope.customerSiteId && equipment.customerSiteId !== scope.customerSiteId) throw new NotFoundException();
    if(expectedSite && equipment.customerSiteId!==expectedSite)throw new ConflictException('Thiết bị đã chuyển cơ sở.');
    const routedBranch = equipment.defaultServicingBranchId ?? null;
    if (
      !routedBranch &&
      principal.userType === 'TENANT_STAFF' &&
      !principal.roles.includes('TENANT_ADMIN')
    )
      throw new UnprocessableEntityException({
        code: 'BRANCH_ROUTING_REQUIRED',
        message:
          'Ask Tenant Admin to configure the customer site servicing branch',
      });
    assertBranchAccess(principal, routedBranch);
    const year = new Intl.DateTimeFormat('en', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
    }).format(new Date());
    return async (tx:Tx) => {
      const sequence = await tx.$queryRawUnsafe<
        Array<{ last_value: bigint | number }>
      >(
        `INSERT INTO document_sequences (tenant_id, sequence_key, last_value)
         VALUES ($1::uuid, $2, 1)
         ON CONFLICT (tenant_id, sequence_key)
         DO UPDATE SET last_value = document_sequences.last_value + 1
         RETURNING last_value`,
        scope.tenantId,
        `SR-${year}`,
      );
      const requestNo = `SR-${year}-${String(sequence[0].last_value).padStart(4, '0')}`;
      const created = await tx.serviceRequest.create({
        data: {
          tenantId: scope.tenantId,
          requestNo,
          branchId: routedBranch,
          onsite: ['REPAIR', 'WARRANTY'].includes(input.type),
          customerId,
          equipmentId: equipment.id,
          requesterId: principal.userId,
          type: input.type,
          priority: input.priority ?? 'NORMAL',
          title: input.title,
          description: input.description,
        },
      });
      await tx.requestStatusHistory.create({
        data: {
          tenantId: scope.tenantId,
          requestId: created.id,
          oldStatus: null,
          newStatus: 'NEW',
          changedBy: principal.userId,
        },
      });
      await enqueueEvent(tx, Events.ServiceRequestCreated, {
        tenantId: scope.tenantId,
        aggregateId: created.id,
        correlationId: getCorrelationId(),
        payload: {
          serviceRequestId: created.id,
          branchId: created.branchId,
          requestNo: created.requestNo,
          customerId: created.customerId,
          equipmentId: created.equipmentId,
          requesterId: created.requesterId,
          type: created.type as RequestType,
          priority: created.priority as RequestPriority,
        },
      });
      await this.enqueueStatusChanged(
        tx,
        created,
        null,
        'NEW',
        principal.userId,
        null,
      );
      return created;
    };
  }

  async detail(principal: Principal, requestId: string) {
    let request = await this.findRequest(principal, requestId);
    if (!request.onsite && await this.expireEstimateIfDue(principal, request.id)) {
      request = await this.findRequest(principal, requestId);
    }
    const liveEstimate = request.onsite ? null : await this.prisma.costEstimate.findFirst({
      where: {
        tenantId: request.tenantId,
        requestId: request.id,
        status: {
          in:
            principal.userType === 'CUSTOMER'
              ? ['SENT', 'APPROVED']
              : ['DRAFT', 'SENT', 'APPROVED'],
        },
      },
      include: { items: true },
    });
    const actions = allowedActions(request, principal, liveEstimate?.status ?? null);
    const followUps = await this.followUps(principal, [request]);
    return {
      ...publicRequest(request),
      infoRequest: parseInfoRequest(request.infoRequest),
      followUp: followUps.get(request.id) ?? null,
      nextAction: nextAction(request, actions, liveEstimate?.status ?? null),
      confirmation: request.status === 'CLOSED' && request.confirmedAt ? {
        kind: 'REQUEST_CLOSURE', actorId: request.confirmedBy, recordedAt: request.confirmedAt,
      } : null,
      coverageAssessment: request.coverageAssessment,
      assessmentVersion: request.assessmentVersion,
      assessmentRequired: request.assessmentRequired,
      appliedWarrantyPolicy: request.warrantyPolicySnapshot,
      warrantyCheck: request.warrantyCheckResult
        ? {
            result: request.warrantyCheckResult,
            warrantyId: request.warrantyId,
            warrantyEndDate:
              request.warrantyEndDate?.toISOString().slice(0, 10) ?? null,
            checkedBy: request.warrantyCheckedBy,
            checkedAt: request.warrantyCheckedAt,
          }
        : null,
      liveEstimate: liveEstimate
        ? publicEstimate(liveEstimate, principal)
        : null,
      allowedActions: allowedActions(
        request,
        principal,
        liveEstimate?.status ?? null,
      ),
    };
  }

  async authorizeResultAttachments(
    principal: Principal,
    requestId: string,
  ): Promise<void> {
    await this.findRequest(principal, requestId);
  }

  async listEstimates(principal: Principal, requestId: string) {
    const request = await this.findRequest(principal, requestId);
    if (request.onsite) return [];
    await this.expireEstimateIfDue(principal, request.id);
    const estimates = await this.prisma.costEstimate.findMany({
      where: {
        tenantId: request.tenantId,
        requestId: request.id,
        ...(principal.userType === 'CUSTOMER'
          ? { status: { not: 'DRAFT' } }
          : {}),
      },
      include: { items: true },
      orderBy: [{ revisionNo: 'desc' }, { id: 'desc' }],
    });
    return estimates.map((estimate) => publicEstimate(estimate, principal));
  }

  async createEstimate(
    principal: Principal,
    requestId: string,
    input: CostEstimateInputDto,
  ) {
    const scope = branchDataScope(principal);
    const values = await this.validateEstimateInput(principal, input);
    // Recover expired requests even when the caller has not opened detail first.
    await this.expireEstimateIfDue(principal, requestId);
    const estimate = await this.prisma.$transaction(async (tx) => {
      const request = await this.lockRequest(tx, scope, requestId);
      if (request.onsite) throw new ConflictException({ code: 'ONSITE_REQUIRED', message: 'Kỹ thuật viên xử lý tại hiện trường.' });
      if (!['REVIEWING', 'COST_REJECTED'].includes(request.status)) {
        throw invalidTransition(request.status, 'create-estimate');
      }
      if (!request.warrantyCheckResult) {
        throw new UnprocessableEntityException({
          code: 'WARRANTY_CHECK_REQUIRED',
          message: 'Record a warranty decision before creating an estimate',
        });
      }
      if (!estimateAllowed(request)) {
        throw new UnprocessableEntityException({
          code: 'ESTIMATE_NOT_REQUIRED',
          message: 'An estimate is not required for in-warranty requests',
        });
      }
      const liveEstimate = await tx.costEstimate.findFirst({
        where: {
          tenantId: scope.tenantId,
          requestId: request.id,
          status: { in: ['DRAFT', 'SENT', 'APPROVED'] },
        },
        select: { id: true },
      });
      if (liveEstimate) {
        throw new ConflictException({
          code: 'LIVE_ESTIMATE_EXISTS',
          message: 'A live estimate already exists for this service request',
        });
      }
      const latest = await tx.costEstimate.findFirst({
        where: { tenantId: scope.tenantId, requestId: request.id },
        orderBy: { revisionNo: 'desc' },
        select: { revisionNo: true },
      });
      return tx.costEstimate.create({
        data: {
          tenantId: scope.tenantId,
          requestId: request.id,
          revisionNo: (latest?.revisionNo ?? 0) + 1,
          currency: input.currency ?? 'VND',
          totalAmount: values.total,
          validUntil: this.dateOnly(input.validUntil),
          notes: input.notes ?? null,
          createdBy: principal.userId,
          items: {
            create: values.items,
          },
        },
        include: { items: true },
      });
    });
    return publicEstimate(estimate, principal);
  }

  async updateEstimate(
    principal: Principal,
    estimateId: string,
    input: CostEstimateInputDto,
  ) {
    const scope = branchDataScope(principal);
    const values = await this.validateEstimateInput(principal, input);
    const estimate = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockEstimate(tx, scope, estimateId);
      if (current.status !== 'DRAFT') {
        throw invalidTransition(current.status, 'edit-estimate');
      }
      await tx.costEstimateItem.deleteMany({
        where: { tenantId: scope.tenantId, estimateId: current.id },
      });
      return tx.costEstimate.update({
        where: { id: current.id },
        data: {
          currency: input.currency ?? 'VND',
          validUntil: this.dateOnly(input.validUntil),
          notes: input.notes ?? null,
          totalAmount: values.total,
          items: { create: values.items },
        },
        include: { items: true },
      });
    });
    return publicEstimate(estimate, principal);
  }

  async deleteEstimate(
    principal: Principal,
    estimateId: string,
  ): Promise<void> {
    const scope = branchDataScope(principal);
    await this.prisma.$transaction(async (tx) => {
      const current = await this.lockEstimate(tx, scope, estimateId);
      if (current.status !== 'DRAFT') {
        throw invalidTransition(current.status, 'delete-estimate');
      }
      await tx.costEstimate.delete({ where: { id: current.id } });
    });
  }

  async sendEstimate(principal: Principal, estimateId: string) {
    const scope = branchDataScope(principal);
    // Read the catalogue before locking rows; never hold locks across HTTP.
    const preview = await this.prisma.costEstimate.findFirst({
      where: {
        id: estimateId,
        tenantId: scope.tenantId,
        ...(scope.branchId ? { request: { branchId: scope.branchId } } : {}),
      },
      include: { items: true },
    });
    const catalogue =
      preview?.status === 'DRAFT'
        ? await loadEstimateCatalogue(
          preview.items,
          this.inventory,
          principal.accessToken,
        )
      : new Map();
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockEstimate(tx, scope, estimateId);
      if (current.status !== 'DRAFT') {
        throw invalidTransition(current.status, 'send-estimate');
      }
      const request = await tx.serviceRequest.findFirstOrThrow({
        where: { id: current.requestId, tenantId: scope.tenantId },
      });
      if (!['REVIEWING', 'COST_REJECTED'].includes(request.status)) {
        throw invalidTransition(request.status, 'send-estimate');
      }
      if (!request.warrantyCheckResult) {
        throw new UnprocessableEntityException({
          code: 'WARRANTY_CHECK_REQUIRED',
          message: 'Record a warranty decision before sending an estimate',
        });
      }
      if (!estimateAllowed(request)) {
        throw new UnprocessableEntityException({
          code: 'ESTIMATE_NOT_REQUIRED',
          message: 'An estimate is not required for in-warranty requests',
        });
      }
      if (current.items.length === 0) {
        throw new UnprocessableEntityException({
          code: 'ESTIMATE_ITEMS_REQUIRED',
          message: 'An estimate must contain at least one item',
        });
      }
      // The catalogue was read for the pre-lock version of the draft.
      if (preview?.updatedAt.getTime() !== current.updatedAt.getTime()) {
        throw new ConflictException({
          code: 'ESTIMATE_CHANGED',
          message: 'The estimate changed while it was being sent; try again',
        });
      }
      assertEstimatePricesCurrent(current.items, catalogue);
      if (
        current.validUntil &&
        current.validUntil.toISOString().slice(0, 10) < this.todayInVietnam()
      ) {
        throw new UnprocessableEntityException({
          code: 'ESTIMATE_VALID_UNTIL_PAST',
          message: 'An estimate cannot be sent after its validity date',
        });
      }

      await tx.costEstimate.update({
        where: { id: current.id },
        data: { status: 'SENT' },
      });
      const requestAfterSend = await tx.serviceRequest.update({
        where: { id: request.id },
        data: { status: 'AWAITING_CUSTOMER_APPROVAL' },
      });
      await this.recordEstimateRequestTransition(
        tx,
        requestAfterSend,
        request.status as RequestStatus,
        'AWAITING_CUSTOMER_APPROVAL',
        principal.userId,
      );
      return tx.costEstimate.findUniqueOrThrow({
        where: { id: current.id },
        include: { items: true },
      });
    });
    return publicEstimate(updated, principal);
  }

  async reviseEstimate(principal: Principal, estimateId: string) {
    const scope = branchDataScope(principal);
    const result = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockEstimate(tx, scope, estimateId);
      if (await this.expireLockedEstimate(tx, current)) {
        return { expired: true as const };
      }
      if (current.status !== 'SENT') {
        throw invalidTransition(current.status, 'revise-estimate');
      }
      const request = await tx.serviceRequest.findFirstOrThrow({
        where: { id: current.requestId, tenantId: scope.tenantId },
      });
      if (request.status !== 'AWAITING_CUSTOMER_APPROVAL') {
        throw invalidTransition(request.status, 'revise-estimate');
      }
      await tx.costEstimate.update({
        where: { id: current.id },
        data: { status: 'SUPERSEDED' },
      });
      const draft = await tx.costEstimate.create({
        data: {
          tenantId: current.tenantId,
          requestId: current.requestId,
          revisionNo: current.revisionNo + 1,
          currency: current.currency,
          totalAmount: current.totalAmount,
          validUntil: current.validUntil,
          notes: current.notes,
          createdBy: principal.userId,
          items: {
            create: current.items.map((item) => ({
              itemType: item.itemType,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              partId: item.partId,
              partSku: item.partSku,
              partUnit: item.partUnit,
              catalogPricingVersion: item.catalogPricingVersion,
            })),
          },
        },
        include: { items: true },
      });
      const requestAfterRevise = await tx.serviceRequest.update({
        where: { id: request.id },
        data: { status: 'REVIEWING' },
      });
      await this.recordEstimateRequestTransition(
        tx,
        requestAfterRevise,
        'AWAITING_CUSTOMER_APPROVAL',
        'REVIEWING',
        principal.userId,
      );
      return { expired: false as const, estimate: draft };
    });
    return this.estimateAfterExpirationCheck(principal, result);
  }

  async approveEstimate(principal: Principal, estimateId: string) {
    const scope = branchDataScope(principal);
    const result = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockEstimate(tx, scope, estimateId);
      if (await this.expireLockedEstimate(tx, current)) {
        return { expired: true as const };
      }
      if (current.status !== 'SENT') {
        throw invalidTransition(current.status, 'approve-estimate');
      }
      const request = await tx.serviceRequest.findFirstOrThrow({
        where: { id: current.requestId, tenantId: scope.tenantId },
      });
      if (
        request.status !== 'AWAITING_CUSTOMER_APPROVAL' ||
        !estimateAllowed(request)
      ) {
        throw invalidTransition(request.status, 'approve-estimate');
      }
      await tx.costEstimate.update({
        where: { id: current.id },
        data: {
          status: 'APPROVED',
          respondedBy: principal.userId,
          respondedAt: new Date(),
        },
      });
      const requestAfterApprove = await tx.serviceRequest.update({
        where: { id: request.id },
        data: { status: 'ACCEPTED' },
      });
      await this.recordEstimateRequestTransition(
        tx,
        requestAfterApprove,
        'AWAITING_CUSTOMER_APPROVAL',
        'ACCEPTED',
        principal.userId,
      );
      await enqueueApprovedEstimateParts(tx, request, current);
      return {
        expired: false as const,
        estimate: await tx.costEstimate.findUniqueOrThrow({
          where: { id: current.id },
          include: { items: true },
        }),
      };
    });
    return this.estimateAfterExpirationCheck(principal, result);
  }

  async rejectEstimate(
    principal: Principal,
    estimateId: string,
    input: OptionalReasonDto,
  ) {
    const scope = branchDataScope(principal);
    const result = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockEstimate(tx, scope, estimateId);
      if (await this.expireLockedEstimate(tx, current)) {
        return { expired: true as const };
      }
      if (current.status !== 'SENT') {
        throw invalidTransition(current.status, 'reject-estimate');
      }
      const request = await tx.serviceRequest.findFirstOrThrow({
        where: { id: current.requestId, tenantId: scope.tenantId },
      });
      if (request.status !== 'AWAITING_CUSTOMER_APPROVAL') {
        throw invalidTransition(request.status, 'reject-estimate');
      }
      await tx.costEstimate.update({
        where: { id: current.id },
        data: {
          status: 'REJECTED',
          respondedBy: principal.userId,
          respondedAt: new Date(),
        },
      });
      const requestAfterReject = await tx.serviceRequest.update({
        where: { id: request.id },
        data: { status: 'COST_REJECTED' },
      });
      if (input.reason) {
        await tx.requestComment.create({
          data: {
            tenantId: scope.tenantId,
            requestId: request.id,
            authorUserId: principal.userId,
            visibility: 'CUSTOMER',
            content: input.reason,
          },
        });
      }
      await this.recordEstimateRequestTransition(
        tx,
        requestAfterReject,
        'AWAITING_CUSTOMER_APPROVAL',
        'COST_REJECTED',
        principal.userId,
        input.reason ?? null,
      );
      return {
        expired: false as const,
        estimate: await tx.costEstimate.findUniqueOrThrow({
          where: { id: current.id },
          include: { items: true },
        }),
      };
    });
    return this.estimateAfterExpirationCheck(principal, result);
  }

  private estimateAfterExpirationCheck(
    principal: Principal,
    result: { expired: true } | { expired: false; estimate: EstimateWithItems },
  ) {
    // Throw only after the transaction committed the EXPIRED status.
    if (result.expired) {
      throw new ConflictException({
        code: 'ESTIMATE_EXPIRED',
        message: 'This estimate has expired',
      });
    }
    return publicEstimate(result.estimate, principal);
  }

  private async expireLockedEstimate(
    tx: Tx,
    estimate: Pick<
      EstimateWithItems,
      'id' | 'tenantId' | 'requestId' | 'status' | 'validUntil'
    >,
  ): Promise<boolean> {
    if (!this.estimateHasExpired(estimate)) return false;
    if (estimate.status === 'SENT') {
      await tx.costEstimate.update({
        where: { id: estimate.id },
        data: { status: 'EXPIRED' },
      });
    }
    // The caller holds the request lock before the estimate lock. Both the
    // initial expiration and legacy recovery must commit with history/outbox.
    await this.reopenRequestAfterExpiration(tx, estimate);
    return true;
  }

  private async reopenRequestAfterExpiration(
    tx: Tx,
    estimate: Pick<EstimateWithItems, 'id' | 'tenantId' | 'requestId'>,
  ): Promise<void> {
    const request = await tx.serviceRequest.findFirstOrThrow({
      where: { id: estimate.requestId, tenantId: estimate.tenantId },
    });
    if (
      request.status !== 'AWAITING_CUSTOMER_APPROVAL' ||
      request.activeWorkOrderId
    )
      return;
    const latest = await tx.costEstimate.findFirst({
      where: { tenantId: request.tenantId, requestId: request.id },
      orderBy: { revisionNo: 'desc' },
      select: { id: true },
    });
    if (latest?.id !== estimate.id) return;
    const liveEstimate = await tx.costEstimate.findFirst({
      where: {
        tenantId: request.tenantId,
        requestId: request.id,
        status: { in: ['DRAFT', 'SENT', 'APPROVED'] },
      },
      select: { id: true },
    });
    if (liveEstimate) return;
    const openWorkOrder = await tx.workOrderLifecycle.findFirst({
      where: {
        tenantId: request.tenantId,
        requestId: request.id,
        OR: [
          { appliedPhase: 'CREATED' },
          { createdEventId: { not: null }, terminalPhase: null },
        ],
      },
      select: { workOrderId: true },
    });
    if (openWorkOrder) return;
    const updated = await tx.serviceRequest.update({
      where: { id: request.id },
      data: { status: 'REVIEWING' },
    });
    await this.recordEstimateRequestTransition(
      tx,
      updated,
      'AWAITING_CUSTOMER_APPROVAL',
      'REVIEWING',
      null,
      ESTIMATE_EXPIRATION_REASON,
    );
  }

  private async lockEstimate(
    tx: Tx,
    scope: ReturnType<typeof branchDataScope>,
    estimateId: string,
  ): Promise<EstimateWithItems> {
    const reference = await tx.costEstimate.findFirst({
      where: {
        id: estimateId,
        tenantId: scope.tenantId,
        ...(scope.branchId ? { request: { branchId: scope.branchId } } : {}),
        ...(scope.customerId ? { status: { not: 'DRAFT' } } : {}),
      },
      select: { requestId: true },
    });
    if (!reference) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Resource not found',
      });
    }
    const request = await this.lockRequest(tx, scope, reference.requestId);
    if (request.onsite) throw new ConflictException({ code: 'ONSITE_REQUIRED', message: 'Báo giá được xử lý tại hiện trường.' });
    await tx.$queryRawUnsafe(
      `SELECT id FROM cost_estimates
       WHERE id = $1::uuid AND tenant_id = $2::uuid
       FOR UPDATE`,
      estimateId,
      scope.tenantId,
    );
    const estimate = await tx.costEstimate.findFirst({
      where: {
        id: estimateId,
        tenantId: scope.tenantId,
        requestId: reference.requestId,
        ...(scope.customerId ? { status: { not: 'DRAFT' } } : {}),
      },
      include: { items: true },
    });
    if (!estimate) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Resource not found',
      });
    }
    return estimate;
  }

  private async validateEstimateInput(
    principal: Principal,
    input: CostEstimateInputDto,
  ): Promise<{ total: Prisma.Decimal; items: EstimateItemValues[] }> {
    for (const item of input.items) {
      if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(item.quantity)) {
        throw new BadRequestException({
          code: 'INVALID_ESTIMATE_QUANTITY',
          message: 'Quantity must fit NUMERIC(12,2)',
        });
      }
      if (
        item.unitPrice !== undefined &&
        !/^\d{1,12}(?:\.\d{1,2})?$/.test(item.unitPrice)
      ) {
        throw new BadRequestException({
          code: 'INVALID_ESTIMATE_UNIT_PRICE',
          message: 'Unit price must fit NUMERIC(14,2)',
        });
      }
      if (!new Prisma.Decimal(item.quantity).greaterThan(0)) {
        throw new BadRequestException({
          code: 'INVALID_ESTIMATE_QUANTITY',
          message: 'Quantity must be greater than zero',
        });
      }
    }
    if (input.validUntil !== undefined && !this.isDateOnly(input.validUntil)) {
      throw new BadRequestException({
        code: 'INVALID_VALID_UNTIL',
        message: 'validUntil must be a valid YYYY-MM-DD date',
      });
    }
    if (input.currency !== undefined && !/^[A-Za-z]{3}$/.test(input.currency)) {
      throw new BadRequestException({
        code: 'INVALID_ESTIMATE_CURRENCY',
        message: 'Currency must be a three-letter code',
      });
    }
    // Catalogue lookup happens only after the cheap shape checks pass.
    const priced = await priceEstimateItems(
      input.items,
      (input.currency ?? 'VND').toUpperCase(),
      this.inventory,
      principal.accessToken,
    );
    const items = priced.map((item) => {
      const { quantity, unitPrice } = item;
      const amount = quantity
        .mul(unitPrice)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (amount.greaterThan(MONEY_LIMIT)) {
        throw new BadRequestException({
          code: 'ESTIMATE_AMOUNT_OVERFLOW',
          message: 'Estimate item amount exceeds the supported range',
        });
      }
      return { ...item, amount };
    });
    const total = items.reduce(
      (sum, item) => sum.plus(item.amount),
      new Prisma.Decimal(0),
    );
    if (total.greaterThan(MONEY_LIMIT)) {
      throw new BadRequestException({
        code: 'ESTIMATE_TOTAL_OVERFLOW',
        message: 'Estimate total exceeds the supported range',
      });
    }
    return { total, items: items.map(({ amount: _amount, ...item }) => item) };
  }

  private dateOnly(value: string | undefined): Date | null {
    if (value === undefined) return null;
    if (!this.isDateOnly(value)) {
      throw new BadRequestException({
        code: 'INVALID_VALID_UNTIL',
        message: 'validUntil must be a valid YYYY-MM-DD date',
      });
    }
    return new Date(`${value}T00:00:00.000Z`);
  }

  private todayInVietnam(): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const values = Object.fromEntries(
      parts.map(({ type, value }) => [type, value]),
    );
    return `${values.year}-${values.month}-${values.day}`;
  }

  private async expireEstimateIfDue(
    principal: Principal,
    requestId: string,
  ): Promise<boolean> {
    const scope = branchDataScope(principal);
    const candidate = await this.prisma.costEstimate.findFirst({
      where: {
        tenantId: scope.tenantId,
        requestId,
      },
      orderBy: { revisionNo: 'desc' },
      select: { id: true, status: true, validUntil: true },
    });
    if (!candidate || !this.estimateHasExpired(candidate)) return false;
    return this.prisma.$transaction(async (tx) => {
      const estimate = await this.lockEstimate(tx, scope, candidate.id);
      await this.expireLockedEstimate(tx, estimate);
      // A concurrent revision/approval may have won the lock. Detail must also
      // refresh in that case instead of returning its pre-lock request state.
      return true;
    });
  }

  private estimateHasExpired(
    estimate: Pick<EstimateWithItems, 'status' | 'validUntil'>,
  ): boolean {
    return (
      estimate.status === 'EXPIRED' ||
      (estimate.status === 'SENT' &&
        estimate.validUntil !== null &&
        estimate.validUntil.toISOString().slice(0, 10) < this.todayInVietnam())
    );
  }

  private async reconcileExpiredEstimates(principal: Principal): Promise<void> {
    const scope = branchDataScope(principal);
    // Reconcile before status filters/counts: a request waiting on an expired
    // estimate must reappear in REVIEWING even if only that queue is opened.
    const candidates = await this.prisma.serviceRequest.findMany({
      where: {
        tenantId: scope.tenantId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(scope.customerId ? { customerId: scope.customerId } : {}),
        status: 'AWAITING_CUSTOMER_APPROVAL',
        activeWorkOrderId: null,
        OR: [
          {
            costEstimates: {
              some: {
                status: 'SENT',
                validUntil: {
                  lt: new Date(`${this.todayInVietnam()}T00:00:00.000Z`),
                },
              },
            },
          },
          {
            costEstimates: {
              some: { status: 'EXPIRED' },
              none: { status: { in: ['DRAFT', 'SENT', 'APPROVED'] } },
            },
          },
        ],
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const candidate of candidates) {
      await this.expireEstimateIfDue(principal, candidate.id);
    }
  }

  private async recordEstimateRequestTransition(
    tx: Tx,
    request: ServiceRequest,
    fromStatus: RequestStatus,
    toStatus: RequestStatus,
    changedBy: string | null,
    reason: string | null = null,
  ): Promise<void> {
    await tx.requestStatusHistory.create({
      data: {
        tenantId: request.tenantId,
        requestId: request.id,
        oldStatus: fromStatus,
        newStatus: toStatus,
        changedBy,
        reason,
      },
    });
    await this.enqueueStatusChanged(
      tx,
      request,
      fromStatus,
      toStatus,
      changedBy,
      reason,
    );
  }

  async update(
    principal: Principal,
    requestId: string,
    input: UpdateServiceRequestDto,
  ) {
    if (!input.title && input.description === undefined && !input.priority) {
      throw new BadRequestException({
        code: 'EMPTY_UPDATE',
        message: 'At least one field must be provided',
      });
    }
    const scope = branchDataScope(principal);
    const updated = await this.prisma.$transaction(async (tx) => {
      const request = await this.lockRequest(tx, scope, requestId);
      if (!['NEW', 'AWAITING_INFO'].includes(request.status)) {
        throw invalidTransition(request.status, 'edit');
      }
      return tx.serviceRequest.update({
        where: { id: request.id },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.priority ? { priority: input.priority } : {}),
        },
      });
    });
    return publicRequest(updated);
  }

  async history(principal: Principal, requestId: string) {
    const request = await this.findRequest(principal, requestId);
    const canReadInternal =
      principal.userType !== 'CUSTOMER' &&
      hasPermission(principal, 'service_request:comment_internal');
    const [statusChanges, comments] = await Promise.all([
      this.prisma.requestStatusHistory.findMany({
        where: { tenantId: request.tenantId, requestId: request.id },
        orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          oldStatus: true,
          newStatus: true,
          changedBy: true,
          reason: true,
          changedAt: true,
        },
      }),
      this.prisma.requestComment.findMany({
        where: {
          tenantId: request.tenantId,
          requestId: request.id,
          ...(!canReadInternal ? { visibility: 'CUSTOMER' } : {}),
        },
        select: {
          id: true,
          authorUserId: true,
          visibility: true,
          content: true,
          createdAt: true,
        },
      }),
    ]);
    return [
      ...statusChanges.map((change) => ({
        kind: 'STATUS_CHANGED' as const,
        ...change,
        // Event-authored reasons may contain internal technical details.
        ...(!canReadInternal && change.changedBy === null ? { reason: null } : {}),
      })),
      ...comments.map((comment) => ({
        kind: 'COMMENT_ADDED' as const,
        id: comment.id,
        authorUserId: comment.authorUserId,
        visibility: comment.visibility,
        content: comment.content,
        occurredAt: comment.createdAt,
      })),
    ].sort((a, b) => {
      const timeDifference =
        ('changedAt' in a ? a.changedAt : a.occurredAt).getTime() -
        ('changedAt' in b ? b.changedAt : b.occurredAt).getTime();
      return timeDifference || a.id.localeCompare(b.id);
    });
  }

  async review(principal: Principal, requestId: string) {
    const scope = branchDataScope(principal);
    const initial = await this.findRequest(principal, requestId);
    if (initial.status !== 'NEW') {
      throw invalidTransition(initial.status, 'review');
    }
    const warranty = await this.assets.getWarrantyStatus(
      initial.equipmentId,
      principal.accessToken,
    );
    if (!warranty) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Resource not found',
      });
    }
    this.validateWarrantyStatus(warranty, initial.equipmentId);

    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await this.lockRequest(tx, scope, requestId);
      if (current.status !== 'NEW') {
        throw invalidTransition(current.status, 'review');
      }
      const checkedAt = new Date();
      const reviewing = await tx.serviceRequest.update({
        where: { id: current.id },
        data: {
          status: 'REVIEWING',
          reviewStartedAt: checkedAt,
          warrantyCheckResult: warranty.result,
          assessmentRequired: !!warranty.policyVersionId,
          warrantyPolicyVersionId: warranty.policyVersionId ?? null,
          warrantyPolicySnapshot: warranty.policySnapshot
            ? (warranty.policySnapshot as Prisma.InputJsonValue)
            : Prisma.DbNull,
          warrantyId: warranty.warrantyId,
          warrantyEndDate: warranty.endDate
            ? new Date(`${warranty.endDate}T00:00:00.000Z`)
            : null,
          warrantyCheckedBy: principal.userId,
          warrantyCheckedAt: checkedAt,
        },
      });
      await tx.requestStatusHistory.create({
        data: {
          tenantId: scope.tenantId,
          requestId: current.id,
          oldStatus: 'NEW',
          newStatus: 'REVIEWING',
          changedBy: principal.userId,
        },
      });
      await this.enqueueStatusChanged(
        tx,
        reviewing,
        'NEW',
        'REVIEWING',
        principal.userId,
        null,
      );
      return reviewing;
    });
    return {
      ...publicRequest(updated),
      warrantyCheck: {
        result: updated.warrantyCheckResult,
        warrantyId: updated.warrantyId,
        warrantyEndDate:
          updated.warrantyEndDate?.toISOString().slice(0, 10) ?? null,
        checkedBy: updated.warrantyCheckedBy,
        checkedAt: updated.warrantyCheckedAt,
      },
      allowedActions: allowedActions(updated, principal),
    };
  }

  async workContext(p: Principal, ids: string[]) {
    const { tenantId, branchId } = branchDataScope(p);
    const rows = await this.prisma.serviceRequest.findMany({
      where: { tenantId, branchId, id: { in: ids } },
      select: { id: true, requestNo: true, equipmentId: true, description: true,
        issues: { where: { tenantId }, select: { reportCode: true }, take: 1 } },
    });
    return rows.map(({ description, issues, ...row }) => ({
      ...row, issueCode: issues[0]?.reportCode,
      accessInfo: description.split(/\r?\n/).filter(line =>
        /^(Người liên hệ|Điện thoại liên hệ|Giờ thuận tiện liên hệ|Giờ tiếp cận):/.test(line)).join(' · '),
    }));
  }

  async internalReference(principal: Principal, requestId: string) {
    const request = await this.findRequest(principal, requestId);
    return {
      id: request.id,
      requestNo: request.requestNo,
      ...(request.onsite ? {
        onsite: true, warrantyResult: request.warrantyCheckResult, policy: request.warrantyPolicySnapshot,
      } : {}),
      branchId: request.branchId,
      status: request.status,
      title: request.title,
      customerId: request.customerId,
      equipmentId: request.equipmentId,
      type: request.type,
      priority: request.priority,
    };
  }

  async requestInfo(principal: Principal, requestId: string, reason: string) {
    const prompts = reason.split(/\r?\n/).map(line => line.trim().replace(/^\d+[.)]\s+/, '').trim()).filter(Boolean);
    if (!prompts.length || prompts.length > 50) {
      throw new BadRequestException({ code: 'INVALID_INFO_REQUEST', message: 'Vui lòng nhập từ 1 đến 50 mục bổ sung.' });
    }
    const items = prompts.map(prompt => ({ id: randomUUID(), prompt, answer: null, photoIds: [] }));
    const source = await this.findRequest(principal, requestId);
    const append = (request: ServiceRequest) => {
      const previous = parseInfoRequest(request.infoRequest)?.items ?? [];
      if (previous.length + items.length > 50) throw new BadRequestException('Tối đa 50 mục bổ sung cho một yêu cầu.');
      return [...previous, ...items];
    };
    if (source.status === 'AWAITING_INFO') {
      const device = await this.assets.getEquipment(source.equipmentId, principal.accessToken);
      const site = device?.id === source.equipmentId && device.customerId === source.customerId ? device.customerSiteId : null;
      return this.prisma.$transaction(async tx => {
        const current = await this.lockRequest(tx, branchDataScope(principal), requestId);
        if (current.status !== 'AWAITING_INFO') throw invalidTransition(current.status, 'request-info');
        return this.updateInfo(tx, principal, current, append(current), site);
      });
    }
    return this.transition(
      principal, requestId, 'request-info', ['REVIEWING'], 'AWAITING_INFO',
      current => ({ infoRequest: { revision: randomUUID(), items: append(current), completedAt: null, responded: false } }),
      'Nhà cung cấp yêu cầu bổ sung thông tin.',
    );
  }

  async getInfoPhoto(principal: Principal, requestId: string, photoId: string) {
    const request = await this.findRequest(principal, requestId);
    const info = parseInfoRequest(request.infoRequest);
    if (!info?.items.some(item => item.photoIds.includes(photoId))) throw new NotFoundException();
    const file = await this.prisma.requestAttachment.findFirst({
      where: {
        tenantId: request.tenantId, requestId, id: photoId, visibility: 'CUSTOMER',
        mimeType: { in: ['image/png', 'image/jpeg'] },
      },
      select: { storageKey: true, mimeType: true },
    });
    if (!file) throw new NotFoundException();
    return file;
  }

  private async attachInfoPhotos(
    tx: Tx, request: ServiceRequest, customerSiteId: string, uploadedBy: string, ids: string[],
  ) {
    // Transfer ownership of the staged objects atomically. Expired or already claimed photos cannot be reused.
    const where = {
      id: { in: ids }, tenantId: request.tenantId, customerId: request.customerId,
      customerSiteId, reportedBy: uploadedBy, reportId: null, expiresAt: { gt: new Date() },
      mime: { in: ['image/jpeg', 'image/png'] }, size: { gt: 0, lte: 5242880 },
    };
    const photos = await tx.issuePhoto.findMany({ where, select: { id: true, mime: true, size: true } });
    if (photos.length !== ids.length || (await tx.issuePhoto.deleteMany({ where })).count !== ids.length) {
      throw new BadRequestException('Ảnh đã hết hạn hoặc không thuộc hồ sơ này.');
    }
    await tx.requestAttachment.createMany({
      data: photos.map(photo => ({
        id: photo.id, storageKey: photo.id, tenantId: request.tenantId, requestId: request.id,
        fileName: photo.id + (photo.mime === 'image/png' ? '.png' : '.jpg'),
        mimeType: photo.mime, sizeBytes: photo.size, visibility: 'CUSTOMER', uploadedBy,
      })),
    });
  }

  async submitInfoResponse(principal: Principal, requestId: string, revision: string, answers: InfoResponseAnswerDto[]) {
    if (principal.userType !== 'CUSTOMER') throw new ForbiddenException();
    const photoIds = answers.flatMap(a => a.photoIds ?? []);
    let site = principal.customerSiteId;
    if (site || photoIds.length) {
      const request = await this.findRequest(principal, requestId);
      if (!site) {
        const device = await this.assets.getEquipment(request.equipmentId, principal.accessToken);
        if (!device || device.id !== request.equipmentId || device.customerId !== request.customerId ||
            !device.customerSiteId) throw new NotFoundException();
        site = device.customerSiteId;
      }
    }
    return this.prisma.$transaction(async tx => {
      const current = await this.lockRequest(tx, branchDataScope(principal), requestId);
      if (current.status !== 'AWAITING_INFO') throw invalidTransition(current.status, 'submit-info');
      const info = currentInfo(current, revision);
      const supplied = new Map(answers.map(item => [item.itemId, item]));
      if (!supplied.size || supplied.size !== answers.length ||
          answers.some(a => (!a.answer?.trim() && !a.photoIds?.length) || !info.items.some(item => item.id === a.itemId))) {
        throw new BadRequestException({ code: 'INVALID_INFO_RESPONSE', message: 'Kiểm tra lại các mục đã trả lời.' });
      }
      const items = info.items.map(item => {
        const reply = supplied.get(item.id);
        if (!reply) return item;
        const photos = [...item.photoIds, ...(reply.photoIds ?? [])];
        if (photos.length > 3) throw new BadRequestException('Mỗi mục nhận tối đa 3 ảnh.');
        return { ...item, answer: reply.answer?.trim() || item.answer, photoIds: photos };
      });
      if (photoIds.length && site) {
        await this.attachInfoPhotos(tx, current, site, principal.userId, photoIds);
      } else if (items.every((item, i) => item.answer === info.items[i].answer)) {
        throw new BadRequestException('Chưa có thông tin mới.');
      }
      return this.updateInfo(tx, principal, current, items, null);
    });
  }

  private async updateInfo(tx: Tx, principal: Principal, request: ServiceRequest, items: InfoRequest['items'], customerSiteId: string | null) {
    const infoRequest = { revision: randomUUID(), items, completedAt: null, responded: principal.userType === 'CUSTOMER' };
    const updated = await tx.serviceRequest.update({ where: { id: request.id }, data: { infoRequest } });
    await enqueueEvent(tx, Events.ServiceRequestInfoUpdated, {
      tenantId: request.tenantId, aggregateId: request.id, correlationId: getCorrelationId(),
      payload: {
        serviceRequestId: request.id, requestNo: request.requestNo, customerId: request.customerId,
        customerSiteId, branchId: request.branchId, authorUserId: principal.userId,
        authorType: principal.userType === 'CUSTOMER' ? 'CUSTOMER' : 'TENANT_STAFF',
      },
    });
    return { ...publicRequest(updated), infoRequest };
  }

  async confirmInfo(principal: Principal, requestId: string, revision: string) {
    return this.transition(
      principal, requestId, 'confirm-info', ['AWAITING_INFO'], 'REVIEWING',
      current => ({ infoRequest: { ...currentInfo(current, revision), completedAt: new Date().toISOString() } }),
      'Nhà cung cấp xác nhận đã đủ thông tin.',
    );
  }

  async warrantyCheck(principal: Principal, requestId: string) {
    const scope = branchDataScope(principal);
    const current = await this.findRequest(principal, requestId);
    if (current.status !== 'REVIEWING') {
      throw invalidTransition(current.status, 'warranty-check');
    }
    const warranty = await this.assets.getWarrantyStatus(
      current.equipmentId,
      principal.accessToken,
    );
    if (!warranty) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'Resource not found',
      });
    }
    this.validateWarrantyStatus(warranty, current.equipmentId);
    const updated = await this.prisma.$transaction(async (tx) => {
      const locked = await this.lockRequest(tx, scope, requestId);
      if (locked.status !== 'REVIEWING') {
        throw invalidTransition(locked.status, 'warranty-check');
      }
      if (
        await tx.costEstimate.count({
          where: {
            tenantId: locked.tenantId,
            requestId: locked.id,
            status: { in: ['DRAFT', 'SENT', 'APPROVED'] },
          },
        })
      )
        throw new ConflictException({
          code: 'LIVE_ESTIMATE_EXISTS',
          message: 'Resolve the live estimate before rechecking warranty',
        });
      return tx.serviceRequest.update({
        where: { id: locked.id },
        data: {
          warrantyCheckResult: warranty.result,
          assessmentRequired: !!warranty.policyVersionId,
          warrantyPolicyVersionId: warranty.policyVersionId ?? null,
          warrantyPolicySnapshot: warranty.policySnapshot
            ? (warranty.policySnapshot as Prisma.InputJsonValue)
            : Prisma.DbNull,
          warrantyId: warranty.warrantyId,
          warrantyEndDate: warranty.endDate
            ? new Date(`${warranty.endDate}T00:00:00.000Z`)
            : null,
          warrantyCheckedBy: principal.userId,
          warrantyCheckedAt: new Date(),
          coverageAssessment: Prisma.DbNull,
          assessmentVersion: { increment: 1 },
        },
      });
    });
    return {
      ...publicRequest(updated),
      warrantyCheck: {
        result: updated.warrantyCheckResult,
        warrantyId: updated.warrantyId,
        warrantyEndDate:
          updated.warrantyEndDate?.toISOString().slice(0, 10) ?? null,
        checkedBy: updated.warrantyCheckedBy,
        checkedAt: updated.warrantyCheckedAt,
      },
      allowedActions: allowedActions(updated, principal),
    };
  }

  async assessmentHistory(principal: Principal, requestId: string) {
    const request = await this.findRequest(principal, requestId);
    return {
      items: await this.prisma.warrantyAssessmentHistory.findMany({
        where: { tenantId: request.tenantId, requestId },
        orderBy: { version: 'desc' },
        take: 100,
      }),
    };
  }
  async assessWarranty(
    principal: Principal,
    requestId: string,
    input: WarrantyAssessmentDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lockRequest(
        tx,
        branchDataScope(principal),
        requestId,
      );
      if (row.onsite) throw new ConflictException({ code: 'ONSITE_REQUIRED', message: 'Kỹ thuật viên xử lý tại hiện trường.' });
      if (!['REVIEWING', 'COST_REJECTED'].includes(row.status))
        throw invalidTransition(row.status, 'assess-warranty');
      if (row.assessmentVersion !== input.expectedVersion)
        throw new ConflictException({
          code: 'ASSESSMENT_VERSION_CONFLICT',
          message: 'Reload the request before assessing',
        });
      if (!row.warrantyCheckResult)
        throw new UnprocessableEntityException({
          code: 'WARRANTY_CHECK_REQUIRED',
          message: 'Check warranty before assessing',
        });
      if (
        await tx.costEstimate.count({
          where: {
            tenantId: row.tenantId,
            requestId,
            status: { in: ['DRAFT', 'SENT', 'APPROVED'] },
          },
        })
      )
        throw new ConflictException({
          code: 'LIVE_ESTIMATE_EXISTS',
          message: 'Resolve the live estimate before changing coverage',
        });
      const source: unknown = row.warrantyPolicySnapshot;
      const seller = source && typeof source === 'object' && (source as Record<string, unknown>).schema === 'seller-warranty.v1' ? source as Record<string, unknown> : null;
      if (seller && (seller.status !== 'YES' || !seller.terms || typeof seller.terms !== 'object' || Array.isArray(seller.terms))) throw new ConflictException({ code: 'POLICY_SNAPSHOT_INVALID', message: 'Seller warranty source needs reconciliation' });
      // Free-text seller causes require a reasoned human assessment; never guess a Model policy code.
      const policy = (seller ? null : source ?? null) as WarrantyPolicyBody | null;
      if (policy && !validWarrantyPolicy(policy))
        throw new ConflictException({
          code: 'POLICY_SNAPSHOT_INVALID',
          message: 'Warranty source needs reconciliation',
        });
      if (
        input.decision === 'COVERED' &&
        (row.warrantyCheckResult !== 'IN_WARRANTY' ||
          (policy && !policy.coveredCauses.includes(input.cause)))
      )
        throw new UnprocessableEntityException({
          code: 'COVERAGE_NOT_SUPPORTED',
          message: 'The applied warranty does not cover this cause',
        });
      if (
        input.decision === 'NOT_COVERED' &&
        row.warrantyCheckResult === 'IN_WARRANTY' &&
        policy &&
        policy.coveredCauses.includes(input.cause)
      )
        throw new UnprocessableEntityException({
          code: 'EXCLUSION_NOT_SUPPORTED',
          message:
            'The applied warranty covers this cause; use the verified incident cause',
        });
      const assessment = {
        decision: input.decision,
        cause: input.cause,
        reason: input.reason.trim(),
        policyVersionId: row.warrantyPolicyVersionId,
        policySnapshot: seller ?? policy,
        temporalResult: row.warrantyCheckResult,
        assessedBy: principal.userId,
        assessedAt: new Date().toISOString(),
      };
      if (!assessment.reason)
        throw new UnprocessableEntityException({
          code: 'REASON_REQUIRED',
          message: 'Assessment requires a reason',
        });
      const updated = await tx.serviceRequest.update({
        where: { id: requestId },
        data: {
          assessmentRequired: true,
          coverageAssessment: assessment as Prisma.InputJsonValue,
          assessmentVersion: { increment: 1 },
        },
      });
      await tx.warrantyAssessmentHistory.create({
        data: {
          tenantId: row.tenantId,
          requestId,
          actorId: principal.userId,
          version: updated.assessmentVersion,
          assessment: assessment as Prisma.InputJsonValue,
        },
      });
      return {
        coverageAssessment: updated.coverageAssessment,
        assessmentVersion: updated.assessmentVersion,
      };
    });
  }
  async accept(principal: Principal, requestId: string) {
    return this.transition(
      principal,
      requestId,
      'accept',
      ['REVIEWING'],
      'ACCEPTED',
      {},
      null,
      (request) => {
      if (request.onsite) throw new ConflictException({ code: 'ONSITE_REQUIRED', message: 'Kỹ thuật viên xử lý tại hiện trường.' });
        if (!request.warrantyCheckResult) {
          throw new UnprocessableEntityException({
            code: 'WARRANTY_CHECK_REQUIRED',
            message: 'Record a warranty check before accepting the request',
          });
        }
        if (!coveredIncident(request)) {
          throw new UnprocessableEntityException({
            code: 'ESTIMATE_REQUIRED',
            message:
              'Out-of-warranty requests require an approved cost estimate',
          });
        }
      },
    );
  }

  async reject(principal: Principal, requestId: string, reason: string) {
    return this.transition(
      principal,
      requestId,
      'reject',
      REJECT_STATUSES,
      'REJECTED',
      {},
      reason,
    );
  }

  async cancel(principal: Principal, requestId: string, reason?: string) {
    if (principal.userType !== 'CUSTOMER') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only customers can cancel a service request',
      });
    }
    return this.transition(
      principal,
      requestId,
      'cancel',
      CUSTOMER_CANCEL_STATUSES,
      'CANCELLED',
      {},
      reason,
    );
  }

  async confirm(principal: Principal, requestId: string) {
    this.assertRequesterOrReviewer(principal);
    const data = {
      confirmedBy: principal.userId,
      confirmedAt: new Date(),
      closedAt: new Date(),
    };
    return this.transition(
      principal,
      requestId,
      'confirm',
      ['RESOLVED'],
      'CLOSED',
      data,
    );
  }

  async reopen(principal: Principal, requestId: string, reason: string) {
    this.assertRequesterOrReviewer(principal);
    const prior = await this.findRequest(principal, requestId);
    const onsite = ['REPAIR', 'WARRANTY'].includes(prior.type);
    if (onsite || prior.assessmentRequired)
      return this.transition(
        principal,
        requestId,
        'reopen',
        ['RESOLVED'],
        'REVIEWING',
        {
          onsite,
          coverageAssessment: Prisma.DbNull,
          assessmentVersion: { increment: 1 },
        },
        reason,
      );
    return this.transition(
      principal,
      requestId,
      'reopen',
      ['RESOLVED'],
      'ACCEPTED',
      {},
      reason,
    );
  }

  async comments(principal: Principal, requestId: string) {
    const request = await this.findRequest(principal, requestId);
    const canReadInternal =
      principal.userType !== 'CUSTOMER' &&
      hasPermission(principal, 'service_request:comment_internal');
    return this.prisma.requestComment.findMany({
      where: {
        tenantId: request.tenantId,
        requestId: request.id,
        ...(!canReadInternal ? { visibility: 'CUSTOMER' } : {}),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        authorUserId: true,
        visibility: true,
        content: true,
        createdAt: true,
      },
    });
  }

  async addComment(
    principal: Principal,
    requestId: string,
    input: AddCommentDto,
  ) {
    if (principal.customerSiteId) await this.findRequest(principal, requestId);
    const isCustomer = principal.userType === 'CUSTOMER';
    const visibility: CommentVisibility = isCustomer
      ? 'CUSTOMER'
      : (input.visibility ?? 'INTERNAL');
    if (
      visibility === 'INTERNAL' &&
      !hasPermission(principal, 'service_request:comment_internal')
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Missing permission to write internal comments',
      });
    }
    const scope = branchDataScope(principal);
    // Resolve the current site outside the write transaction. Never send internal notes.
    let customerSiteId: string | null = null;
    if (!isCustomer && visibility === 'CUSTOMER') {
      const source = await this.findRequest(principal, requestId);
      const device = await this.assets.getEquipment(source.equipmentId, principal.accessToken);
      if (device && device.id === source.equipmentId && device.customerId === source.customerId)
        customerSiteId = device.customerSiteId;
    }
    return this.prisma.$transaction(async (tx) => {
      const request = await this.lockRequest(tx, scope, requestId);
      const comment = await tx.requestComment.create({
        data: {
          tenantId: scope.tenantId,
          requestId: request.id,
          authorUserId: principal.userId,
          visibility,
          content: input.content,
        },
        select: {
          id: true,
          authorUserId: true,
          visibility: true,
          content: true,
          createdAt: true,
        },
      });
      if (visibility === 'CUSTOMER') {
        await enqueueEvent(tx, Events.ServiceRequestCommentAdded, {
          tenantId: request.tenantId,
          aggregateId: request.id,
          correlationId: getCorrelationId(),
          payload: {
            serviceRequestId: request.id,
            requestNo: request.requestNo,
            commentId: comment.id,
            customerId: request.customerId,
            customerSiteId,
            branchId: request.branchId,
            authorUserId: principal.userId,
            authorType: isCustomer ? 'CUSTOMER' : 'TENANT_STAFF',
          },
        });
      }
      return comment;
    });
  }

  private async transition(
    principal: Principal,
    requestId: string,
    action: string,
    fromStatuses: readonly RequestStatus[],
    toStatus: RequestStatus,
    extraData: Prisma.ServiceRequestUpdateInput | ((current: ServiceRequest) => Prisma.ServiceRequestUpdateInput) = {},
    reason: string | null = null,
    validate?: (request: ServiceRequest) => void,
  ) {
    const scope = branchDataScope(principal);
    return this.prisma.$transaction(async (tx) => {
      const current = await this.lockRequest(tx, scope, requestId);
      if (action === 'cancel' && current.status === 'PROCESSING') {
        throw new ConflictException({
          code: 'WORK_ORDER_CANCELLATION_REQUIRED',
          message:
            'Cancel the active work order before cancelling this service request',
        });
      }
      if (!fromStatuses.includes(current.status as RequestStatus)) {
        throw invalidTransition(current.status, action);
      }
      validate?.(current);
      if (
        current.estimatePartsEstimateId &&
        (['CANCELLED', 'REJECTED'].includes(toStatus) ||
          (action === 'reopen' && toStatus === 'REVIEWING'))
      )
        await enqueueWithdrawnEstimateParts(tx, current);
      if (action === 'reopen' && toStatus === 'REVIEWING')
        await tx.costEstimate.updateMany({
          where: {
            tenantId: current.tenantId,
            requestId: current.id,
            status: { in: ['DRAFT', 'SENT', 'APPROVED'] },
          },
          data: { status: 'SUPERSEDED' },
        });

      const updated = await tx.serviceRequest.update({
        where: { id: current.id },
        data: { ...(typeof extraData === 'function' ? extraData(current) : extraData), status: toStatus },
      });
      if (reason && ['reject', 'reopen'].includes(action)) {
        await tx.requestComment.create({
          data: {
            tenantId: scope.tenantId,
            requestId: current.id,
            authorUserId: principal.userId,
            visibility: 'CUSTOMER',
            content: reason,
          },
        });
      }
      await tx.requestStatusHistory.create({
        data: {
          tenantId: scope.tenantId,
          requestId: current.id,
          oldStatus: current.status,
          newStatus: toStatus,
          changedBy: principal.userId,
          reason,
        },
      });
      await this.enqueueStatusChanged(
        tx,
        updated,
        current.status as RequestStatus,
        toStatus,
        principal.userId,
        reason,
      );
      return publicRequest(updated);
    });
  }

  private async findRequest(
    principal: Principal,
    requestId: string,
  ): Promise<ServiceRequest> {
    const scope = branchDataScope(principal);
    const request = await this.prisma.serviceRequest.findFirst({
      where: {
        id: requestId,
        tenantId: scope.tenantId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(scope.customerId ? { customerId: scope.customerId } : {}),
      },
    });
    const scoped = assertInScope(scope, request);
    if (scope.customerSiteId) {
      const asset = await this.assets.getEquipment(scoped.equipmentId, principal.accessToken);
      if (!asset || asset.id !== scoped.equipmentId || asset.customerId !== scope.customerId ||
          asset.customerSiteId !== scope.customerSiteId) throw new NotFoundException();
    }
    return scoped;
  }

  private async lockRequest(
    tx: Tx,
    scope: ReturnType<typeof branchDataScope>,
    requestId: string,
  ): Promise<ServiceRequest> {
    await tx.$queryRawUnsafe(
      `SELECT id FROM service_requests
       WHERE id = $1::uuid AND tenant_id = $2::uuid
       ${scope.customerId ? 'AND customer_id = $3::uuid' : ''}
       FOR UPDATE`,
      ...(scope.customerId
        ? [requestId, scope.tenantId, scope.customerId]
        : [requestId, scope.tenantId]),
    );
    const request = await tx.serviceRequest.findFirst({
      where: {
        id: requestId,
        tenantId: scope.tenantId,
        ...(scope.branchId ? { branchId: scope.branchId } : {}),
        ...(scope.customerId ? { customerId: scope.customerId } : {}),
      },
    });
    return assertInScope(scope, request);
  }

  private async enqueueStatusChanged(
    tx: Tx,
    request: ServiceRequest,
    fromStatus: RequestStatus | null,
    toStatus: RequestStatus,
    changedBy: string | null,
    reason: string | null,
  ) {
    await reflectStatus(tx,request,fromStatus,toStatus);
    await enqueueEvent(tx, Events.ServiceRequestStatusChanged, {
      tenantId: request.tenantId,
      aggregateId: request.id,
      correlationId: getCorrelationId(),
      payload: {
        serviceRequestId: request.id,
        branchId: request.branchId,
        requestNo: request.requestNo,
        customerId: request.customerId,
        equipmentId: request.equipmentId,
        fromStatus,
        toStatus,
        changedBy,
        reason,
      },
    });
  }

  private orderBy(sort: ListServiceRequestsDto['sort']) {
    if (sort === 'priority' || sort === '-priority') {
      return [
        {
          priority: sort === 'priority' ? ('asc' as const) : ('desc' as const),
        },
        { createdAt: 'desc' as const },
        { id: 'desc' as const },
      ];
    }
    const direction = sort === 'createdAt' ? ('asc' as const) : ('desc' as const);
    return [{ createdAt: direction }, { id: direction }];
  }

  private validateWarrantyStatus(
    warranty: WarrantyStatus,
    equipmentId: string,
  ): void {
    if (
      warranty.equipmentId !== equipmentId ||
      !this.isDateOnly(warranty.date) ||
      (warranty.endDate !== null && !this.isDateOnly(warranty.endDate)) ||
      !['IN_WARRANTY', 'OUT_OF_WARRANTY', 'NO_WARRANTY'].includes(
        warranty.result,
      ) ||
      (warranty.warrantyId !== null && !isUUID(warranty.warrantyId)) ||
      (warranty.result !== 'NO_WARRANTY' &&
        (!warranty.warrantyId || !warranty.endDate)) ||
      (warranty.result === 'NO_WARRANTY' &&
        (warranty.warrantyId !== null || warranty.endDate !== null))
    ) {
      throw new ConflictException({
        code: 'INVALID_UPSTREAM_RESPONSE',
        message: 'Asset Service returned an invalid warranty decision',
      });
    }
  }

  private isDateOnly(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    );
  }

  private assertRequesterOrReviewer(principal: Principal): void {
    if (
      principal.userType !== 'CUSTOMER' &&
      !hasPermission(principal, 'service_request:review')
    ) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Missing permission',
      });
    }
  }
}
