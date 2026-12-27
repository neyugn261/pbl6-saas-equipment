import { hydrateVisit } from './visit-warranty';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { DisplayNameLookup } from '@pbl6/service-kit';
import { dataScope, type Principal } from '@pbl6/auth';
import {
  REFERENCES,
  type ReferencesClient,
} from '../references/references.client';
import { invalid, missing } from '../common/errors';
import { sameUuid } from '../common/uuid';
import {
  CreateWorkOrderDto,
  ListWorkOrdersDto,
  PatchWorkOrderDto,
  PRIORITIES,
  QuickDispatchDto,
  REQUEST_ORDER_TYPES,
} from './dto';
import { WorkOrdersRepository } from './work-orders.repository';

@Injectable()
export class WorkOrdersService {
  constructor(
    private readonly repo: WorkOrdersRepository,
    @Inject(REFERENCES) private readonly refs: ReferencesClient,
    @Optional() private readonly names?: DisplayNameLookup,
  ) {}
  async siteVisits(p: Principal, id: string) {
    const { tenantId, customerId, customerSiteId } = dataScope(p);
    if (!customerSiteId || !customerId) throw missing('EQUIPMENT_NOT_FOUND');
    const asset = await this.refs.equipment(id, p.accessToken);
    if (asset?.id !== id || asset.customerId !== customerId || asset.customerSiteId !== customerSiteId)
      throw missing('EQUIPMENT_NOT_FOUND');
    const rows = await this.repo.siteVisits(tenantId, customerId, customerSiteId, id);
    return rows.map(({ serviceReports, ...visit }) => ({
      ...visit, ...(visit.status === 'COMPLETED' ? serviceReports[0] : {}),
    }));
  }

  async list(p: Principal, query: ListWorkOrdersDto) {
    const page = await this.repo.list(p, query);
    return { ...page, items: await this.display(p, page.items) };
  }
  async detail(p: Principal, id: string) {
    const order = await this.repo.detail(p, id);
    await hydrateVisit(this.refs, p.accessToken, order);
    return (await this.display(p, [order]))[0];
  }
  private async display<T extends {
    equipmentId: string; customerId: string; customerSiteId: string | null;
    serviceRequestId: string | null; locationId: string | null;
    currentAssignment: { technicianUserId: string; technicianEmployeeCode: string | null;
      } | null;
    },
  >(p: Principal, rows: T[]) {
    const visible = rows.filter(row => !p.roles.every(role => role === 'TECHNICIAN') ||
      row.currentAssignment?.technicianUserId === p.userId);
    const equipmentIds = [...new Set(visible.map(row => row.equipmentId))];
    const requestIds = [...new Set(visible.flatMap(row => row.serviceRequestId ? [row.serviceRequestId] : []))];
    const [users, assets, requests, sites] = await Promise.all([
      this.names?.lookup('users', rows.map(row => row.currentAssignment?.technicianUserId), p),
      equipmentIds.length ? this.refs.equipmentContext?.(equipmentIds, p.accessToken).catch(() => []) : [],
      requestIds.length && p.permissions.has('service_request:read')
        ? this.refs.requestContext?.(requestIds, p.accessToken).catch(() => []) : [],
      this.names?.lookup('sites', visible.map(row => row.customerSiteId), p),
    ]);
    const locations = await this.names?.lookup('locations',
      [...visible.map(row => row.locationId), ...(assets ?? []).map(asset => asset.locationId)], p);
    return rows.map(row => {
      const asset = assets?.find(a => a.id === row.equipmentId && a.customerId === row.customerId &&
        a.customerSiteId === row.customerSiteId);
      const request = requests?.find(r => r.id === row.serviceRequestId && r.equipmentId === row.equipmentId);
      return { ...row,
      ...(visible.includes(row) ? {
        assetCode: asset?.assetCode,
        currentRoom: asset?.locationId ? locations?.get(asset.locationId)?.name : undefined,
        originalRoom: row.locationId ? locations?.get(row.locationId)?.name : undefined,
        siteAddress: row.customerSiteId ? sites?.get(row.customerSiteId)?.address : undefined,
        lastMovedAt: asset?.lastMovedAt, accessInfo: request?.accessInfo,
        issueCode: request?.issueCode, requestNo: request?.requestNo,
      } : {}),
      currentTechnicianName: row.currentAssignment ? (users?.get(row.currentAssignment.technicianUserId.toLowerCase())?.name ?? null)
        : null,
      currentTechnicianEmployeeCode: row.currentAssignment?.technicianEmployeeCode ?? null,
      };
    });
  }
  history(p: Principal, id: string) {
    return this.repo.history(p, id);
  }
  patch(p: Principal, id: string, input: PatchWorkOrderDto) {
    return this.repo.patch(p, id, input);
  }
  private async resolveSource(
    p: Principal,
    serviceRequestId: string,
    inputType?: string,
  ) {
    const source = await this.refs.request(
      serviceRequestId,
      p.accessToken,
    );
    if (!source || !sameUuid(source.id, serviceRequestId))
      throw missing('SERVICE_REQUEST_NOT_FOUND');
    const effectiveType = inputType ?? (source.onsite ? 'REPAIR' : source.type);
    if (!REQUEST_ORDER_TYPES.includes(effectiveType))
      throw invalid(
        'INVALID_WORK_ORDER_TYPE',
        `Work Order type must be one of: ${REQUEST_ORDER_TYPES.join(', ')}`,
      );
    if (source.onsite) {
      if (!p.permissions.has('service_request:review') || !source.warrantyResult ||
          source.status !== 'REVIEWING' || effectiveType !== 'REPAIR')
        throw invalid('ONSITE_NOT_READY', 'Cần tiếp nhận, kiểm tra thời hạn và phân công lệnh sửa chữa.');
    } else if (effectiveType === 'INSPECTION') {
      if (!['REVIEWING', 'ACCEPTED'].includes(source.status))
        throw invalid(
          'SERVICE_REQUEST_NOT_READY_FOR_INSPECTION',
          'An INSPECTION Work Order requires a REVIEWING or ACCEPTED Service Request',
        );
    } else {
      if (source.status !== 'ACCEPTED')
        throw invalid(
          'SERVICE_REQUEST_NOT_ACCEPTED',
          'Only an ACCEPTED Service Request can create a Work Order',
        );
    }
    const equipment = await this.refs.equipment(
      source.equipmentId,
      p.accessToken,
    );
    if (
      !equipment ||
      !sameUuid(equipment.id, source.equipmentId) ||
      !sameUuid(equipment.customerId, source.customerId)
    )
      throw invalid(
        'EQUIPMENT_REFERENCE_INVALID',
        'Equipment reference does not match the Service Request',
      );
    if (
      !REQUEST_ORDER_TYPES.includes(source.type) ||
      !PRIORITIES.includes(source.priority)
    )
      throw invalid(
        'SERVICE_REQUEST_REFERENCE_INVALID',
        'Service Request type or priority is invalid',
      );
    return { source, equipment, effectiveType };
  }
  create(p: Principal, input: CreateWorkOrderDto) {
    return this.repo.create(p, input, () =>
      this.resolveSource(p, input.serviceRequestId, input.type),
    );
  }
  quickDispatch(p: Principal, input: QuickDispatchDto) {
    return this.repo.quickDispatch(p, input, () =>
      this.resolveSource(p, input.serviceRequestId, input.type),
    );
  }
  async reference(p: Principal, id: string) {
    const row = await this.repo.detail(p, id);
    return {
      id: row.id,
      workOrderNo: row.workOrderNo,
      branchId: row.branchId,
      status: row.status,
      equipmentId: row.equipmentId,
      customerId: row.customerId,
      serviceRequestId: row.serviceRequestId,
      maintenanceTaskId: row.maintenanceTaskId,
      currentTechnicianId: row.currentTechnicianId,
    };
  }
}
