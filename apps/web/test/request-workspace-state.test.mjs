import test from 'node:test';
import assert from 'node:assert/strict';
import { webTab } from './helpers/web-tab.mjs';

const tab = webTab(async () => {});
const { resolveRequestStep: resolve, showDispatchForm, warrantyLabel, requestStages } = tab.load('features/workspace/service-request/request-workspace-state.ts');
const { isServiceManager } = tab.load('features/workspace/service-request/workspace-types.ts');
const request = (overrides = {}) => ({ id: 'sr', status: 'REVIEWING', allowedActions: [], warrantyCheck: { result: 'IN_WARRANTY' }, ...overrides });
const step = (r, options = {}) => resolve({ request: request(r), orders: [], ...options });

test('workspace is exclusive to tenant Service Managers, including legacy request links', () => {
  assert.equal(isServiceManager({ userType: 'TENANT_STAFF', roles: ['SERVICE_MANAGER'] }), true);
  for (const roles of [['TENANT_ADMIN'], ['DISPATCHER'], ['TECHNICIAN'], ['CUSTOMER_ADMIN'], ['CUSTOMER_USER']]) assert.equal(isServiceManager({ userType: roles[0].startsWith('CUSTOMER') ? 'CUSTOMER' : 'TENANT_STAFF', roles }), false);
  assert.equal(isServiceManager({ userType: 'CUSTOMER', roles: ['SERVICE_MANAGER'] }), false);
  assert.equal(isServiceManager(null), false);
});

test('five visual stages use server actions without granting new business transitions', () => {
  assert.equal(requestStages.length, 5);
  assert.equal(step({ status: 'NEW', allowedActions: ['review'] }).kind, 'review');
  assert.equal(step({ status: 'NEW', allowedActions: [] }).kind, 'readonly');
  assert.equal(step({ warrantyCheck: null, allowedActions: ['warranty-check'] }).kind, 'warranty');
  assert.equal(step({ assessmentRequired: true, allowedActions: ['assess-warranty'] }).kind, 'assessment');
  assert.equal(step({ assessmentRequired: false, allowedActions: ['accept'] }).kind, 'accept');
  assert.equal(step({ assessmentRequired: true, coverageAssessment: { decision: 'COVERED' }, allowedActions: ['accept'] }).kind, 'accept');
  assert.equal(step({ coverageAssessment: { decision: 'NOT_COVERED' }, allowedActions: ['create-estimate'] }).kind, 'estimate');
  assert.equal(step({ warrantyCheck: { result: 'OUT_OF_WARRANTY' }, allowedActions: ['create-estimate'] }).kind, 'estimate');
});

test('uncertainty and lookup failure block new work even with ACCEPTED or stale allowedActions', () => {
  assert.equal(step({ status: 'ACCEPTED' }, { ordersError: 'offline' }).kind, 'blocked');
  assert.equal(step({ allowedActions: ['accept'] }, { ordersLoading: true }).kind, 'blocked');
  assert.equal(step({ status: 'ACCEPTED' }, { pending: true }).kind, 'blocked');
  assert.equal(step({ activeWorkOrderId: 'wo' }).kind, 'blocked');
  assert.equal(step({ status: 'PROCESSING' }).kind, 'blocked');
});

test('open work order wins over request state and inspection remains in the plan stage', () => {
  for (const status of ['NEW', 'REVIEWING', 'ACCEPTED', 'AWAITING_CUSTOMER_APPROVAL', 'RESOLVED']) {
    const order = { id: 'wo', status: 'ASSIGNED', type: 'REPAIR', allowedActions: [] };
    assert.equal(step({ status }, { orders: [order] }).kind, 'working');
    assert.equal(step({ status }, { orders: [{ ...order, type: 'INSPECTION' }] }).stage, 1);
  }
  const created = { id: 'wo', status: 'CREATED', type: 'REPAIR', allowedActions: ['assign'] };
  assert.equal(step({ status: 'ACCEPTED' }, { orders: [created] }).kind, 'assign');
  assert.equal(step({}, { orders: [{ ...created, allowedActions: [] }] }).kind, 'working');
});

test('estimate refusal, renewal, approval and customer response return to the correct work', () => {
  assert.equal(step({ status: 'AWAITING_CUSTOMER_APPROVAL', liveEstimate: { status: 'SENT' } }).kind, 'estimate');
  assert.equal(step({ status: 'COST_REJECTED', allowedActions: ['create-estimate'] }).kind, 'estimate');
  assert.equal(step({ status: 'REVIEWING', allowedActions: ['create-estimate'], liveEstimate: null }).kind, 'estimate');
  assert.equal(step({ status: 'REVIEWING', liveEstimate: { status: 'DRAFT' } }).kind, 'estimate');
  assert.equal(step({ status: 'ACCEPTED', liveEstimate: { status: 'APPROVED' } }).kind, 'dispatch');
  assert.equal(step({ status: 'AWAITING_INFO' }).kind, 'waiting-info');
  assert.equal(step({ status: 'REVIEWING', assessmentRequired: true, allowedActions: ['assess-warranty'] }).kind, 'assessment');
  for (const result of ['RESOLVED', 'PARTIALLY_RESOLVED']) assert.equal(step({ status: 'RESOLVED', resolutionResult: result }).kind, 'result');
  assert.equal(step({ status: 'ACCEPTED', resolutionResult: 'UNRESOLVED' }).kind, 'dispatch');
});

test('closed/cancelled/rejected requests remain closed despite dependency errors or stale work orders', () => {
  for (const status of ['CLOSED', 'CANCELLED', 'REJECTED']) assert.equal(step({ status }, { ordersError: 'offline', orders: [{ status: 'ASSIGNED' }] }).kind, 'finished');
});

test('warranty wording distinguishes missing evidence, confirmed absence and temporal coverage', () => {
  assert.equal(warrantyLabel('NO_WARRANTY'), 'Chưa ghi nhận bảo hành');
  assert.equal(warrantyLabel('NO_WARRANTY', true), 'Không kèm bảo hành');
  assert.equal(warrantyLabel('OUT_OF_WARRANTY'), 'Ngoài thời hạn bảo hành');
  assert.equal(warrantyLabel('IN_WARRANTY'), 'Còn thời hạn bảo hành');
  assert.equal(warrantyLabel(), 'Chưa kiểm tra được bảo hành');
});

test('onsite repair dispatches before coverage, without skipping the order check', () => {
  const onsite = { onsite: true, assessmentRequired: true, allowedActions: ['assess-warranty'] };
  assert.equal(step(onsite).kind, 'dispatch');
  assert.equal(step(onsite, { ordersLoading: true }).kind, 'blocked');
  assert.equal(step({ ...onsite, warrantyCheck: null, allowedActions: ['warranty-check'] }).kind, 'warranty');
});

test('onsite dispatch yields to the information form unless reconciling a submission', () => {
  const next = step({ onsite: true, allowedActions: ['request-info', 'warranty-check', 'reject'] });
  assert.equal(next.kind, 'dispatch');
  assert.equal(showDispatchForm(next.kind, '', false), true);
  assert.equal(showDispatchForm(next.kind, 'info', false), false);
  assert.equal(showDispatchForm(next.kind, 'info', true), true);
  assert.equal(showDispatchForm('assessment', 'inspection', false), true);
});

test('pending information blocks assignment even with a restored dispatch draft or order', () => {
  const pending = step({ status: 'AWAITING_INFO', onsite: true, infoRequest: { items: [{ answer: 'E12' }] } },
    { orders: [{ status: 'CREATED', allowedActions: ['assign'] }] });
  assert.equal(pending.kind, 'waiting-info');
  assert.equal(showDispatchForm(pending.kind, 'inspection', true), false);
  assert.equal(step({ status: 'REVIEWING', onsite: true }).kind, 'dispatch');
});
