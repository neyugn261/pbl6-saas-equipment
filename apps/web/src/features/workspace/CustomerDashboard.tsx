import { useSupportRequest } from "../../routes/use-support-request";
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight, Bell, Boxes, CheckCircle2, ChevronRight, ClipboardCheck,
  ClipboardList, Clock3, FileText, Inbox, PackageCheck, Plus, QrCode,
  RefreshCw, Users, Wrench, type LucideIcon,
} from 'lucide-react';
import { StatusBadge } from '../../components/Badges';
import { PageTitle } from '../../components/PageTitle';
import { useDirectory } from '../../routes/registration-data';
import { states } from '../../routes/issue-states';
import { reports, type Issue } from '../../routes/SiteIssues';
import { requestStatuses, requestStatusLabels, useWorkspaceData } from './workspace-data';
import type { EquipmentRecord, Page } from '../../types/domain';
import './customer-dashboard.css';

type Queue = {
  label: string;
  hint: string;
  icon: LucideIcon;
  path: string;
  kind: 'issue' | 'request' | 'receipt';
};
type Entry = Issue | { id: string; requestNo: string; equipmentId: string; status: string; type: string; title: string; createdAt: string }
  | EquipmentRecord;

const issueHints: Partial<Record<Issue['displayStatus'], string>> = {
  SITE_PENDING: 'Báo lỗi của nhân viên đang chờ kiểm tra tại cơ sở.',
  PROCESSING: 'Báo lỗi đã có yêu cầu dịch vụ đang được xem xét hoặc thực hiện.',
  COMPLETED: 'Báo lỗi có yêu cầu dịch vụ đã đóng.',
};
function issue(label: string, icon: LucideIcon, status?: Issue['displayStatus']): Queue {
  return { label, icon, hint: status ? issueHints[status] ?? states[status] : 'Các sự cố bạn đã báo tại cơ sở còn quyền truy cập.', kind: 'issue', path: reports + '?' + (status ? 'displayStatus=' + status + '&' : '') };
}
const processing = issue('Đang xử lý', Wrench, 'PROCESSING');
const completed = issue('Đã hoàn thành', CheckCircle2, 'COMPLETED');
const requestTypes: Record<string, string> = {
  REPAIR: 'Báo sự cố / Sửa chữa', MAINTENANCE: 'Bảo trì theo yêu cầu',
  WARRANTY: 'Bảo hành', INSPECTION: 'Khảo sát',
};
const pending: Queue = {
  label: 'Báo lỗi cần xử lý', hint: 'Gồm báo lỗi chờ xác minh và báo lỗi chờ xử lý nội bộ.',
  icon: Inbox, kind: 'issue', path: reports + '?displayStatus=ACTION_REQUIRED&',
};
const replies: Queue = { label: 'Cần bổ sung thông tin', hint: 'Xem các mục nhà cung cấp đã hỏi và cập nhật nếu cần.', icon: FileText, kind: 'request', path: '/service-requests?status=AWAITING_INFO&' };
const receipts: Queue = { label: 'Thiết bị chờ nhận', hint: 'Máy chưa xác nhận bàn giao. Kiểm tra số sê-ri và vị trí trước khi nhận.', icon: PackageCheck, kind: 'receipt', path: '/equipment?pendingReceipt=true&' };
const sent: Queue = {
  label: 'Yêu cầu đã gửi', hint: 'Theo dõi tiến độ và phản hồi của nhà cung cấp.',
  icon: ClipboardList, kind: 'request', path: '/service-requests?',
};
const adminQueues: Queue[] = [
  pending, replies,
  { label: 'Dự toán chờ duyệt', hint: 'Dự toán nhà cung cấp đã gửi để quản trị khách hàng xem và phản hồi.', icon: ClipboardCheck, kind: 'request', path: '/service-requests?status=AWAITING_CUSTOMER_APPROVAL&' },
  receipts, sent,
];
const managerQueues: Queue[] = [pending, replies, receipts, sent];
const userQueues = [
  issue('Báo lỗi của tôi', ClipboardList),
  issue('Chờ xác minh', Clock3, 'SITE_PENDING'), processing, completed,
];
function listPath(queue: Queue) {
  const path = { issue: 'issues', request: 'requests', receipt: 'equipment' }[queue.kind];
  const search = queue.path.split('?')[1].replace(/&$/, '');
  return '/portal/' + path + (search ? '?' + search : '');
}
const size = 5;
function useQueue(queue: Queue | undefined, page: number, revision: number) {
  return useDirectory<Page<Entry>>(queue?.kind === 'receipt' ? 'assetM2' : 'requestsLive',
    queue ? queue.path + 'page=' + page + '&pageSize=' + size : null, revision);
}

function RequestEquipment({ equipmentId, revision }: { equipmentId: string; revision: number }) {
  const { data: device, loading } = useWorkspaceData<EquipmentRecord>(
    'assetM2', equipmentId ? '/equipment/' + encodeURIComponent(equipmentId) : null, revision,
  );
  const site = useWorkspaceData<{ name: string }>(
    'organization', device?.customerSiteId && !device.siteDisplay?.name
      ? '/sites/' + encodeURIComponent(device.customerSiteId) : null, revision,
  );
  if (loading) return <small>Đang tải thiết bị…</small>;
  if (!device) return <small>Chưa tải được thông tin thiết bị</small>;
  const place = [
    device.siteDisplay?.name || site.data?.name,
    device.locationDisplay?.name || (device.locationId ? 'Chưa tải được vị trí' : 'Chưa ghi nhận vị trí'),
  ].filter(Boolean).join(' · ');
  return <>
    <small className="cd-device">{device.displayName || device.model?.name || 'Chưa có tên thiết bị'} · {device.assetCode}</small>
    <small>Vị trí lắp đặt: {place}</small>
  </>;
}

function record(item: Entry, siteId?: string) {
  if ('assetCode' in item) return {
    to: '/portal/equipment?pendingReceipt=true&q=' + encodeURIComponent(item.assetCode) + (siteId ? '&siteId=' + siteId : ''), code: item.assetCode,
    title: item.displayName || item.model?.name || item.assetCode,
    detail: [item.serialNumber, item.siteDisplay?.name, item.locationDisplay?.name].filter(Boolean).join(' · '),
    status: <StatusBadge status="PENDING_RECEIPT" label="Chờ nhận"/>,
  };
  const date = new Date(item.createdAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  if ('reportCode' in item) {
    const status = item.awaitingConfirmation ? 'AWAITING_CONFIRMATION' : item.displayStatus;
    return {
      to: '/portal/issues?id=' + item.id, code: item.reportCode, title: item.title,
      detail: [item.equipmentName, item.siteName, date].filter(Boolean).join(' · '),
      status: <StatusBadge status={status} label={states[status]}/>,
    };
  }
  return { to: '/portal/requests/' + item.id, code: item.requestNo, title: item.title, detail: [requestTypes[item.type] ?? item.type, date].join(' · '),
    status: <StatusBadge status={item.status}/> };
}

export default function CustomerDashboard({ role, siteId }: { role: string; siteId?: string }) {
  const location = useLocation();
  const issueState = (path: string) => path.startsWith('/portal/issues') ? { issueBackground: location } : undefined;
  const overview = role === 'CUSTOMER_ADMIN' && !!siteId;
  const admin = role === 'CUSTOMER_ADMIN' && !overview;
  const manager = role === 'CUSTOMER_SITE_MANAGER' || overview;
  const query = overview ? '?siteId=' + encodeURIComponent(siteId) : '';
  const groups = admin ? adminQueues : manager ? managerQueues : userQueues;
  const sentIndex = groups.indexOf(sent);
  const queues = overview ? groups.map(q => ({ ...q, path: q.path + query.slice(1) + '&' })) : groups;
  const [index, choose] = useState(0);
  const [page, go] = useState(1);
  const [requestStatus, setRequestStatus] = useState('');
  const active = queues[index];
  const filtered = index === sentIndex && requestStatus
    ? { ...active, path: active.path + 'status=' + encodeURIComponent(requestStatus) + '&' }
    : undefined;
  const queuePage = filtered ? 1 : page;
  const [revision, reload] = useState(0);
  useEffect(() => {
    const update = () => reload(n => n + 1);
    window.addEventListener('issues-changed', update);
    return () => window.removeEventListener('issues-changed', update);
  }, []);
  const results = [
    useQueue(queues[0], index === 0 ? queuePage : 1, revision),
    useQueue(queues[1], index === 1 ? queuePage : 1, revision),
    useQueue(queues[2], index === 2 ? queuePage : 1, revision),
    useQueue(queues[3], index === 3 ? queuePage : 1, revision),
    useQueue(queues[4], index === 4 ? queuePage : 1, revision),
  ];
  // Keep the card total independent of the status selected in the list.
  const filteredResult = useQueue(filtered, page, revision);
  const { value, loading, error } = filtered ? filteredResult : results[index];
  const pages = Math.max(1, Math.ceil((value?.total ?? 0) / size));
  const site = overview ? '/portal/locations/' + siteId : '/portal/site-info';
  const devices = admin ? '/portal/equipment' : manager ? site + '#section=equipment' : '/portal/member/equipment';
  const links: [LucideIcon, string, string][] = [
    [Boxes, admin ? 'Thiết bị và nhận máy' : manager ? 'Địa điểm & thiết bị' : 'Thiết bị tại cơ sở', devices],
    [ClipboardList, admin ? 'Báo lỗi nội bộ' : manager ? 'Báo lỗi cơ sở' : 'Báo lỗi của tôi', '/portal/issues' + query],
  ];
  if (admin || manager) links.push(
    [ClipboardCheck, 'Lịch bảo trì', '/portal/maintenance' + query],
    [Users, 'Nhân sự', admin ? '/portal/users' : site + '#section=users'],
  );
  links.push([Bell, 'Thông báo', '/portal/notifications']);
  const refresh = () => { go(1); reload(n => n + 1); };
  const request = useSupportRequest(() => {
    setRequestStatus('');
    if (sentIndex >= 0) choose(sentIndex);
    refresh();
  });
  return <section className="customer-desk">
    <header>
      <div>
        <PageTitle title="Bàn làm việc" />
        <p>{admin ? 'Quản trị khách hàng · Toàn doanh nghiệp' : manager ? 'Quản lý cơ sở · Xác minh và theo dõi báo lỗi' : 'Theo dõi các sự cố bạn đã báo tại cơ sở'}</p>
      </div>
      <div className="cd-actions">
        <button type="button" onClick={refresh} className="ws-button ws-button--secondary"><RefreshCw size={16}/> Làm mới</button>
        {(admin || manager) && <Link className="ws-button ws-button--secondary" to={devices}><Boxes size={17}/> Chọn thiết bị báo lỗi</Link>}
        {admin || manager ? <button type="button" className="ws-button ws-button--primary" aria-haspopup="dialog" onClick={() => request.open()}><Plus size={17}/> Tạo yêu cầu hỗ trợ</button>
          : <Link className="ws-button ws-button--primary" to={devices}><Boxes size={17}/> Xem thiết bị</Link>}
      </div>
    </header>
    {(admin || manager) && request.content}
    <div className={admin ? "cd-queues cd-queues--admin" : "cd-queues"} role="group" aria-label="Chọn nhóm công việc">
      {queues.map(({ label, icon: Icon }, i) =>
        <button type="button" key={label} title={queues[i].hint} aria-pressed={index === i} aria-controls="cd-list"
          onClick={() => { choose(i); go(1); }}>
          <Icon size={19}/><span>{label}</span>
          <strong>{results[i].error ? 'Lỗi tải' : results[i].value?.total ?? '…'}</strong>
        </button>)}
    </div>
    <div className="cd-body">
      <section id="cd-list" aria-busy={loading} className="cd-panel">
        <header className="cd-list-header">
          <div><h2>{active.label}</h2><p>{active.hint}</p></div>
          {index === sentIndex && (
            <select className="cd-request-status" aria-label="Trạng thái yêu cầu" value={requestStatus}
              onChange={event => { setRequestStatus(event.target.value); go(1); }}>
              <option value="">Tất cả trạng thái</option>
              {requestStatuses.map(status => <option key={status} value={status}>{requestStatusLabels[status]}</option>)}
            </select>
          )}
          <Link to={listPath(filtered ?? active)} aria-label={'Xem tất cả · ' + active.label}>Xem tất cả <ArrowRight size={15}/></Link>
        </header>
        {loading && <p role="status">Đang tải danh sách…</p>}
        {error && <p role="alert">Không tải được danh sách. <button onClick={refresh}>Thử lại</button></p>}
        {value && !value.items.length && <div className="cd-empty"><Inbox size={32}/>
          <p>{page > 1 ? 'Trang này không còn dữ liệu.' : filtered ? 'Không có yêu cầu nào ở trạng thái này.' : 'Chưa có hồ sơ trong nhóm này.'}</p>
          {page > 1 && <button onClick={() => go(1)}>Về trang đầu</button>}
        </div>}
        {value?.items.map(item => {
          const row = record(item, siteId);
          return <Link className="cd-row" key={item.id} to={row.to} state={issueState(row.to)}>
            <div>
              <small>{row.code}{'requestNo' in item && ' · ' + row.detail}</small>
              <strong>{row.title}</strong>
              {'requestNo' in item
                ? <RequestEquipment equipmentId={item.equipmentId} revision={revision}/>
                : <small>{row.detail}</small>}
            </div>
            {row.status}<ChevronRight size={17}/>
          </Link>;
        })}
        {value && pages > 1 && <footer>
          <button disabled={page <= 1} onClick={() => go(page - 1)}>Trước</button>
          Trang {page} / {pages}
          <button disabled={page >= pages} onClick={() => go(page + 1)}>Sau</button>
        </footer>}
      </section>
      <aside className="cd-panel">
        <h2>Truy cập nhanh</h2>
        {links.map(([Icon, label, path]) => <Link key={path} to={path} state={issueState(path)}><Icon size={17}/>{label}<ArrowRight size={15}/></Link>)}
        {!admin && !manager && <div className="cd-guide"><QrCode size={26}/><strong>Báo lỗi bằng mã QR</strong>
          <p>Dùng camera điện thoại quét mã trên máy. Nếu chưa có quyền, hãy liên hệ quản trị viên doanh nghiệp để được cấp quyền tại cơ sở.</p></div>}
      </aside>
    </div>
  </section>;
}
