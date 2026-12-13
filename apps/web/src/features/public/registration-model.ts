import type { PublicPlan } from "./public-data";

export type Division = { code: string; name: string; wards: { code: string; name: string }[] };
export type RegistrationDraft = Record<string, string>;
export const registrationFields = [
  { key: "legalName", label: "Tên pháp lý doanh nghiệp", required: true, max: 200, hint: "Tên đầy đủ trên giấy đăng ký doanh nghiệp.", autoComplete: "organization" },
  { key: "displayName", label: "Tên hiển thị / thương hiệu", max: 200, hint: "Không bắt buộc · tối đa 200 ký tự." },
  { key: "taxCode", label: "Mã số thuế", required: true, max: 14, hint: "10 chữ số, hoặc 13 chữ số cho đơn vị phụ thuộc.", inputMode: "text" },
  { key: "industry", label: "Lĩnh vực kinh doanh", max: 150, hint: "Ví dụ: cung cấp thiết bị điện lạnh." },
  { key: "companyEmail", label: "Email doanh nghiệp", type: "email", max: 254, hint: "Không bắt buộc · ví dụ: lienhe@congty.vn.", autoComplete: "email" },
  { key: "companyPhone", label: "Điện thoại doanh nghiệp", type: "tel", max: 30, hint: "Không bắt buộc · số trong nước hoặc mã quốc tế.", autoComplete: "tel" },
  { key: "contactName", label: "Họ tên người liên hệ", required: true, max: 150, hint: "Người Servio sẽ liên hệ để trao đổi nhu cầu.", autoComplete: "name" },
  { key: "contactPosition", label: "Chức vụ", max: 150, hint: "Không bắt buộc · ví dụ: Trưởng phòng dịch vụ." },
  { key: "email", label: "Email liên hệ", type: "email", required: true, max: 254, hint: "Địa chỉ email bạn đang sử dụng.", autoComplete: "email" },
  { key: "phone", label: "Số điện thoại liên hệ", type: "tel", required: true, max: 30, hint: "Ví dụ: 0901234567 hoặc +84901234567.", autoComplete: "tel" },
] as const;
export const estimateFields = [
  { key: "estimatedEquipment", label: "Thiết bị", max: 1000000000 },
  { key: "estimatedUsers", label: "Tài khoản nội bộ", max: 1000000 },
  { key: "estimatedBranches", label: "Chi nhánh", max: 100000 },
] as const;
export const phoneValue = (value: string) => value.trim().replace(/[ ()-]/g, "");
export function planEstimates(plan: PublicPlan) {
  return { estimatedEquipment: String(plan.equipmentLimit), estimatedUsers: String(plan.userLimit), estimatedBranches: String(plan.branchLimit) };
}
export function selectRegistrationPlan(draft: RegistrationDraft, id: string) {
  const next: RegistrationDraft = { ...draft, interestedPlanId: id };
  for (const field of estimateFields) delete next[field.key];
  return next;
}
export function composeAddress(draft: RegistrationDraft, divisions: Division[]) {
  const province = divisions.find(item => item.code === draft.provinceCode);
  const ward = province?.wards.find(item => item.code === draft.wardCode);
  return province && ward && draft.addressLine?.trim() ? `${draft.addressLine.trim()}, ${ward.name}, ${province.name}` : "";
}
export function todayInVietnam() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function validEmail(value: string) {
  if (value.length > 254) return false;
  const split = value.split("@");
  if (split.length !== 2) return false;
  const [local, domain] = split;
  return local.length > 0 && local.length <= 64 && !local.startsWith(".") && !local.endsWith(".") && !local.includes("..") &&
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) && domain.includes(".") &&
    domain.split(".").every(label => label.length > 0 && label.length <= 63 && /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label));
}
export function validateRegistration(draft: RegistrationDraft, sameAdmin: boolean, consent: boolean, divisions: Division[], plan?: PublicPlan, today = todayInVietnam()) {
  const errors: Record<string, string> = {};
  const text = (key: string, label: string, max: number, required = false) => {
    const value = draft[key]?.trim() ?? "";
    if (required && !value) errors[key] = `Vui lòng nhập ${label.toLowerCase()}.`;
    else if (value.length > max) errors[key] = `Tối đa ${max.toLocaleString("vi-VN")} ký tự.`;
    else if (/[<>]/.test(value) || [...value].some(character => { const code = character.charCodeAt(0); return (code < 32 && ![9, 10, 13].includes(code)) || code === 127; })) errors[key] = "Chỉ nhập văn bản, không chứa HTML hoặc ký tự điều khiển.";
    return value;
  };
  for (const field of registrationFields) text(field.key, field.label, field.max, "required" in field && field.required);
  if (draft.taxCode?.trim() && !/^(?:\d{10}|\d{10}-?\d{3})$/.test(draft.taxCode.trim())) errors.taxCode = "Mã số thuế cần 10 hoặc 13 chữ số (có thể có dấu - trước 3 số cuối).";
  for (const key of ["email", "companyEmail", ...(!sameAdmin ? ["adminEmail"] : [])]) {
    if (draft[key]?.trim() && !validEmail(draft[key].trim())) errors[key] = "Email chưa đúng định dạng, ví dụ: ten@congty.vn (tối đa 254 ký tự).";
  }
  for (const key of ["phone", "companyPhone"]) if (draft[key]?.trim() && !/^(?:0\d{9,10}|\+[1-9]\d{7,14})$/.test(phoneValue(draft[key]))) errors[key] = "Nhập 10–11 số bắt đầu bằng 0, hoặc mã quốc tế + và 8–15 chữ số.";
  const province = divisions.find(item => item.code === draft.provinceCode);
  if (!province) errors.provinceCode = "Vui lòng chọn Tỉnh/Thành phố trong danh sách.";
  if (!province?.wards.some(item => item.code === draft.wardCode)) errors.wardCode = "Vui lòng chọn Phường/Xã thuộc Tỉnh/Thành phố đã chọn.";
  text("addressLine", "số nhà, tên đường / thôn, ấp", 300, true);
  if (composeAddress(draft, divisions).length > 500) errors.addressLine = "Địa chỉ đầy đủ không được vượt quá 500 ký tự.";
  if (!sameAdmin) { text("adminName", "họ tên quản trị viên", 150, true); text("adminEmail", "email quản trị viên", 254, true); }
  if (draft.interestedPlanId && !plan) errors.interestedPlanId = "Gói đã chọn chưa được xác nhận. Tải lại danh mục hoặc chọn cần tư vấn.";
  if (!draft.interestedPlanId) for (const field of estimateFields) {
    const value = draft[field.key]?.trim();
    if (value && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > field.max)) errors[field.key] = `Nhập số nguyên từ 0 đến ${field.max.toLocaleString("vi-VN")}.`;
  }
  text("needs", "nhu cầu", 2000);
  if (draft.plannedStart && (!/^\d{4}-\d{2}-\d{2}$/.test(draft.plannedStart) || Number.isNaN(Date.parse(draft.plannedStart)) || new Date(draft.plannedStart).toISOString().slice(0, 10) !== draft.plannedStart || draft.plannedStart < today)) errors.plannedStart = "Chọn ngày hợp lệ từ hôm nay trở đi.";
  if (!consent) errors.consent = "Cần đồng ý cho Servio xử lý thông tin để gửi yêu cầu.";
  return errors;
}
export function registrationPayload(draft: RegistrationDraft, sameAdmin: boolean, divisions: Division[], plan?: PublicPlan) {
  const fields = [...registrationFields.map(field => field.key), "adminName", "adminEmail", "interestedPlanId", "plannedStart", "needs", "website"];
  const body: Record<string, unknown> = Object.fromEntries(fields.filter(key => draft[key]?.trim()).map(key => [key, draft[key].trim()]));
  body.address = composeAddress(draft, divisions);
  for (const key of ["email", "companyEmail", "adminEmail"]) if (typeof body[key] === "string") body[key] = body[key].toLowerCase();
  for (const key of ["phone", "companyPhone"]) if (typeof body[key] === "string") body[key] = phoneValue(body[key]);
  const estimates = plan ? planEstimates(plan) : draft;
  for (const field of estimateFields) if (estimates[field.key]?.trim()) body[field.key] = Number(estimates[field.key]);
  if (sameAdmin) { body.adminName = body.contactName; body.adminEmail = body.email; }
  body.consent = true;
  return body;
}