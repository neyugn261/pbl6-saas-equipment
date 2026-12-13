import test from 'node:test'
import assert from 'node:assert/strict'
import { hooks, nodes, webTab } from './helpers/web-tab.mjs'

function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ')
  if (tree && typeof tree === 'object') return text(tree.props?.children)
  return tree == null || typeof tree === 'boolean' ? '' : String(tree)
}
function dashboard(summary = {}, options = {}) {
  const h = hooks(), reads = [], tab = webTab(async () => {})
  const usage = { asOf: '2026-12-13T03:00:00Z', failures: [], summary: {
    tenants: 3, active: 2, mrr: 1349100, mrrCoverage: 1, equipment: 6, equipmentCoverage: 3,
    plans: [{ code: 'UNDETERMINED', name: 'Chưa xác định gói', tenants: 2, mrr: 0 }, { code: 'STANDARD', name: 'Standard', tenants: 1, mrr: 1349100 }],
    quota: { NORMAL: 1, NEAR: 0, AT_LIMIT: 0, OVER: 0, UNKNOWN: 2 }, ...summary,
  }, ...options.usage }
  const { default: Metrics } = tab.load('features/platform/PlatformMetrics.tsx', {
    react: h.react, 'react/jsx-runtime': h.jsx, 'react-router-dom': { Link: 'link' },
    'lucide-react': Object.fromEntries(['ArrowUpRight', 'BadgeCheck', 'Boxes', 'Building2', 'CalendarClock', 'RefreshCw'].map(name => [name, name])),
    recharts: Object.fromEntries(['Bar', 'BarChart', 'CartesianGrid', 'Cell', 'LabelList', 'Pie', 'PieChart', 'ResponsiveContainer', 'Tooltip', 'XAxis', 'YAxis'].map(name => [name, name])),
    '../../routes/administration-ui': { State: 'load-state' },
    '../../routes/registration-data': { useDirectory: (_area, path, revision) => {
      reads.push({ path, revision })
      return path.startsWith('/platform/usage') ? { value: usage, loading: false, error: '' } : { value: { total: 0 }, loading: false, error: '', ...options.expiry }
    } },
    '../workspace/ServiceDetailUI': { ServiceCard: 'card' }, './platform.css': {},
  })
  return { render: () => h.render(Metrics), reads }
}

test('dashboard groups every tenant including unknown plans, with exact counts and Vietnamese percentages outside the chart', () => {
  const tree = dashboard().render()
  const pie = nodes(tree, node => node.type === 'Pie')[0]
  assert.equal(pie.props.data.reduce((sum, row) => sum + row.tenants, 0), 3)
  const legend = nodes(tree, node => node.props?.['aria-label'] === 'Chú giải số doanh nghiệp theo gói')[0]
  assert.match(text(legend), /66,7%/)
  assert.match(text(legend), /33,3%/)
  assert.equal(pie.props.data.find(row => row.code === 'UNDETERMINED').color, '#788494')
  assert.doesNotMatch(text(tree), /1\.349\.100|Giá trị thuê bao/)
})

test('partial and unavailable source counts are never presented as a complete total or a zero result', () => {
  const tree = dashboard({ equipment: 4, equipmentCoverage: 2 }, { usage: undefined, expiry: { value: null, error: 'Unavailable' } }).render()
  assert.match(text(tree), /Số liệu một phần: 2\/3/)
  const contract = nodes(tree, node => node.props?.to === '/admin/contracts?status=EXPIRING')[0]
  assert.match(text(contract), /—/)
  assert.match(text(contract), /Chưa tải được/)
  const unavailable = dashboard({ equipment: 0, equipmentCoverage: 0 }).render()
  const equipment = nodes(unavailable, node => node.type === 'link' && /Thiết bị đang quản lý/.test(text(node)))[0]
  assert.match(text(equipment), /—/)
})

test('quota chart uses mutually exclusive backend groups, preserves UNKNOWN and links to the exact filter', () => {
  const tree = dashboard({ tenants: 12, quota: { NORMAL: 3, NEAR: 2, AT_LIMIT: 1, OVER: 4, UNKNOWN: 2 } }).render()
  const rows = nodes(tree, node => node.type === 'BarChart')[0].props.data
  assert.equal(rows.reduce((sum, row) => sum + row.tenants, 0), 12)
  assert.equal(rows.find(row => row.code === 'UNKNOWN').tenants, 2)
  assert.ok(nodes(tree, node => node.props?.to === '/admin/usage?quota=UNKNOWN').length)
  const attention = nodes(tree, node => node.props?.className === 'platform-chart-summary')[0]
  assert.match(text(attention), /^7 /)
})

test('empty tenants and absent quota data show explicit empty states without dividing by zero or inventing a healthy chart', () => {
  const empty = dashboard({ tenants: 0, active: 0, mrrCoverage: 0, equipment: 0, equipmentCoverage: 0, plans: [], quota: {} }).render()
  assert.equal(nodes(empty, node => node.type === 'Pie' || node.type === 'BarChart').length, 0)
  assert.doesNotMatch(text(empty), /NaN|Infinity/)
  const noQuota = dashboard({ quota: undefined }).render()
  assert.equal(nodes(noQuota, node => node.type === 'BarChart').length, 0)
  assert.match(text(noQuota), /Chưa có dữ liệu mức sử dụng/)
})

test('refresh retries both usage and expiring contracts rather than only redrawing existing data', () => {
  const h = dashboard(), tree = h.render()
  nodes(tree, node => node.type === 'button')[0].props.onClick()
  h.render()
  assert.deepEqual(h.reads.slice(-2).map(row => row.revision), [1, 1])
})