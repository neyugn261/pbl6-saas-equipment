import test from 'node:test';
import assert from 'node:assert/strict';
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs';
import { draftHook } from './helpers/draft.mjs';

const event = { preventDefault() {} };
test('request history translates NEW and the composer distinguishes internal notes from customer messages', async () => {
  const h = hooks(), tab = webTab(), sent = [];
  const badges = tab.load('components/Badges.tsx', { 'react/jsx-runtime': h.jsx });
  const { ManagerRequestHistory, ManagerRequestComments } = tab.load('features/workspace/service-request/ManagerRequestActivity.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, '../WorkspaceUI': { DataState: 'section' },
    '../../../components/Badges': badges,
    './RequestCommentList': { RequestCommentList: 'comments' },
    '../workspace-data': { formatDate: v => v, useWorkspaceData: (_, path) => ({
      data: path.endsWith('/history') ? [{ id: 'h1', newStatus: 'NEW', changedAt: '2026-12-27' }] : [],
    }) },
  });
  const history = h.render(ManagerRequestHistory, { id: 'sr' });
  const badge = nodes(history, n => n.type === badges.StatusBadge)[0];
  assert.ok(badges.StatusBadge(badge.props).props.children.includes('Mới'));
  const render = () => h.render(ManagerRequestComments, {
    request: { id: 'sr', allowedActions: ['add-comment'] }, post: async (...args) => sent.push(args),
  });
  for (const visibility of ['INTERNAL', 'CUSTOMER']) {
    nodes(render(), n => n.type === 'select')[0].props.onChange({ target: { value: visibility } });
    nodes(render(), n => n.type === 'textarea')[0].props.onChange({ target: { value: 'Kiểm tra' } });
    assert.equal(nodes(render(), n => n.type === 'button')[0].props.children,
      visibility === 'INTERNAL' ? 'Lưu ghi chú nội bộ' : 'Gửi cho khách hàng');
    await nodes(render(), n => n.type === 'form')[0].props.onSubmit(event);
    assert.deepEqual(sent.at(-1), ['Kiểm tra', visibility]);
  }
  const filter = value => nodes(render(), n => n.type === 'comments')[0].props.onFilterChange(value);
  filter('INTERNAL');
  assert.equal(nodes(render(), n => n.type === 'select').length, 0);
  nodes(render(), n => n.type === 'textarea')[0].props.onChange({ target: { value: 'Nội bộ' } });
  filter('CUSTOMER');
  assert.equal(nodes(render(), n => n.type === 'textarea')[0].props.value, '');
  filter('INTERNAL');
  await nodes(render(), n => n.type === 'form')[0].props.onSubmit(event);
  assert.deepEqual(sent.at(-1), ['Nội bộ', 'INTERNAL']);
  filter('ALL');
  assert.equal(nodes(render(), n => n.type === 'select').length, 1);
});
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
  const { default: Panel } = s.tab.load('features/workspace/service-request/ManagerAssessmentStep.tsx', { ...s.imports, './AppliedRequestTerms': { AppliedRequestTerms: 'terms' }, '../service-detail-data': { serviceLabels: {} }, '../workspace-data': { asRow: v => v ?? {} } });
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
  const math = s.tab.load('features/workspace/service-request/dispatch-calendar.ts');
  const calendar = s.tab.load('features/workspace/service-request/DispatchCalendar.tsx', {
    ...s.imports, 'react-router-dom': { Link: 'a' }, './dispatch-calendar': math,
  });
  const { default: Panel } = s.tab.load('features/workspace/service-request/ManagerDispatchStep.tsx', {
    ...s.imports, 'react-router-dom': { Link: 'a' }, '../../../routes/registration-shared': { DirectoryPicker: 'picker' },
    './dispatch-calendar': math, './DispatchCalendar': { DispatchCalendar: 'calendar' }, './use-dispatch-calendar': {
      useDispatchCalendar: (id, excludeId, selection) => ({ ...selection, refresh: () => {}, valid: !!id && math.instant(selection.end) > math.instant(selection.start) }),
    }, './workspace-types': { activeOrderStatuses: 'CREATED,ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD' },
  });
  const props = { request: { ...request, status: 'ACCEPTED' }, order, changed: async () => {} };
  const render = () => s.h.render(Panel, props);
  const choose = id => nodes(render(), n => n.type === 'picker')[0].props.onChange(id);
  const schedule = (start = '09:00', end = '10:00') => nodes(render(), n => n.type === 'calendar')[0].props.change({
    day: '2099-12-14', start: '2099-12-14T' + start, end: end && '2099-12-14T' + end,
  });
  const submit = () => nodes(render(), n => n.type === 'form')[0].props.onSubmit(event);
  return { ...s, props, render, choose, schedule, submit, math, calendar };
}

test('dispatch requires a technician and valid times before a single atomic Vietnam-time command', async () => {
  const s = dispatchSetup();
  s.props.request = { ...request, onsite: true };
  await s.submit();
  assert.equal(nodes(s.render(), n => n.type === 'calendar' || n.props.type === 'checkbox').length, 0);
  s.choose('tech');
  await s.submit();
  s.schedule('09:00', ''); await s.submit();
  s.schedule('09:00', '08:00'); await s.submit();
  assert.equal(s.calls.length, 0);
  s.schedule(); s.choose(''); await s.submit();
  assert.equal(s.calls.length, 0);
  s.choose('tech'); await s.submit();
  const posts = s.calls.filter(c => c.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, '/work-orders/quick-dispatch');
  assert.equal(posts[0].body.serviceRequestId, 'sr');
  assert.equal(posts[0].body.type, 'REPAIR');
  assert.equal(posts[0].body.technicianId, 'tech');
  assert.equal(posts[0].body.scheduledStart, '2099-12-14T02:00:00.000Z');
  assert.equal(posts[0].body.scheduledEnd, '2099-12-14T03:00:00.000Z');
});

test('dispatch preflight prevents duplicate orders and refuses to write on lookup failure', async () => {
  for (const failure of [false, true]) {
    const s = dispatchSetup(); s.api.workorders = async (path, options) => { s.calls.push({ path, ...options }); if (failure) throw Error('offline'); return { items: [{ id: 'existing', workOrderNo: 'WO-02', allowedActions: [] }] }; };
    s.choose('tech'); s.schedule(); await s.submit();
    assert.equal(s.calls.length, 1);
    assert.equal(s.calls.filter(c => c.method === 'POST').length, 0);
  }
});

test('a conflict refreshes the calendar and retry creates no intermediate unassigned order', async () => {
  const s = dispatchSetup();
  let failed = false;
  s.api.workorders = async (path, options) => {
    s.calls.push({ path, ...options });
    if (path.includes('?')) return { items: [] };
    if (!failed) { failed = true; throw new s.tab.client.ApiError(409, 'TECHNICIAN_SCHEDULE_CONFLICT', 'Trùng lịch'); }
    return { status: 'ASSIGNED', allowedActions: [] };
  };
  s.choose('tech'); s.schedule(); await s.submit();
  s.choose('replacement'); await s.submit();
  const posts = s.calls.filter(c => c.method === 'POST');
  assert.deepEqual(posts.map(c => c.path), ['/work-orders/quick-dispatch', '/work-orders/quick-dispatch']);
  assert.equal(posts[1].body.technicianId, 'replacement');
});

test('inspection and existing order assignment both include a schedule', async () => {
  const s = dispatchSetup(); s.props.inspection = true;
  s.choose('tech'); s.schedule(); await s.submit();
  assert.equal(s.calls.find(c => c.method === 'POST').body.type, 'INSPECTION');
  const a = dispatchSetup({ id: 'existing', status: 'CREATED', allowedActions: ['assign'] });
  a.choose('tech'); a.schedule(); await a.submit();
  const sent = a.calls.find(c => c.method === 'POST');
  assert.equal(sent.path, '/work-orders/existing/assign');
  assert.equal(sent.body.scheduledEnd, '2099-12-14T03:00:00.000Z');
});

test('calendar fetches every page, includes overnight visits and marks month days Monday first', async () => {
  const { math } = dispatchSetup();
  const visits = [
    { id: '1', type: 'REPAIR', scheduledStart: '2026-12-22T23:00+07:00', scheduledEnd: '2026-12-23T01:00+07:00' },
    { id: '2', type: 'MAINTENANCE', scheduledStart: '2026-12-23T16:00+07:00', scheduledEnd: '2026-12-24T00:00+07:00' },
  ];
  let page = 0;
  const rows = await math.loadVisits('tech', async () => ({ items: [visits[page++]], total: 2 }), () => false);
  assert.equal(page, 2);
  const days = math.monthDays('2026-12-23', false, rows);
  assert.equal(days.length, 35);
  assert.equal(days[0].date, '2026-11-30');
  const week = math.monthDays('2026-12-23', true, rows);
  assert.equal(week.length, 7);
  assert.deepEqual([...week[2].kinds], ['repair', 'maintenance']);
  assert.equal(week[3].kinds.size, 0);
  const timeline = start => math.calendar(rows, '2026-12-23', math.instant('2026-12-23T' + start), math.instant('2026-12-23T16:00'));
  assert.equal(timeline('01:00').conflict, false);
  assert.equal(timeline('00:45').conflict, true);
  assert.equal(timeline('00:45').slots.length, 3);
  assert.equal(math.calendar(rows, '2026-12-21', math.instant('2026-12-21T20:00'), math.instant('2026-12-23T02:00')).conflict, true);
});

test('month picker supports browsing, collapsing, choosing a day and calculating the end time', () => {
  const { h, calendar, math } = dispatchSetup();
  let choice = { day: '2026-12-23', start: '', end: '' };
  const props = () => ({
    state: { ...choice, now: math.instant("2026-12-22T09:00"), visits: [], ...math.calendar([], choice.day, math.instant(choice.start), math.instant(choice.end)) },
    change: next => { choice = next; },
  });
  const render = () => h.render(calendar.DispatchCalendar, props());
  assert.equal(nodes(render(), n => n.props.to?.startsWith('/app/work-orders?')).length, 0);
  const month = () => h.render(() => {
    const current = nodes(calendar.DispatchCalendar(props()), n => typeof n.type === 'function')[0];
    return current.type(current.props);
  });
  const dates = () => nodes(month(), n => n.props['aria-pressed'] !== undefined);
  assert.equal(dates().length, 35);
  nodes(month(), n => n.props['aria-label'] === 'Tháng sau')[0].props.onClick();
  assert.ok(dates().some(n => n.props['aria-label'] === '15/01/2027'));
  nodes(month(), n => n.props['aria-label'] === '15/01/2027')[0].props.onClick();
  assert.equal(choice.day, '2027-01-15');
  nodes(month(), n => n.props.children === 'Thu gọn')[0].props.onClick();
  assert.equal(dates().length, 7);
  nodes(render(), n => n.props.type === 'time')[0].props.onChange({ target: { value: '23:30' } });
  assert.equal(choice.end, '2027-01-16T00:30');
  nodes(render(), n => n.type === 'select')[0].props.onChange({ target: { value: '120' } });
  assert.equal(choice.end, '2027-01-16T01:30');
});

test('calendar blocks submission when loading, overlapping or offline and excludes the current order', async () => {
  const { h, tab, imports, math, api } = dispatchSetup();
  const { useDispatchCalendar } = tab.load('features/workspace/service-request/use-dispatch-calendar.ts', {
    ...imports, './dispatch-calendar': math,
  }, { window: { setInterval() {}, clearInterval() {} } });
  api.workorders = async () => ({ total: 1, items: [{ id: 'other', scheduledStart: '2099-12-23T01:00Z', scheduledEnd: '2099-12-23T02:00Z' }] });
  const render = (id, exclude) => h.render(() => useDispatchCalendar(id, exclude, {
    day: '2099-12-23', start: '2099-12-23T08:00', end: '2099-12-23T09:00',
  }));
  assert.equal(render('tech').valid, false);
  await settle();
  assert.equal(render('tech').conflict, true);
  assert.equal(render('tech').valid, false);
  assert.equal(render('tech', 'other').valid, true);
  api.workorders = async () => { throw Error('offline'); };
  assert.equal(render('replacement').valid, false);
  await settle();
  assert.equal(render('replacement').failed, true);
  assert.equal(render('replacement').valid, false);
});

test('choosing a marked date shows every job on that day ordered by start time', () => {
  const { h, calendar, math } = dispatchSetup();
  const visits = [19, 14].map(hour => ({
    id: String(hour), workOrderNo: 'WO-' + hour, type: 'REPAIR', title: 'Kiểm tra',
    scheduledStart: '2026-12-27T' + hour + ':00+07:00', scheduledEnd: '2026-12-27T' + (hour + 1) + ':30+07:00',
  }));
  let day = '2026-12-28';
  const props = () => ({
    state: { day, now: math.instant('2026-12-27T17:59'), visits, start: '', end: '', ...math.calendar(visits, day, NaN, NaN) },
    change: next => { day = next.day; },
  });
  const draw = () => h.render(() => {
    const content = calendar.DispatchCalendar(props());
    const picker = nodes(content, n => typeof n.type === 'function')[0];
    return [picker.type(picker.props), content];
  });
  const tree = draw();
  assert.equal(nodes(tree, n => n.props.role === 'listitem').length, 0);
  const date = nodes(tree, n => n.props['aria-label']?.startsWith('27/12/2026'))[0];
  assert.equal(nodes(date, n => n.type === 'i' && n.props['data-kind'] === 'repair').length, 1);
  date.props.onClick();
  const jobs = nodes(draw(), n => n.props.role === 'listitem');
  assert.deepEqual(jobs.map(job => nodes(job, n => n.type === 'strong')[0].props.children), ['14:00 – 15:30', '19:00 – 20:30']);
});

test('time buttons offer only future starts that fit the selected duration and keep adjacent visits valid', () => {
  const { h, calendar, math } = dispatchSetup();
  const day = '2026-12-27';
  const visits = [14, 19].map(hour => ({
    id: String(hour), type: 'REPAIR', title: 'Sửa chữa',
    scheduledStart: day + 'T' + hour + ':00+07:00', scheduledEnd: day + 'T' + (hour + 1) + ':30+07:00',
  }));
  let choice = { day, start: '', end: '' };
  const draw = () => h.render(calendar.DispatchCalendar, {
    state: { ...choice, visits, now: math.instant(day + 'T17:59'),
      ...math.calendar(visits, day, math.instant(choice.start), math.instant(choice.end)) },
    change: next => { choice = next; },
  });
  const options = () => nodes(draw(), n => n.type === 'button' && n.props['aria-pressed'] !== undefined);
  assert.deepEqual(options().map(n => n.props.children), ['18:00', '20:30', '21:30', '22:30']);
  options()[0].props.onClick();
  assert.equal(choice.start, day + 'T18:00');
  assert.equal(choice.end, day + 'T19:00');
  assert.equal(options()[0].props['aria-pressed'], true);
  nodes(draw(), n => n.type === 'select')[0].props.onChange({ target: { value: '120' } });
  assert.deepEqual(options().map(n => n.props.children), ['20:30', '21:30']);
  options()[0].props.onClick();
  assert.equal(choice.end, day + 'T22:30');
});

test('manager lists freeform questions and the customer sends only changed, nonempty answers', async () => {
  const tab = webTab(), h = hooks(), sent = [];
  const { InfoQuestions, RequestInformation } = tab.load('features/workspace/service-request/RequestInformation.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, 'lucide-react': { ImagePlus: 'icon', X: 'icon', Plus: 'icon' },
    '../../../api/client': { api: {} },
  });
  const form = () => h.render(InfoQuestions, { start: 1, send: reason => sent.push(reason) });
  nodes(form(), n => n.type === 'input')[0].props.onChange({ target: { value: 'Mã lỗi?' } });
  nodes(form(), n => n.type === 'button' && n.props.className === 'info-add')[0].props.onClick();
  nodes(form(), n => n.type === 'input')[1].props.onChange({ target: { value: 'Thời điểm?' } });
  nodes(form(), n => n.type === 'form')[0].props.onSubmit(event);
  assert.equal(sent[0], 'Mã lỗi?\nThời điểm?');
  h.unmount();
  const customer = h;
  const info = { items: [{ id: 'a', prompt: 'Máy?', answer: 'A' }, { id: 'b', prompt: 'Mã lỗi?' }, { id: 'c', prompt: 'Thời điểm?' }] };
  const render = () => customer.render(RequestInformation, { requestId: 'sr', info, onSubmit: answers => sent.push(answers) });
  assert.equal(nodes(render(), n => n.type === 'button')[0].props.disabled, true);
  nodes(render(), n => n.type === 'textarea')[1].props.onChange({ target: { value: ' E12 ' } });
  nodes(render(), n => n.type === 'button')[0].props.onClick();
  assert.deepEqual(JSON.parse(JSON.stringify(sent[1])), [{ itemId: 'b', answer: 'E12' }]);
  assert.equal(nodes(customer.render(RequestInformation, { info }), n => n.type === 'textarea').length, 0);
});

test('a photo can be the entire answer, stays on its question and can be removed before sending', async () => {
  const tab = webTab(), h = hooks(), sent = [];
  const { RequestInformation } = tab.load('features/workspace/service-request/RequestInformation.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, 'lucide-react': { ImagePlus: 'icon', X: 'icon', Plus: 'icon' },
    '../../../api/client': { api: {} },
  });
  const info = { items: [{ id: 'a', prompt: 'Mã lỗi?' }, { id: 'b', prompt: 'Ảnh?' }] };
  const render = () => h.render(RequestInformation, { requestId: 'sr', info, onSubmit: answers => sent.push(answers) });
  const upload = files => nodes(render(), n => n.type === 'input')[1].props.onChange({ currentTarget: { files } });
  const send = () => nodes(render(), n => n.type === 'button')[0];
  const file = { type: 'image/jpeg', size: 100, name: 'image.jpg' };
  upload([{ ...file, size: 5242881 }]);
  assert.ok(send().props.disabled);
  upload([file, file, file, file]);
  assert.ok(send().props.disabled);
  upload([file]);
  assert.equal(send().props.disabled, false);
  nodes(render(), n => n.props?.source === file)[0].props.remove();
  assert.ok(send().props.disabled);
  upload([file]);
  await send().props.onClick();
  assert.equal(sent[0].length, 1);
  assert.equal(sent[0][0].itemId, 'b');
  assert.equal(sent[0][0].files[0], file);
  assert.equal(sent[0][0].answer, undefined);
  info.items[1].photoIds = ['img'];
  const manager = h.render(RequestInformation, { info, requestId: 'sr' });
  assert.equal(nodes(manager, n => n.props?.source === '/service-requests/sr/info-photos/img').length, 1);
  assert.equal(nodes(manager, n => n.type === 'input').length, 0);
});

test('published results stay hidden when empty, and show only download actions when available', async () => {
  const tab = webTab(), h = hooks();
  const { AttachmentsPanel } = tab.load('features/attachments/AttachmentsPanel.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx,
    '../../auth/session': { getSessionGeneration: () => 1, useSession: () => ({ profile: { roles: ['CUSTOMER_ADMIN'] } }) },
    '../../api/client': { api: { requestsLive: async path => path.includes('/empty/')
      ? { total: 0, items: [] }
      : { total: 1, items: [{ id: '1', fileName: 'report.pdf', mimeType: 'application/pdf', sizeBytes: 4096 }] } } },
  });
  const render = requestId => h.render(AttachmentsPanel, { kind: 'SERVICE_REQUEST_RESULT', requestId, standalone: true });
  render('empty');
  await settle();
  assert.equal(render('empty'), null);
  render('published');
  await settle();
  const result = render('published');
  assert.equal(nodes(result, n => n.type === 'input').length, 0);
  const actions = nodes(result, n => n.type === 'button');
  assert.equal(actions.length, 1);
  assert.equal(actions[0].props.children, 'Tải xuống');
  assert.match(JSON.stringify(result), /report.pdf/);
});
