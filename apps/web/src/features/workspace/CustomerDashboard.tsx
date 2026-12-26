import { useSupportRequest } from "../../routes/use-support-request";
import { useState } from 'react';
import { Link } from 'react-router-dom';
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
import { useWorkspaceData } from './workspace-data';
import type { EquipmentRecord, Page } from '../../types/domain';
import './customer-dashboard.css';

type Queue = {
  label: string;
  icon: LucideIcon;
  path: string;
  kind: 'issue' | 'request' | 'receipt';
};
type Entry = Issue | { id: string; requestNo: string; equipmentId: string; status: string; type: string; title: string; createdAt: string }
  | EquipmentRecord;

function issue(label: string, icon: LucideIcon, status?: Issue['displayStatus']): Queue {
  return { label, icon, kind: 'issue', path: reports + '?' + (status ? 'displayStatus=' + status + '&' : '') };
}
const processing = issue('Đang xử lý', Wrench, 'PROCESSING');
const completed = issue('Đã hoàn thành', CheckCircle2, 'COMPLETED');
const requestTypes: Record<string, string> = {
  REPAIR: 'Báo sự cố / Sửa chữa', MAINTENANCE: 'Bảo trì theo yêu cầu',
  WARRANTY: 'Bảo hành', INSPECTION: 'Khảo sát',
};
const adminQueues: Queue[] = [
  { label: 'Yêu cầu đã gửi', icon: Wrench, kind: 'request', path: '/service-requests?sort=-createdAt&' },
  issue('Báo lỗi cần xem', Inbox, 'PENDING'),
  { label: 'Cần trả lời bên dịch vụ', icon: FileText, kind: 'request', path: '/service-requests?status=AWAITING_INFO&' },
  { label: 'Dự toán chờ duyệt', icon: ClipboardCheck, kind: 'request', path: '/service-requests?status=AWAITING_CUSTOMER_APPROVAL&' },
  { label: 'Thiết bị chờ nhận', icon: PackageCheck, kind: 'receipt', path: '/equipment?pendingReceipt=true&' },
];
const managerQueues = [
  issue('Chờ xác minh', ClipboardCheck, 'SITE_PENDING'),
  issue('Chờ quản trị duyệt', Clock3, 'PENDING'), processing, completed,
];
const userQueues = [
  issue('Báo lỗi của tôi', ClipboardList),
  issue('Chờ xác minh', Clock3, 'SITE_PENDING'), processing, completed,
];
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

function record(item: Entry) {
  if ('assetCode' in item) return {
    to: '/portal/equipment?pendingReceipt=true&q=' + encodeURIComponent(item.assetCode), code: item.assetCode,
    title: item.displayName || item.model?.name || item.assetCode,
    detail: [item.serialNumber, item.siteDisplay?.name, item.locationDisplay?.name].filter(Boolean).join(' · '),
    status: 'Chờ nhận',
  };
  const date = new Date(item.createdAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
  if ('reportCode' in item) return {
    to: '/portal/issues?id=' + item.id, code: item.reportCode, title: item.title,
    detail: [item.equipmentName, item.siteName, date].filter(Boolean).join(' · '),
    status: item.awaitingConfirmation ? states.AWAITING_CONFIRMATION : states[item.displayStatus],
  };
  return { to: '/portal/requests/' + item.id, code: item.requestNo, title: item.title, detail: [requestTypes[item.type] ?? item.type, date].join(' · '),
    status: <StatusBadge status={item.status}/> };
}

export default function CustomerDashboard({ role }: { role: string }) {
  const admin = role === 'CUSTOMER_ADMIN';
  const manager = role === 'CUSTOMER_SITE_MANAGER';
  const queues = admin ? adminQueues : manager ? managerQueues : userQueues;
  const [index, choose] = useState(0);
  const [page, go] = useState(1);
  const [revision, reload] = useState(0);
  const results = [
    useQueue(queues[0], index === 0 ? page : 1, revision),
    useQueue(queues[1], index === 1 ? page : 1, revision),
    useQueue(queues[2], index === 2 ? page : 1, revision),
    useQueue(queues[3], index === 3 ? page : 1, revision),
    useQueue(queues[4], index === 4 ? page : 1, revision),
  ];
  const { value, loading, error } = results[index];
  const pages = Math.max(1, Math.ceil((value?.total ?? 0) / size));
  const devices = admin ? '/portal/equipment' : manager ? '/portal/site-info#section=equipment' : '/portal/member/equipment';
  const links: [LucideIcon, string, string][] = [
    [Boxes, admin ? 'Thiết bị và nhận máy' : manager ? 'Địa điểm & thiết bị' : 'Thiết bị tại cơ sở', devices],
    [ClipboardList, admin ? 'Báo lỗi nội bộ' : manager ? 'Báo lỗi cơ sở' : 'Báo lỗi của tôi', '/portal/issues'],
  ];
  if (admin) links.push([Wrench, 'Yêu cầu dịch vụ', '/portal/requests']);
  if (admin) links.push([Users, 'Nhân sự', '/portal/users']);
  if (manager) links.push([Users, 'Nhân sự', '/portal/site-info#section=users']);
  links.push([Bell, 'Thông báo', '/portal/notifications']);
  const refresh = () => { go(1); reload(n => n + 1); };
  const request = useSupportRequest(() => { choose(0); refresh(); });
  return <section className="customer-desk">
    <header>
      <div>
        <PageTitle title="Bàn làm việc" />
        <p>{admin ? 'Quản trị khách hàng · Toàn doanh nghiệp' : manager ? 'Quản lý cơ sở · Xác minh và theo dõi báo lỗi' : 'Theo dõi các sự cố bạn đã báo tại cơ sở'}</p>
      </div>
      <div className="cd-actions">
        <button type="button" onClick={refresh} className="ws-button ws-button--secondary"><RefreshCw size={16}/> Làm mới</button>
        {admin ? <button type="button" className="ws-button ws-button--primary" aria-haspopup="dialog" onClick={() => request.open()}><Plus size={17}/> Tạo yêu cầu hỗ trợ</button>
          : <Link className="ws-button ws-button--primary" to={devices}><Boxes size={17}/>{manager ? 'Chọn thiết bị báo lỗi' : 'Xem thiết bị'}</Link>}
      </div>
    </header>
    {admin && request.content}
    <div className={admin ? "cd-queues cd-queues--admin" : "cd-queues"} role="group" aria-label="Chọn nhóm công việc">
      {queues.map(({ label, icon: Icon }, i) =>
        <button type="button" key={label} aria-pressed={index === i} aria-controls="cd-list"
          onClick={() => { choose(i); go(1); }}>
          <Icon size={19}/><span>{label}</span>
          <strong>{results[i].error ? 'Lỗi tải' : results[i].value?.total ?? '…'}</strong>
        </button>)}
    </div>
    <div className="cd-body">
      <section id="cd-list" aria-busy={loading} className="cd-panel">
        <h2>{queues[index].label}</h2>
        {loading && <p role="status">Đang tải danh sách…</p>}
        {error && <p role="alert">Không tải được danh sách. <button onClick={refresh}>Thử lại</button></p>}
        {value && !value.items.length && <div className="cd-empty"><Inbox size={32}/>
          <p>{page > 1 ? 'Trang này không còn dữ liệu.' : 'Chưa có hồ sơ trong nhóm này.'}</p>
          {page > 1 && <button onClick={() => go(1)}>Về trang đầu</button>}
        </div>}
        {value?.items.map(item => {
          const row = record(item);
          return <Link className="cd-row" key={item.id} to={row.to}>
            <div>
              <small>{row.code}{'requestNo' in item && ' · ' + row.detail}</small>
              <strong>{row.title}</strong>
              {'requestNo' in item
                ? <RequestEquipment equipmentId={item.equipmentId} revision={revision}/>
                : <small>{row.detail}</small>}
            </div>
            {typeof row.status === 'string' ? <span>{row.status}</span> : row.status}<ChevronRight size={17}/>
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
        {links.map(([Icon, label, path]) => <Link key={path} to={path}><Icon size={17}/>{label}<ArrowRight size={15}/></Link>)}
        {!admin && !manager && <div className="cd-guide"><QrCode size={26}/><strong>Báo lỗi bằng mã QR</strong>
          <p>Dùng camera điện thoại quét mã trên máy. Nếu chưa có quyền, hãy liên hệ quản trị viên doanh nghiệp để được cấp quyền tại cơ sở.</p></div>}
      </aside>
    </div>
  </section>;
}
