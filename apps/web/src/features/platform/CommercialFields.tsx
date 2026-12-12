import { useState } from "react";
import { useDirectory } from "../../routes/registration-data";
import { State } from "../../routes/administration-ui";
import type { Page } from "../../types/domain";
import { exclusiveEnd, money, previewPrice, type Plan } from "./platform-data";

export default function CommercialFields({
  earliest = "",
  includeVersion = false,
}: {
  earliest?: string;
  includeVersion?: boolean;
}) {
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [plan, setPlan] = useState<Plan | null>(null);
  const [price, setPrice] = useState(""),
    [months, setMonths] = useState("12"),
    [discount, setDiscount] = useState("0"),
    [start, setStart] = useState(earliest);
  const plans = useDirectory<Page<Plan>>(
    "organization",
    `/platform/plans?active=true&pageSize=20&page=${page}&q=${encodeURIComponent(q)}`,
  );
  const bps = /^\d{1,3}(\.\d{1,2})?$/.test(discount)
    ? Number(discount.split(".")[0]) * 100 +
      Number((discount.split(".")[1] ?? "").padEnd(2, "0"))
    : NaN;
  const total = previewPrice(Number(price), Number(months), bps),
    ends = exclusiveEnd(start, Number(months));
  return (
    <div className="ws-full">
      <h3>Điều khoản thuê bao Servio</h3>
      <p>
        Snapshot giá và quota được lưu khi ký; catalogue thay đổi không sửa các
        kỳ đã ký.
      </p>
      <div className="platform-toolbar">
        <label>
          Tìm gói
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label>
          Gói đang cung cấp
          <select
            value={plan?.id ?? ""}
            onChange={(e) => {
              const selected = plans.value?.items.find(
                (p) => p.id === e.target.value,
              );
              if (selected) {
                setPlan(selected);
                setPrice(String(selected.monthlyPrice));
              }
            }}
            required
          >
            <option value="">Chọn gói</option>
            {plan && !plans.value?.items.some((p) => p.id === plan.id) && (
              <option value={plan.id}>{plan.name}</option>
            )}
            {plans.value?.items.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {money(p.monthlyPrice)} / tháng
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((p) => p - 1)}
        >
          Trước
        </button>
        <button
          type="button"
          disabled={!plans.value || page * 20 >= plans.value.total}
          onClick={() => setPage((p) => p + 1)}
        >
          Sau
        </button>
      </div>
      <State {...plans} />
      <input type="hidden" name="planId" value={plan?.id ?? ""} />
      <input type="hidden" name="plan" value={plan?.code ?? ""} />
      {includeVersion && (
        <input type="hidden" name="planVersion" value={plan?.version ?? ""} />
      )}
      {plan && (
        <p>
          Quota: {plan.equipmentLimit.toLocaleString("vi-VN")} thiết bị ·{" "}
          {plan.userLimit} tài khoản · {plan.branchLimit} chi nhánh. Phí niêm
          yết: {money(plan.monthlyPrice)} / tháng.
        </p>
      )}
      <div className="ws-form-grid">
        <label>
          Đơn giá tháng thỏa thuận (VND)
          <input
            name="monthlyPrice"
            type="number"
            min="0"
            max="1000000000"
            step="1"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            required
          />
        </label>
        <label>
          Số tháng
          <input
            name="months"
            type="number"
            min="1"
            max="120"
            step="1"
            value={months}
            onChange={(e) => setMonths(e.target.value)}
            required
          />
        </label>
        <label>
          Chiết khấu (%)
          <input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
            required
          />
        </label>
        <input
          type="hidden"
          name="discountBps"
          value={Number.isFinite(bps) ? bps : ""}
        />
        <label>
          Kỳ chính
          <select name="primary" defaultValue="true">
            <option value="true">Kỳ chính (MRR / quota)</option>
            <option value="false">Không phải kỳ chính</option>
          </select>
        </label>
        <label>
          Ngày bắt đầu kỳ
          <input
            name="startsOn"
            type="date"
            min={earliest || undefined}
            value={start}
            onChange={(e) => setStart(e.target.value)}
            required
          />
        </label>
        <label>
          Ngày cuối kỳ (tự tính)
          <input name="endsOn" type="date" value={ends} readOnly required />
        </label>
      </div>
      <p role="status">
        Giá trị kỳ dự kiến:{" "}
        {total === null || !price ? "Chưa đủ dữ liệu hợp lệ" : money(total)}.
        Kết quả lưu từ server là chính thức.
      </p>
      <p>
        Ngày cuối kỳ = ngày bắt đầu cộng số tháng lịch (clamp ngày cuối tháng
        đích) trừ một ngày. Đơn giá, tháng và giảm giá không gồm VAT/phí phát
        sinh.
      </p>
    </div>
  );
}
