import test from 'node:test'
import assert from 'node:assert/strict'
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs'
import { draftHook } from './helpers/draft.mjs'

const tab = webTab(() => { throw new Error('Unexpected network call') })
const lines = tab.load('features/inventory/estimate-part-lines.ts')
const part = {
  id: 'part-1', sku: 'FLT-01', name: 'Lọc gió', unit: 'cái', status: 'ACTIVE',
  allowFractional: false, standardPrice: '150000.00', pricingVersion: 3,
}
const plain = (value) => JSON.parse(JSON.stringify(value))

test('PART lines take the catalogue standard price and send it only as a check', () => {
  const picked = lines.lineFromPart(lines.changeLineType(lines.blankLine(), 'PART'), part)
  assert.deepEqual(plain(picked), {
    itemType: 'PART', description: 'FLT-01 · Lọc gió', quantity: '1', unitPrice: '150000.00',
    partId: 'part-1', partSku: 'FLT-01', partUnit: 'cái', allowFractional: false,
  })
  assert.deepEqual(plain(lines.estimateLineBody({ ...picked, quantity: '2' })), {
    itemType: 'PART', partId: 'part-1', quantity: '2', unitPrice: '150000.00',
  })
  assert.equal(lines.lineFromPart({ ...picked, quantity: '1.5' }, part).quantity, '2')
  assert.match(lines.partLineProblem({ itemType: 'PART', description: 'Lọc cũ', quantity: '1', unitPrice: '1' }), /danh mục kho/)
  assert.equal(lines.partLineProblem(picked), null)
  const labor = lines.changeLineType(picked, 'LABOR')
  assert.deepEqual(plain(labor), { itemType: 'LABOR', description: '', quantity: '1', unitPrice: '0' })
  assert.deepEqual(plain(lines.estimateLineBody({ ...labor, description: '  Công  ', unitPrice: '5' })), {
    itemType: 'LABOR', description: 'Công', quantity: '1', unitPrice: '5',
  })
})

test('an edited draft adopts new standard prices and flags unavailable parts', () => {
  const draft = [
    { itemType: 'PART', description: 'FLT-01 · Lọc gió', quantity: '2', unitPrice: '150000.00', partId: 'part-1' },
    { itemType: 'PART', description: 'OLD · Cũ', quantity: '1', unitPrice: '10.00', partId: 'part-2' },
    { itemType: 'LABOR', description: 'Công', quantity: '1', unitPrice: '5' },
  ]
  const refreshed = lines.refreshLinePrices(draft, [
    { ...part, standardPrice: '175000.00' },
    { ...part, id: 'part-2', standardPrice: null },
  ])
  assert.equal(refreshed.changed, 1)
  assert.equal(refreshed.unavailable, 1)
  assert.equal(refreshed.lines[0].unitPrice, '175000.00')
  assert.equal(refreshed.lines[1].unitPrice, '10.00')
  assert.equal(refreshed.lines[2], draft[2])
  const applied = lines.applyPriceChanges(draft, lines.priceChanges([{ partId: 'PART-1', catalogPrice: '160000.00' }, 'junk']))
  assert.equal(applied[0].unitPrice, '160000.00')
  assert.equal(applied[1].unitPrice, '10.00')
})

test('approved parts prefill only what is still worth requesting', () => {
  const total = (partId, approved, open = '0', pending = '0', issued = '0') => ({
    partId, quantityApproved: approved, quantityOpenToFulfill: open, quantityPendingIssue: pending, quantityIssued: issued,
  })
  const line = (partId, status = 'ACTIVE') => ({ partId, part: { sku: partId, name: partId, unit: 'cái', status, allowFractional: false } })
  const result = lines.recommendedRequestLines({
    state: 'APPROVED',
    partTotals: [total('a', '3.00', '1.00'), total('b', '2.00', '0', '1.00', '1.00'), total('c', '1.00')],
    lines: [line('a'), line('a'), line('b'), line('c', 'INACTIVE')],
  })
  assert.deepEqual(plain(result), [{ part: { id: 'a', sku: 'a', name: 'a', unit: 'cái', allowFractional: false }, quantity: '2' }])
  assert.deepEqual(plain(lines.recommendedRequestLines({ state: 'WITHDRAWN', lines: [line('a')] })), [])
})

function estimatePanel(requestsLive) {
  const h = hooks()
  const calls = []
  const session = { ...tab.session, useSession: () => ({ profile: { id: 'manager', tenantId: 'tenant', roles: ['SERVICE_MANAGER'], userType: 'TENANT_STAFF' } }) }
  const { default: EstimatePanel } = tab.load('routes/EstimatePanel.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx,
    '../api/client': { ...tab.client, api: { requestsLive: async (...args) => { calls.push(plain(args)); return requestsLive(...args) } } },
    '../auth/session': session,
    '../features/workspace/service-detail-data': tab.load('features/workspace/service-detail-data.ts'),
    '../features/workspace/use-form-draft': draftHook(tab, h, session),
    '../features/workspace/EstimateReview': { __esModule: true, default: 'estimate-review' },
    '../features/inventory/EstimatePartPicker': { __esModule: true, default: 'estimate-part-picker' },
    '../features/inventory/estimate-part-lines': lines,
  })
  const render = () => h.render(EstimatePanel, { requestId: 'sr-1', allowedActions: ['create-estimate'], openDraft: 1, equipmentModelId: 'model-1', onChange() {} })
  return { calls, render }
}
const form = (tree) => nodes(tree, (n) => n.type === 'form' && n.props.className === 'm2-editor')[0]
const priceInput = (tree) => nodes(tree, (n) => n.type === 'input' && n.props['aria-label'] === 'Đơn giá')[0]

async function choosePart(panel) {
  await settle()
  let tree = panel.render()
  nodes(form(tree), (n) => n.type === 'select')[0].props.onChange({ target: { value: 'PART' } })
  tree = panel.render()
  const picker = nodes(tree, (n) => n.type === 'estimate-part-picker')[0]
  assert.equal(picker.props.modelId, 'model-1')
  assert.equal(picker.props.selectedId, undefined)
  assert.equal(priceInput(tree).props.readOnly, true)
  picker.props.onSelect(part)
  return panel.render()
}

test('the estimate editor quotes a picked part at the fixed standard price', async () => {
  const panel = estimatePanel(async (_path, options) => (options ? {} : []))
  let tree = await choosePart(panel)
  assert.equal(priceInput(tree).props.value, '150000.00')
  assert.equal(priceInput(tree).props.onChange, undefined)
  const quantity = nodes(tree, (n) => n.type === 'input' && n.props['aria-label'] === 'Số lượng')[0]
  assert.equal(quantity.props.step, '1')
  await form(tree).props.onSubmit({ preventDefault() {} })
  await settle()
  assert.deepEqual(panel.calls.find(([, options]) => options), ['/service-requests/sr-1/estimates', {
    method: 'POST',
    body: { currency: 'VND', items: [{ itemType: 'PART', partId: 'part-1', quantity: '1', unitPrice: '150000.00' }] },
  }])
})

test('a PART line without a catalogue part is not submitted', async () => {
  const panel = estimatePanel(async () => [])
  await settle()
  let tree = panel.render()
  nodes(form(tree), (n) => n.type === 'select')[0].props.onChange({ target: { value: 'PART' } })
  tree = panel.render()
  await form(tree).props.onSubmit({ preventDefault() {} })
  tree = panel.render()
  assert.equal(panel.calls.filter(([, options]) => options).length, 0)
  assert.match(nodes(tree, (n) => n.type === 'p' && n.props.role === 'alert').map((n) => n.props.children).join(' '), /danh mục kho/)
})

test('a changed standard price on save refreshes the line instead of keeping the stale price', async () => {
  const panel = estimatePanel(async (_path, options) => {
    if (!options) return []
    throw new tab.client.ApiError(409, 'ESTIMATE_PART_PRICE_CHANGED', 'Giá chuẩn đã thay đổi',
      [{ partId: 'part-1', sku: 'FLT-01', estimatePrice: '150000.00', catalogPrice: '175000.00' }])
  })
  let tree = await choosePart(panel)
  await form(tree).props.onSubmit({ preventDefault() {} })
  await settle()
  tree = panel.render()
  assert.equal(priceInput(tree).props.value, '175000.00')
  assert.ok(nodes(tree, (n) => n.type === 'p' && n.props.role === 'status')
    .some((n) => String(n.props.children).includes('Giá chuẩn vừa thay đổi')))
})

test('the part picker searches compatible parts and cannot pick a part without a standard price', async () => {
  const h = hooks()
  const calls = []
  const { default: Picker } = tab.load('features/inventory/EstimatePartPicker.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx,
    '../../api/client': { api: { inventory: async (path) => {
      calls.push(path)
      return path.startsWith('/stocks')
        ? { items: [{ quantityAvailable: '2.00' }, { quantityAvailable: '1.00' }] }
        : { items: [part, { ...part, id: 'part-2', sku: 'NO-PRICE', standardPrice: null }] }
    } } },
    './estimate-part-lines': lines,
    './prices': tab.load('features/inventory/prices.ts'),
  })
  const picked = []
  const render = (selectedId) => h.render(Picker, { modelId: 'model-1', selectedId, selectedLabel: 'FLT-01 · Lọc gió', unit: 'cái', onSelect: (p) => picked.push(p.id) })
  render()
  await settle()
  let tree = render()
  assert.deepEqual(calls, ['/parts?status=ACTIVE&pageSize=20&compatibleModelId=model-1'])
  const buttons = nodes(tree, (n) => n.type === 'button' && n.props['aria-pressed'] !== undefined)
  assert.deepEqual(buttons.map((b) => b.props.disabled), [false, true])
  buttons[0].props.onClick()
  assert.deepEqual(picked, ['part-1'])
  let prevented = false
  nodes(tree, (n) => n.type === 'input' && n.props.type === 'search')[0].props.onKeyDown({ key: 'Enter', preventDefault: () => { prevented = true } })
  assert.equal(prevented, true)
  render('part-1')
  await settle()
  tree = render('part-1')
  assert.ok(calls.includes('/stocks?partId=part-1&pageSize=50'))
  assert.ok(nodes(tree, (n) => n.type === 'small').some((n) => String(n.props.children).includes('3 cái')))
})
