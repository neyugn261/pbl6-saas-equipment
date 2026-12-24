import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Check, LockKeyhole, MapPin } from "lucide-react";
import { money } from "../platform/platform-data";
import { PublicApiError, publicRequest, usePublicPlans } from "./public-data";
import { useVietnamDivisions } from "./vietnam-divisions";
import { composeAddress, estimateFields, planEstimates, registrationFields, registrationPayload, selectRegistrationPlan, todayInVietnam, validateRegistration, phoneValue, type RegistrationDraft } from "./registration-model";

export default function RegistrationForm() {
  const [params] = useSearchParams();
  const plans = usePublicPlans(), addresses = useVietnamDivisions();
  const [draft, setDraft] = useState<RegistrationDraft>({ interestedPlanId: params.get("planId") ?? "" });
  const [same, setSame] = useState(true), [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uncertain, setUncertain] = useState(false), [done, setDone] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const pending = useRef<{ key: string; body: Record<string, unknown> } | null>(null), sending = useRef(false);
  const selectedPlan = plans.plans?.find(plan => plan.id === draft.interestedPlanId);
  const lockedPlan = Boolean(draft.interestedPlanId);
  const province = addresses.divisions.find(item => item.code === draft.provinceCode);
  const fullAddress = composeAddress(draft, addresses.divisions);
  function field(name: string, value: string) {
    setDraft(current => ({ ...current, [name]: value, ...(name === "provinceCode" ? { wardCode: "" } : {}) }));
    setErrors(current => { const next = { ...current }; delete next[name]; if (name === "provinceCode") delete next.wardCode; return next; });
  }
  function checkField(name: string) {
    const all = validateRegistration(draft, same, consent, addresses.divisions, selectedPlan);
    setErrors(current => { const next = { ...current }; if (all[name]) next[name] = all[name]; else delete next[name]; return next; });
  }
  function input(config: { key: string; label: string; max: number; required?: boolean; type?: "text" | "email" | "tel"; hint: string; autoComplete?: string; inputMode?: "text" }) {
    const id = `registration-${config.key}`;
    return <label className="public-form-field" key={config.key} htmlFor={id}>
      <span>{config.label}{config.required && <span aria-hidden="true"> *</span>}</span>
      <input id={id} name={config.key} aria-label={config.label} type={config.type ?? "text"} required={config.required} maxLength={config.max} autoComplete={config.autoComplete} inputMode={config.inputMode} value={draft[config.key] ?? ""} aria-invalid={!!errors[config.key]} aria-describedby={`${id}-help`}
        onChange={event => field(config.key, event.target.value)} onBlur={() => { if (config.type === "tel" && draft[config.key]) field(config.key, phoneValue(draft[config.key])); checkField(config.key); }} />
      <small id={`${id}-help`} className={errors[config.key] ? "public-field-error" : "public-field-hint"}>{errors[config.key] || config.hint}</small>
    </label>;
  }
  async function submit() {
    if (sending.current) return;
    if (!pending.current) {
      const invalid = validateRegistration(draft, same, consent, addresses.divisions, selectedPlan);
      setErrors(invalid);
      if (Object.keys(invalid).length) {
        setError("Vui lòng kiểm tra các trường được đánh dấu trước khi gửi.");
        form.current?.querySelector<HTMLElement>(`[name="${Object.keys(invalid)[0]}"]`)?.focus();
        return;
      }
      pending.current = { key: crypto.randomUUID(), body: registrationPayload(draft, same, addresses.divisions, selectedPlan) };
    }
    sending.current = true;
    setBusy(true); setError("");
    try {
      const result = await publicRequest<{ reference: string }>("/subscription-requests", {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": pending.current.key }, body: JSON.stringify(pending.current.body),
      });
      setDone(result.reference); setUncertain(false); pending.current = null;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chưa xác nhận được kết quả");
      if (e instanceof PublicApiError && e.status < 500) {
        pending.current = null; setUncertain(false);
        if (["PLAN_CHANGED", "PLAN_UNAVAILABLE"].includes(e.code ?? "")) plans.retry();
      } else setUncertain(true);
    } finally { sending.current = false; setBusy(false); }
  }
  return <section className="public-registration">
    <aside><span className="public-eyebrow">CÙNG BẮT ĐẦU</span><h1>Dịch vụ của bạn.<br />Một bước tiến mới.</h1>
      <p>Chia sẻ nhu cầu để Servio có đủ thông tin trao đổi cùng doanh nghiệp.</p>
      <ol><li>Thông tin và địa chỉ doanh nghiệp</li><li>Người liên hệ và quản trị viên</li><li>Gói sử dụng và bước tiếp theo</li></ol>
      <div className="public-registration-aside-note"><Check size={18} aria-hidden="true" /><p>Chúng tôi xác minh và thỏa thuận trước khi cấp lời mời. Gửi nhu cầu chưa tạo tài khoản và chưa phát sinh thanh toán.</p></div>
    </aside>
    {done ? <div className="public-registration-success" role="status"><span><Check size={32} /></span><h2>Đã ghi nhận nhu cầu của bạn.</h2><p>Mã tham chiếu <strong>{done}</strong></p><p>Servio sẽ xử lý thông tin và trao đổi theo nội dung đã gửi. Mã này không phải thông tin đăng nhập.</p><Link className="public-button" to="/">Về trang chủ <ArrowRight size={16} /></Link></div> :
      <form ref={form} noValidate onSubmit={event => { event.preventDefault(); void submit(); }}>
        <div className="public-registration-form-title"><h2>Đăng ký nhu cầu sử dụng</h2><p>Các trường có dấu * là bắt buộc.</p></div>
        <fieldset disabled={busy || uncertain}><legend><span>01</span> Thông tin doanh nghiệp</legend>
          <div className="public-form-grid">{registrationFields.slice(0, 6).map(input)}</div>
          <div className="public-address-heading"><MapPin size={17} aria-hidden="true" /><h3>Địa chỉ doanh nghiệp</h3></div>
          <div className="public-form-grid">
            <label className="public-form-field" htmlFor="registration-provinceCode"><span>Tỉnh/Thành phố *</span>
              <select id="registration-provinceCode" name="provinceCode" aria-label="Tỉnh/Thành phố" required disabled={addresses.loading || !!addresses.error} value={draft.provinceCode ?? ""} onChange={event => field("provinceCode", event.target.value)} onBlur={() => checkField("provinceCode")} aria-invalid={!!errors.provinceCode} aria-describedby="registration-province-help">
                <option value="">{addresses.loading ? "Đang tải tỉnh/thành phố…" : "Chọn Tỉnh/Thành phố"}</option>{addresses.divisions.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select><small id="registration-province-help" className={errors.provinceCode ? "public-field-error" : "public-field-hint"}>{errors.provinceCode || "Chọn nơi đặt trụ sở doanh nghiệp."}</small>
            </label>
            <label className="public-form-field" htmlFor="registration-wardCode"><span>Phường/Xã/Đặc khu *</span>
              <select id="registration-wardCode" name="wardCode" aria-label="Phường/Xã/Đặc khu" required disabled={!province || addresses.loading || !!addresses.error} value={draft.wardCode ?? ""} onChange={event => field("wardCode", event.target.value)} onBlur={() => checkField("wardCode")} aria-invalid={!!errors.wardCode} aria-describedby="registration-ward-help">
                <option value="">{province ? "Chọn Phường/Xã/Đặc khu" : "Chọn Tỉnh/Thành phố trước"}</option>{province?.wards.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select><small id="registration-ward-help" className={errors.wardCode ? "public-field-error" : "public-field-hint"}>{errors.wardCode || "Danh sách theo Tỉnh/Thành phố đã chọn."}</small>
            </label>
            <div className="public-form-wide">{input({ key: "addressLine", label: "Số nhà, tên đường / thôn, ấp", required: true, max: 300, hint: "Nhập vị trí chi tiết; không cần nhập lại tỉnh và phường/xã.", autoComplete: "street-address" })}</div>
          </div>
          {addresses.error && <div role="alert" className="public-address-status"><p>{addresses.error}</p><button type="button" onClick={addresses.retry}>Tải lại danh mục địa chỉ</button></div>}
          {fullAddress && <div className="public-address-preview"><span>ĐỊA CHỈ ĐẦY ĐỦ</span><p>{fullAddress}</p></div>}
        </fieldset>
        <fieldset disabled={busy || uncertain}><legend><span>02</span> Người liên hệ và quản trị viên</legend>
          <div className="public-form-grid">{registrationFields.slice(6).map(input)}</div>
          <label className="public-check public-same-admin"><input name="sameAdmin" type="checkbox" checked={same} onChange={event => setSame(event.target.checked)} /><span>Người liên hệ cũng là quản trị viên dự kiến<small>Lời mời kích hoạt sẽ gửi đến email này sau khi được duyệt.</small></span></label>
          {!same && <div className="public-form-grid">{input({ key: "adminName", label: "Họ tên quản trị viên", required: true, max: 150, hint: "Người được đề xuất quản trị tài khoản doanh nghiệp.", autoComplete: "name" })}{input({ key: "adminEmail", label: "Email quản trị viên", required: true, type: "email", max: 254, hint: "Email nhận lời mời sau khi hồ sơ được duyệt.", autoComplete: "email" })}</div>}
        </fieldset>
        <fieldset disabled={busy || uncertain}><legend><span>03</span> Gói sử dụng và nhu cầu</legend>
          <label className="public-form-field" htmlFor="registration-interestedPlanId"><span>Gói quan tâm</span><select id="registration-interestedPlanId" name="interestedPlanId" aria-label="Gói quan tâm" value={draft.interestedPlanId ?? ""} onChange={event => { setDraft(current => selectRegistrationPlan(current, event.target.value)); setErrors(current => { const next = { ...current }; delete next.interestedPlanId; for (const field of estimateFields) delete next[field.key]; return next; }); }} aria-invalid={!!errors.interestedPlanId} aria-describedby="registration-plan-help">
            <option value="">Chưa xác định — cần tư vấn</option>{lockedPlan && !selectedPlan && <option value={draft.interestedPlanId}>{plans.error ? "Chưa xác nhận được gói đã chọn" : plans.plans ? "Gói đã chọn không còn trong danh mục" : "Đang tải gói đã chọn…"}</option>}{plans.plans?.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {money(plan.monthlyPrice)} / tháng</option>)}
          </select><small id="registration-plan-help" className={errors.interestedPlanId ? "public-field-error" : "public-field-hint"}>{errors.interestedPlanId || "Chọn gói khác để thay đổi các thông số đi kèm."}</small></label>
          {plans.error && <div className="public-address-status" role="alert"><p>Chưa tải được danh mục gói. Bạn có thể chọn cần tư vấn.</p><button type="button" onClick={plans.retry}>Tải lại danh mục gói</button></div>}
          {selectedPlan && <div className="public-selected-plan"><div><span>GÓI ĐÃ CHỌN</span><h3>{selectedPlan.name}</h3></div><div><strong>{money(selectedPlan.monthlyPrice)}</strong><small>/ tháng · giá niêm yết tham khảo</small></div></div>}
          {lockedPlan && <p className="public-plan-lock"><LockKeyhole size={15} aria-hidden="true" />Thông số cố định theo gói; không chỉnh sửa trực tiếp.</p>}
          <div className="public-form-grid public-plan-limits">{estimateFields.map(item => <label className="public-form-field" key={item.key} htmlFor={`registration-${item.key}`}><span>{item.label}{!lockedPlan && " dự kiến"}</span>
            <input id={`registration-${item.key}`} name={item.key} aria-label={item.label} type="number" inputMode="numeric" min="0" max={item.max} step="1" readOnly={lockedPlan} value={lockedPlan ? selectedPlan ? planEstimates(selectedPlan)[item.key] : "" : draft[item.key] ?? ""} placeholder={lockedPlan ? "Đang xác nhận gói" : "Chưa xác định"} onChange={event => { if (!lockedPlan) field(item.key, event.target.value); }} onBlur={() => checkField(item.key)} aria-invalid={!!errors[item.key]} aria-describedby={`registration-${item.key}-help`} />
            <small id={`registration-${item.key}-help`} className={errors[item.key] ? "public-field-error" : "public-field-hint"}>{errors[item.key] || (lockedPlan ? "Giới hạn đi kèm gói đã chọn." : "Không bắt buộc · nhập số nguyên từ 0.")}</small>
          </label>)}</div>
          <label className="public-form-field" htmlFor="registration-plannedStart"><span>Ngày dự kiến triển khai</span><input id="registration-plannedStart" name="plannedStart" aria-label="Ngày dự kiến triển khai" type="date" min={todayInVietnam()} value={draft.plannedStart ?? ""} onChange={event => field("plannedStart", event.target.value)} onBlur={() => checkField("plannedStart")} aria-invalid={!!errors.plannedStart} aria-describedby="registration-date-help" /><small id="registration-date-help" className={errors.plannedStart ? "public-field-error" : "public-field-hint"}>{errors.plannedStart || "Không bắt buộc · chọn ngày từ hôm nay trở đi."}</small></label>
          <label className="public-form-field" htmlFor="registration-needs"><span>Điều doanh nghiệp cần hỗ trợ</span><textarea id="registration-needs" name="needs" aria-label="Điều doanh nghiệp cần hỗ trợ" rows={4} maxLength={2000} value={draft.needs ?? ""} onChange={event => field("needs", event.target.value)} onBlur={() => checkField("needs")} aria-invalid={!!errors.needs} aria-describedby="registration-needs-help" /><small id="registration-needs-help" className={errors.needs ? "public-field-error" : "public-field-hint"}>{errors.needs || `${(draft.needs?.length ?? 0).toLocaleString("vi-VN")} / 2.000 ký tự · không bắt buộc.`}</small></label>
          <div className="public-honeypot" aria-hidden="true"><input name="website" tabIndex={-1} autoComplete="off" value={draft.website ?? ""} onChange={event => field("website", event.target.value)} /></div>
          <label className="public-check public-consent"><input name="consent" type="checkbox" required checked={consent} aria-invalid={!!errors.consent} aria-describedby="registration-consent-help" onChange={event => { setConsent(event.target.checked); setErrors(current => { const next = { ...current }; delete next.consent; return next; }); }} /><span>Tôi đồng ý cung cấp thông tin để Servio xử lý yêu cầu và liên hệ. Đây chưa phải việc ký hợp đồng.</span></label>
          {errors.consent && <p id="registration-consent-help" className="public-field-error">{errors.consent}</p>}<Link to="/data-policy">Tìm hiểu cách xử lý thông tin</Link>
        </fieldset>
        {error && <p className="public-error" role="alert">{error}</p>}{uncertain && <p role="status">Chưa xác nhận được kết quả. Nội dung được giữ trong tab này; thử lại sẽ dùng đúng mã gửi cũ để tránh trùng.</p>}
        <button className="public-button public-registration-submit" disabled={busy} type={uncertain ? "button" : "submit"} onClick={uncertain ? () => void submit() : undefined}>{busy ? "Đang ghi nhận…" : uncertain ? "Thử lại cùng nội dung" : "Gửi nhu cầu sử dụng"}<ArrowRight size={17} /></button>
      </form>}
  </section>;
}