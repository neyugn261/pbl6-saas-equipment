import 'reflect-metadata';
import type { EventEnvelope } from '@pbl6/event-contracts';
import type { PrismaService } from '../prisma/prisma.service';
import type { WorkOrderWorkflowRepository } from '../work-orders/workflow.repository';
import { ServiceRequestEventsConsumer } from './service-request-events.consumer';

const tenant = '00000000-0000-4000-8000-000000000001',
  request = '00000000-0000-4000-8000-000000000002',
  branch = '00000000-0000-4000-8000-000000000003',
  order = '00000000-0000-4000-8000-000000000004';
const event = (): EventEnvelope => ({
  eventId: order,
  eventType: 'ServiceRequestBranchAssigned',
  eventVersion: 1,
  producer: 'service-request-service',
  tenantId: tenant,
  aggregateType: 'ServiceRequest',
  aggregateId: request,
  occurredAt: new Date().toISOString(),
  correlationId: 'initial-branch-test',
  payload: {
    serviceRequestId: request,
    requestNo: 'SR-TEST',
    branchId: branch,
    customerId: tenant,
    equipmentId: order,
    requesterId: tenant,
    type: 'REPAIR',
    priority: 'NORMAL',
  },
});
function fixture() {
  const tx = {
    $executeRawUnsafe: jest.fn().mockResolvedValue(1),
    $queryRaw: jest.fn(),
    workOrder: {
      findMany: jest.fn().mockResolvedValue([{ id: order }]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    workOrderStatusHistory: { create: jest.fn() },
  };
  const db = {
    $transaction: jest.fn().mockImplementation(async (fn) => fn(tx)),
  };
  return {
    db,
    tx,
    consumer: new ServiceRequestEventsConsumer(
      db as unknown as PrismaService,
      {} as WorkOrderWorkflowRepository,
    ),
  };
}
describe('Initial Work Order branch allocation', () => {
  it('allocates only matching unallocated CREATED orders without an assignment', async () => {
    const { tx, consumer } = fixture();
    await consumer.handle(event());
    expect(tx.workOrder.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: tenant,
        serviceRequestId: request,
        customerId: tenant,
        equipmentId: order,
        branchId: null,
        status: 'CREATED',
        assignments: { none: {} },
      },
    });
    expect(tx.workOrder.updateMany).toHaveBeenCalledWith({
      where: {
        id: order,
        tenantId: tenant,
        branchId: null,
        status: 'CREATED',
        assignments: { none: {} },
      },
      data: { branchId: branch },
    });
    expect(tx.workOrderStatusHistory.create).toHaveBeenCalledTimes(1);
  });
  it('does not run the handler again for an inbox duplicate', async () => {
    const { tx, consumer } = fixture();
    tx.$executeRawUnsafe.mockResolvedValue(0);
    await consumer.handle(event());
    expect(tx.workOrder.findMany).not.toHaveBeenCalled();
  });
  it('does not record a change if the order became ineligible while waiting for its lock', async () => {
    const { tx, consumer } = fixture();
    tx.workOrder.updateMany.mockResolvedValue({ count: 0 });
    await consumer.handle(event());
    expect(tx.workOrderStatusHistory.create).not.toHaveBeenCalled();
  });
  it('rejects an event claiming the wrong producer before opening a transaction', async () => {
    const { db, consumer } = fixture();
    await expect(
      consumer.handle({ ...event(), producer: 'asset-service' }),
    ).rejects.toThrow();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
