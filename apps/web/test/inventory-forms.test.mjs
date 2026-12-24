import assert from 'node:assert/strict'
import test from 'node:test'
import { hooks, nodes, settle, webTab } from './helpers/web-tab.mjs'

function inventoryPages(tab, h, overrides = {}) {
  return tab.load('features/inventory/InventoryPages.tsx', { './RestockPanel': { RestockPanel:'restock-panel' },
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'link' },
    'lucide-react': { Search: 'icon', Plus: 'icon' },
    '../workspace/WorkspaceUI': { PageHeading: 'page-heading', DataState: ({ children }) => children, Pagination: 'pagination', EmptyState: 'empty-state' },
    '../workspace/TableToolbar': { default: 'table-toolbar' },
    '../../components/Badges': { StatusBadge: 'badge' }, './inventory-parts.css': {},
    '../../components/PageTitle': { PageTitle: 'page-title' },
    '../../api/client': tab.client, '../../auth/session': tab.session, './stock-mutation': tab.stock,
    '../../display-names': tab.load('display-names.ts'),
    '../workspace/ui-values': tab.load('features/workspace/ui-values.ts'),
    './WarehouseOperations': { WarehouseAssignmentPanel: 'assignment-panel', WarehouseSupport:'support-panel',WarehouseTabs:'warehouse-tabs',StockLocationActions:'location-actions',QuarantinePanel:'quarantine-panel' }, './PartRequests':{PartRequestQueue:'part-request-queue'}, './PartCatalogDetails':{PartCatalogDetails:'part-details'}, './WarehouseReceipt': { WarehouseReceipt: 'warehouse-receipt' },
     './stock-model-options': tab.load('features/inventory/stock-model-options.ts', {
       react: h.react, '../../api/client': tab.client, '../../auth/session': tab.session,
     }),
     './StockPositions': { PositionSummary: 'position-summary' },
     './stock-position-data': tab.load('features/inventory/stock-position-data.ts'),
    './InventoryDialog': { InventoryDialog: 'inventory-dialog', RequiredMark: 'required-mark' },
    '../workspace/ServiceDetailUI': { ServiceCard: 'service-card', ServiceFacts: 'service-facts' },
    '../workspace/workspace-data': { useWorkspaceData: () => ({ data: undefined, loading: false }) },
    './PartPricing': { PartPricing: 'part-pricing' },
    './prices': tab.load('features/inventory/prices.ts'),
    ...overrides,
  }, { FormData: Map })
}

test('warehouse directory shows assigned staff and edits only allowed fields for tenant admins', async () => {
  const warehouse = { id: 'w1', name: 'Kho HCM', branchName: 'HCM', code: 'K1', status: 'ACTIVE' }
  const calls = []
  const tab = webTab((url, options) => {
    if (options.method === 'PATCH') calls.push([url, JSON.parse(options.body)])
    return Response.json({ items: [warehouse], total: 1 })
  })
  const h = hooks()
  let admin = true
  tab.session.useSession = () => ({ profile: {roles:[admin ? 'TENANT_ADMIN' : 'SERVICE_MANAGER']} })
  const { InventoryWarehousesPage } = inventoryPages(tab, h, {
    'react-router-dom': { Link: 'link', useSearchParams: () => [new URLSearchParams()] },
    '../workspace/workspace-data': { useWorkspaceData: (_, path) => {
      assert.equal(path, admin ? '/warehouse-assignments' : null)
      return {data: [{id:'a1',warehouseId:'w1',userName:'An'}, {id:'a2',warehouseId:'w2',userName:'Chi'}]}
    } },
  })
  const render = () => h.render(InventoryWarehousesPage)
  render()
  await settle()
  const tree = render()
  assert.equal(nodes(tree,n=>n.type==='assignment-panel').length,0)
  assert.equal(nodes(tree,n=>n.props['data-label']==='Thủ kho')[0].props.children,'An')
  assert.equal(nodes(tree,n=>n.props.title==='Thay đổi thủ kho')[0].props.disabled,false)
  nodes(tree,n=>n.props['aria-label']==='Chỉnh sửa Kho HCM')[0].props.onClick()
  const editor = nodes(render(),n=>n.type?.name==='EditWarehouseDialog')[0]
  const dialog = hooks().render(editor.type,editor.props)
  await nodes(dialog,n=>n.type==='form')[0].props.onSubmit({
    preventDefault(){}, currentTarget:[['name','  Kho mới '],['address',''],['status','ACTIVE'],['code','K2']],
  })
  assert.equal(calls.length,1)
  assert.ok(calls[0][0].endsWith('/warehouses/w1'))
  assert.deepEqual(calls[0][1],{name:'Kho mới',address:null,status:'ACTIVE'})
  render()
  await settle()
  admin = false
  assert.equal(nodes(render(),n=>n.props.title==='Chỉnh sửa thông tin kho'||n.props['data-label']==='Thủ kho').length,0)
  h.unmount()
})

test('keeper handover limits candidates and confirms the displayed assignment', async () => {
  const h = hooks(), calls = []
  const tab = webTab((url, options) => {
    calls.push([url,JSON.parse(options.body)])
    return Response.json({})
  })
  const items = ['old','other','new','inactive','wrong','secondary'].map(id => ({
    id, fullName:id, roles:[id==='wrong'?'TECHNICIAN':'INVENTORY_STAFF'], status:id==='inactive'?'INACTIVE':'ACTIVE',
  }))
  const { WarehouseAssignmentDialog } = tab.load('features/inventory/WarehouseOperations.tsx', {
    react:h.react, 'react/jsx-runtime':h.jsx, 'react-router-dom':{Link:'link'},
    '../../api/client':tab.client, '../../components/Badges':{}, '../../auth/session':tab.session,
    '../workspace/workspace-data':{useWorkspaceData:area => ({data:area==='identity'?{items}:
      items.map(u=>({userId:u.id,isPrimary:u.id!=='secondary'}))})},
    '../workspace/WorkspaceUI':{}, '../workspace/ui-values':{}, './stock-mutation':tab.stock,
    './warehouse-operations.css':{}, 'lucide-react':{}, './InventoryDialog':{InventoryDialog:'dialog'}, './SupportDocumentForm':{},
  })
  let saved = false
  const render = () => h.render(WarehouseAssignmentDialog, {
    warehouse:{id:'w1',name:'Kho A',branchId:'b1'},
    assignments:[{id:'a1',userId:'old',warehouseId:'w1'},{id:'a2',userId:'other',warehouseId:'w2'}],
    saved(){saved=true},
  })
  assert.deepEqual(nodes(render(),n=>n.type==='option').map(n=>n.props.value),['','new'])
  assert.equal(nodes(render(),n=>n.type==='link')[0].props.to,'/app/organization/users?add=staff&staffRole=INVENTORY_STAFF&staffBranch=b1')
  nodes(render(),n=>n.type==='select')[0].props.onChange({target:{value:'new'}})
  nodes(render(),n=>n.type==='input').at(-1).props.onChange({target:{value:'Bàn giao'}})
  await nodes(render(),n=>n.type==='form')[0].props.onSubmit({preventDefault(){}})
  assert.equal(saved,true)
  assert.ok(calls[0][0].endsWith('/warehouse-assignments/new'))
  assert.deepEqual(calls[0][1],{warehouseId:'w1',expectedAssignmentId:'a1',reason:'Bàn giao'})
})

const transactionPage = (tab, h) => inventoryPages(tab, h).InventoryTransactionsPage

test('warehouse detail opens stock by default and accepts dashboard filters', async () => {
  const warehouse = { id: 'warehouse-1', name: 'Kho chính', status: 'ACTIVE' }
  let location = new URLSearchParams()
  const stockQueries = []
  const tab = webTab((url) => {
    stockQueries.push(new URL(url, 'http://localhost').searchParams)
    return Response.json({ items: [], total: 0, page: 1, pageSize: 20 })
  })
  const h = hooks()
  const { InventoryWarehousePage } = inventoryPages(tab, h, {
    'react-router-dom': {
      Link: 'link',
      useLocation: () => ({state:null}),
      useParams: () => ({ warehouseId: warehouse.id }),
      useSearchParams: () => [location, (update) => { location = update(location) }],
    },
    '../workspace/workspace-data': { useWorkspaceData: (_area, path) => ({
      data: path === `/warehouses/${warehouse.id}` ? warehouse : undefined, loading: false,
    }) },
  })
  const route = h.render(InventoryWarehousePage)
  const render = () => h.render(route.type, route.props)
  const find = (tree, type) => nodes(tree, (node) => node.type === type)[0]
  let tree = render()
  assert.equal(find(tree, 'warehouse-tabs').props.active, 'stock')
  assert.ok(find(tree, 'warehouse-receipt'))
  const open = (query) => {
    location = new URLSearchParams(query)
    tree = render()
  }
  open('tab=requests&kind=return&status=OPEN')
  assert.ok(find(tree, 'part-request-queue'))
  assert.equal(find(tree, 'warehouse-receipt'), undefined)
  open('tab=support&supportQueue=incoming&documentId=document-1')
  assert.equal(find(tree, 'support-panel').props.queueFilter.value, 'incoming')
  assert.equal(find(tree, 'support-panel').props.documentId, 'document-1')
  open('tab=support&supportQueue=open')
  assert.equal(find(tree, 'support-panel').props.queueFilter.value, 'open')
  open('tab=quarantine&partId=part-1')
  assert.equal(find(tree, 'quarantine-panel').props.warehouseId, warehouse.id)
  assert.equal(find(tree, 'quarantine-panel').props.partId, 'part-1')
  assert.equal(find(tree, 'part-request-queue'), undefined)
  open('tab=stock&lowStock=true')
  await settle()
  assert.equal(location.get('tab'), 'stock')
  assert.equal(stockQueries.at(-1).get('lowStock'), 'true')
  assert.ok(find(tree, 'warehouse-receipt'))
  h.unmount()
})

test('warehouse filters independently by brand, category and model across catalog pages', async () => {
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
        items: [
          { id: `model-${page}`, name: `Model ${page}`, modelCode: `M-${page}`, manufacturerId: 'brand-1', categoryId: 'type-1' },
          ...(page === 1 ? [{ id: 'model-3', manufacturerId: 'brand-2', categoryId: 'type-3' },
            { id: 'model-4', manufacturerId: 'brand-1', categoryId: 'type-2' }] : []),
        ],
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
    '/equipment-catalog/categories': ['type-1', 'type-2', 'type-3'].map(id => ({ id, name: id })),
    '/equipment-catalog/categories?manufacturerId=brand-1': [{ id: 'type-1', name: 'Máy lọc nước' }, { id: 'type-2', name: 'Máy nước nóng' }],
    '/equipment-catalog/categories?manufacturerId=brand-2': [{ id: 'type-3', name: 'Điều hòa' }],
  }
  const { InventoryWarehousePage } = inventoryPages(tab, h, {
    'react-router-dom': {
      Link: 'link',
      useLocation: () => ({state:null}),
      useParams: () => ({ warehouseId }),
      useSearchParams: () => [new URLSearchParams('tab=stock'), () => {}],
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
  await settle(); tree = render()
  assert.equal(select('Loại thiết bị').props.disabled, false)
  assert.deepEqual(options('Loại thiết bị'), ['', 'type-1', 'type-2', 'type-3'])
  assert.equal(select('Model').props.disabled, false)
  assert.deepEqual(options('Model'), ['', 'model-1', 'model-3', 'model-4', 'model-2'])
  change('Model', 'model-3')
  assert.equal(stockQueries.at(-1).get('compatibleModelId'), 'model-3')
  change('Model', '')
  change('Loại thiết bị', 'type-3')
  assert.deepEqual(options('Model'), ['', 'model-3'])
  assert.equal(stockQueries.at(-1).get('categoryId'), 'type-3')
  assert.equal(stockQueries.at(-1).has('manufacturerId'), false)
  change('Nhóm phụ tùng', 'Lọc nước')
  change('Hãng sản xuất', 'brand-1')
  assert.equal(stockQueries.at(-1).get('manufacturerId'), 'brand-1')
  assert.equal(stockQueries.at(-1).has('categoryId'), false)
  assert.deepEqual(options('Model'), ['', 'model-1', 'model-4', 'model-2'])
  assert.deepEqual(options('Loại thiết bị'), ['', 'type-1', 'type-2'])
  change('Loại thiết bị', 'type-1')
  await settle(); tree = render()
  assert.deepEqual(catalogModels.map(params => params.get('page')), ['1', '2'])
  assert.equal(stockQueries.at(-1).get('manufacturerId'), 'brand-1')
  assert.equal(stockQueries.at(-1).get('categoryId'), 'type-1')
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
    if (url.includes('/branches?')) return Response.json({items:[
      {id:'branch-1', status:'ACTIVE'}, {id:'branch-2',status:'ACTIVE'}, {id:'branch-3',status:'INACTIVE'},
    ],total:3})
    if (url.includes('/warehouses?')) {
      listReads++
      if (url.includes('pageSize=100')) return Response.json({
        items: [url.includes('page=2&') ? {branchId:'branch-2',status:'INACTIVE'} : {branchId:posts.length ? 'branch-1' : 'branch-4',status:'ACTIVE'}],
        total:2,
      })
    }
    return Response.json({ items: [], total: 0, page: 1, pageSize: 20 })
  })
  tab.session.useSession = () => ({profile:{id:'admin',tenantId:'tenant',roles:['TENANT_ADMIN'],userType:'TENANT_STAFF'}})
  const h = hooks()
  const { InventoryWarehousesPage } = tab.load('features/inventory/InventoryPages.tsx', { './RestockPanel': { RestockPanel:'restock-panel' },
    'lucide-react': { RefreshCw: 'icon', MapPin: 'icon', Package: 'icon' },
    react: h.react, 'react/jsx-runtime': h.jsx,
    'react-router-dom': { Link: 'link', useSearchParams: () => [new URLSearchParams()] },
    '../workspace/WorkspaceUI': { PageHeading: 'page-heading', DataState: ({ children }) => children, Pagination: 'pagination', EmptyState: 'empty-state' },
    '../workspace/TableToolbar': { default: 'table-toolbar' },
    '../../components/Badges': { StatusBadge: 'badge' }, './inventory-parts.css': {},
    '../../components/PageTitle': { PageTitle: 'page-title' },
    '../../api/client': tab.client, '../../auth/session': tab.session, './stock-mutation': tab.stock,
    '../../display-names': tab.load('display-names.ts'),
    '../workspace/ui-values': tab.load('features/workspace/ui-values.ts'),
    './WarehouseOperations': { WarehouseDesk: 'warehouse-desk', WarehouseAssignmentPanel: 'assignment-panel', WarehouseSupport:'support-panel',WarehouseTabs:'warehouse-tabs',StockLocationActions:'location-actions',QuarantinePanel:'quarantine-panel' }, './PartRequests':{PartRequestQueue:'part-request-queue'}, './PartCatalogDetails':{PartCatalogDetails:'part-details'}, './WarehouseReceipt': { WarehouseReceipt: 'warehouse-receipt' },
     './stock-model-options': tab.load('features/inventory/stock-model-options.ts', {
       react: h.react, '../../api/client': tab.client, '../../auth/session': tab.session,
     }),
     './StockPositions': { PositionSummary: 'position-summary' },
     './stock-position-data': tab.load('features/inventory/stock-position-data.ts'),
    './InventoryDialog': { InventoryDialog: 'inventory-dialog', RequiredMark: 'required-mark' },
    '../workspace/ServiceDetailUI': { ServiceCard: 'service-card', ServiceFacts: 'service-facts' },
    '../workspace/workspace-data': { useWorkspaceData: () => ({ data: undefined, loading: false }) },
    './PartPricing': { PartPricing: 'part-pricing' },
    './prices': tab.load('features/inventory/prices.ts'),
  })
  let tree = h.render(InventoryWarehousesPage)
  await settle(); tree = h.render(InventoryWarehousesPage)
  const open = async () => {
    nodes(tree, node => node.type === 'page-heading')[0].props.actions.props.onClick()
    tree = h.render(InventoryWarehousesPage)
    await settle(); tree = h.render(InventoryWarehousesPage)
  }
  const change = (field, value) => {
    const form = nodes(tree, node => node.type === 'form')[0]
    const controls = nodes(form, node => ['input', 'select', 'textarea'].includes(node.type))
    controls[field].props.onChange({ target: { value } })
    tree = h.render(InventoryWarehousesPage)
  }
  await open()
  const select = nodes(tree, n => n.type === 'select')[0]
  assert.equal(select.props.value, 'branch-1')
  assert.deepEqual(nodes(select, n => n.type === 'option').map(n => n.props.value), ['', 'branch-1'])
  change(0, 'branch-1'); change(1, 'KHO-02'); change(2, 'Kho phụ tùng'); change(3, 'Đà Nẵng')
  nodes(tree, node => node.type === 'button' && node.props.children === 'Hủy')[0].props.onClick()
  tree = h.render(InventoryWarehousesPage)
  assert.equal(posts.length, 0)
  assert.equal(nodes(tree, node => node.type === 'fieldset').length, 0)
  await open()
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
  await open()
  const emptyForm = nodes(tree, node => node.type === 'form')[0]
  assert.equal(nodes(emptyForm, node => node.type === 'select').length, 0)
  assert.equal(nodes(emptyForm, node => node.props.type === 'submit')[0].props.disabled, true)
  h.unmount()
})

test('warehouse import parses known and new SKUs and reports duplicate or malformed rows', async () => {
  const tab = webTab()
  const { readWarehouseReceipt } = tab.load('features/inventory/warehouse-receipt-data.ts', {
    '../equipment/spreadsheet': tab.load('features/equipment/spreadsheet.ts'),
  })
  const file = new File(['sku,quantity,name,unit,allowFractional,shelf,level,bin\n001,4,,,,A1,2,001\nNEW,"2,5",Ống dẫn,m,true,B1,1,001\n001,1,,,,A1,2,001\nBAD,0,,,,A1,2'], 'nhap-kho.csv')
  const { lines, errors } = await readWarehouseReceipt(file)
  assert.deepEqual(JSON.parse(JSON.stringify(lines)), [
    { shelf:'A1',level:'2',bin:'001',sku: '001', quantity: '4' },
    { shelf:'B1',level:'1',bin:'001',sku: 'NEW', quantity: '2.5', name: 'Ống dẫn', unit: 'm', allowFractional: true },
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
    if (url.endsWith('/restocks/options')) return Response.json({positions:[]})
    posts.push({ url, body: JSON.parse(options.body) })
    if (url.endsWith('/preview')) return Response.json({ rows: [
      { status: 'EXISTING', name: 'Bộ lọc', unit: 'cái' },
      { status: 'NEW', name: 'Ống dẫn', unit: 'm' },
      { status: 'INVALID', message: 'Mã model không tồn tại: UNKNOWN.' },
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
          { sku: '001', quantity: '4', shelf: 'A1', level: '2', bin:'001', compatibleModelCodes: 'M1; M2; M1' },
          { sku: 'NEW', quantity: '2.5', name: 'Ống dẫn', unit: 'm', allowFractional: 'true', shelf: 'B1', level: '1', bin:'001' },
          { sku: 'BAD', quantity: '0', shelf: 'A1', level: '2' },
          { sku: 'ERROR', quantity: '1', shelf: 'A1', level: '3', bin:'001', compatibleModelCodes: 'M1; UNKNOWN' },
        ],
      }),
    },
  })
  const h = hooks()
  let errorFile
  const { WarehouseReceipt } = tab.load('features/inventory/WarehouseReceipt.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx,
    'lucide-react': { Download: 'icon', FileUp: 'icon' },
    'react-router-dom': { Link: 'link' },
    '../../api/client': tab.client,
    '../../auth/session': tab.session,
    '../equipment/ExcelImportReview': { ExcelImportReview: 'excel-review' },
    '../equipment/spreadsheet': { ...spreadsheet, downloadBlob: blob => { errorFile = blob } },
    '../equipment/excel-import.css': {},
    './InventoryDialog': { InventoryDialog: 'inventory-dialog' },
    './ReceiptPositions': tab.load('features/inventory/ReceiptPositions.tsx', {react:h.react,'react/jsx-runtime':h.jsx}), './stock-mutation': tab.stock, './warehouse-receipt-data': data,
    './prices': tab.load('features/inventory/prices.ts'),
  })
  let refreshes = 0
  const props = {
    warehouse: { id: path.split('/')[2], name: 'Kho chính', status: 'ACTIVE' },
    requests: [
      { id: 'waiting', code: 'DXBS-1', status: 'WAITING', hasReceipt: false },
      { id: 'received', code: 'DXBS-2', status: 'WAITING', hasReceipt: true },
    ],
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
  assert.equal(nodes(tree, n => n.type === 'option' && n.props.value === 'waiting').length, 1)
  assert.equal(nodes(tree, n => n.type === 'option' && n.props.value === 'received').length, 0)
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
  assert.deepEqual(posts[0].body.lines[0].compatibleModelCodes, ['M1', 'M2'])
  const download = nodes(tree, node => node.type === 'button' && JSON.stringify(node.props.children).includes('Tải CSV'))[0]
  download.props.onClick()
  const csv = await errorFile.text()
  assert.match(csv, /"BAD".*"4"/)
  assert.match(csv, /"ERROR".*"M1; UNKNOWN".*"5".*không tồn tại: UNKNOWN/)
  assert.doesNotMatch(csv, /^"001",/m)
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
  assert.deepEqual(posts[1].body.lines, posts[0].body.lines.slice(0, 2))
  assert.equal(refreshes, 1)
  assert.equal(modal.props.dialogRef.current.open, true)
  assert.equal(nodes(tree, node => node.props.type === 'submit').length, 0)
  const result = nodes(tree, node => node.props.result?.count === 2)[0]
  const summary = nodes(result.type(result.props), node => node.type === 'table')[0]
  assert.deepEqual(nodes(summary, node => node.type === 'td').map(node => node.props.children), [2, 1, 1, 2])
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

test('receipts support blank prices, zero, decimal cost, and reject malformed prices per row', async () => {
  const tab = webTab()
  const { readWarehouseReceipt } = tab.load('features/inventory/warehouse-receipt-data.ts', {
    '../equipment/spreadsheet': tab.load('features/equipment/spreadsheet.ts'),
  })
  const file = new File(['sku,name,quantity,shelf,level,standardPrice,costPrice\nA,New,1,A,1,0,"12,50"\nB,,1,A,2,,\nC,,1,A,3,-4,'], 'test.csv')
  const {lines, errors} = await readWarehouseReceipt(file)
  assert.equal(lines[0].standardPrice, '0')
  assert.equal(lines[0].costPrice, '12.50')
  assert.equal(lines[0].name, 'New')
  assert.equal(lines[1].standardPrice, undefined)
  assert.equal(errors[0].row, 4)
  assert.match(errors[0].message, /standardPrice/)
})

test('support model filter is optional, scoped to a line and cleared without losing urgency', () => {
  const tab = webTab(async () => {}), h = hooks()
  const { ReceiptPartPicker } = tab.load('features/inventory/ReceiptPartPicker.tsx', {
    'react/jsx-runtime': h.jsx, '../../components/DirectorySearchPicker': { DirectorySearchPicker: 'picker' },
  })
  const { SupportDocumentForm } = tab.load('features/inventory/SupportDocumentForm.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, 'lucide-react': {},
    '../workspace/ui-values': {}, '../workspace/workspace-data': {
      useWorkspaceData: (_area, path) => path === '/support-warehouses'
        ? { data: [{ id: 'wh', name: 'Kho HCM', code: 'HCM' }, { id: 'dn', name: 'Kho Đà Nẵng', code: 'DN' }] }
        : {},
    },
    './ReceiptPartPicker': { ReceiptPartPicker },
    './stock-model-options': { useStockModelOptions: enabled => ({ items: enabled
      ? [{ id: 'm1', modelCode: 'M1', manufacturer: 'Sharp', category: 'Tủ lạnh', status: 'ACTIVE' }] : [] }) },
  })
  const form = () => h.render(SupportDocumentForm, { warehouseId: 'wh', initialPart: null })
  const renderLine = index => {
    const row = nodes(form(), n => n.type?.name === 'SupportLine')[index]
    return row.type(row.props)
  }
  const path = tree => ReceiptPartPicker(nodes(tree, n => n.type === ReceiptPartPicker)[0].props).props.path
  const warehouseSelect = () => nodes(form(), n => n.type === 'select')[0]
  assert.deepEqual(nodes(warehouseSelect(), n => n.type === 'option').map(n => n.props.value), ['', 'dn'])
  warehouseSelect().props.onChange({target:{value:'dn'}})
  const first = renderLine(0)
  assert.equal(path(first), '/parts?sort=name')
  const toggle = nodes(first, n => n.props?.['aria-expanded'] === false)[0]
  toggle.props.onClick()
  const selects = nodes(renderLine(0), n => n.type === 'select')
  selects[2].props.onChange({target:{value:'m1'}})
  const filtered = renderLine(0)
  assert.equal(path(filtered), '/parts?sort=name&compatibleModelId=m1')
  nodes(filtered, n => n.props?.type === 'checkbox')[0].props.onChange({target:{checked:true}})
  nodes(form(), n => n.type === 'button' && JSON.stringify(n.props.children).includes('Thêm phụ tùng'))[0].props.onClick()
  assert.equal(path(renderLine(1)), '/parts?sort=name')
  assert.equal(warehouseSelect().props.value, 'dn')
  assert.equal(nodes(renderLine(1), n => n.props?.type === 'checkbox')[0].props.checked, false)
  nodes(renderLine(0), n => n.props?.children === 'Xóa lọc')[0].props.onClick()
  assert.equal(path(renderLine(0)), '/parts?sort=name')
  assert.equal(nodes(renderLine(0), n => n.props?.type === 'checkbox')[0].props.checked, true)
})

test('support requests only look up warehouse names and always deliver to the requesting warehouse', async () => {
  const tab = webTab(async () => {}), h = hooks()
  const paths = new Set()
  const { SupportDocumentForm } = tab.load('features/inventory/SupportDocumentForm.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, 'lucide-react': {},
    '../workspace/workspace-data': { useWorkspaceData: (_area, path) => {
      if (path) paths.add(path)
      return {data: [{id: 'dn', code: 'DN', name: 'Kho Đà Nẵng'}]}
    }},
    './ReceiptPartPicker': { ReceiptPartPicker: 'picker' },
    './stock-model-options': { useStockModelOptions: () => ({items: []}) },
  }, { FormData: Map })
  let sent
  const render = () => h.render(SupportDocumentForm, {
    warehouseId: 'hcm', partRequestId: 'request', initialPart: {id: 'fuse', unit: 'cái'},
    onSubmit: async body => { sent = body },
  })
  assert.equal(nodes(render(), n => n.props?.name === 'deliveryMode').length, 0)
  nodes(render(), n => n.type === 'select')[0].props.onChange({target:{value:'dn'}})
  const line = () => {
    const row = nodes(render(), n => n.type?.name === 'SupportLine')[0]
    return row.type(row.props)
  }
  for (const quantity of ['12', '25']) {
    nodes(line(), n => n.props?.inputMode === 'decimal')[0].props.onChange({target:{value:quantity}})
    assert.doesNotMatch(JSON.stringify(line()), /Kho nguồn có thể cấp|khả dụng/)
    await render().props.onSubmit({preventDefault() {}, currentTarget: [['reason', 'Xin cầu chì']]})
    assert.equal(sent.lines[0].quantity, quantity)
  }
  assert.deepEqual([...paths], ['/support-warehouses'])
  assert.equal(sent.deliveryMode, 'WAREHOUSE')
  assert.equal(sent.destinationWarehouseId, 'hcm')
  assert.equal(sent.sourceWarehouseId, 'dn')
})
