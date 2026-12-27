import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { permissionsOf } from '@pbl6/auth';
import { statusText, resultText } from './notification-text';
import {
  Events,
  backoffDelay,
  is,
  isEvent,
  PRIORITIES,
  REPORT_RESULTS,
  SERVICE_REQUEST_STATUSES,
  SERVICE_REQUEST_TYPES,
  type EventEnvelope,
} from '@pbl6/event-contracts';
import { isUUID } from 'class-validator';
import {
  Prisma,
  type PendingNotificationEvent,
  type RecipientSnapshot,
  type ServiceRequestSnapshot,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';

export const NOTIFICATION_BUSINESS_CONSUMER =
  'notification-service.business-events';

export const NOTIFICATION_BUSINESS_EVENTS = [
  Events.CustomerSiteCreated, Events.EquipmentReceiptConfirmed, Events.EquipmentMoved, Events.CustomerIssueReported, Events.CustomerIssueUpdated,
  Events.ModelCatalogueImported,
  Events.EquipmentHandoverChanged,
  Events.CustomerRepresentativeRequested,
  Events.ServiceRequestCreated,
  Events.ServiceRequestBranchAssigned,
  Events.ServiceRequestCommentAdded,
  Events.ServiceRequestInfoUpdated,
  Events.ServiceRequestStatusChanged,
  Events.WorkOrderCreated,
  Events.WorkOrderAssigned,
  Events.WorkOrderCompletedV2,
  Events.WorkOrderCancelledV2,
  Events.WarehouseSupportChanged,
  Events.RestockChanged,
  Events.LowStockDetected,
] as const;

const supportTitles = new Map([
  ['request', 'Yêu cầu hỗ trợ kho mới'],
  ['approve', 'Đã duyệt hỗ trợ phụ tùng'],
  ['reject', 'Đã từ chối hỗ trợ phụ tùng'],
  ['cancel', 'Đã hủy yêu cầu hỗ trợ'],
  ['ship', 'Đã xuất kho, chờ nhận hàng'],
  ['receive', 'Kho nhận đã nhận đủ hàng'],
]);

const RETRY_POLICY = {
  maxAttempts: 10,
  baseDelayMs: 1_000,
  maxDelayMs: 60_000,
} as const;

type PendingPayload = { branchId?: string | null } & (
  | {
      kind: 'MODEL_CATALOGUE_IMPORTED';
      occurredAt: string;
      batchId: string;
      modelCount: number;
    }
  | {
      kind: 'CUSTOMER_REPRESENTATIVE_REQUESTED';
      occurredAt: string;
      customerId: string;
      assetCode: string;
    }
  | {
      kind: 'EQUIPMENT_HANDOVER_CHANGED';
      occurredAt: string;
      handoverId: string;
      equipmentId: string;
      customerId: string;
      createdBy: string;
      handoverNo: string;
      assetCode: string;
      version: number;
      status:
        | 'PENDING_CUSTOMER_CONFIRMATION'
        | 'ACTIVATED'
        | 'REJECTED'
        | 'CANCELLED'
        | 'EXPIRED';
    }
  | {
      kind: 'SERVICE_REQUEST_CREATED';
      occurredAt: string;
      serviceRequestId: string;
      requestNo: string;
      customerId: string;
      equipmentId: string;
      requesterId: string;
      requestType: string;
      priority: string;
    }
  | {
      kind: 'SERVICE_REQUEST_STATUS_CHANGED';
      occurredAt: string;
      serviceRequestId: string;
      requestNo: string;
      customerId: string;
      equipmentId: string;
      fromStatus: string | null;
      toStatus: string;
    }
  | {
      kind: 'WORK_ORDER_CREATED';
      occurredAt: string;
      workOrderId: string;
      workOrderNo: string;
      serviceRequestId: string | null;
      maintenanceTaskId: string | null;
      customerId: string;
    }
  | {
      kind: 'WORK_ORDER_ASSIGNED';
      occurredAt: string;
      workOrderId: string;
      workOrderNo: string;
      technicianUserId: string;
      scheduledStart: string | null;
    }
  | {
      kind: 'WORK_ORDER_COMPLETED';
      occurredAt: string;
      workOrderId: string;
      workOrderNo: string;
      serviceRequestId: string | null;
      maintenanceTaskId: string | null;
      customerId: string;
      result: string;
      customerSummary: string;
      workOrderType?: string;
    }
  | {
      kind: 'WORK_ORDER_CANCELLED';
      occurredAt: string;
      workOrderId: string;
      workOrderNo: string;
      serviceRequestId: string | null;
      maintenanceTaskId: string | null;
      cancelServiceRequest: boolean;
    }
  | {
      kind: 'WAREHOUSE_SUPPORT';
      occurredAt: string;
      documentId: string;
      recipientId: string;
      transferNo: string;
      action: string;
      warehouseName: string;
      partSku: string | null;
    }
  | {
      kind: 'RESTOCK';
      occurredAt: string;
      warehouseId: string;
      code: string;
      action: string;
      recipientId: string | null;
    }
  | {
      kind: 'LOW_STOCK_DETECTED';
      occurredAt: string;
      stockId: string;
      partSku: string;
      quantity: string;
      minQuantity: string;
    }
);

interface Recipient {
  userId: string;
  customerId: string | null;
}

interface RenderedNotification {
  title: string;
  body: string;
  resourceType: string;
  resourceId: string;
}

type ReconcileResult =
  | {
      kind: 'READY';
      recipients: Recipient[];
      rendered: RenderedNotification;
      customerRendered?: RenderedNotification;
    }
  | { kind: 'WAIT'; reason: string }
  | { kind: 'STALE' }
  | {
      kind: 'CONFLICT';
      reason: string;
      expectedHash: string;
      observedHash: string;
    };

@Injectable()
export class NotificationEventsService {
  constructor(private readonly prisma: PrismaService) {}

  async handle(envelope: EventEnvelope): Promise<void> {
    if (isEvent(envelope, Events.ServiceRequestCommentAdded) || isEvent(envelope, Events.ServiceRequestInfoUpdated)) {
      const isInfo = isEvent(envelope, Events.ServiceRequestInfoUpdated);
      const { tenantId, eventId, eventType, payload } = envelope;
      const { serviceRequestId, customerId, customerSiteId, branchId, requestNo, authorUserId } = payload;
      if (!tenantId || envelope.aggregateId !== serviceRequestId) throw new Error('Invalid request comment event');
      const toCustomer = payload.authorType === 'TENANT_STAFF';
      await this.prisma.$transaction(async tx => {
        const receipt = await tx.processedEvent.createMany({
          data: [{ eventId, eventType, consumer: NOTIFICATION_BUSINESS_CONSUMER }],
          skipDuplicates: true,
        });
        if (!receipt.count) return;
        const users = await tx.recipientSnapshot.findMany({
          where: {
            tenantId, accountStatus: 'ACTIVE', userId: { not: authorUserId },
            ...(toCustomer ? {
              userType: 'CUSTOMER', customerId, membershipStatus: 'ACTIVE',
              OR: [
                { roleCodes: { array_contains: ['CUSTOMER_ADMIN'] } },
                ...(customerSiteId ? [{ customerSiteId, roleCodes: { array_contains: ['CUSTOMER_SITE_MANAGER'] } }] : []),
              ],
            } : {
              userType: 'TENANT_STAFF',
              roleCodes: { array_contains: [branchId ? 'SERVICE_MANAGER' : 'TENANT_ADMIN'] },
            }),
          },
        });
        if (!users.length) throw new Error('Waiting for request comment recipients');
        for (const user of users) {
          if (!this.canReadNotifications(user)) continue;
          await tx.notification.create({ data: {
            tenantId, userId: user.userId, sourceEventId: eventId,
            ...(toCustomer ? { customerId, customerSiteId } : { branchId }),
            channel: 'IN_APP', type: eventType, status: 'SENT', sentAt: new Date(),
            title: isInfo ? 'Thông tin bổ sung cho yêu cầu ' + requestNo : 'Tin nhắn mới về yêu cầu ' + requestNo,
            content: isInfo
              ? (toCustomer ? 'Nhà cung cấp cần thêm thông tin. Mở yêu cầu để xem các mục mới.' : 'Khách hàng đã bổ sung thông tin. Mở yêu cầu để kiểm tra.')
              : toCustomer ? 'Nhà cung cấp vừa gửi phản hồi.' : 'Khách hàng vừa gửi phản hồi.',
            payload: { resourceType: 'SERVICE_REQUEST', resourceId: serviceRequestId },
          } });
        }
      });
      return;
    }
    if (isEvent(envelope, Events.CustomerSiteCreated)) {
      const { tenantId, eventId, eventType, payload } = envelope;
      if (!tenantId || envelope.aggregateId !== payload.siteId) throw new Error('Invalid customer site');
      await this.prisma.$transaction(async tx => {
        const receipt = await tx.processedEvent.createMany({
          data: [{ eventId, eventType, consumer: NOTIFICATION_BUSINESS_CONSUMER }], skipDuplicates: true,
        });
        if (!receipt.count) return;
        const recipients = new Map<string, Recipient>();
        await this.addStaffByRoles(tx, tenantId, ['TENANT_ADMIN'], recipients);
        if (!recipients.size) throw new Error('Waiting for tenant admin recipients');
        for (const { userId } of recipients.values()) {
          await tx.notification.create({ data: {
            tenantId, userId, sourceEventId: eventId, channel: 'IN_APP', type: eventType,
            title: 'Cơ sở mới cần phân bổ chi nhánh',
            content: 'Kiểm tra chi nhánh phục vụ cơ sở ' + payload.siteCode + ' trong hồ sơ khách hàng.',
            status: 'SENT', sentAt: new Date(),
            payload: { resourceType: 'CUSTOMER_SITES', resourceId: payload.customerId },
          } });
        }
      });
      return;
    }
    if (isEvent(envelope, Events.EquipmentReceiptConfirmed)) {
      const { tenantId, eventId, eventType, payload } = envelope;
      const { equipmentId, customerId, customerSiteId, assetCode } = payload;
      if (!tenantId || envelope.aggregateId !== equipmentId) throw new Error('Invalid equipment receipt');
      await this.prisma.$transaction(async tx => {
        const receipt = await tx.processedEvent.createMany({
          data: [{ eventId, eventType, consumer: NOTIFICATION_BUSINESS_CONSUMER }], skipDuplicates: true,
        });
        if (!receipt.count) return;
        const admins = await tx.recipientSnapshot.findMany({
          where: { tenantId, customerId, userType: 'CUSTOMER', roleCodes: { array_contains: ['CUSTOMER_ADMIN'] } },
        });
        if (!admins.length) throw new Error('Waiting for customer admin snapshots');
        for (const admin of admins) {
          if (admin.accountStatus !== 'ACTIVE' || admin.membershipStatus !== 'ACTIVE') continue;
          await tx.notification.create({ data: {
            tenantId, customerId, customerSiteId, userId: admin.userId, sourceEventId: eventId,
            channel: 'IN_APP', type: eventType, title: 'Cơ sở đã nhận thiết bị',
            content: 'Quản lý cơ sở đã xác nhận nhận máy ' + assetCode + '.',
            status: 'SENT', sentAt: new Date(), payload: { resourceType: 'EQUIPMENT', resourceId: equipmentId },
          } });
        }
      });
      return;
    }
    if (isEvent(envelope, Events.EquipmentMoved)) {
      const { tenantId, eventId, eventType, payload } = envelope;
      const { customerId, equipmentId, customerSiteId, siteMove } = payload;
      if (!siteMove) return;
      if (!tenantId || !customerSiteId || envelope.aggregateId !== equipmentId)
        throw new Error('Invalid equipment move');
      const { branchId, branchUsers, assetCode } = siteMove;
      await this.prisma.$transaction(async tx => {
        const receipt = await tx.processedEvent.createMany({
          data: [{ eventId, eventType, consumer: NOTIFICATION_BUSINESS_CONSUMER }], skipDuplicates: true,
        });
        if (!receipt.count) return;
        const users = await tx.recipientSnapshot.findMany({
          where: { tenantId, OR: [
            { userType: 'CUSTOMER', customerId, roleCodes: { array_contains: ['CUSTOMER_ADMIN'] } },
            { userType: 'TENANT_STAFF', userId: { in: branchId ? branchUsers : [] },
              roleCodes: { array_contains: ['SERVICE_MANAGER'] } },
          ] },
        });
        if (!users.some(u => u.userType === 'CUSTOMER'))
          throw new Error('Waiting for customer recipient snapshots');
        for (const user of users) {
          const customer = user.userType === 'CUSTOMER';
          if (user.accountStatus !== 'ACTIVE' || (customer && user.membershipStatus !== 'ACTIVE')) continue;
          await tx.notification.create({ data: {
            tenantId, userId: user.userId, sourceEventId: eventId, channel: 'IN_APP', type: eventType,
            ...(customer ? { customerId, customerSiteId } : { branchId }),
            title: 'Đã đổi phòng lắp đặt', content: 'Thiết bị ' + assetCode + ' đã chuyển phòng trong cơ sở.',
            status: 'SENT', sentAt: new Date(), payload: { resourceType: 'EQUIPMENT', resourceId: equipmentId },
          } });
        }
      });
      return;
    }
    if(isEvent(envelope,Events.CustomerIssueReported)||isEvent(envelope,Events.CustomerIssueUpdated)){
      const {tenantId,eventType,eventId,payload}=envelope;
      if(!tenantId||envelope.aggregateId!==payload.reportId)throw new Error('Invalid issue event');
      const {customerId,customerSiteId,reportId,reportCode,reportedBy,displayStatus,revision}=payload;
      const siteInbox=displayStatus==='SITE_PENDING';
      const admin=eventType==='CustomerIssueReported' && !siteInbox;
      const labels={SITE_PENDING:'Chờ quản lý cơ sở xác minh',SITE_REJECTED:'Quản lý cơ sở đã từ chối',PENDING:'Chờ xử lý',FORWARDED:'Đã chuyển nhà cung cấp',PROCESSING:'Đang xử lý',COMPLETED:'Đã hoàn thành',CLOSED_INTERNAL:'Đã đóng nội bộ',REJECTED:'Yêu cầu bị từ chối hoặc hủy'};
      await this.prisma.$transaction(async tx=>{
        const receipt=await tx.processedEvent.createMany({data:[{eventId,eventType,consumer:NOTIFICATION_BUSINESS_CONSUMER}],skipDuplicates:true});
        if(!receipt.count)return;
        const users=await tx.recipientSnapshot.findMany({where:{
          tenantId,userType:'CUSTOMER',customerId,
          ...(siteInbox?{customerSiteId,roleCodes:{array_contains:['CUSTOMER_SITE_MANAGER']}}:
            admin?{roleCodes:{array_contains:['CUSTOMER_ADMIN']}}:{userId:reportedBy}),
        }});
        if(!users.length) throw new Error('Waiting for issue recipients');
        const recipients=users.filter(u=>u.accountStatus==='ACTIVE' && u.customerId===customerId &&
          u.membershipStatus==='ACTIVE' && (admin || (u.customerSiteId===customerSiteId ||
          (!siteInbox && Array.isArray(u.roleCodes) && (u.roleCodes.includes('CUSTOMER_USER') || u.roleCodes.includes('CUSTOMER_ADMIN'))))));
        if(!recipients.length)return;
        await tx.$queryRawUnsafe('SELECT pg_advisory_xact_lock(hashtextextended($1,0)) IS NULL AS locked',reportId);
        for(const u of recipients){
          const where={tenantId,userId:u.userId,customerId,customerSiteId};
          const duplicate=await tx.notification.findFirst({where:{...where,AND:[{payload:{path:['resourceId'],equals:reportId}},{payload:{path:['revision'],gte:revision}}]}});
          if(duplicate)continue;
          await tx.notification.create({data:{...where,sourceEventId:eventId,channel:'IN_APP',type:eventType,title:'Báo lỗi '+reportCode,content:labels[displayStatus],status:'SENT',sentAt:new Date(),payload:{resourceType:'ISSUE_REPORT',resourceId:reportId,revision}}});
        }
      });
      return;
    }
    const payload = this.allowlistedPayload(envelope);
    if (payload && 'branchId' in (envelope.payload as object))
      payload.branchId = (
        envelope.payload as { branchId?: string | null }
      ).branchId;
    const tenantId = envelope.tenantId;
    if (!payload || !tenantId) {
      throw new Error('Unsupported or unscoped Notification business event');
    }

    const digest = this.hash({
      tenantId,
      eventType: envelope.eventType,
      eventVersion: envelope.eventVersion,
      payload,
    });

    await this.prisma.$transaction(async (tx) => {
      const inserted = await tx.$executeRaw`
        INSERT INTO processed_events (event_id, consumer, event_type)
        VALUES (
          ${envelope.eventId}::uuid,
          ${NOTIFICATION_BUSINESS_CONSUMER},
          ${`${envelope.eventType}.v${envelope.eventVersion}`}
        )
        ON CONFLICT (event_id, consumer) DO NOTHING
      `;
      const key = {
        sourceEventId_consumer: {
          sourceEventId: envelope.eventId,
          consumer: NOTIFICATION_BUSINESS_CONSUMER,
        },
      };
      const existing = await tx.pendingNotificationEvent.findUnique({
        where: key,
      });

      if (inserted === 0) {
        if (!existing) {
          throw new Error('Notification inbox row has no durable event record');
        }
        if (existing.payloadSha256 !== digest) {
          await this.recordConflict(
            tx,
            envelope.eventId,
            existing.eventType,
            existing.payloadSha256,
            digest,
          );
          await tx.pendingNotificationEvent.update({
            where: key,
            data: {
              status: 'MANUAL_REVIEW',
              reason: 'EVENT_ID_PAYLOAD_CONFLICT',
              lastErrorCategory: 'EVENT_ID_PAYLOAD_CONFLICT',
            },
          });
        }
        return;
      }

      await tx.pendingNotificationEvent.create({
        data: {
          sourceEventId: envelope.eventId,
          consumer: NOTIFICATION_BUSINESS_CONSUMER,
          tenantId,
          eventType: envelope.eventType,
          eventVersion: envelope.eventVersion,
          payload,
          payloadSha256: digest,
          reason: 'WAITING_FOR_PROJECTION',
          nextAttemptAt: new Date(0),
        },
      });

      if (
        isEvent(envelope, Events.ServiceRequestCreated) ||
        isEvent(envelope, Events.ServiceRequestBranchAssigned)
      ) {
        await this.projectServiceRequestCreated(tx, envelope, payload);
      }

      await this.reconcileTenant(tx, tenantId, true);
    });
  }

  async reconcileDue(): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<PendingNotificationEvent[]>`
        SELECT
          source_event_id AS "sourceEventId",
          consumer,
          tenant_id AS "tenantId",
          event_type AS "eventType",
          event_version AS "eventVersion",
          payload,
          payload_sha256 AS "payloadSha256",
          status,
          reason,
          attempts,
          next_attempt_at AS "nextAttemptAt",
          last_error_category AS "lastErrorCategory",
          lease_until AS "leaseUntil",
          created_at AS "createdAt",
          updated_at AS "updatedAt",
          resolved_at AS "resolvedAt"
        FROM pending_notification_events
        WHERE status IN ('PENDING', 'RETRYING')
          AND next_attempt_at <= now()
          AND (lease_until IS NULL OR lease_until <= now())
        ORDER BY next_attempt_at, created_at
        LIMIT 50
        FOR UPDATE SKIP LOCKED
      `;
      for (const row of this.orderBySourceTime(rows)) {
        await this.reconcileOne(tx, row);
      }
    });
  }

  async reconcileTenant(
    tx: Prisma.TransactionClient,
    tenantId: string,
    ignoreBackoff = false,
  ): Promise<void> {
    const rows = await tx.pendingNotificationEvent.findMany({
      where: {
        tenantId,
        status: { in: ['PENDING', 'RETRYING', 'MANUAL_REVIEW'] },
        ...(ignoreBackoff ? {} : { nextAttemptAt: { lte: new Date() } }),
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    for (const row of this.orderBySourceTime(rows)) {
      await this.reconcileOne(tx, row);
    }
  }

  private async projectServiceRequestCreated(
    tx: Prisma.TransactionClient,
    envelope: EventEnvelope,
    payload: PendingPayload,
  ): Promise<void> {
    if (payload.kind !== 'SERVICE_REQUEST_CREATED' || !envelope.tenantId) {
      throw new Error('Invalid Service Request creation projection');
    }
    const key = {
      tenantId_serviceRequestId: {
        tenantId: envelope.tenantId,
        serviceRequestId: payload.serviceRequestId,
      },
    };
    const existing = await tx.serviceRequestSnapshot.findUnique({
      where: key,
    });
    const sourceOccurredAt = new Date(payload.occurredAt);
    if (!existing) {
      await tx.serviceRequestSnapshot.create({
        data: {
          tenantId: envelope.tenantId,
          serviceRequestId: payload.serviceRequestId,
          requestNo: payload.requestNo,
          customerId: payload.customerId,
          requesterId: payload.requesterId,
          requestType: payload.requestType,
          priority: payload.priority,
          status: 'NEW',
          createdEventId: envelope.eventId,
          sourceOccurredAt,
        },
      });
      return;
    }

    const sameOrigin =
      existing.requestNo === payload.requestNo &&
      existing.customerId === payload.customerId &&
      existing.requesterId === payload.requesterId &&
      existing.requestType === payload.requestType &&
      existing.priority === payload.priority;
    if (!sameOrigin) {
      await this.recordConflict(
        tx,
        envelope.eventId,
        'ServiceRequestCreated.v1',
        this.hash({
          requestNo: existing.requestNo,
          customerId: existing.customerId,
          requesterId: existing.requesterId,
          requestType: existing.requestType,
          priority: existing.priority,
        }),
        this.hash(payload),
      );
      await tx.pendingNotificationEvent.update({
        where: {
          sourceEventId_consumer: {
            sourceEventId: envelope.eventId,
            consumer: NOTIFICATION_BUSINESS_CONSUMER,
          },
        },
        data: {
          status: 'MANUAL_REVIEW',
          reason: 'SERVICE_REQUEST_PROJECTION_CONFLICT',
          lastErrorCategory: 'SERVICE_REQUEST_PROJECTION_CONFLICT',
        },
      });
    }
  }

  private async reconcileOne(
    tx: Prisma.TransactionClient,
    row: PendingNotificationEvent,
  ): Promise<void> {
    if (
      row.status === 'MANUAL_REVIEW' &&
      !row.reason.startsWith('WAITING_FOR_')
    ) {
      return;
    }
    const key = {
      sourceEventId_consumer: {
        sourceEventId: row.sourceEventId,
        consumer: row.consumer,
      },
    };
    const payload = this.readPendingPayload(row.payload);
    if (!payload) {
      await tx.pendingNotificationEvent.update({
        where: key,
        data: {
          status: 'MANUAL_REVIEW',
          reason: 'INVALID_STORED_PAYLOAD',
          lastErrorCategory: 'INVALID_STORED_PAYLOAD',
        },
      });
      return;
    }

    const completedBootstrap = await tx.recipientBootstrapRun.findFirst({
      where: { tenantId: row.tenantId, status: 'COMPLETED' },
      select: { bootstrapRunId: true },
    });
    if (!completedBootstrap) {
      await this.defer(tx, row, 'WAITING_FOR_RECIPIENT_BOOTSTRAP');
      return;
    }

    let serviceRequest: ServiceRequestSnapshot | null = null;
    if (payload.kind === 'SERVICE_REQUEST_STATUS_CHANGED') {
      const statusResult = await this.applyServiceRequestStatus(
        tx,
        row,
        payload,
      );
      if (statusResult.kind === 'WAIT') {
        await this.defer(tx, row, statusResult.reason);
        return;
      }
      if (statusResult.kind === 'STALE') {
        await this.resolve(tx, row);
        return;
      }
      if (statusResult.kind === 'CONFLICT') {
        await this.recordConflict(
          tx,
          row.sourceEventId,
          row.eventType,
          statusResult.expectedHash,
          statusResult.observedHash,
        );
        await this.markManualReview(tx, row, statusResult.reason);
        return;
      }
      serviceRequest = statusResult.serviceRequest;
    } else {
      const serviceRequestId = this.serviceRequestId(payload);
      if (serviceRequestId) {
        serviceRequest = await tx.serviceRequestSnapshot.findUnique({
          where: {
            tenantId_serviceRequestId: {
              tenantId: row.tenantId,
              serviceRequestId,
            },
          },
        });
        if (!serviceRequest) {
          await this.defer(tx, row, 'WAITING_FOR_SERVICE_REQUEST_PROJECTION');
          return;
        }
      }
    }
    const workOrderCustomerId = this.workOrderCustomerId(payload);
    if (
      serviceRequest &&
      workOrderCustomerId &&
      workOrderCustomerId !== serviceRequest.customerId
    ) {
      await this.recordConflict(
        tx,
        row.sourceEventId,
        row.eventType,
        this.hash({ customerId: serviceRequest.customerId }),
        this.hash({ customerId: workOrderCustomerId }),
      );
      await this.markManualReview(
        tx,
        row,
        'WORK_ORDER_SERVICE_REQUEST_CUSTOMER_CONFLICT',
      );
      return;
    }

    if (
      payload.kind === 'WORK_ORDER_COMPLETED' ||
      payload.kind === 'WORK_ORDER_CANCELLED'
    ) {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`${row.tenantId}:${payload.workOrderId}`}, 0))`;
    }
    const terminalResult = await this.checkTerminalConflict(tx, row, payload);
    if (terminalResult) {
      if (terminalResult.kind === 'STALE') {
        await this.resolve(tx, row);
      } else {
        await this.recordConflict(
          tx,
          row.sourceEventId,
          row.eventType,
          terminalResult.expectedHash,
          terminalResult.observedHash,
        );
        await this.markManualReview(tx, row, terminalResult.reason);
      }
      return;
    }

    const result = await this.resolveRecipients(
      tx,
      row,
      payload,
      serviceRequest,
    );
    if (result.kind === 'WAIT') {
      await this.defer(tx, row, result.reason);
      return;
    }
    if (result.kind === 'STALE') {
      await this.resolve(tx, row);
      return;
    }
    if (result.kind === 'CONFLICT') {
      await this.recordConflict(
        tx,
        row.sourceEventId,
        row.eventType,
        result.expectedHash,
        result.observedHash,
      );
      await this.markManualReview(tx, row, result.reason);
      return;
    }

    const now = new Date();
    const deliveries = result.recipients.map((recipient) => ({
      sourceEventId: row.sourceEventId,
      consumer: row.consumer,
      userId: recipient.userId,
      customerId: recipient.customerId,
      channel: 'IN_APP',
      status: 'COMPLETED',
      completedAt: now,
    }));
    if (deliveries.length > 0) {
      await tx.pendingNotificationDelivery.createMany({
        data: deliveries,
        skipDuplicates: true,
      });
      await tx.notification.createMany({
        data: result.recipients.map((recipient) => {
          const rendered =
            recipient.customerId && result.customerRendered
              ? result.customerRendered
              : result.rendered;
          return {
            tenantId: row.tenantId,
            branchId: payload.branchId ?? null,
            userId: recipient.userId,
            customerId: recipient.customerId,
            sourceEventId: row.sourceEventId,
            type: `${row.eventType}.v${row.eventVersion}`,
            title: rendered.title,
            content: rendered.body,
            payload: {
              resourceType: rendered.resourceType,
              resourceId: rendered.resourceId,
            },
            channel: 'IN_APP',
            status: 'SENT',
            sentAt: now,
          };
        }),
        skipDuplicates: true,
      });
    }
    await this.resolve(tx, row);
  }

  private async applyServiceRequestStatus(
    tx: Prisma.TransactionClient,
    row: PendingNotificationEvent,
    payload: Extract<
      PendingPayload,
      { kind: 'SERVICE_REQUEST_STATUS_CHANGED' }
    >,
  ): Promise<
    | { kind: 'APPLIED'; serviceRequest: ServiceRequestSnapshot }
    | { kind: 'WAIT'; reason: string }
    | { kind: 'STALE' }
    | {
        kind: 'CONFLICT';
        reason: string;
        expectedHash: string;
        observedHash: string;
      }
  > {
    const key = {
      tenantId_serviceRequestId: {
        tenantId: row.tenantId,
        serviceRequestId: payload.serviceRequestId,
      },
    };
    const current = await tx.serviceRequestSnapshot.findUnique({
      where: key,
    });
    if (!current)
      return { kind: 'WAIT', reason: 'WAITING_FOR_SERVICE_REQUEST_PROJECTION' };
    if (
      current.customerId !== payload.customerId ||
      current.requestNo !== payload.requestNo
    ) {
      return {
        kind: 'CONFLICT',
        reason: 'SERVICE_REQUEST_STATUS_CONTEXT_CONFLICT',
        expectedHash: this.hash({
          customerId: current.customerId,
          requestNo: current.requestNo,
        }),
        observedHash: this.hash({
          customerId: payload.customerId,
          requestNo: payload.requestNo,
        }),
      };
    }

    const occurredAt = new Date(payload.occurredAt);
    if (occurredAt < current.sourceOccurredAt) return { kind: 'STALE' };
    if (
      occurredAt.getTime() === current.sourceOccurredAt.getTime() &&
      current.status !== payload.toStatus
    ) {
      return {
        kind: 'CONFLICT',
        reason: 'SERVICE_REQUEST_STATUS_ORDER_CONFLICT',
        expectedHash: this.hash({
          status: current.status,
          occurredAt: current.sourceOccurredAt.toISOString(),
        }),
        observedHash: this.hash({
          status: payload.toStatus,
          occurredAt: payload.occurredAt,
        }),
      };
    }
    if (
      payload.fromStatus !== null &&
      current.status !== payload.fromStatus &&
      current.status !== payload.toStatus
    ) {
      return {
        kind: 'WAIT',
        reason: 'WAITING_FOR_SERVICE_REQUEST_STATUS_ORDER',
      };
    }
    if (current.status === payload.toStatus) {
      return { kind: 'APPLIED', serviceRequest: current };
    }

    const update = await tx.serviceRequestSnapshot.updateMany({
      where: {
        ...key.tenantId_serviceRequestId,
        status: current.status,
        sourceOccurredAt: current.sourceOccurredAt,
      },
      data: {
        status: payload.toStatus,
        latestStatusEventId: row.sourceEventId,
        latestStatusChangedAt: occurredAt,
        sourceOccurredAt: occurredAt,
        updatedAt: new Date(),
      },
    });
    if (update.count === 0) {
      return {
        kind: 'WAIT',
        reason: 'WAITING_FOR_SERVICE_REQUEST_STATUS_ORDER',
      };
    }
    const updated = await tx.serviceRequestSnapshot.findUnique({ where: key });
    if (!updated) throw new Error('Service Request projection disappeared');
    return { kind: 'APPLIED', serviceRequest: updated };
  }

  private async resolveRecipients(
    tx: Prisma.TransactionClient,
    row: PendingNotificationEvent,
    payload: PendingPayload,
    serviceRequest: ServiceRequestSnapshot | null,
  ): Promise<ReconcileResult> {
    const recipients = new Map<string, Recipient>();
    let rendered: RenderedNotification;

    switch (payload.kind) {
      case 'MODEL_CATALOGUE_IMPORTED': {
        await this.addStaffByRoles(
          tx,
          row.tenantId,
          ['SERVICE_MANAGER'],
          recipients,
        );
        if (!recipients.size)
          return {
            kind: 'WAIT',
            reason: 'WAITING_FOR_SERVICE_MANAGER_RECIPIENT',
          };
        rendered = {
          title: 'Đã thêm lô model mới',
          body: `Đã thêm ${payload.modelCount} model và bảo hành. Mở Bàn làm việc để bổ sung gói bảo trì cho các model chưa có gói.`,
          resourceType: 'MODEL_CATALOGUE',
          resourceId: payload.batchId,
        };
        break;
      }
      case 'CUSTOMER_REPRESENTATIVE_REQUESTED': {
        const existing = await tx.recipientSnapshot.findMany({
          where: {
            tenantId: row.tenantId,
            customerId: payload.customerId,
            userType: 'CUSTOMER',
            membershipStatus: 'ACTIVE',
            accountStatus: { in: ['ACTIVE', 'INVITED'] },
          },
        });
        if (
          existing.some(
            (account) =>
              account.membershipId &&
              permissionsOf(this.roles(account)).has(
                'equipment_handover:respond',
              ),
          )
        )
          return { kind: 'STALE' };
        await this.addStaffByRoles(
          tx,
          row.tenantId,
          ['TENANT_ADMIN'],
          recipients,
        );
        if (!recipients.size)
          return { kind: 'WAIT', reason: 'WAITING_FOR_TENANT_ADMIN_RECIPIENT' };
        rendered = {
          title: 'Khách hàng mới cần mời quản trị viên',
          body: `Đã nhập thiết bị ${payload.assetCode}. Mở hồ sơ khách để kiểm tra thông tin và gửi lời mời.`,
          resourceType: 'CUSTOMER_ACCOUNT',
          resourceId: payload.customerId,
        };
        break;
      }
      case 'EQUIPMENT_HANDOVER_CHANGED': {
        // A late submit notification must not override a terminal decision.
        const newer = await tx.pendingNotificationEvent.findFirst({
          where: {
            tenantId: row.tenantId,
            eventType: 'EquipmentHandoverChanged',
            AND: [
              { payload: { path: ['handoverId'], equals: payload.handoverId } },
              { payload: { path: ['version'], gt: payload.version } },
            ],
          },
        });
        if (newer) return { kind: 'STALE' };
        if (
          payload.status === 'PENDING_CUSTOMER_CONFIRMATION' ||
          payload.status === 'ACTIVATED'
        ) {
          const customers = await tx.recipientSnapshot.findMany({
            where: {
              tenantId: row.tenantId,
              userType: 'CUSTOMER',
              customerId: payload.customerId,
              accountStatus: 'ACTIVE',
              membershipStatus: 'ACTIVE',
            },
          });
          for (const customer of customers) {
            if (
              customer.membershipId &&
              customer.membershipSourceChangedAt &&
              this.canReadNotifications(customer) &&
              permissionsOf(this.roles(customer)).has(
                'equipment_handover:respond',
              )
            ) {
              this.add(recipients, {
                userId: customer.userId,
                customerId: payload.customerId,
              });
            }
          }
          if (
            recipients.size === 0 &&
            payload.status === 'PENDING_CUSTOMER_CONFIRMATION'
          )
            return {
              kind: 'WAIT',
              reason: 'WAITING_FOR_HANDOVER_CUSTOMER_RECIPIENT',
            };
        }
        if (payload.status !== 'PENDING_CUSTOMER_CONFIRMATION') {
          await this.addStaffByRoles(
            tx,
            row.tenantId,
            ['TENANT_ADMIN', 'SERVICE_MANAGER'],
            recipients,
          );
        }
        const labels = {
          PENDING_CUSTOMER_CONFIRMATION:
            'Bạn có thiết bị mới cần xác nhận bàn giao.',
          ACTIVATED: 'Bàn giao đã được xác nhận và thiết bị đã kích hoạt.',
          REJECTED: 'Khách hàng đã từ chối bàn giao.',
          EXPIRED: 'Yêu cầu xác nhận bàn giao đã hết hạn.',
          CANCELLED: 'Yêu cầu bàn giao đã bị hủy.',
        };
        rendered = {
          title: labels[payload.status],
          body: `${payload.handoverNo} · ${payload.assetCode}`,
          resourceType: 'EQUIPMENT_HANDOVER',
          resourceId: payload.handoverId,
        };
        break;
      }
      case 'SERVICE_REQUEST_CREATED': {
        const requester = await this.getRequester(
          tx,
          row.tenantId,
          payload.requesterId,
          payload.customerId,
        );
        if (requester.kind === 'WAIT') return requester;
        if (requester.recipient) this.add(recipients, requester.recipient);
        await this.addStaffByRoles(
          tx,
          row.tenantId,
          payload.branchId === null
            ? ['TENANT_ADMIN']
            : ['SERVICE_MANAGER', 'DISPATCHER'],
          recipients,
        );
        rendered = {
          title: 'Yêu cầu dịch vụ mới',
          body:
            payload.branchId === null
              ? `${payload.requestNo} chưa được phân bổ chi nhánh. Quản trị viên cần phân bổ để bộ phận dịch vụ tiếp nhận.`
              : `${payload.requestNo} đã được tạo. Bộ phận dịch vụ cần tiếp nhận và đánh giá.`,
          resourceType: 'SERVICE_REQUEST',
          resourceId: payload.serviceRequestId,
        };
        break;
      }
      case 'SERVICE_REQUEST_STATUS_CHANGED': {
        if (!serviceRequest)
          return {
            kind: 'WAIT',
            reason: 'WAITING_FOR_SERVICE_REQUEST_PROJECTION',
          };
        const requester = await this.getRequester(
          tx,
          row.tenantId,
          serviceRequest.requesterId,
          serviceRequest.customerId,
        );
        if (requester.kind === 'WAIT') return requester;
        if (requester.recipient) this.add(recipients, requester.recipient);
        await this.addStaffByRoles(
          tx,
          row.tenantId,
          ['SERVICE_MANAGER', 'DISPATCHER'],
          recipients,
        );
        rendered = {
          title:
            payload.fromStatus === 'RESOLVED' &&
            ['REVIEWING', 'ACCEPTED'].includes(payload.toStatus)
              ? 'Yêu cầu được mở lại'
              : 'Cập nhật yêu cầu dịch vụ',
          body: `${payload.requestNo}: ${statusText(payload.toStatus)}.`,
          resourceType: 'SERVICE_REQUEST',
          resourceId: payload.serviceRequestId,
        };
        break;
      }
      case 'WORK_ORDER_ASSIGNED': {
        const technician = await tx.recipientSnapshot.findUnique({
          where: { userId: payload.technicianUserId },
        });
        if (!technician) {
          return { kind: 'WAIT', reason: 'WAITING_FOR_TECHNICIAN_PROJECTION' };
        }
        if (this.hasRole(technician, 'TECHNICIAN', row.tenantId)) {
          this.add(recipients, {
            userId: technician.userId,
            customerId: null,
          });
        }
        rendered = {
          title: 'Bạn được phân công công việc',
          body: payload.scheduledStart
            ? `${payload.workOrderNo} dự kiến bắt đầu lúc ${new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(payload.scheduledStart))}. Mở lệnh để tiếp nhận.`
            : `${payload.workOrderNo} được phân công cho bạn. Mở lệnh để tiếp nhận.`,
          resourceType: 'WORK_ORDER',
          resourceId: payload.workOrderId,
        };
        break;
      }
      case 'WORK_ORDER_CREATED': {
        await this.addStaffByRoles(
          tx,
          row.tenantId,
          ['SERVICE_MANAGER', 'DISPATCHER'],
          recipients,
        );
        let customerRendered: RenderedNotification | undefined;
        if (serviceRequest) {
          const requester = await this.getRequester(
            tx,
            row.tenantId,
            serviceRequest.requesterId,
            serviceRequest.customerId,
          );
          if (requester.kind === 'WAIT') return requester;
          if (requester.recipient) {
            this.add(recipients, requester.recipient);
            if (requester.recipient.customerId) {
              customerRendered = {
                title: 'Yêu cầu đã có lệnh công việc',
                body: `${serviceRequest.requestNo} đã có lệnh ${payload.workOrderNo}. Mở yêu cầu để theo dõi.`,
                resourceType: 'SERVICE_REQUEST',
                resourceId: serviceRequest.serviceRequestId,
              };
            }
          }
        }
        rendered = {
          title: 'Lệnh công việc mới',
          body: `${payload.workOrderNo} đã được tạo. Bộ phận dịch vụ cần điều phối thực hiện.`,
          resourceType: 'WORK_ORDER',
          resourceId: payload.workOrderId,
        };
        return {
          kind: 'READY',
          recipients: [...recipients.values()],
          rendered,
          ...(customerRendered ? { customerRendered } : {}),
        };
      }
      case 'WORK_ORDER_COMPLETED': {
        const inspection = payload.workOrderType === 'INSPECTION';
        await this.addStaffByRoles(
          tx,
          row.tenantId,
          ['SERVICE_MANAGER', 'DISPATCHER'],
          recipients,
        );
        let customerRendered: RenderedNotification | undefined;
        if (serviceRequest) {
          const requester = await this.getRequester(
            tx,
            row.tenantId,
            serviceRequest.requesterId,
            serviceRequest.customerId,
          );
          if (requester.kind === 'WAIT') return requester;
          if (requester.recipient) {
            this.add(recipients, requester.recipient);
            if (requester.recipient.customerId) {
              customerRendered = {
                title: inspection
                  ? 'Đã có kết quả khảo sát'
                  : resultText(payload.result),
                body: `${serviceRequest.requestNo}: ${payload.customerSummary.slice(0, 1000)}. Mở yêu cầu để xem kết quả hiện tại.`,
                resourceType: 'SERVICE_REQUEST',
                resourceId: serviceRequest.serviceRequestId,
              };
            }
          }
        }
        rendered = {
          title: inspection
            ? 'Đã có kết quả khảo sát'
            : resultText(payload.result),
          body: inspection
            ? `${serviceRequest?.requestNo ?? payload.workOrderNo} · ${payload.workOrderNo}: khảo sát hoàn tất. Bộ phận dịch vụ cần thẩm định kết quả và lập dự toán sửa chữa nếu cần; sự cố chưa được xác nhận giải quyết.`
            : `${serviceRequest?.requestNo ?? payload.workOrderNo} · ${payload.workOrderNo}: ${resultText(payload.result).toLowerCase()}. ${payload.result === 'RESOLVED' ? 'Kiểm tra kết quả trong hồ sơ.' : 'Bộ phận dịch vụ cần kiểm tra kết quả và lập phương án xử lý tiếp theo.'}`,
          resourceType: serviceRequest ? 'SERVICE_REQUEST' : 'WORK_ORDER',
          resourceId: serviceRequest?.serviceRequestId ?? payload.workOrderId,
        };
        return {
          kind: 'READY',
          recipients: [...recipients.values()],
          rendered,
          ...(customerRendered ? { customerRendered } : {}),
        };
      }
      case 'WORK_ORDER_CANCELLED': {
        await this.addStaffByRoles(
          tx,
          row.tenantId,
          ['SERVICE_MANAGER', 'DISPATCHER'],
          recipients,
        );
        rendered = {
          title: 'Lệnh công việc đã hủy',
          body: `${payload.workOrderNo} đã hủy. Mở hồ sơ để kiểm tra phương án tiếp theo.`,
          resourceType: 'WORK_ORDER',
          resourceId: payload.workOrderId,
        };
        break;
      }
      case 'WAREHOUSE_SUPPORT': {
        const staff = await tx.recipientSnapshot.findUnique({
          where: { userId: payload.recipientId },
        });
        if (!staff) return { kind: 'WAIT', reason: 'WAITING_FOR_WAREHOUSE_STAFF' };
        if (this.hasRole(staff, 'INVENTORY_STAFF', row.tenantId)) {
          this.add(recipients, { userId: staff.userId, customerId: null });
        }
        rendered = {
          title: supportTitles.get(payload.action)!,
          body: [payload.warehouseName, payload.transferNo, payload.partSku].filter(Boolean).join(' · '),
          resourceType: 'WAREHOUSE_SUPPORT',
          resourceId: payload.documentId,
        };
        break;
      }
      case 'RESTOCK': {
        if (payload.action === 'SUBMITTED' || payload.action === 'DISCREPANCY') {
          await this.addStaffByRoles(tx, row.tenantId, ['TENANT_ADMIN'], recipients);
          if (!recipients.size) return {kind:'WAIT',reason:'WAITING_FOR_TENANT_ADMIN_RECIPIENT'};
        } else if (payload.recipientId) {
          const staff = await tx.recipientSnapshot.findUnique({where:{userId:payload.recipientId}});
          if (!staff) return {kind:'WAIT',reason:'WAITING_FOR_WAREHOUSE_STAFF'};
          if (this.hasRole(staff,'INVENTORY_STAFF',row.tenantId))
            this.add(recipients,{userId:staff.userId,customerId:null});
        }
        const titles: Record<string,string> = {
          SUBMITTED:'Đề xuất bổ sung phụ tùng chờ duyệt', WAITING:'Đề xuất đã duyệt, chờ phụ tùng',
          REJECTED:'Đề xuất bổ sung bị từ chối', RETURNED:'Đề xuất cần chỉnh sửa',
          DISCREPANCY:'Hoàn tất phiếu có chênh lệch',
        };
        rendered = {title: titles[payload.action],body: 'Phiếu ' + payload.code,resourceType:'RESTOCK',resourceId:payload.warehouseId};
        break;
      }
      case 'LOW_STOCK_DETECTED': {
        await this.addStaffByRoles(
          tx,
          row.tenantId,
          ['INVENTORY_STAFF'],
          recipients,
        );
        rendered = {
          title: 'Phụ tùng dưới mức tồn tối thiểu',
          body: `${payload.partSku}: còn ${payload.quantity}; mức tối thiểu ${payload.minQuantity}. Nhân viên kho cần kiểm tra tồn kho.`,
          resourceType: 'STOCK',
          resourceId: payload.stockId,
        };
        break;
      }
    }

    return { kind: 'READY', recipients: [...recipients.values()], rendered };
  }

  private async getRequester(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    customerId: string,
  ): Promise<
    | { kind: 'OK'; recipient: Recipient | null }
    | { kind: 'WAIT'; reason: string }
  > {
    const snapshot = await tx.recipientSnapshot.findUnique({
      where: { userId },
    });
    if (!snapshot)
      return { kind: 'WAIT', reason: 'WAITING_FOR_REQUESTER_PROJECTION' };
    if (
      snapshot.tenantId !== tenantId ||
      snapshot.accountStatus !== 'ACTIVE' ||
      !this.canReadNotifications(snapshot)
    ) {
      return { kind: 'OK', recipient: null };
    }
    if (snapshot.userType === 'CUSTOMER') {
      if (
        snapshot.membershipStatus === 'ACTIVE' &&
        snapshot.membershipId &&
        snapshot.membershipSourceChangedAt &&
        snapshot.customerId === customerId
      ) {
        return {
          kind: 'OK',
          recipient: { userId, customerId },
        };
      }
      return { kind: 'OK', recipient: null };
    }
    if (snapshot.userType === 'TENANT_STAFF') {
      return { kind: 'OK', recipient: { userId, customerId: null } };
    }
    return { kind: 'OK', recipient: null };
  }

  private async addStaffByRoles(
    tx: Prisma.TransactionClient,
    tenantId: string,
    roles: string[],
    recipients: Map<string, Recipient>,
  ): Promise<void> {
    const snapshots = await tx.recipientSnapshot.findMany({
      where: {
        tenantId,
        userType: 'TENANT_STAFF',
        accountStatus: 'ACTIVE',
      },
    });
    for (const snapshot of snapshots) {
      if (roles.some((role) => this.hasRole(snapshot, role, tenantId))) {
        this.add(recipients, { userId: snapshot.userId, customerId: null });
      }
    }
  }

  private hasRole(
    snapshot: RecipientSnapshot,
    role: string,
    tenantId: string,
  ): boolean {
    return (
      snapshot.tenantId === tenantId &&
      snapshot.userType === 'TENANT_STAFF' &&
      snapshot.accountStatus === 'ACTIVE' &&
      this.roles(snapshot).includes(role) &&
      this.canReadNotifications(snapshot)
    );
  }

  private canReadNotifications(snapshot: RecipientSnapshot): boolean {
    return permissionsOf(this.roles(snapshot)).has('notification:read');
  }

  private roles(snapshot: RecipientSnapshot): string[] {
    return Array.isArray(snapshot.roleCodes) &&
      snapshot.roleCodes.every(
        (role): role is string => typeof role === 'string',
      )
      ? snapshot.roleCodes
      : [];
  }

  private add(recipients: Map<string, Recipient>, recipient: Recipient): void {
    recipients.set(
      `${recipient.userId}:${recipient.customerId ?? ''}`,
      recipient,
    );
  }

  private async checkTerminalConflict(
    tx: Prisma.TransactionClient,
    row: PendingNotificationEvent,
    payload: PendingPayload,
  ): Promise<
    | { kind: 'STALE' }
    | {
        kind: 'CONFLICT';
        reason: string;
        expectedHash: string;
        observedHash: string;
      }
    | undefined
  > {
    if (
      payload.kind !== 'WORK_ORDER_COMPLETED' &&
      payload.kind !== 'WORK_ORDER_CANCELLED'
    ) {
      return undefined;
    }
    if (payload.serviceRequestId) {
      // Use the durable local event ledger, including pending Created(B), so
      // replay of Completed(A) cannot announce A as the current occurrence.
      const replacement = await tx.pendingNotificationEvent.findFirst({
        where: {
          tenantId: row.tenantId,
          eventType: 'WorkOrderCreated',
          AND: [
            {
              payload: {
                path: ['serviceRequestId'],
                equals: payload.serviceRequestId,
              },
            },
            {
              NOT: {
                payload: { path: ['workOrderId'], equals: payload.workOrderId },
              },
            },
            { payload: { path: ['occurredAt'], gt: payload.occurredAt } },
          ],
        },
      });
      if (replacement) return { kind: 'STALE' };
      const current = await tx.serviceRequestSnapshot.findUnique({
        where: {
          tenantId_serviceRequestId: {
            tenantId: row.tenantId,
            serviceRequestId: payload.serviceRequestId,
          },
        },
      });
      if (
        current &&
        ['CLOSED', 'CANCELLED', 'REJECTED'].includes(current.status ?? '') &&
        current.sourceOccurredAt.getTime() > Date.parse(payload.occurredAt)
      )
        return { kind: 'STALE' };
    }
    const priorEvents = await tx.pendingNotificationEvent.findMany({
      where: {
        tenantId: row.tenantId,
        eventType: { in: ['WorkOrderCompleted', 'WorkOrderCancelled'] },
        status: 'RESOLVED',
        sourceEventId: { not: row.sourceEventId },
        payload: { path: ['workOrderId'], equals: payload.workOrderId },
      },
      select: {
        eventType: true,
        payload: true,
        payloadSha256: true,
      },
    });
    for (const prior of priorEvents) {
      const priorPayload = this.readPendingPayload(prior.payload);
      if (
        !priorPayload ||
        (priorPayload.kind !== 'WORK_ORDER_COMPLETED' &&
          priorPayload.kind !== 'WORK_ORDER_CANCELLED') ||
        priorPayload.workOrderId !== payload.workOrderId
      ) {
        continue;
      }
      const { occurredAt: _priorTime, ...priorBusiness } = priorPayload;
      const { occurredAt: _currentTime, ...currentBusiness } = payload;
      if (this.hash(priorBusiness) === this.hash(currentBusiness))
        return { kind: 'STALE' };
      if (
        Date.parse(priorPayload.occurredAt) > Date.parse(payload.occurredAt)
      ) {
        return { kind: 'STALE' };
      }
      return {
        kind: 'CONFLICT',
        reason: 'WORK_ORDER_TERMINAL_EVENT_CONFLICT',
        expectedHash: prior.payloadSha256,
        observedHash: row.payloadSha256,
      };
    }
    return undefined;
  }

  private serviceRequestId(payload: PendingPayload): string | null {
    switch (payload.kind) {
      case 'WORK_ORDER_CREATED':
      case 'WORK_ORDER_COMPLETED':
      case 'WORK_ORDER_CANCELLED':
        return payload.serviceRequestId;
      default:
        return null;
    }
  }

  private workOrderCustomerId(payload: PendingPayload): string | null {
    return payload.kind === 'WORK_ORDER_CREATED' ||
      payload.kind === 'WORK_ORDER_COMPLETED'
      ? payload.customerId
      : null;
  }

  private async defer(
    tx: Prisma.TransactionClient,
    row: PendingNotificationEvent,
    reason: string,
  ): Promise<void> {
    const attempts = row.attempts + 1;
    const exhausted = attempts >= RETRY_POLICY.maxAttempts;
    const delay = backoffDelay(attempts, RETRY_POLICY);
    await tx.pendingNotificationEvent.update({
      where: {
        sourceEventId_consumer: {
          sourceEventId: row.sourceEventId,
          consumer: row.consumer,
        },
      },
      data: {
        status: exhausted ? 'MANUAL_REVIEW' : 'RETRYING',
        reason,
        attempts,
        nextAttemptAt: new Date(Date.now() + delay),
        lastErrorCategory: reason,
        leaseUntil: null,
      },
    });
  }

  private async resolve(
    tx: Prisma.TransactionClient,
    row: PendingNotificationEvent,
  ): Promise<void> {
    await tx.pendingNotificationEvent.update({
      where: {
        sourceEventId_consumer: {
          sourceEventId: row.sourceEventId,
          consumer: row.consumer,
        },
      },
      data: {
        status: 'RESOLVED',
        resolvedAt: new Date(),
        leaseUntil: null,
        lastErrorCategory: null,
      },
    });
  }

  private async markManualReview(
    tx: Prisma.TransactionClient,
    row: PendingNotificationEvent,
    reason: string,
  ): Promise<void> {
    await tx.pendingNotificationEvent.update({
      where: {
        sourceEventId_consumer: {
          sourceEventId: row.sourceEventId,
          consumer: row.consumer,
        },
      },
      data: {
        status: 'MANUAL_REVIEW',
        reason,
        lastErrorCategory: reason,
        leaseUntil: null,
      },
    });
  }

  private async recordConflict(
    tx: Prisma.TransactionClient,
    sourceEventId: string,
    eventType: string,
    expectedSha256: string,
    observedSha256: string,
  ): Promise<void> {
    await tx.notificationEventConflict.createMany({
      data: [
        {
          sourceEventId,
          consumer: NOTIFICATION_BUSINESS_CONSUMER,
          expectedSha256,
          observedSha256,
          eventType,
        },
      ],
      skipDuplicates: true,
    });
  }

  private allowlistedPayload(
    envelope: EventEnvelope,
  ): PendingPayload | undefined {
    if (isEvent(envelope, Events.ModelCatalogueImported)) {
      if (envelope.aggregateId !== envelope.payload.batchId) return undefined;
      return {
        kind: 'MODEL_CATALOGUE_IMPORTED',
        occurredAt: envelope.occurredAt,
        batchId: envelope.payload.batchId,
        modelCount: envelope.payload.modelCount,
      };
    }
    if (isEvent(envelope, Events.CustomerRepresentativeRequested)) {
      if (envelope.aggregateId !== envelope.payload.customerId)
        return undefined;
      return {
        kind: 'CUSTOMER_REPRESENTATIVE_REQUESTED',
        occurredAt: envelope.occurredAt,
        customerId: envelope.payload.customerId,
        assetCode: envelope.payload.assetCode,
      };
    }
    if (isEvent(envelope, Events.EquipmentHandoverChanged)) {
      const p = envelope.payload;
      return {
        kind: 'EQUIPMENT_HANDOVER_CHANGED',
        occurredAt: envelope.occurredAt,
        handoverId: p.handoverId,
        equipmentId: p.equipmentId,
        customerId: p.customerId,
        createdBy: p.createdBy,
        handoverNo: p.handoverNo,
        assetCode: p.assetCode,
        status: p.status,
        version: p.version,
      };
    }
    if (
      isEvent(envelope, Events.ServiceRequestCreated) ||
      isEvent(envelope, Events.ServiceRequestBranchAssigned)
    ) {
      return {
        kind: 'SERVICE_REQUEST_CREATED',
        occurredAt: envelope.occurredAt,
        serviceRequestId: envelope.payload.serviceRequestId,
        requestNo: envelope.payload.requestNo,
        customerId: envelope.payload.customerId,
        equipmentId: envelope.payload.equipmentId,
        requesterId: envelope.payload.requesterId,
        requestType: envelope.payload.type,
        priority: envelope.payload.priority,
      };
    }
    if (isEvent(envelope, Events.ServiceRequestStatusChanged)) {
      return {
        kind: 'SERVICE_REQUEST_STATUS_CHANGED',
        occurredAt: envelope.occurredAt,
        serviceRequestId: envelope.payload.serviceRequestId,
        requestNo: envelope.payload.requestNo,
        customerId: envelope.payload.customerId,
        equipmentId: envelope.payload.equipmentId,
        fromStatus: envelope.payload.fromStatus,
        toStatus: envelope.payload.toStatus,
      };
    }
    if (isEvent(envelope, Events.WorkOrderCreated)) {
      return {
        kind: 'WORK_ORDER_CREATED',
        occurredAt: envelope.occurredAt,
        workOrderId: envelope.payload.workOrderId,
        workOrderNo: envelope.payload.workOrderNo,
        serviceRequestId: envelope.payload.serviceRequestId,
        maintenanceTaskId: envelope.payload.maintenanceTaskId,
        customerId: envelope.payload.customerId,
      };
    }
    if (isEvent(envelope, Events.WorkOrderAssigned)) {
      return {
        kind: 'WORK_ORDER_ASSIGNED',
        occurredAt: envelope.occurredAt,
        workOrderId: envelope.payload.workOrderId,
        workOrderNo: envelope.payload.workOrderNo,
        technicianUserId: envelope.payload.technicianUserId,
        scheduledStart: envelope.payload.scheduledStart,
      };
    }
    if (isEvent(envelope, Events.WorkOrderCompletedV2)) {
      return {
        kind: 'WORK_ORDER_COMPLETED',
        occurredAt: envelope.occurredAt,
        workOrderId: envelope.payload.workOrderId,
        workOrderNo: envelope.payload.workOrderNo,
        serviceRequestId: envelope.payload.serviceRequestId,
        maintenanceTaskId: envelope.payload.maintenanceTaskId,
        customerId: envelope.payload.customerId,
        result: envelope.payload.result,
        customerSummary: envelope.payload.customerSummary,
        ...(envelope.payload.type
          ? { workOrderType: envelope.payload.type }
          : {}),
      };
    }
    if (isEvent(envelope, Events.WorkOrderCancelledV2)) {
      return {
        kind: 'WORK_ORDER_CANCELLED',
        occurredAt: envelope.occurredAt,
        workOrderId: envelope.payload.workOrderId,
        workOrderNo: envelope.payload.workOrderNo,
        serviceRequestId: envelope.payload.serviceRequestId,
        maintenanceTaskId: envelope.payload.maintenanceTaskId,
        cancelServiceRequest: envelope.payload.cancelServiceRequest,
      };
    }
    if (isEvent(envelope, Events.WarehouseSupportChanged)) {
      return { ...envelope.payload, kind: 'WAREHOUSE_SUPPORT', occurredAt: envelope.occurredAt };
    }
    if (isEvent(envelope, Events.RestockChanged))
      return { ...envelope.payload, kind:'RESTOCK', occurredAt:envelope.occurredAt };
    if (isEvent(envelope, Events.LowStockDetected)) {
      return {
        kind: 'LOW_STOCK_DETECTED',
        occurredAt: envelope.occurredAt,
        stockId: envelope.payload.stockId,
        partSku: envelope.payload.partSku,
        quantity: envelope.payload.quantity,
        minQuantity: envelope.payload.minQuantity,
      };
    }
    return undefined;
  }

  private readPendingPayload(
    value: Prisma.JsonValue,
  ): PendingPayload | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return undefined;
    const raw = value as Prisma.JsonObject;
    const kind = raw.kind;
    const occurredAt = raw.occurredAt;
    if (
      typeof kind !== 'string' ||
      typeof occurredAt !== 'string' ||
      !is.isoDateTime(occurredAt)
    ) {
      return undefined;
    }
    const uuid = (
      candidate: Prisma.JsonValue | undefined,
    ): candidate is string =>
      typeof candidate === 'string' && isUUID(candidate);
    const text = (
      candidate: Prisma.JsonValue | undefined,
      maxLength: number,
    ): candidate is string =>
      typeof candidate === 'string' &&
      candidate.length > 0 &&
      candidate.length <= maxLength;
    const oneOf = (
      candidate: Prisma.JsonValue | undefined,
      values: readonly string[],
    ): candidate is string =>
      typeof candidate === 'string' && values.includes(candidate);
    const isoDateTime = (
      candidate: Prisma.JsonValue | undefined,
    ): candidate is string =>
      typeof candidate === 'string' && is.isoDateTime(candidate);
    const decimal = (
      candidate: Prisma.JsonValue | undefined,
    ): candidate is string =>
      typeof candidate === 'string' && is.decimal(candidate);
    const nullableUuid = (
      candidate: Prisma.JsonValue | undefined,
    ): candidate is string | null => candidate === null || uuid(candidate);
    if (raw.branchId !== undefined && !nullableUuid(raw.branchId))
      return undefined;
    const branchId = raw.branchId as string | null | undefined;
    const hasOnlyKeys = (...keys: string[]) =>
      Object.keys(raw).every((key) => key === 'branchId' || keys.includes(key));
    const hasOneOrigin = (
      serviceRequestId: string | null,
      maintenanceTaskId: string | null,
    ) => (serviceRequestId === null) !== (maintenanceTaskId === null);
    switch (kind) {
      case 'MODEL_CATALOGUE_IMPORTED':
        if (
          branchId === undefined &&
          hasOnlyKeys('kind', 'occurredAt', 'batchId', 'modelCount') &&
          isoDateTime(occurredAt) &&
          uuid(raw.batchId) &&
          typeof raw.modelCount === 'number' &&
          Number.isInteger(raw.modelCount) &&
          raw.modelCount > 0 &&
          raw.modelCount <= 2000
        )
          return {
            kind,
            occurredAt,
            batchId: raw.batchId,
            modelCount: raw.modelCount,
          };
        return undefined;
      case 'CUSTOMER_REPRESENTATIVE_REQUESTED':
        if (
          branchId === undefined &&
          hasOnlyKeys('kind', 'occurredAt', 'customerId', 'assetCode') &&
          isoDateTime(occurredAt) &&
          uuid(raw.customerId) &&
          text(raw.assetCode, 100)
        ) {
          return {
            kind,
            occurredAt,
            customerId: raw.customerId,
            assetCode: raw.assetCode,
          };
        }
        return undefined;
      case 'EQUIPMENT_HANDOVER_CHANGED':
        if (
          uuid(raw.handoverId) &&
          uuid(raw.equipmentId) &&
          uuid(raw.customerId) &&
          uuid(raw.createdBy) &&
          text(raw.handoverNo, 50) &&
          text(raw.assetCode, 100) &&
          typeof raw.version === 'number' &&
          Number.isSafeInteger(raw.version) &&
          raw.version > 0 &&
          oneOf(raw.status, [
            'PENDING_CUSTOMER_CONFIRMATION',
            'ACTIVATED',
            'REJECTED',
            'CANCELLED',
            'EXPIRED',
          ])
        )
          return {
            branchId,
            kind,
            occurredAt,
            handoverId: raw.handoverId,
            equipmentId: raw.equipmentId,
            customerId: raw.customerId,
            createdBy: raw.createdBy,
            handoverNo: raw.handoverNo,
            assetCode: raw.assetCode,
            version: raw.version,
            status: raw.status as Extract<
              PendingPayload,
              { kind: 'EQUIPMENT_HANDOVER_CHANGED' }
            >['status'],
          };
        return undefined;
      case 'SERVICE_REQUEST_CREATED':
        if (
          hasOnlyKeys(
            'kind',
            'occurredAt',
            'serviceRequestId',
            'requestNo',
            'customerId',
            'equipmentId',
            'requesterId',
            'requestType',
            'priority',
          ) &&
          uuid(raw.serviceRequestId) &&
          text(raw.requestNo, 50) &&
          uuid(raw.customerId) &&
          uuid(raw.equipmentId) &&
          uuid(raw.requesterId) &&
          oneOf(raw.requestType, SERVICE_REQUEST_TYPES) &&
          oneOf(raw.priority, PRIORITIES)
        ) {
          return {
            branchId,
            kind,
            occurredAt,
            serviceRequestId: raw.serviceRequestId,
            requestNo: raw.requestNo,
            customerId: raw.customerId,
            equipmentId: raw.equipmentId,
            requesterId: raw.requesterId,
            requestType: raw.requestType,
            priority: raw.priority,
          };
        }
        return undefined;
      case 'SERVICE_REQUEST_STATUS_CHANGED':
        if (
          !hasOnlyKeys(
            'kind',
            'occurredAt',
            'serviceRequestId',
            'requestNo',
            'customerId',
            'equipmentId',
            'fromStatus',
            'toStatus',
          )
        ) {
          return undefined;
        }
        {
          const fromStatus = raw.fromStatus;
          const toStatus = raw.toStatus;
          if (
            uuid(raw.serviceRequestId) &&
            text(raw.requestNo, 50) &&
            uuid(raw.customerId) &&
            uuid(raw.equipmentId) &&
            (fromStatus === null ||
              oneOf(fromStatus, SERVICE_REQUEST_STATUSES)) &&
            oneOf(toStatus, SERVICE_REQUEST_STATUSES)
          ) {
            return {
              branchId,
              kind,
              occurredAt,
              serviceRequestId: raw.serviceRequestId,
              requestNo: raw.requestNo,
              customerId: raw.customerId,
              equipmentId: raw.equipmentId,
              fromStatus,
              toStatus,
            };
          }
          return undefined;
        }
      case 'WORK_ORDER_CREATED':
        if (
          hasOnlyKeys(
            'kind',
            'occurredAt',
            'workOrderId',
            'workOrderNo',
            'serviceRequestId',
            'maintenanceTaskId',
            'customerId',
          ) &&
          uuid(raw.workOrderId) &&
          text(raw.workOrderNo, 50) &&
          nullableUuid(raw.serviceRequestId) &&
          nullableUuid(raw.maintenanceTaskId) &&
          hasOneOrigin(raw.serviceRequestId, raw.maintenanceTaskId) &&
          uuid(raw.customerId)
        ) {
          return {
            branchId,
            kind,
            occurredAt,
            workOrderId: raw.workOrderId,
            workOrderNo: raw.workOrderNo,
            serviceRequestId: raw.serviceRequestId,
            maintenanceTaskId: raw.maintenanceTaskId,
            customerId: raw.customerId,
          };
        }
        return undefined;
      case 'WORK_ORDER_ASSIGNED':
        if (
          hasOnlyKeys(
            'kind',
            'occurredAt',
            'workOrderId',
            'workOrderNo',
            'technicianUserId',
            'scheduledStart',
          ) &&
          uuid(raw.workOrderId) &&
          text(raw.workOrderNo, 50) &&
          uuid(raw.technicianUserId) &&
          (raw.scheduledStart === null || isoDateTime(raw.scheduledStart))
        ) {
          return {
            branchId,
            kind,
            occurredAt,
            workOrderId: raw.workOrderId,
            workOrderNo: raw.workOrderNo,
            technicianUserId: raw.technicianUserId,
            scheduledStart: raw.scheduledStart,
          };
        }
        return undefined;
      case 'WORK_ORDER_COMPLETED':
        if (
          hasOnlyKeys(
            'kind',
            'occurredAt',
            'workOrderId',
            'workOrderNo',
            'serviceRequestId',
            'maintenanceTaskId',
            'customerId',
            'result',
            'customerSummary',
            'workOrderType',
          ) &&
          uuid(raw.workOrderId) &&
          text(raw.workOrderNo, 50) &&
          nullableUuid(raw.serviceRequestId) &&
          nullableUuid(raw.maintenanceTaskId) &&
          hasOneOrigin(raw.serviceRequestId, raw.maintenanceTaskId) &&
          uuid(raw.customerId) &&
          oneOf(raw.result, REPORT_RESULTS) &&
          text(raw.customerSummary, 2_000) &&
          (raw.workOrderType === undefined ||
            oneOf(raw.workOrderType, [
              'REPAIR',
              'WARRANTY',
              'MAINTENANCE',
              'INSPECTION',
            ]))
        ) {
          return {
            branchId,
            kind,
            occurredAt,
            workOrderId: raw.workOrderId,
            workOrderNo: raw.workOrderNo,
            serviceRequestId: raw.serviceRequestId,
            maintenanceTaskId: raw.maintenanceTaskId,
            customerId: raw.customerId,
            result: raw.result,
            customerSummary: raw.customerSummary,
            ...(typeof raw.workOrderType === 'string'
              ? { workOrderType: raw.workOrderType }
              : {}),
          };
        }
        return undefined;
      case 'WORK_ORDER_CANCELLED':
        if (
          hasOnlyKeys(
            'kind',
            'occurredAt',
            'workOrderId',
            'workOrderNo',
            'serviceRequestId',
            'maintenanceTaskId',
            'cancelServiceRequest',
          ) &&
          uuid(raw.workOrderId) &&
          text(raw.workOrderNo, 50) &&
          nullableUuid(raw.serviceRequestId) &&
          nullableUuid(raw.maintenanceTaskId) &&
          hasOneOrigin(raw.serviceRequestId, raw.maintenanceTaskId) &&
          typeof raw.cancelServiceRequest === 'boolean'
        ) {
          return {
            branchId,
            kind,
            occurredAt,
            workOrderId: raw.workOrderId,
            workOrderNo: raw.workOrderNo,
            serviceRequestId: raw.serviceRequestId,
            maintenanceTaskId: raw.maintenanceTaskId,
            cancelServiceRequest: raw.cancelServiceRequest,
          };
        }
        return undefined;
      case 'WAREHOUSE_SUPPORT':
        if (
          hasOnlyKeys('kind', 'occurredAt', 'recipientId', 'documentId', 'transferNo', 'action', 'warehouseName', 'partSku') &&
          uuid(raw.recipientId) && uuid(raw.documentId) && text(raw.transferNo, 40) &&
          text(raw.warehouseName, 200) && oneOf(raw.action, [...supportTitles.keys()]) &&
          (raw.partSku === null || text(raw.partSku, 100))
        ) {
          return {
            kind, occurredAt, branchId, recipientId: raw.recipientId,
            documentId: raw.documentId, transferNo: raw.transferNo, action: raw.action,
            warehouseName: raw.warehouseName, partSku: raw.partSku,
          };
        }
        return undefined;
      case 'RESTOCK':
        if (hasOnlyKeys('kind','occurredAt','warehouseId','code','action','recipientId') &&
            uuid(raw.warehouseId) && text(raw.code,40) && (raw.recipientId === null || uuid(raw.recipientId)) &&
            oneOf(raw.action,['SUBMITTED','WAITING','RETURNED','REJECTED','DISCREPANCY']))
          return {kind,occurredAt,branchId,warehouseId:raw.warehouseId,code:raw.code,action:raw.action,recipientId:raw.recipientId};
        return undefined;
      case 'LOW_STOCK_DETECTED':
        if (
          hasOnlyKeys(
            'kind',
            'occurredAt',
            'stockId',
            'partSku',
            'quantity',
            'minQuantity',
          ) &&
          uuid(raw.stockId) &&
          text(raw.partSku, 100) &&
          decimal(raw.quantity) &&
          decimal(raw.minQuantity)
        ) {
          return {
            branchId,
            kind,
            occurredAt,
            stockId: raw.stockId,
            partSku: raw.partSku,
            quantity: raw.quantity,
            minQuantity: raw.minQuantity,
          };
        }
        return undefined;
      default:
        return undefined;
    }
  }

  private orderBySourceTime<T extends { payload: Prisma.JsonValue }>(
    rows: T[],
  ): T[] {
    return [...rows].sort(
      (left, right) =>
        this.occurredAt(left.payload) - this.occurredAt(right.payload),
    );
  }

  private occurredAt(payload: Prisma.JsonValue): number {
    if (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      typeof payload.occurredAt === 'string'
    ) {
      return Date.parse(payload.occurredAt);
    }
    return Number.MAX_SAFE_INTEGER;
  }

  private hash(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
  }
}
