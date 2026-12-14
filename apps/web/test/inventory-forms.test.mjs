import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs'

function inventoryPages(tab, h, overrides = {}) {
  return tab.load('features/inventory/InventoryPages.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'link' },
    'lucide-react': { Search: 'icon', Plus: 'icon' },
    '../workspace/WorkspaceUI': { PageHeading: 'page-heading', DataState: ({ children }) => children, Pagination: 'pagination', EmptyState: 'empty-state' },
    '../workspace/TableToolbar': { default: 'table-toolbar' },
    '../../components/Badges': { StatusBadge: 'badge' }, './inventory-parts.css': {},
    '../../components/PageTitle': { PageTitle: 'page-title' },
    '../../api/client': tab.client, '../../auth/session': tab.session, './stock-mutation': tab.stock,
    '../../display-names': tab.load('display-names.ts'),
    '../workspace/ui-values': tab.load('features/workspace/ui-values.ts'),
    './WarehouseOperations': { WarehouseDesk: 'warehouse-desk', WarehouseAssignmentPanel: 'assignment-panel', WarehouseSupport:'support-panel',WarehouseTabs:'warehouse-tabs',StockLocationActions:'location-actions',QuarantinePanel:'quarantine-panel' }, './PartRequests':{PartRequestQueue:'part-request-queue'}, './PartCatalogDetails':{PartCatalogDetails:'part-details'}, './WarehouseReceipt': { WarehouseReceipt: 'warehouse-receipt' },
     './StockPositions': { PositionSummary: 'position-summary' },
     './stock-position-data': tab.load('features/inventory/stock-position-data.ts'),
    './InventoryDialog': { InventoryDialog: 'inventory-dialog', RequiredMark: 'required-mark' },
    '../workspace/ServiceDetailUI': { ServiceCard: 'service-card', ServiceFacts: 'service-facts' },
    '../workspace/workspace-data': { useWorkspaceData: () => ({ data: undefined, loading: false }) },
    './PartPricing': { PartPricing: 'part-pricing' },
    './prices': tab.load('features/inventory/prices.ts'),
    ...overrides,
  })
}

const transactionPage = (tab, h) => inventoryPages(tab, h).InventoryTransactionsPage

test('warehouse model filter follows manufacturer and category, then applies and clears the model', async () => {
  const warehouseId = 'warehouse-1'
  const warehousePath = `/warehouses/${warehouseId}`
  const catalogModels = []
  const stockQueries = []
  const tab = webTab((url) => {
    const parsed = new URL(url, 'http://localhost')
    if (parsed.pathname.endsWith('/equipment-models')) {
      catalogModels.push(parsed.searchParams)
      const page = Number(parsed.searchParams.get('page'))
      return Response.json({
        items: [{ id: `model-${page}`, name: `Model ${page}`, modelCode: `M-${page}` }],
        total: 101, page, pageSize: 100,
      })
    }
    stockQueries.push(parsed.searchParams)
    return Response.json({ items: [], total: 0, page: 1, pageSize: 20 })
  })
  const h = hooks()
  const directory = {
    [warehousePath]: { id: warehouseId, name: 'Kho chính', status: 'ACTIVE' },
    [`${warehousePath}/stock-groups`]: ['Lọc nước', 'Linh kiện điện'],
    '/equipment-catalog/manufacturers': [{ id: 'brand-1', name: 'Hãng A' }, { id: 'brand-2', name: 'Hãng B' }],
    '/equipment-catalog/categories?manufacturerId=brand-1': [{ id: 'type-1', name: 'Máy lọc nước' }, { id: 'type-2', name: 'Máy nước nóng' }],
    '/equipment-catalog/categories?manufacturerId=brand-2': [{ id: 'type-3', name: 'Điều hòa' }],
  }
  const { InventoryWarehousePage } = inventoryPages(tab, h, {
    'react-router-dom': {
      Link: 'link',
      useParams: () => ({ warehouseId }),
      useSearchParams: () => [new URLSearchParams(), () => {}],
    },
    '../workspace/workspace-data': {
      useWorkspaceData: (_area, path) => ({ data: directory[path], loading: false }),
    },
  })
  const route = h.render(InventoryWarehousePage)
  const render = () => h.render(route.type, route.props)
  let tree = render()
  const select = (name) => {
    const label = nodes(tree, node => node.type === 'label' && node.props.children[0] === name)[0]
    return nodes(label, node => node.type === 'select')[0]
  }
  const change = (name, value) => {
    select(name).props.onChange({ target: { value } })
    tree = render()
  }
  const options = (name) => nodes(select(name), node => node.type === 'option').map(node => node.props.value)
  assert.deepEqual(options('Nhóm phụ tùng'), ['', 'Linh kiện điện', 'Lọc nước'])
  assert.equal(select('Loại thiết bị').props.disabled, true)
  assert.equal(select('Model').props.disabled, true)
  change('Nhóm phụ tùng', 'Lọc nước')
  change('Hãng sản xuất', 'brand-1')
  assert.deepEqual(options('Loại thiết bị'), ['', 'type-1', 'type-2'])
  change('Loại thiết bị', 'type-1')
  await settle(); tree = render()
  assert.deepEqual(catalogModels.map(params => params.get('page')), ['1', '2'])
  assert.ok(catalogModels.every(params => params.get('manufacturerId') === 'brand-1' && params.get('categoryId') === 'type-1'))
  assert.deepEqual(options('Model'), ['', 'model-1', 'model-2'])
  change('Model', 'model-2')
  assert.equal(stockQueries.at(-1).get('compatibleModelId'), 'model-2')
  assert.equal(stockQueries.at(-1).get('groupName'), 'Lọc nước')
  change('Loại thiết bị', 'type-2')
  assert.equal(select('Model').props.value, '')
  assert.equal(stockQueries.at(-1).get('compatibleModelId'), null)
  await settle(); tree = render()
  change('Hãng sản xuất', 'brand-2')
  assert.equal(select('Loại thiết bị').props.value, '')
  assert.equal(select('Model').props.value, '')
  assert.deepEqual(options('Loại thiết bị'), ['', 'type-3'])
  h.unmount()
})

test('transaction form opens on demand, preserves canceled draft and stays open on rejection until saved', async () => {
  const posts = []
  let rejectPost = true
  const tab = webTab((url, options) => {
    if (options.method === 'POST') {
      posts.push(JSON.parse(options.body))
      return rejectPost
        ? Response.json({ code: 'INVALID_REFERENCE', message: 'Kiểm tra kho đã chọn.' }, { status: 422 })
        : Response.json({ id: 'created' })
    }
    return Response.json({ items: [], total: 0, page: 1, pageSize: 20 })
  })
  const h = hooks()
  const Page = transactionPage(tab, h)
  let tree = h.render(Page)
  await settle(); tree = h.render(Page)
  const heading = () => nodes(tree, node => node.type === 'page-heading')[0]
  const open = () => { heading().props.actions.props.onClick(); tree = h.render(Page) }
  assert.equal(heading().props.actions.props['aria-expanded'], false)
  assert.equal(nodes(tree, node => node.type === 'form').length, 0)
  open()
  const transactionForm = nodes(tree, node => node.type === 'fieldset')[0]
  assert.equal(nodes(transactionForm, node => node.type === 'option' && node.props.value === 'RECEIVE').length, 0)
  const change = (label, value) => {
    const parent = nodes(tree, node => node.type === 'label' && node.props.children[0] === label)[0]
    nodes(parent, node => ['input', 'select'].includes(node.type))[0].props.onChange({ target: { value } })
    tree = h.render(Page)
  }
  change('Kho', 'warehouse-1'); change('Phụ tùng', 'part-1')
  change('Số lượng', '2'); change('Ghi chú', 'Nhập bổ sung')
  nodes(tree, node => node.type === 'button' && node.props.children === 'Hủy')[0].props.onClick()
  tree = h.render(Page)
  assert.equal(posts.length, 0)
  assert.equal(nodes(tree, node => node.type === 'form').length, 0)
  open()
  assert.equal(heading().props.actions.props['aria-expanded'], true)
  const submit = async () => {
    nodes(tree, node => node.type === 'form')[0].props.onSubmit({ preventDefault() {} })
    await settle(); tree = h.render(Page)
  }
  await submit()
  assert.equal(posts.length, 1)
  assert.equal(posts[0].quantity, '2')
  assert.equal(posts[0].note, 'Nhập bổ sung')
  assert.equal(nodes(tree, node => node.type === 'fieldset').length, 1)
  assert.ok(nodes(tree, node => node.props?.role === 'alert').length)
  rejectPost = false
  await submit()
  assert.equal(posts.length, 2)
  assert.equal(nodes(tree, node => node.type === 'form').length, 0)
  assert.equal(heading().props.actions.props['aria-expanded'], false)
  h.unmount()
})

test('restored uncertain transaction opens the locked form and cannot be hidden by cancel', async () => {
  const tab = webTab((url, options) => {
    if (options.method === 'POST') throw new TypeError('response lost')
    return Response.json({ items: [], total: 0, page: 1, pageSize: 20 })
  })
  const mutation = new tab.stock.StockMutation(JSON.stringify(['tenant', 'staff']), tab.session.getSessionGeneration())
  await assert.rejects(mutation.execute({
    mode: 'RECEIVE', path: '/stock-transactions/receive',
    body: { warehouseId: 'warehouse-1', partId: 'part-1', quantity: '2', note: 'Nhập bổ sung' },
  }))
  const h = hooks()
  const Page = transactionPage(tab, h)
  const tree = h.render(Page)
  assert.equal(nodes(tree, node => node.type === 'page-heading')[0].props.actions.props['aria-expanded'], true)
  assert.equal(nodes(tree, node => node.type === 'fieldset')[0].props.disabled, true)
  assert.equal(nodes(tree, node => node.type === 'button' && node.props.children === 'Hủy')[0].props.disabled, true)
  assert.equal(nodes(tree, node => node.type === 'section' && node.props['aria-label'] === 'Giao dịch chưa xác nhận').length, 1)
  h.unmount()
})

test('warehouse creation preserves the canceled draft and refreshes the list after saving', async () => {
  const posts = []
  let completePost
  let listReads = 0
  const tab = webTab((url, options) => {
    if (options.method === 'POST') {
      posts.push({ url, body: JSON.parse(options.body) })
      return new Promise(resolve => { completePost = () => resolve(Response.json({ id: 'created' })) })
    }
    if (url.includes('/warehouses?')) listReads++
    return Response.json({ items: [], total: 0, page: 1, pageSize: 20 })
  })
  tab.session.useSession = () => ({profile:{id:'admin',tenantId:'tenant',roles:['TENANT_ADMIN'],userType:'TENANT_STAFF'}})
  const h = hooks()
  const { InventoryWarehousesPage } = tab.load('features/inventory/InventoryPages.tsx', {
    'lucide-react': { RefreshCw: 'icon', MapPin: 'icon', Package: 'icon' },
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'link' },
    '../workspace/WorkspaceUI': { PageHeading: 'page-heading', DataState: ({ children }) => children, Pagination: 'pagination', EmptyState: 'empty-state' },
    '../workspace/TableToolbar': { default: 'table-toolbar' },
    '../../components/Badges': { StatusBadge: 'badge' }, './inventory-parts.css': {},
    '../../components/PageTitle': { PageTitle: 'page-title' },
    '../../api/client': tab.client, '../../auth/session': tab.session, './stock-mutation': tab.stock,
    '../../display-names': tab.load('display-names.ts'),
    '../workspace/ui-values': tab.load('features/workspace/ui-values.ts'),
    './WarehouseOperations': { WarehouseDesk: 'warehouse-desk', WarehouseAssignmentPanel: 'assignment-panel', WarehouseSupport:'support-panel',WarehouseTabs:'warehouse-tabs',StockLocationActions:'location-actions',QuarantinePanel:'quarantine-panel' }, './PartRequests':{PartRequestQueue:'part-request-queue'}, './PartCatalogDetails':{PartCatalogDetails:'part-details'}, './WarehouseReceipt': { WarehouseReceipt: 'warehouse-receipt' },
     './StockPositions': { PositionSummary: 'position-summary' },
     './stock-position-data': tab.load('features/inventory/stock-position-data.ts'),
    './InventoryDialog': { InventoryDialog: 'inventory-dialog', RequiredMark: 'required-mark' },
    '../workspace/ServiceDetailUI': { ServiceCard: 'service-card', ServiceFacts: 'service-facts' },
    '../workspace/workspace-data': { useWorkspaceData: () => ({ data: undefined, loading: false }) },
    './PartPricing': { PartPricing: 'part-pricing' },
  })
  let tree = h.render(InventoryWarehousesPage)
  await settle(); tree = h.render(InventoryWarehousesPage)
  const open = () => {
    nodes(tree, node => node.type === 'page-heading')[0].props.actions.props.onClick()
    tree = h.render(InventoryWarehousesPage)
  }
  const change = (field, value) => {
    const form = nodes(tree, node => node.type === 'form')[0]
    const controls = nodes(form, node => ['input', 'select', 'textarea'].includes(node.type))
    controls[field].props.onChange({ target: { value } })
    tree = h.render(InventoryWarehousesPage)
  }
  open()
  change(0, 'branch-1'); change(1, 'KHO-02'); change(2, 'Kho phụ tùng'); change(3, 'Đà Nẵng')
  nodes(tree, node => node.type === 'button' && node.props.children === 'Hủy')[0].props.onClick()
  tree = h.render(InventoryWarehousesPage)
  assert.equal(posts.length, 0)
  assert.equal(nodes(tree, node => node.type === 'fieldset').length, 0)
  open()
  const readsBeforeSave = listReads
  const submit = nodes(tree, node => node.type === 'form')[0].props.onSubmit
  submit({ preventDefault() {} })
  submit({ preventDefault() {} })
  await settle(); tree = h.render(InventoryWarehousesPage)
  assert.equal(nodes(tree, node => node.type === 'fieldset')[0].props.disabled, true)
  assert.equal(nodes(tree, node => node.type === 'button' && node.props.children === 'Hủy')[0].props.disabled, true)
  assert.equal(posts.length, 1)
  assert.ok(posts[0].url.endsWith('/warehouses'))
  assert.deepEqual(posts[0].body, { branchId: 'branch-1', code: 'KHO-02', name: 'Kho phụ tùng', address: 'Đà Nẵng' })
  completePost()
  await settle(); tree = h.render(InventoryWarehousesPage)
  await settle(); tree = h.render(InventoryWarehousesPage)
  assert.equal(nodes(tree, node => node.type === 'fieldset').length, 0)
  assert.ok(listReads > readsBeforeSave)
  h.unmount()
})

test('warehouse import parses known and new SKUs and reports duplicate or malformed rows', async () => {
  const tab = webTab()
  const { readWarehouseReceipt } = tab.load('features/inventory/warehouse-receipt-data.ts', {
    '../equipment/spreadsheet': tab.load('features/equipment/spreadsheet.ts'),
  })
  const file = new File(['sku,quantity,name,unit,allowFractional,shelf,level\n001,4,,,,A1,2\nNEW,"2,5",Ống dẫn,m,true,B1,1\n001,1,,,,A1,2\nBAD,0,,,,A1,2'], 'nhap-kho.csv')
  const { lines, errors } = await readWarehouseReceipt(file)
  assert.deepEqual(JSON.parse(JSON.stringify(lines)), [
    { shelf:'A1',level:'2',sku: '001', quantity: '4' },
    { shelf:'B1',level:'1',sku: 'NEW', quantity: '2.5', name: 'Ống dẫn', unit: 'm', allowFractional: true },
  ])
  assert.equal(errors[0].row, 4)
  assert.match(errors[0].message, /trùng/)
  assert.equal(errors[1].row, 5)
  assert.match(errors[1].message, /lớn hơn 0/)
})

test('warehouse imports only the confirmed Excel rows and shows server receipt totals in the dialog', async () => {
  const path = '/warehouses/00000000-0000-4000-8000-000000000001/receipts'
  const posts = []
  const response = {
    count: 2,
    receivedOn: '2026-11-28',
    createdPartIds: ['new-id'],
    movements: [
      { id: 'movement-1', partId: 'old-id', quantity: '4.00', partSnapshot: { sku: '001', name: 'Bộ lọc', unit: 'cái' } },
      { id: 'movement-2', partId: 'new-id', quantity: '2.50', partSnapshot: { sku: 'NEW', name: 'Ống dẫn', unit: 'm' } },
    ],
  }
  const tab = webTab((url, options) => {
    posts.push({ url, body: JSON.parse(options.body) })
    if (url.endsWith('/preview')) return Response.json({ rows: [
      { status: 'EXISTING', name: 'Bộ lọc', unit: 'cái' },
      { status: 'NEW', name: 'Ống dẫn', unit: 'm' },
    ] })
    return Response.json(response)
  })
  const spreadsheet = tab.load('features/equipment/spreadsheet.ts')
  const data = tab.load('features/inventory/warehouse-receipt-data.ts', {
    '../equipment/spreadsheet': {
      ...spreadsheet,
      parseXlsxWorkbook: async () => ({
        'Thông tin phiếu': [
          { field: 'receivedOn', value: response.receivedOn },
          { field: 'documentReference', value: 'PN-001' },
        ],
        'Phụ tùng': [
          { sku: '001', quantity: '4', shelf: 'A1', level: '2' },
          { sku: 'NEW', quantity: '2.5', name: 'Ống dẫn', unit: 'm', allowFractional: 'true', shelf: 'B1', level: '1' },
          { sku: 'BAD', quantity: '0', shelf: 'A1', level: '2' },
        ],
      }),
    },
  })
  const h = hooks()
  const { WarehouseReceipt } = tab.load('features/inventory/WarehouseReceipt.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx,
    'lucide-react': { Download: 'icon', FileUp: 'icon' },
    'react-router-dom': { Link: 'link' },
    '../../api/client': tab.client,
    '../../auth/session': tab.session,
    '../equipment/ExcelImportReview': { ExcelImportReview: 'excel-review' },
    '../equipment/spreadsheet': spreadsheet,
    '../equipment/excel-import.css': {},
    './InventoryDialog': { InventoryDialog: 'inventory-dialog' },
    './stock-mutation': tab.stock, './warehouse-receipt-data': data,
  })
  let refreshes = 0
  const props = {
    warehouse: { id: path.split('/')[2], name: 'Kho chính', status: 'ACTIVE' },
    onSaved: () => { refreshes++ },
  }
  const render = () => h.render(WarehouseReceipt, props)
  let tree = render()
  const modal = nodes(tree, node => node.type === 'inventory-dialog')[0]
  modal.props.dialogRef.current = { open: false, showModal() { this.open = true }, close() { this.open = false } }
  const triggers = nodes(tree, node => node.props['aria-haspopup'] === 'dialog')
  assert.equal(triggers.length, 1)
  triggers[0].props.onClick()
  tree = render()
  const fileInput = nodes(tree, node => node.type === 'input' && node.props.type === 'file')[0]
  fileInput.props.onChange({ target: { files: [new File(['xlsx'], 'phu-tung.xlsx')] } })
  await settle(); tree = render()

  const submit = () => nodes(tree, node => node.type === 'form')[0].props.onSubmit({ preventDefault() {} })
  assert.equal(nodes(tree, node => node.props.type === 'submit')[0].props.children, 'Kiểm tra danh sách')
  assert.equal(nodes(tree, node => node.props.type === 'submit')[0].props.disabled, false)
  assert.equal(posts.length, 0)
  submit()
  await settle(); tree = render()
  assert.equal(posts.length, 1)
  assert.ok(posts[0].url.endsWith(`${path}/preview`))
  assert.equal(nodes(tree, node => node.props.type === 'submit')[0].props.disabled, true)
  assert.equal(nodes(tree, node => node.type === 'excel-review')[0].props.rows[2].status, 'Cần sửa')
  submit()
  assert.equal(posts.length, 1)
  nodes(tree, node => node.props.type === 'checkbox')[0].props.onChange({ target: { checked: true } })
  tree = render()
  assert.equal(nodes(tree, node => node.props.type === 'submit')[0].props.disabled, false)
  submit()
  await settle(); tree = render()

  assert.equal(posts.length, 2)
  assert.ok(posts[1].url.endsWith(path))
  assert.equal(posts[1].body.documentReference, 'PN-001')
  assert.deepEqual(posts[1].body.lines.map(line => line.sku), ['001', 'NEW'])
  assert.deepEqual(posts[1].body, posts[0].body)
  assert.equal(refreshes, 1)
  assert.equal(modal.props.dialogRef.current.open, true)
  assert.equal(nodes(tree, node => node.props.type === 'submit').length, 0)
  const result = nodes(tree, node => node.props.result?.count === 2)[0]
  const summary = nodes(result.type(result.props), node => node.type === 'table')[0]
  assert.deepEqual(nodes(summary, node => node.type === 'td').map(node => node.props.children), [2, 1, 1, 1])
  h.unmount()
})

test('warehouse receipt replays the same batch key after losing the response', async () => {
  const keys = [], payloads = []
  let lost = true
  const tab = webTab((_url, options) => {
    keys.push(new Headers(options.headers).get('Idempotency-Key'))
    payloads.push(JSON.parse(options.body))
    if (lost) throw new TypeError('response lost')
    return Response.json({ count: 2 })
  })
  const request = {
    mode: 'RECEIVE_BATCH',
    path: '/warehouses/00000000-0000-4000-8000-000000000001/receipts',
    body: { lines: [{ sku: 'A', quantity: '5' }, { sku: 'B', quantity: '2' }], note: 'Đã nhận' },
  }
  const mutation = new tab.stock.StockMutation('tenant:staff', tab.session.getSessionGeneration(), 'receipts')
  await assert.rejects(mutation.execute(request))
  const restored = new tab.stock.StockMutation('tenant:staff', tab.session.getSessionGeneration(), 'receipts')
  assert.ok(restored.pending)
  lost = false
  assert.equal((await restored.execute()).count, 2)
  assert.ok(keys[0])
  assert.equal(keys[1], keys[0])
  assert.deepEqual(payloads, [request.body, request.body])
  assert.equal(restored.pending, null)
})
