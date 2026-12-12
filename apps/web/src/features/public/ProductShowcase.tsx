import { useState } from "react";
import {
  Package,
  ShieldCheck,
  CalendarDays,
  ClipboardList,
  Wrench,
  Check,
  MapPin,
  ArrowRight,
} from "lucide-react";
import "./showcase.css";

const views = [
  {
    name: "Thiết bị",
    icon: Package,
    title: "Một hồ sơ. Trọn hành trình thiết bị.",
    text: "Nhìn rõ máy nào, của khách hàng nào, lắp ở đâu. Thông tin bàn giao, bảo hành và lịch sử cùng nằm trong một hồ sơ.",
  },
  {
    name: "Bảo hành",
    icon: ShieldCheck,
    title: "Rõ thời hạn. Rõ điều kiện. Rõ quyết định.",
    text: "Đối chiếu chính sách đã bàn giao với sự cố thực tế trước khi đưa ra kết luận bảo hành.",
  },
  {
    name: "Bảo trì",
    icon: CalendarDays,
    title: "Nhìn được lịch. Chủ động được việc.",
    text: "Kết nối kế hoạch định kỳ, nhiệm vụ đến hạn và lệnh công việc. Kết quả thực hiện được ghi lại cho từng máy.",
  },
  {
    name: "Công việc",
    icon: ClipboardList,
    title: "Đúng người xử lý. Rõ bước tiếp theo.",
    text: "Từ yêu cầu của khách hàng đến phân công kỹ thuật, báo cáo kết quả và xác nhận sau xử lý.",
  },
];
const machines = [
  {
    code: "TB-001",
    name: "Máy lọc nước công nghiệp",
    model: "RO-500",
    serial: "RO500-260601",
    customer: "Công ty An Phú",
    site: "Cơ sở Quận 7",
    position: "Tầng 1 · Khu bếp · Máy số 01",
    status: "Đang sử dụng",
    tone: "green",
    handover: "15/06/2026",
    warranty: "24 tháng từ bàn giao",
    events: [
      ["15/06", "Bàn giao", "Ghi nhận thiết bị và chính sách bảo hành."],
      ["17/06", "Lắp đặt", "Cập nhật vị trí thực tế tại khu bếp."],
      ["18/09", "Bảo dưỡng", "Đã ghi nhận kết quả kiểm tra định kỳ."],
    ],
  },
  {
    code: "TB-002",
    name: "Điều hòa âm trần",
    model: "AC-360",
    serial: "AC360-260722",
    customer: "Công ty Minh Hòa",
    site: "Văn phòng Hải Châu",
    position: "Tầng 2 · Phòng họp · Trần khu A",
    status: "Đang xử lý sự cố",
    tone: "amber",
    handover: "20/07/2026",
    warranty: "12 tháng từ bàn giao",
    events: [
      ["20/07", "Bàn giao", "Xác định khách hàng và bảo hành cho máy."],
      ["22/07", "Lắp đặt", "Ghi nhận vị trí tại phòng họp."],
      [
        "11/12",
        "Tiếp nhận sự cố",
        "Đội kỹ thuật đang kiểm tra khả năng làm lạnh.",
      ],
    ],
  },
  {
    code: "TB-003",
    name: "Tủ mát trưng bày",
    model: "SC-800",
    serial: "SC800-261201",
    customer: "Công ty An Phú",
    site: "Cơ sở Thủ Đức",
    position: "Chưa lắp đặt · sẽ cập nhật vị trí chi tiết",
    status: "Chờ lắp đặt",
    tone: "neutral",
    handover: "10/12/2026",
    warranty: "24 tháng từ bàn giao",
    events: [
      ["10/12", "Bàn giao", "Thiết bị đã được khách hàng tiếp nhận."],
      ["10/12", "Bảo hành", "Tính thời hạn từ ngày bàn giao."],
      ["Tiếp theo", "Chờ lắp đặt", "Bổ sung vị trí thực tế sau khi lắp máy."],
    ],
  },
];
function DevicePreview() {
  const [selected, select] = useState(0),
    machine = machines[selected];
  return (
    <div className="public-preview-device">
      <div className="public-preview-directory">
        <div className="public-preview-section-title">
          <span>THIẾT BỊ CỦA KHÁCH HÀNG</span>
          <small>Chọn một máy để khám phá hồ sơ minh họa</small>
        </div>
        <div className="public-preview-table-wrap">
          <table className="public-preview-table">
            <thead>
              <tr>
                <th>Thiết bị / Serial</th>
                <th>Khách hàng / Nơi lắp</th>
                <th>Tình trạng</th>
              </tr>
            </thead>
            <tbody>
              {machines.map((m, i) => (
                <tr key={m.code} data-selected={selected === i}>
                  <td data-label="Thiết bị">
                    <button
                      aria-pressed={selected === i}
                      onClick={() => select(i)}
                    >
                      <span className="public-preview-device-icon">
                        <Package size={19} />
                      </span>
                      <span>
                        <strong>{m.name}</strong>
                        <small>
                          {m.code} · {m.model}
                        </small>
                        <small>SN {m.serial}</small>
                      </span>
                    </button>
                  </td>
                  <td data-label="Khách hàng / Nơi lắp">
                    <strong>{m.customer}</strong>
                    <small>{m.site}</small>
                  </td>
                  <td data-label="Tình trạng">
                    <span className="public-preview-badge" data-tone={m.tone}>
                      {m.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="public-preview-directory-note">
          <ShieldCheck size={16} />
          <span>
            Chính sách gắn với từng máy, lịch sử không bị mất khi thiết bị được
            di chuyển.
          </span>
        </div>
      </div>
      <aside
        className="public-preview-dossier"
        aria-label={`Hồ sơ minh họa ${machine.code}`}
      >
        <div className="public-preview-dossier-title">
          <span>HỒ SƠ THIẾT BỊ</span>
          <span>{machine.code}</span>
        </div>
        <h4>{machine.name}</h4>
        <p>
          <MapPin size={14} />
          {machine.site} · {machine.position}
        </p>
        <dl>
          <div>
            <dt>Bàn giao</dt>
            <dd>{machine.handover}</dd>
          </div>
          <div>
            <dt>Bảo hành</dt>
            <dd>{machine.warranty}</dd>
          </div>
        </dl>
        <span className="public-preview-section-title">LỊCH SỬ GẦN NHẤT</span>
        <ol className="public-preview-timeline">
          {machine.events.map(([date, title, description]) => (
            <li key={title}>
              <time>{date}</time>
              <div>
                <strong>{title}</strong>
                <p>{description}</p>
              </div>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
function WarrantyPreview() {
  return (
    <div className="public-preview-warranty">
      <div className="public-preview-policy">
        <span className="public-preview-section-title">
          01 / THÔNG TIN ĐỂ ĐỐI CHIẾU
        </span>
        <div className="public-preview-identity">
          <ShieldCheck size={26} />
          <div>
            <h4>Điều hòa âm trần AC-360</h4>
            <p>TB-002 · SN AC360-260722</p>
          </div>
        </div>
        <dl>
          <div>
            <dt>Khách hàng</dt>
            <dd>Công ty Minh Hòa</dd>
          </div>
          <div>
            <dt>Địa điểm</dt>
            <dd>Văn phòng Hải Châu · Tầng 2</dd>
          </div>
          <div>
            <dt>Ngày bàn giao</dt>
            <dd>20/07/2026</dd>
          </div>
          <div>
            <dt>Chính sách áp dụng</dt>
            <dd>Bảo hành 12 tháng · Phiên bản 01</dd>
          </div>
        </dl>
        <div className="public-preview-callout">
          <Check size={17} />
          <div>
            <strong>Còn trong thời hạn bảo hành</strong>
            <p>Chưa đồng nghĩa với sự cố đã được chấp nhận bảo hành.</p>
          </div>
        </div>
      </div>
      <div className="public-preview-assessment">
        <span className="public-preview-section-title">
          02 / ĐÁNH GIÁ TỪNG SỰ CỐ
        </span>
        <h4>Máy làm lạnh kém</h4>
        <p>Yêu cầu SR-024 · Tiếp nhận ngày 11/12/2026</p>
        <ol className="public-preview-checklist">
          <li>
            <Check size={16} />
            <span>
              Nhận diện đúng máy
              <small>Đã đối chiếu serial và hồ sơ bàn giao</small>
            </span>
          </li>
          <li>
            <Check size={16} />
            <span>
              Đọc chính sách đã áp dụng
              <small>Xem phạm vi và điều kiện loại trừ</small>
            </span>
          </li>
          <li>
            <span className="public-preview-pending-dot" />
            <span>
              Kiểm tra nguyên nhân<small>Đang chờ kết quả kỹ thuật</small>
            </span>
          </li>
        </ol>
        <div className="public-preview-decision">
          <span className="public-preview-badge" data-tone="amber">
            Chưa có kết luận bảo hành
          </span>
          <p>
            Quản lý dịch vụ ghi rõ kết luận và lý do trước khi thông báo cho
            khách.
          </p>
        </div>
      </div>
    </div>
  );
}
const maintenance = [
  {
    day: 12,
    title: "Kiểm tra định kỳ máy lọc nước",
    machine: "TB-001 · RO-500",
    customer: "An Phú · Cơ sở Quận 7",
    status: "Nhiệm vụ đến kỳ",
    next: "Quản lý dịch vụ kiểm tra và tạo lệnh xử lý.",
  },
  {
    day: 18,
    title: "Bảo dưỡng điều hòa âm trần",
    machine: "TB-002 · AC-360",
    customer: "Minh Hòa · Văn phòng Hải Châu",
    status: "Đã có lệnh công việc",
    next: "Điều phối lịch thực hiện với đội kỹ thuật.",
  },
  {
    day: 24,
    title: "Kiểm tra tủ mát sau lắp đặt",
    machine: "TB-003 · SC-800",
    customer: "An Phú · Cơ sở Thủ Đức",
    status: "Dự kiến theo kế hoạch",
    next: "Xác nhận máy đã lắp đặt trước khi tổ chức thực hiện.",
  },
];
function MaintenancePreview() {
  const [selected, select] = useState(0),
    task = maintenance[selected];
  return (
    <div className="public-preview-maintenance">
      <div className="public-preview-calendar">
        <div>
          <CalendarDays size={18} />
          <strong>Tháng 12 · 2026</strong>
          <span>Lịch minh họa</span>
        </div>
        <div className="public-preview-week">
          {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="public-preview-days">
          <span />
          {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
            const index = maintenance.findIndex((t) => t.day === day);
            return index >= 0 ? (
              <button
                key={day}
                aria-label={`Xem lịch ngày ${day} tháng 12`}
                aria-pressed={selected === index}
                onClick={() => select(index)}
              >
                {day}
                <i />
              </button>
            ) : (
              <span key={day}>{day}</span>
            );
          })}
        </div>
        <p>
          <i /> Ngày có nhiệm vụ trong ví dụ
        </p>
      </div>
      <div className="public-preview-tasks">
        <span className="public-preview-section-title">
          TỪ KẾ HOẠCH ĐẾN THỰC HIỆN
        </span>
        {maintenance.map((t, i) => (
          <button
            key={t.day}
            data-selected={selected === i}
            onClick={() => select(i)}
          >
            <span className="public-preview-day-card">
              <strong>{t.day}</strong>
              <small>THÁNG 12</small>
            </span>
            <span>
              <strong>{t.title}</strong>
              <small>
                {t.machine} · {t.customer}
              </small>
            </span>
            <ArrowRight size={16} />
          </button>
        ))}
        <div className="public-preview-task-detail" aria-live="polite">
          <span className="public-preview-badge" data-tone="neutral">
            {task.status}
          </span>
          <p>
            <strong>Bước tiếp theo:</strong> {task.next}
          </p>
          <small>
            Kết quả bảo trì được liên kết trở lại hồ sơ từng thiết bị.
          </small>
        </div>
      </div>
    </div>
  );
}
const jobs = [
  {
    column: "Chờ phân công",
    code: "WO-041",
    title: "Kiểm tra thiết bị không khởi động",
    equipment: "TB-003 · Tủ mát SC-800",
    customer: "An Phú · Cơ sở Thủ Đức",
    owner: "Điều phối viên",
    next: "Chọn kỹ thuật viên và thống nhất lịch với khách.",
    tone: "neutral",
  },
  {
    column: "Đang thực hiện",
    code: "WO-042",
    title: "Kiểm tra khả năng làm lạnh",
    equipment: "TB-002 · Điều hòa AC-360",
    customer: "Minh Hòa · Văn phòng Hải Châu",
    owner: "Kỹ thuật viên được phân công",
    next: "Ghi nguyên nhân, vật tư và kết quả kiểm tra.",
    tone: "amber",
  },
  {
    column: "Chờ khách xác nhận",
    code: "WO-043 / SR-025",
    title: "Bảo dưỡng hệ thống lọc nước",
    equipment: "TB-001 · Máy lọc RO-500",
    customer: "An Phú · Cơ sở Quận 7",
    owner: "Khách hàng",
    next: "Lệnh đã kết thúc; yêu cầu dịch vụ đang chờ xác nhận kết quả.",
    tone: "green",
  },
];
function WorkPreview() {
  const [selected, select] = useState(1),
    job = jobs[selected];
  return (
    <div className="public-preview-work">
      <div className="public-preview-board">
        {jobs.map((j, i) => (
          <div key={j.code}>
            <div className="public-preview-column-title">
              <i data-tone={j.tone} />
              {j.column}
              <span>01</span>
            </div>
            <button
              className="public-preview-job"
              aria-pressed={selected === i}
              onClick={() => select(i)}
            >
              <span>{j.code}</span>
              <h4>{j.title}</h4>
              <p>
                <Package size={14} />
                {j.equipment}
              </p>
              <p>
                <MapPin size={14} />
                {j.customer}
              </p>
              <div>
                <span className="public-preview-avatar">
                  {["ĐP", "KT", "KH"][i]}
                </span>
                <small>{j.owner}</small>
              </div>
            </button>
          </div>
        ))}
      </div>
      <div className="public-preview-work-next" aria-live="polite">
        <ClipboardList size={20} />
        <div>
          <strong>
            {job.code} · Đang chờ {job.owner.toLocaleLowerCase("vi")}
          </strong>
          <p>{job.next}</p>
        </div>
        <span className="public-preview-badge" data-tone={job.tone}>
          Rõ trách nhiệm
        </span>
      </div>
    </div>
  );
}
export default function ProductShowcase() {
  const [tab, setTab] = useState(0),
    v = views[tab];
  return (
    <div className="public-showcase">
      <div
        className="public-product-tabs"
        role="tablist"
        aria-label="Khám phá sản phẩm"
      >
        {views.map((item, i) => (
          <button
            key={item.name}
            id={`showcase-tab-${i}`}
            role="tab"
            aria-selected={tab === i}
            aria-controls="showcase-panel"
            tabIndex={tab === i ? 0 : -1}
            onClick={() => setTab(i)}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
                e.preventDefault();
                const next =
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? views.length - 1
                      : (tab +
                          (e.key === "ArrowRight" ? 1 : views.length - 1)) %
                        views.length;
                setTab(next);
                document.getElementById(`showcase-tab-${next}`)?.focus();
              }
            }}
          >
            <item.icon size={16} />
            {item.name}
          </button>
        ))}
      </div>
      <div
        id="showcase-panel"
        role="tabpanel"
        aria-labelledby={`showcase-tab-${tab}`}
        className="public-product-panel"
      >
        <div className="public-demo-top">
          <span className="public-mini-brand">
            <Wrench size={16} /> servio
          </span>
          <span>Dữ liệu minh họa · không phải hồ sơ thật</span>
        </div>
        <div className="public-demo-heading">
          <span>KHÔNG GIAN DỊCH VỤ</span>
          <h3>{v.title}</h3>
          <p>{v.text}</p>
        </div>
        <div className="public-preview">
          {tab === 0 ? (
            <DevicePreview />
          ) : tab === 1 ? (
            <WarrantyPreview />
          ) : tab === 2 ? (
            <MaintenancePreview />
          ) : (
            <WorkPreview />
          )}
        </div>
        <div className="public-demo-footer">
          <span>
            <Check size={14} />
            Thông tin, trách nhiệm và lịch sử cùng một hành trình
          </span>
          <span>Thiết bị → Dịch vụ → Kết quả</span>
        </div>
      </div>
    </div>
  );
}
