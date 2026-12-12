import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Menu,
  Wrench,
  CalendarDays,
  ClipboardList,
  ArrowUpRight,
} from "lucide-react";
import { useSession } from "../../auth/session";
import { money } from "../platform/platform-data";
import {
  PublicApiError,
  publicRequest,
  usePublicPlans,
  type PublicPlan,
} from "./public-data";
import "./public.css";
import ProductShowcase from "./ProductShowcase";

export function PublicLayout({ children }: { children: ReactNode }) {
  const [menu, open] = useState(false),
    { profile } = useSession();
  const location = useLocation(),
    menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    document.title = "Servio — Dịch vụ sau bán hàng";
    if (location.hash) {
      document
        .getElementById(location.hash.slice(1))
        ?.scrollIntoView({ block: "start" });
    } else window.scrollTo(0, 0);
  }, [location.pathname, location.hash]);
  return (
    <div className="public-site">
      <a className="public-skip" href="#public-main">
        Đến nội dung chính
      </a>
      <header className="public-header">
        <Link className="public-logo" to="/">
          <span>
            <Wrench size={23} />
          </span>
          servio
        </Link>
        <button
          ref={menuButton}
          className="public-menu"
          aria-expanded={menu}
          aria-controls="public-nav"
          aria-label="Mở điều hướng"
          onClick={() => open((v) => !v)}
        >
          <Menu />
        </button>
        <nav
          id="public-nav"
          className={menu ? "is-open" : ""}
          aria-label="Điều hướng công khai"
          onClick={() => open(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              open(false);
              menuButton.current?.focus();
            }
          }}
        >
          <Link
            to="/#solution"
            aria-current={
              location.pathname === "/" && location.hash === "#solution"
                ? "location"
                : undefined
            }
          >
            Giải pháp
          </Link>
          <Link
            to="/#product"
            aria-current={
              location.pathname === "/" && location.hash === "#product"
                ? "location"
                : undefined
            }
          >
            Sản phẩm
          </Link>
          <Link
            to="/pricing"
            aria-current={location.pathname === "/pricing" ? "page" : undefined}
          >
            Bảng giá
          </Link>
          <Link to={profile ? "/dashboard" : "/login"}>
            {profile ? "Vào không gian làm việc" : "Đăng nhập"}
          </Link>
          <Link className="public-button public-button-small" to="/register">
            Đăng ký sử dụng <ArrowUpRight size={16} />
          </Link>
        </nav>
      </header>
      <main id="public-main">{children}</main>
      <footer className="public-footer">
        <div>
          <Link className="public-logo" to="/">
            servio
            <span className="public-dot" />
          </Link>
          <p>
            Nền tảng cho dịch vụ sau bán hàng
            <br />
            của doanh nghiệp cung cấp thiết bị.
          </p>
        </div>
        <nav aria-label="Liên kết cuối trang">
          <Link to="/pricing">Gói thuê bao</Link>
          <Link to="/register">Đăng ký nhu cầu</Link>
          <Link to="/login">Đăng nhập</Link>
          <Link to="/data-policy">Thông tin và quyền riêng tư</Link>
        </nav>
        <small>
          Servio · Dự án PBL6. Thông tin và giao diện minh họa cho mục đích
          demo.
        </small>
      </footer>
    </div>
  );
}
function Pricing() {
  const data = usePublicPlans();
  return (
    <div className="public-pricing">
      <div className="public-section-heading">
        <span className="public-eyebrow">PHÙ HỢP QUY MÔ CỦA BẠN</span>
        <h2>
          Một nền tảng.
          <br />
          Các mức quy mô linh hoạt.
        </h2>
        <p>
          Các gói có cùng nghiệp vụ cốt lõi. Giá niêm yết tham khảo; điều khoản
          chính thức theo thỏa thuận.
        </p>
      </div>
      {!data.plans && !data.error && (
        <p role="status" className="public-status">
          Đang tải bảng giá hiện hành…
        </p>
      )}
      {data.error && (
        <div className="public-status" role="alert">
          Chưa tải được bảng giá. <button onClick={data.retry}>Thử lại</button>{" "}
          hoặc <Link to="/register">đăng ký tư vấn</Link>.
        </div>
      )}
      {data.plans?.length === 0 && (
        <p className="public-status">
          Danh mục đang được cập nhật. Bạn vẫn có thể{" "}
          <Link to="/register">gửi nhu cầu tư vấn</Link>.
        </p>
      )}
      <div className="public-price-grid">
        {data.plans?.map((plan) => (
          <article key={plan.id}>
            <span className="public-eyebrow">{plan.code}</span>
            <h3>{plan.name}</h3>
            <p>
              {plan.description ||
                "Dành cho doanh nghiệp cung cấp thiết bị và dịch vụ sau bán hàng."}
            </p>
            <div className="public-price">
              {money(plan.monthlyPrice)}
              <small>/ tháng</small>
            </div>
            <ul>
              {[
                [plan.equipmentLimit, "thiết bị"],
                [plan.userLimit, "tài khoản nội bộ"],
                [plan.branchLimit, "chi nhánh"],
              ].map(([n, label]) => (
                <li key={label}>
                  <Check size={16} />
                  {Number(n).toLocaleString("vi-VN")} {label}
                </li>
              ))}
            </ul>
            <Link
              className="public-button public-button-outline"
              to={`/register?planId=${encodeURIComponent(plan.id)}`}
            >
              Chọn {plan.name}
              <ArrowRight size={16} />
            </Link>
          </article>
        ))}
      </div>
      <p className="public-pricing-note">
        Quota dùng để theo dõi và cảnh báo. Không tự khóa hoạt động khi vượt
        mức.
      </p>
    </div>
  );
}
export function HomePage() {
  return (
    <PublicLayout>
      <section className="public-hero">
        <div className="public-hero-copy">
          <span className="public-eyebrow">
            <span className="public-dot" /> DỊCH VỤ SAU BÁN HÀNG, ĐƯỢC KẾT NỐI
          </span>
          <h1>
            Thiết bị được chăm sóc.
            <br />
            <span>Niềm tin được giữ lại.</span>
          </h1>
          <p>
            Servio kết nối bảo hành, bảo trì, sửa chữa và chăm sóc khách hàng
            trên một nền tảng dành cho doanh nghiệp cung cấp thiết bị.
          </p>
          <div className="public-actions">
            <Link className="public-button" to="/register">
              Đăng ký sử dụng <ArrowRight size={18} />
            </Link>
            <a className="public-text-link" href="#product">
              Khám phá sản phẩm <span>↓</span>
            </a>
          </div>
          <small>
            Đăng ký nhu cầu · Trao đổi trước khi cấp quyền · Không yêu cầu thẻ
            thanh toán
          </small>
        </div>
        <div className="public-hero-graphic" aria-hidden="true">
          <div className="public-orbit" />
          <div className="public-orbit public-orbit-two" />
          <span className="public-orbit-center">
            <Wrench size={42} />
          </span>
          <span className="public-floating public-float-one">
            Tiếp nhận yêu cầu
            <Check size={16} />
          </span>
          <span className="public-floating public-float-two">
            <CalendarDays size={18} /> Bảo trì theo kế hoạch
          </span>
          <span className="public-floating public-float-three">
            Khách hàng nắm được tiến độ
            <ArrowUpRight size={18} />
          </span>
        </div>
      </section>
      <section className="public-product-section" id="product">
        <ProductShowcase />
      </section>
      <section className="public-solution" id="solution">
        <span className="public-eyebrow">
          ÍT ĐỨT ĐOẠN HƠN. THÔNG TIN ĐẦY ĐỦ HƠN.
        </span>
        <h2>
          Dịch vụ tốt bắt đầu từ
          <br />
          thông tin không bị bỏ lại.
        </h2>
        <div className="public-benefit-grid">
          <article>
            <span>01 / KẾT NỐI</span>
            <h3>Hết tìm thông tin ở nhiều nơi.</h3>
            <p>
              Hồ sơ thiết bị gắn với khách hàng, nơi lắp đặt, bàn giao và lịch
              sử. Đội ngũ làm việc từ cùng một hồ sơ đầy đủ thông tin.
            </p>
          </article>
          <article>
            <span>02 / PHỐI HỢP</span>
            <h3>Rõ việc, rõ người, rõ bước tiếp theo.</h3>
            <p>
              Yêu cầu dịch vụ, lệnh công việc và phụ tùng được theo dõi theo
              từng bước xử lý, với trách nhiệm rõ ràng.
            </p>
          </article>
          <article>
            <span>03 / MINH BẠCH</span>
            <h3>Khách hàng cũng nắm được hành trình.</h3>
            <p>
              Cổng khách hàng hỗ trợ theo dõi dịch vụ và phản hồi những xác nhận
              thuộc quyền, tách khỏi thông tin nội bộ.
            </p>
          </article>
        </div>
      </section>
      <section className="public-field">
        <div>
          <span className="public-eyebrow">
            TẠI VĂN PHÒNG. NGOÀI HIỆN TRƯỜNG.
          </span>
          <h2>
            Cùng một công việc.
            <br />
            Đúng không gian để làm.
          </h2>
          <p>
            Quản lý và điều phối trên web. Kỹ thuật viên dùng ứng dụng mobile để
            xem việc được giao, cập nhật báo cáo, checklist và phụ tùng theo
            quyền hiện có.
          </p>
        </div>
        <div
          className="public-phone"
          aria-label="Minh họa màn hình kỹ thuật viên"
        >
          <span>servio / Kỹ thuật viên</span>
          <h3>Công việc của tôi</h3>
          <strong>Kiểm tra thiết bị</strong>
          <p>Thông tin máy · Lịch sử · Liên hệ</p>
          <div>
            <Check />
            Tiếp nhận công việc
          </div>
          <div>
            <Check />
            Kiểm tra theo checklist
          </div>
          <div>
            <ClipboardList />
            Ghi nhận kết quả
          </div>
          <small>Giao diện minh họa tính năng</small>
        </div>
      </section>
      <section className="public-pricing-section">
        <Pricing />
      </section>
      <section className="public-onboarding">
        <span className="public-eyebrow">BẮT ĐẦU CÓ CHỦ ĐÍCH</span>
        <h2>
          Từ nhu cầu của bạn,
          <br />
          đến không gian vận hành.
        </h2>
        <ol>
          {[
            "Gửi nhu cầu sử dụng",
            "Xác minh và thỏa thuận",
            "Nhận lời mời quản trị",
            "Kích hoạt và bắt đầu",
          ].map((s, i) => (
            <li key={s}>
              <span>0{i + 1}</span>
              <h3>{s}</h3>
            </li>
          ))}
        </ol>
        <p>
          Gửi đăng ký chưa tạo tài khoản, chưa ký hợp đồng và chưa phát sinh
          thanh toán.
        </p>
      </section>
      <section className="public-final-cta">
        <h2>
          Chăm sóc thiết bị tốt hơn.
          <br />
          Bắt đầu bằng một cuộc trao đổi.
        </h2>
        <Link className="public-button" to="/register">
          Gửi nhu cầu của doanh nghiệp <ArrowRight size={18} />
        </Link>
      </section>
    </PublicLayout>
  );
}
export function PricingPage() {
  return (
    <PublicLayout>
      <section className="public-pricing-section public-pricing-full">
        <Pricing />
      </section>
    </PublicLayout>
  );
}
export function DataPolicyPage() {
  return (
    <PublicLayout>
      <section className="public-policy">
        <span className="public-eyebrow">THÔNG TIN DEMO</span>
        <h1>Dữ liệu đăng ký được dùng như thế nào?</h1>
        <p>
          Form dành cho doanh nghiệp muốn tìm hiểu Servio. Thông tin doanh
          nghiệp, liên hệ và quản trị viên dự kiến được lưu để Platform Admin
          xác minh, trao đổi và xử lý việc cấp quyền.
        </p>
        <p>
          Đăng ký không đồng nghĩa với ký hợp đồng hoặc chấp nhận thanh toán.
          Không nhập mật khẩu, thông tin ngân hàng, giấy tờ cá nhân hoặc dữ liệu
          khách hàng cuối. Trong môi trường đồ án, hãy dùng thông tin minh họa.
        </p>
        <p>
          Không có chức năng tra cứu hồ sơ đăng ký công khai. Chỉ tài khoản quản
          trị nền tảng có quyền được đọc/xử lý. Trang demo không tích hợp theo
          dõi marketing bên ngoài và không tuyên bố chứng nhận tuân thủ pháp lý.
        </p>
        <Link to="/register">Về form đăng ký →</Link>
      </section>
    </PublicLayout>
  );
}

const fields = [
  ["legalName", "Tên pháp lý", "text", true],
  ["displayName", "Tên hiển thị / thương hiệu", "text", false],
  ["taxCode", "Mã số thuế", "text", true],
  ["address", "Địa chỉ doanh nghiệp", "text", true],
  ["industry", "Lĩnh vực kinh doanh", "text", false],
  ["companyEmail", "Email doanh nghiệp", "email", false],
  ["companyPhone", "Điện thoại doanh nghiệp", "tel", false],
  ["contactName", "Họ tên người liên hệ", "text", true],
  ["contactPosition", "Chức vụ", "text", false],
  ["email", "Email liên hệ", "email", true],
  ["phone", "Số điện thoại liên hệ", "tel", true],
] as const;
function planEstimates(plan: PublicPlan) {
  return {
    estimatedEquipment: String(plan.equipmentLimit),
    estimatedUsers: String(plan.userLimit),
    estimatedBranches: String(plan.branchLimit),
  };
}
const estimateFields: {
  key: keyof ReturnType<typeof planEstimates>;
  label: string;
}[] = [
  { key: "estimatedEquipment", label: "Thiết bị dự kiến" },
  { key: "estimatedUsers", label: "Tài khoản nội bộ dự kiến" },
  { key: "estimatedBranches", label: "Chi nhánh dự kiến" },
];
function clearPlanEstimates(draft: Record<string, string>) {
  const next = { ...draft };
  delete next.estimatedEquipment;
  delete next.estimatedUsers;
  delete next.estimatedBranches;
  return next;
}
export function RegistrationPage() {
  const [params] = useSearchParams(),
    plans = usePublicPlans(),
    [draft, setDraft] = useState<Record<string, string>>({
      interestedPlanId: params.get("planId") ?? "",
    }),
    [same, setSame] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [uncertain, setUncertain] = useState(false),
    [done, setDone] = useState("");
  const pending = useRef<{ key: string; body: Record<string, unknown> } | null>(
      null,
    ),
    sending = useRef(false);
  const selectedPlan = plans.plans?.find(
    (plan) => plan.id === draft.interestedPlanId,
  );
  const field = (name: string, value: string) =>
    setDraft((d) => ({ ...d, [name]: value }));
  async function submit() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    if (!pending.current) {
      const body: Record<string, unknown> = {
        ...Object.fromEntries(
          Object.entries(draft).filter(([, v]) => v.trim() !== ""),
        ),
        consent: true,
      };
      if (selectedPlan) {
        const estimates = planEstimates(selectedPlan);
        for (const [key, value] of Object.entries(estimates)) {
          if (!Object.prototype.hasOwnProperty.call(draft, key))
            body[key] = value;
        }
      }
      for (const key of [
        "estimatedEquipment",
        "estimatedUsers",
        "estimatedBranches",
      ])
        if (body[key] !== undefined) body[key] = Number(body[key]);
      if (same) {
        body.adminName = body.contactName;
        body.adminEmail = body.email;
      }
      pending.current = { key: crypto.randomUUID(), body };
    }
    try {
      const result = await publicRequest<{ reference: string }>(
        "/subscription-requests",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": pending.current.key,
          },
          body: JSON.stringify(pending.current.body),
        },
      );
      setDone(result.reference);
      setUncertain(false);
      pending.current = null;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chưa xác nhận được kết quả");
      if (e instanceof PublicApiError && e.status < 500) {
        pending.current = null;
        setUncertain(false);
      } else setUncertain(true);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <PublicLayout>
      <section className="public-registration">
        <aside>
          <span className="public-eyebrow">CÙNG BẮT ĐẦU</span>
          <h1>
            Dịch vụ của bạn.
            <br />
            Một bước tiến mới.
          </h1>
          <p>
            Chia sẻ nhu cầu để Servio có đủ thông tin trao đổi cùng doanh
            nghiệp.
          </p>
          <ol>
            <li>Thông tin doanh nghiệp</li>
            <li>Người liên hệ và quản trị viên</li>
            <li>Nhu cầu và bước tiếp theo</li>
          </ol>
          <p>
            Chúng tôi xác minh và thỏa thuận trước khi cấp lời mời. Không tạo
            tài khoản ngay sau khi gửi form.
          </p>
        </aside>
        {done ? (
          <div className="public-registration-success" role="status">
            <span>
              <Check size={32} />
            </span>
            <h2>Đã ghi nhận nhu cầu của bạn.</h2>
            <p>
              Mã tham chiếu <strong>{done}</strong>
            </p>
            <p>
              Servio sẽ xử lý thông tin và trao đổi theo nội dung đã gửi. Mã này
              không phải thông tin đăng nhập.
            </p>
            <Link className="public-button" to="/">
              Về trang chủ <ArrowRight size={16} />
            </Link>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <fieldset disabled={busy || uncertain}>
              <legend>01 — Doanh nghiệp và liên hệ</legend>
              <div className="public-form-grid">
                {fields.map(([key, label, type, required]) => (
                  <label key={key}>
                    {label}
                    {required ? " *" : ""}
                    <input
                      name={key}
                      type={type}
                      required={required}
                      value={draft[key] ?? ""}
                      onChange={(e) => field(key, e.target.value)}
                      maxLength={
                        key === "address"
                          ? 500
                          : key.includes("Email") || key === "email"
                            ? 254
                            : key === "taxCode"
                              ? 30
                              : ["phone", "companyPhone"].includes(key)
                                ? 30
                                : [
                                      "contactName",
                                      "contactPosition",
                                      "industry",
                                    ].includes(key)
                                  ? 150
                                  : 200
                      }
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset disabled={busy || uncertain}>
              <legend>02 — Quản trị viên dự kiến</legend>
              <label className="public-check">
                <input
                  type="checkbox"
                  checked={same}
                  onChange={(e) => setSame(e.target.checked)}
                />
                Người liên hệ cũng là quản trị viên
              </label>
              {!same && (
                <div className="public-form-grid">
                  <label>
                    Họ tên quản trị viên *
                    <input
                      required
                      value={draft.adminName ?? ""}
                      maxLength={150}
                      onChange={(e) => field("adminName", e.target.value)}
                    />
                  </label>
                  <label>
                    Email quản trị viên *
                    <input
                      required
                      type="email"
                      value={draft.adminEmail ?? ""}
                      maxLength={254}
                      onChange={(e) => field("adminEmail", e.target.value)}
                    />
                  </label>
                </div>
              )}
            </fieldset>
            <fieldset disabled={busy || uncertain}>
              <legend>03 — Nhu cầu sử dụng</legend>
              <label>
                Gói quan tâm
                <select
                  value={draft.interestedPlanId ?? ""}
                  onChange={(e) => {
                    const planId = e.target.value;
                    const plan = plans.plans?.find(
                      (item) => item.id === planId,
                    );
                    setDraft((current) => ({
                      ...(plan ? clearPlanEstimates(current) : current),
                      interestedPlanId: planId,
                    }));
                  }}
                >
                  <option value="">Chưa xác định — cần tư vấn</option>
                  {draft.interestedPlanId &&
                    !plans.plans?.some(
                      (p) => p.id === draft.interestedPlanId,
                    ) && (
                      <option value={draft.interestedPlanId}>
                        Gói đã chọn — cần kiểm tra lại danh mục
                      </option>
                    )}
                  {plans.plans?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {money(p.monthlyPrice)} / tháng
                    </option>
                  ))}
                </select>
              </label>
              {plans.error && (
                <p role="alert">
                  Chưa tải được gói. Bạn có thể chọn cần tư vấn.{" "}
                  <button type="button" onClick={plans.retry}>
                    Thử lại
                  </button>
                </p>
              )}
              <div className="public-form-grid">
                {estimateFields.map(({ key, label }) => (
                  <label key={key}>
                    {label}
                    <input
                      name={key}
                      type="number"
                      min="0"
                      max="1000000"
                      step="1"
                      value={
                        draft[key] ??
                        (selectedPlan ? planEstimates(selectedPlan)[key] : "")
                      }
                      onChange={(e) => field(key, e.target.value)}
                    />
                  </label>
                ))}
                <label>
                  Ngày dự kiến triển khai
                  <input
                    type="date"
                    value={draft.plannedStart ?? ""}
                    onChange={(e) => field("plannedStart", e.target.value)}
                  />
                </label>
              </div>
              <label>
                Điều doanh nghiệp cần hỗ trợ
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={draft.needs ?? ""}
                  onChange={(e) => field("needs", e.target.value)}
                />
              </label>
              <div className="public-honeypot" aria-hidden="true">
                <input
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={draft.website ?? ""}
                  onChange={(e) => field("website", e.target.value)}
                />
              </div>
              <label className="public-check">
                <input type="checkbox" required />
                Tôi đồng ý cung cấp thông tin để Servio xử lý yêu cầu và liên
                hệ. Đây chưa phải việc ký hợp đồng.
              </label>
              <Link to="/data-policy">Tìm hiểu cách xử lý thông tin</Link>
            </fieldset>
            {error && (
              <p className="public-error" role="alert">
                {error}
              </p>
            )}
            {uncertain && (
              <p role="status">
                Chưa xác nhận được kết quả. Nội dung được giữ trong tab này; thử
                lại sẽ dùng đúng mã gửi cũ để tránh trùng.
              </p>
            )}
            <button
              className="public-button"
              disabled={busy}
              type={uncertain ? "button" : "submit"}
              onClick={uncertain ? () => void submit() : undefined}
            >
              {busy
                ? "Đang ghi nhận…"
                : uncertain
                  ? "Thử lại cùng nội dung"
                  : "Gửi nhu cầu sử dụng"}
              <ArrowRight size={17} />
            </button>
          </form>
        )}
      </section>
    </PublicLayout>
  );
}
