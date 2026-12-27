import { useRef, useState, type FormEvent } from "react";
import { Star, Plus, Trash2, Wallet, MessageSquare } from "lucide-react";
import { api } from "../../api/client";
import { getSessionGeneration, useSession } from "../../auth/session";
import { useDirectory, errorText } from "../../routes/registration-data";
import { AdminDialog } from "../../routes/administration-ui";
import { ServiceCard } from "./ServiceDetailUI";
import { RelatedName } from "./WorkspaceUI";
import "./service-quality.css";

import { costMoney } from "./service-cost-format";
type Feedback = { rating: number; comment: string; createdAt: string };
type CostItem = {
  type: "LABOR" | "TRAVEL";
  description: string;
  quantity: number;
  unitCost: string;
};
type Revision = {
  actorId: string;
  version: number;
  items: CostItem[];
  totalAmount: string;
  reason: string;
  createdAt: string;
};
const blank = (): CostItem => ({
  type: "LABOR",
  description: "",
  quantity: 1,
  unitCost: "",
});
const secondary = "ws-button ws-button--secondary";

export default function ServiceQualityPanel({
  requestId,
}: {
  requestId: string;
}) {
  const { profile } = useSession();
  const customer = profile?.userType === "CUSTOMER";
  const permitted = customer
    ? profile.roles.includes("CUSTOMER_ADMIN")
    : profile?.roles.some(
        (r) => r === "TENANT_ADMIN" || r === "SERVICE_MANAGER",
      );
  return permitted ? (
    <QualityContent
      key={getSessionGeneration() + requestId}
      requestId={requestId}
      customer={customer}
    />
  ) : null;
}
function QualityContent({
  requestId,
  customer,
}: {
  requestId: string;
  customer: boolean;
}) {
  const [revision, reload] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState<"feedback" | "costs">(),
    [rating, setRating] = useState(0),
    [comment, setComment] = useState(""),
    [reason, setReason] = useState("");
  const [lines, setLines] = useState<CostItem[]>([blank()]);
  const lock = useRef(false);
  const endpoint = "/service-requests/" + requestId;
  const feedback = useDirectory<{
    feedback: Feedback | null;
    canSubmit: boolean;
  }>("requestsLive", endpoint + "/feedback", revision);
  const costs = useDirectory<{ current: Revision | null; history: Revision[] }>(
    "requestsLive",
    customer ? null : endpoint + "/internal-costs",
    revision,
  );
  async function save(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const generation = getSessionGeneration();
    try {
      await api.requestsLive(
        endpoint + (dialog === "feedback" ? "/feedback" : "/internal-costs"),
        {
          method: "POST",
          body:
            dialog === "feedback"
              ? { rating, comment }
              : {
                  version: costs.value?.current?.version ?? 0,
                  reason,
                  items: lines,
                },
        },
      );
      if (generation !== getSessionGeneration()) return;
      setNotice(
        dialog === "feedback"
          ? "Cảm ơn bạn đã đánh giá dịch vụ."
          : "Đã lưu chi phí nội bộ và lịch sử cập nhật.",
      );
      setDialog(undefined);
      reload((v) => v + 1);
    } catch (e) {
      if (generation === getSessionGeneration()) setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function openCosts() {
    setLines(
      costs.value?.current?.items.length
        ? costs.value.current.items.map(
            ({ type, description, quantity, unitCost }) => ({
              type,
              description,
              quantity,
              unitCost,
            }),
          )
        : [blank()],
    );
    setReason("");
    setError("");
    setDialog("costs");
  }
  function update(i: number, field: keyof CostItem, value: string | number) {
    setLines((old) =>
      old.map((x, n) => (n === i ? { ...x, [field]: value } : x)),
    );
  }
  return (
    <div className="service-quality">
      {notice && (
        <p className="service-quality-success" role="status">
          {notice}
        </p>
      )}
      <ServiceCard
        title="Đánh giá sau dịch vụ"
        actions={
          feedback.value?.canSubmit ? (
            <button
              className="ws-button"
              onClick={() => {
                setError("");
                setDialog("feedback");
              }}
            >
              <Star size={16} />
              Đánh giá dịch vụ
            </button>
          ) : undefined
        }
      >
        {feedback.loading ? (
          <p role="status">Đang tải đánh giá…</p>
        ) : feedback.error ? (
          <p role="alert">{feedback.error}</p>
        ) : feedback.value?.feedback ? (
          <div className="service-quality-feedback">
            <strong>
              <Star size={20} />
              {feedback.value.feedback.rating}/5
            </strong>
            <p>
              {feedback.value.feedback.comment ||
                "Khách hàng không để lại nhận xét."}
            </p>
            <small>
              {new Date(feedback.value.feedback.createdAt).toLocaleString(
                "vi-VN",
              )}
            </small>
          </div>
        ) : (
          <p>
            {customer
              ? "Bạn có thể đánh giá sau khi xác nhận kết quả và đóng hồ sơ."
              : "Khách hàng chưa gửi đánh giá."}
          </p>
        )}
      </ServiceCard>
      {!customer && (
        <ServiceCard
          title="Chi phí nhân công & di chuyển nội bộ"
          actions={
            <button
              className={secondary}
              disabled={costs.loading || !!costs.error}
              onClick={openCosts}
            >
              <Wallet size={16} />
              {costs.value?.current ? "Cập nhật chi phí" : "Ghi nhận chi phí"}
            </button>
          }
        >
          <p>
            Chi phí doanh nghiệp chịu được ghi theo từng ca. Giá khách hàng chấp
            thuận được quản lý trong dự toán.
          </p>
          {costs.loading ? (
            <p role="status">Đang tải chi phí…</p>
          ) : costs.error ? (
            <p role="alert">{costs.error}</p>
          ) : costs.value?.current ? (
            <>
              <strong className="service-quality-total">
                {costMoney(costs.value.current.totalAmount)}
              </strong>
              <div className="service-quality-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Hạng mục</th>
                      <th>Nội dung</th>
                      <th>Số lượng</th>
                      <th>Giá vốn / đơn vị</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costs.value.current.items.map((x, i) => (
                      <tr key={i}>
                        <td>
                          {x.type === "LABOR" ? "Nhân công" : "Di chuyển"}
                        </td>
                        <td>{x.description}</td>
                        <td>{x.quantity}</td>
                        <td>{costMoney(x.unitCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details>
                <summary>
                  Lịch sử {costs.value.history.length} phiên bản
                </summary>
                {costs.value.history.map((x) => (
                  <p key={x.version}>
                    Phiên bản {x.version} ·{" "}
                    {new Date(x.createdAt).toLocaleString("vi-VN")} ·{" "}
                    {costMoney(x.totalAmount)}
                    {" · "}
                    <RelatedName
                      area="identity"
                      path={"/users/" + x.actorId}
                      fallback="Người cập nhật chưa tải được"
                    />
                    <br />
                    {x.reason}
                  </p>
                ))}
              </details>
            </>
          ) : (
            <p>Chưa ghi nhận chi phí. Không được hiểu là chi phí bằng không.</p>
          )}
        </ServiceCard>
      )}
      {dialog && (
        <AdminDialog
          title={
            dialog === "feedback"
              ? "Đánh giá trải nghiệm dịch vụ"
              : "Ghi nhận chi phí nội bộ"
          }
          busy={busy}
          close={() => setDialog(undefined)}
          className="service-quality-dialog"
        >
          <form className="service-quality-form" onSubmit={save}>
            {dialog === "feedback" ? (
              <>
                <p>
                  Đánh giá của bạn giúp doanh nghiệp cải thiện chất lượng phục
                  vụ. Đánh giá đã gửi sẽ được giữ nguyên.
                </p>
                <fieldset className="service-quality-stars">
                  <legend>Mức độ hài lòng</legend>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n} data-selected={rating === n}>
                      <input
                        required
                        type="radio"
                        name="rating"
                        value={n}
                        checked={rating === n}
                        onChange={() => setRating(n)}
                      />
                      <Star size={19} />
                      {n}
                    </label>
                  ))}
                </fieldset>
                <label>
                  Nhận xét (tùy chọn)
                  <textarea
                    maxLength={2000}
                    rows={4}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                  />
                </label>
              </>
            ) : (
              <>
                <p>
                  Đơn vị tiền tệ VND. Nhập theo giờ công, lượt hoặc chuyến trong
                  phần nội dung. Bản cập nhật lưu đơn giá và lý do, không thay
                  đổi báo giá đã gửi khách.
                </p>
                {lines.map((x, i) => (
                  <fieldset key={i} className="service-quality-cost-line">
                    <legend>Hạng mục {i + 1}</legend>
                    <label>
                      Loại
                      <select
                        value={x.type}
                        onChange={(e) => update(i, "type", e.target.value)}
                      >
                        <option value="LABOR">Nhân công</option>
                        <option value="TRAVEL">Di chuyển</option>
                      </select>
                    </label>
                    <label className="service-quality-wide">
                      Nội dung & đơn vị tính
                      <input
                        required
                        maxLength={200}
                        value={x.description}
                        onChange={(e) =>
                          update(i, "description", e.target.value)
                        }
                        placeholder="Ví dụ 2 giờ công kiểm tra máy"
                      />
                    </label>
                    <label>
                      Số lượng
                      <input
                        type="number"
                        required
                        min={1}
                        max={10000}
                        step={1}
                        value={x.quantity}
                        onChange={(e) =>
                          update(i, "quantity", Number(e.target.value))
                        }
                      />
                    </label>
                    <label>
                      Giá vốn / đơn vị (đ)
                      <input
                        required
                        inputMode="numeric"
                        pattern="(0|[1-9][0-9]{0,10})"
                        maxLength={11}
                        value={x.unitCost}
                        onChange={(e) => update(i, "unitCost", e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className={secondary}
                      aria-label={"Xóa hạng mục " + (i + 1)}
                      onClick={() =>
                        setLines((old) => old.filter((_, n) => n !== i))
                      }
                    >
                      <Trash2 size={16} />
                      Xóa
                    </button>
                  </fieldset>
                ))}
                <button
                  className={secondary}
                  type="button"
                  disabled={lines.length >= 30}
                  onClick={() => setLines((old) => [...old, blank()])}
                >
                  <Plus size={16} />
                  Thêm hạng mục
                </button>
                <label>
                  Lý do ghi nhận / điều chỉnh
                  <textarea
                    required
                    maxLength={1000}
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                {!lines.length && (
                  <p>
                    Danh sách trống sẽ ghi nhận chi phí nhân công và di chuyển
                    bằng 0. Lý do vẫn được lưu.
                  </p>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="service-quality-actions">
              <button
                type="button"
                disabled={busy}
                className={secondary}
                onClick={() => setDialog(undefined)}
              >
                Hủy
              </button>
              <button disabled={busy} className="ws-button">
                <MessageSquare size={16} />
                {busy
                  ? "Đang lưu…"
                  : dialog === "feedback"
                    ? "Gửi đánh giá"
                    : "Lưu phiên bản"}
              </button>
            </div>
          </form>
        </AdminDialog>
      )}
    </div>
  );
}
