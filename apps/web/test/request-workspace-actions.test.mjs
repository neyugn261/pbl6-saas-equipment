import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs';
import { draftHook } from './helpers/draft.mjs';

const event = { preventDefault() {} };
function setup(storage) {
  const calls = [], tab = webTab(async () => {}, {}, storage), h = hooks();
  const session = { ...tab.session, useSession: () => ({ profile: { id: 'manager', tenantId: 'tenant', userType: 'TENANT_STAFF', roles: ['SERVICE_MANAGER'] } }) };
  const api = { requestsLive: async (path, options) => { calls.push({ path, ...options }); return { id: 'estimate', status: 'DRAFT', revisionNo: 1, items: [] }; }, workorders: async (path, options) => { calls.push({ path, ...options }); return path.includes('?') ? { items: [] } : { id: 'wo', workOrderNo: 'WO-01', status: 'ASSIGNED', allowedActions: [] }; } };
  const draft = draftHook(tab, h, session);
  const mutation = tab.load('features/workspace/service-request/workspace-mutation.ts', { react: h.react, '../../../api/client': { ...tab.client, api }, '../../../auth/session': session, '../use-form-draft': draft });
  const imports = { react: h.react, 'react/jsx-runtime': h.jsx, '../../../api/client': { ...tab.client, api }, '../../../auth/session': session, '../use-form-draft': draft, './workspace-mutation': mutation };
  return { tab, h, session, api, imports, calls, mutation };
}
const request = { id: 'sr', requestNo: 'SR-01', status: 'REVIEWING', type: 'REPAIR', description: 'Máy không lên', branchId: 'branch', warrantyCheck: { result: 'OUT_OF_WARRANTY' }, allowedActions: ['create-estimate'] };

test('assessment never preselects cause/coverage, saves expected version and actual evidence', async () => {
  const s = setup(), saved = [];
  const { default: Panel } = s.tab.load('features/workspace/service-request/ManagerAssessmentStep.tsx', { ...s.imports, '../service-detail-data': { serviceLabels: {} }, '../workspace-data': { asRow: v => v ?? {} } });
  const props = { request: { ...request, assessmentVersion: 4 }, busy: false, save: async b => saved.push(b) };
  let tree = s.h.render(Panel, props);
  const selects = nodes(tree, n => n.type === 'select');
  assert.equal(selects[0].props.value, ''); assert.equal(selects[1].props.value, '');
  assert.equal(nodes(tree, n => n.type === 'option' && n.props.value === 'COVERED').length, 0);
  assert.equal(nodes(tree, n => n.type === 'button')[0].props.disabled, true);
  selects[0].props.onChange({ target: { value: 'MISUSE' } });
  tree = s.h.render(Panel, props); nodes(tree, n => n.type === 'select')[1].props.onChange({ target: { value: 'NOT_COVERED' } });
  tree = s.h.render(Panel, props); nodes(tree, n => n.type === 'textarea')[0].props.onChange({ target: { value: '  Nguồn điện sai chuẩn  ' } });
  tree = s.h.render(Panel, props); nodes(tree, n => n.type === 'form')[0].props.onSubmit(event); await settle();
  assert.equal(JSON.stringify(saved), JSON.stringify([{ expectedVersion: 4, cause: 'MISUSE', decision: 'NOT_COVERED', reason: 'Nguồn điện sai chuẩn' }]));
  assert.equal(s.calls.length, 0);
});

test('write uncertainty survives remount and never sends a duplicate after a timeout', async () => {
  let s = setup();
  s.api.workorders = async (path, options) => { s.calls.push({ path, ...options }); throw new Error('lost response'); };
  let mutation = s.h.render(() => s.mutation.useWorkspaceMutation('dispatch:sr'));
  await mutation.execute('workorders', '/work-orders', 'POST', { serviceRequestId: 'sr' }, '', async () => {});
  assert.equal(s.calls.length, 1);
  s.h.unmount();
  s = setup(s.tab.storage);
  mutation = s.h.render(() => s.mutation.useWorkspaceMutation('dispatch:sr'));
  assert.equal(mutation.pending, true);
  await mutation.execute('workorders', '/work-orders', 'POST', {}, '', async () => {});
  assert.equal(s.calls.length, 0);
  await mutation.reconcile(async () => false);
  mutation = s.h.render(() => s.mutation.useWorkspaceMutation('dispatch:sr')); assert.equal(mutation.pending, true);
  await mutation.reconcile(async () => true);
  mutation = s.h.render(() => s.mutation.useWorkspaceMutation('dispatch:sr')); assert.equal(mutation.pending, false);
});

test('confirmed writes remain locked when refreshing fails, including DELETE 204', async () => {
  const s = setup(); s.api.requestsLive = async () => undefined;
  let m = s.h.render(() => s.mutation.useWorkspaceMutation('estimate:sr'));
  await m.execute('requestsLive', '/estimates/one', 'DELETE', undefined, 'before', async () => { throw Error('offline'); });
  m = s.h.render(() => s.mutation.useWorkspaceMutation('estimate:sr')); assert.equal(m.pending, true);
  await m.reconcile(async () => false); m = s.h.render(() => s.mutation.useWorkspaceMutation('estimate:sr')); assert.equal(m.pending, false);
  const response = await m.execute('requestsLive', '/estimates/one', 'DELETE', undefined, '', async () => {}); assert.equal(response.ok, true);
});

function dispatchSetup(order) {
  const s = setup();
  const { default: Panel } = s.tab.load('features/workspace/service-request/ManagerDispatchStep.tsx', { ...s.imports, 'react-router-dom': { Link: 'a' }, '../../../routes/registration-shared': { DirectoryPicker: 'picker' }, '../TechnicianSchedule': { default: 'schedule' }, '../workspace-data': { formatDate: v => v || 'Chưa lên lịch' }, './workspace-types': { activeOrderStatuses: 'CREATED,ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD' } });
  const props = { request: { ...request, status: 'ACCEPTED' }, order, changed: async () => {} };
  return { ...s, props, render: () => s.h.render(Panel, props) };
}

test('dispatch uses one form, Vietnam instants and sequential create/assign without navigation', async () => {
  const s = dispatchSetup(); let tree = s.render();
  assert.equal(s.calls.length, 0);
  nodes(tree, n => n.type === 'picker')[0].props.onChange('tech');
  tree = s.render(); nodes(tree, n => n.type === 'input' && n.props.type === 'datetime-local')[0].props.onChange({ target: { value: '2026-12-14T09:00' } });
  tree = s.render(); nodes(tree, n => n.type === 'input' && n.props.type === 'datetime-local')[1].props.onChange({ target: { value: '2026-12-14T10:00' } });
  tree = s.render(); await nodes(tree, n => n.type === 'form')[0].props.onSubmit(event);
  const sent = s.calls.find(c => c.method === 'POST');
  assert.equal(sent.path, '/work-orders'); assert.equal(sent.body.serviceRequestId, 'sr'); assert.equal(sent.body.technicianId, undefined); assert.equal(sent.body.scheduledStart, '2026-12-14T02:00:00.000Z');
  const assigned = s.calls.filter(c => c.method === 'POST')[1]; assert.equal(assigned.path, '/work-orders/wo/assign'); assert.equal(assigned.body.technicianId, 'tech');
});

test('dispatch preflight prevents duplicate orders and refuses to write on lookup failure', async () => {
  for (const failure of [false, true]) {
    const s = dispatchSetup(); s.api.workorders = async (path, options) => { s.calls.push({ path, ...options }); if (failure) throw Error('offline'); return { items: [{ id: 'existing', workOrderNo: 'WO-02', allowedActions: [] }] }; };
    let tree = s.render(); nodes(tree, n => n.type === 'picker')[0].props.onChange('tech'); tree = s.render(); await nodes(tree, n => n.type === 'form')[0].props.onSubmit(event);
    assert.equal(s.calls.filter(c => c.method === 'POST').length, 0);
  }
});

test('an assignment failure keeps the created order and retries assignment without recreating it', async () => {
  const s = dispatchSetup();
  const created = { id: 'saved', workOrderNo: 'WO-03', status: 'CREATED', allowedActions: ['assign'] };
  let assignmentFailed = false;
  s.api.workorders = async (path, options) => {
    s.calls.push({ path, ...options });
    if (path.includes('?')) return { items: assignmentFailed ? [created] : [] };
    if (path === '/work-orders') return created;
    if (!assignmentFailed) {
      assignmentFailed = true;
      throw new s.tab.client.ApiError(422, 'TECHNICIAN_UNAVAILABLE', 'Kỹ thuật viên chưa sẵn sàng');
    }
    return { ...created, status: 'ASSIGNED', currentTechnicianId: 'replacement', allowedActions: [] };
  };
  let tree = s.render();
  nodes(tree, n => n.type === 'picker')[0].props.onChange('tech');
  tree = s.render();
  await nodes(tree, n => n.type === 'form')[0].props.onSubmit(event);
  s.props.order = created;
  tree = s.render();
  assert.equal(nodes(tree, n => n.type === 'button' && n.props.children === 'Phân công kỹ thuật viên').length, 1);
  nodes(tree, n => n.type === 'picker')[0].props.onChange('replacement');
  tree = s.render();
  await nodes(tree, n => n.type === 'form')[0].props.onSubmit(event);
  assert.equal(s.calls.filter(c => c.method === 'POST' && c.path === '/work-orders').length, 1);
  const assignments = s.calls.filter(c => c.method === 'POST' && c.path === '/work-orders/saved/assign');
  assert.equal(assignments.length, 2);
  assert.equal(assignments[1].body.technicianId, 'replacement');
});

test('inspection create-later and existing order assignment keep the same endpoints', async () => {
  const s = dispatchSetup(); s.props.inspection = true;
  let tree = s.render(); nodes(tree, n => n.type === 'input' && n.props.type === 'checkbox')[0].props.onChange({ target: { checked: true } }); tree = s.render(); await nodes(tree, n => n.type === 'form')[0].props.onSubmit(event);
  const create = s.calls.find(c => c.method === 'POST'); assert.equal(create.path, '/work-orders'); assert.equal(create.body.type, 'INSPECTION'); assert.equal(create.body.technicianId, undefined);
  const a = dispatchSetup({ id: 'existing', status: 'CREATED', allowedActions: ['assign'] });
  tree = a.render(); nodes(tree, n => n.type === 'picker')[0].props.onChange('tech'); tree = a.render(); await nodes(tree, n => n.type === 'form')[0].props.onSubmit(event); assert.equal(a.calls.find(c => c.method === 'POST').path, '/work-orders/existing/assign');
});
