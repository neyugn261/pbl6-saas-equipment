import OnsiteSummary from "./OnsiteSummary";
import ServiceQualityPanel from "../ServiceQualityPanel";
import { useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api } from "../../../api/client";
import { getSessionGeneration, useSession } from "../../../auth/session";
import { PriorityBadge } from "../../../components/Badges";
import { technicianName } from "../../../display-names";
import { AttachmentsPanel } from "../../attachments/AttachmentsPanel";
import type { RequestStatusChange } from "../../../types/domain";
import { DataState, RelatedName } from "../WorkspaceUI";
import {
  RefreshButton,
  ServiceCard,
  ServiceFacts,
  ServiceHeader,
} from "../ServiceDetailUI";
import { formatServiceMoney, serviceLabels } from "../service-detail-data";
import { formatDate } from "../workspace-data";
import { draftKey, loadDraft } from "../ui-draft";
import ManagerAssessmentStep, {
  AppliedRequestTerms,
} from "./ManagerAssessmentStep";
import ManagerDispatchStep from "./ManagerDispatchStep";
import ManagerEstimateStep from "./ManagerEstimateStep";
import ManagerOrderSummary from "./ManagerOrderSummary";
import {
  ManagerRequestComments,
  ManagerRequestHistory,
} from "./ManagerRequestActivity";
import {
  requestStages,
  resolveRequestStep,
  warrantyLabel,
} from "./request-workspace-state";
import { useServiceRequestWorkspace } from "./use-service-request-workspace";
import { mutationError, useWorkspaceMutation } from "./workspace-mutation";
import "./service-request-workspace.css";

export default function ServiceManagerRequestPage() {
  const { id = "" } = useParams();
  const { profile } = useSession();
  const generation = getSessionGeneration();
  // Remount all local state when either the request or the signed-in account changes.
  return (
    <ManagerRequestWorkspace
      key={`${generation}:${profile?.id}:${id}`}
      id={id}
    />
  );
}

export function ManagerRequestWorkspace({ id }: { id: string }) {
  const entry = useLocation();
  const { profile } = useSession();
  const generation = getSessionGeneration();
  const data = useServiceRequestWorkspace(id);
  const { current: request } = data;
  const mutation = useWorkspaceMutation(`request:${id}`);
  const [selection, setSelection] = useState({ key: "", value: "" });
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState("");
  const [childBusy, setChildBusy] = useState(false);
  async function refresh() {
    try {
      setError("");
      return await data.refresh();
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(mutationError(cause));
    }
  }
  const returnPath =
    typeof entry.state?.returnTo === "string" ? entry.state.returnTo : "";
  const back = ["/app/service-requests", "/app/dashboard"].includes(
    returnPath.split("?")[0],
  )
    ? returnPath
    : "/app/service-requests";
  const pendingFor = (name: string) =>
    loadDraft(draftKey(profile, `manager-write:${name}:${id}`), {
      submissionPending: false,
    }).submissionPending;
  const [restoredDispatch] = useState(() => pendingFor("dispatch"));
  const [restoredEstimate] = useState(
    () =>
      pendingFor("estimate") ||
      loadDraft(draftKey(profile, `estimate:${id}`), {
        submissionPending: false,
      }).submissionPending,
  );
  const dispatchPending = restoredDispatch && pendingFor("dispatch");
  const estimatePending =
    restoredEstimate &&
    (pendingFor("estimate") ||
      loadDraft(draftKey(profile, `estimate:${id}`), {
        submissionPending: false,
      }).submissionPending);
  const step = request
    ? resolveRequestStep({
        request,
        orders: data.orders.data?.items ?? [],
        ordersError: data.orders.error,
        ordersLoading: data.orders.loading,
        pending: mutation.pending,
      })
    : null;
  const order = data.orders.data?.items[0];
  const viewKey = `${request?.status}:${request?.assessmentVersion}:${order?.id ?? ""}`;
  const view = selection.key === viewKey ? selection.value : "";
  const setView = (value: string) => setSelection({ key: viewKey, value });
  const previous = data.previous.data?.items ?? [];
  const latestPrevious = previous[0];
  const inspection =
    latestPrevious?.type === "INSPECTION" &&
    latestPrevious.status === "COMPLETED"
      ? latestPrevious
      : null;
  const terminal =
    request && ["CLOSED", "REJECTED", "CANCELLED"].includes(request.status);
  const available = (a: string) => Boolean(request?.allowedActions.includes(a));
  const extrasDisabled =
    childBusy ||
    mutation.busy ||
    mutation.pending ||
    dispatchPending ||
    estimatePending ||
    Boolean(data.orders.error) ||
    data.orders.loading ||
    data.orders.refreshing;
  async function run(next: string, body?: object) {
    if (!request || extrasDisabled) return;
    if (
      next !== "warranty-assessment" &&
      next !== "comments" &&
      !available(next)
    )
      return;
    const result = await mutation.execute(
      "requestsLive",
      `/service-requests/${id}/${next}`,
      "POST",
      body,
      `${request.status}:${request.assessmentVersion ?? 0}:${request.warrantyCheck?.checkedAt ?? ""}`,
      data.refresh,
    );
    if (result && generation === getSessionGeneration()) {
      setView("");
      setReason("");
      dialog.current?.close();
    }
    return result;
  }
  async function reconcile() {
    await mutation.reconcile(async (pending) => {
      const fresh = await data.refresh();
      if (!fresh) return false;
      if (
        `${fresh.status}:${fresh.assessmentVersion ?? 0}:${fresh.warrantyCheck?.checkedAt ?? ""}` !==
        pending.before
      )
        return true;
      if (pending.path.endsWith("/warranty-check")) {
        const changes = await api.requestsLive<RequestStatusChange[]>(
          `/service-requests/${id}/history`,
        );
        return changes.some(
          (h) =>
            h.reason?.includes("bảo hành") &&
            h.changedAt === fresh.warrantyCheck?.checkedAt,
        );
      }
      return false;
    });
  }
  const title = dispatchPending
    ? "Kiểm tra kết quả điều phối"
    : estimatePending
      ? "Kiểm tra phiên bản báo giá"
      : view === "inspection"
        ? "Tổ chức khảo sát tại máy"
        : view === "info"
          ? "Yêu cầu khách hàng bổ sung"
          : view === "assessment"
            ? "Thẩm định lại sự cố"
            : step?.title;
  const equipment = data.equipment.data;
  const warranty = request?.warrantyCheck?.result ?? data.warranty.data?.result;
  const explicitNone = equipment?.sellerImport?.warrantyStatus === "NO";
  const address = data.site.data?.address ?? equipment?.siteDisplay?.address;
  const showDispatch =
    dispatchPending ||
    step?.kind === "assign" ||
    step?.kind === "dispatch" ||
    view === "inspection";
  const foldIncident =
    step && ["working", "finished", "result"].includes(step.kind);
  const showEstimate =
    !showDispatch && (estimatePending || (!view && step?.kind === "estimate"));
  return (
    <div className="sd-page sm-request-workspace sq-request">
      <ServiceHeader
        back={back}
        backLabel="Hàng chờ yêu cầu"
        code={request?.requestNo}
        title={request?.title ?? "Xử lý yêu cầu dịch vụ"}
        status={request?.status}
        statusLabel={
          request?.status === "ACCEPTED" ? "Đã tiếp nhận" : undefined
        }
        actions={
          <RefreshButton
            refresh={() => void refresh()}
            busy={mutation.busy || data.request.loading}
          />
        }
      />
      <DataState
        loading={data.request.loading}
        error={data.request.error}
        retry={() => void refresh()}
      >
        {request && step && (
          <>
            <ol
              className="sm-request-progress"
              aria-label="Tiến trình xử lý yêu cầu"
            >
              {(request.onsite
                ? ["Tiếp nhận", "Thời hạn", "Phân công", "Thực hiện", "Kết quả"]
                : requestStages
              ).map((label, i) => (
                <li
                  key={label}
                  data-state={
                    i < step.stage
                      ? "done"
                      : i === step.stage
                        ? "current"
                        : "pending"
                  }
                  aria-current={i === step.stage ? "step" : undefined}
                >
                  <span>{i < step.stage ? "✓" : i + 1}</span>
                  {label}
                </li>
              ))}
            </ol>
            {(error || mutation.error) && (
              <p className="sm-request-warning" role="alert">
                {error || mutation.error}
              </p>
            )}
            <div className="sm-request-columns">
              <div className="sm-request-main">
                {!foldIncident && (
                  <ServiceCard
                    title="Nội dung khách hàng gửi"
                    actions={<PriorityBadge priority={request.priority} />}
                  >
                    <p className="sd-prose sm-request-description">
                      {request.description || "Chưa có mô tả sự cố."}
                    </p>
                    <small>
                      {serviceLabels[request.type] ?? request.type} · Gửi lúc{" "}
                      {formatDate(request.createdAt, true)}
                    </small>
                  </ServiceCard>
                )}
                <section
                  aria-label="Công việc hiện tại"
                  className="sm-request-current"
                >
                  <ServiceCard
                    title={title ?? "Bước tiếp theo"}
                    description={
                      dispatchPending || estimatePending
                        ? "Lần gửi trước đang được kiểm tra. Không gửi thêm trước khi biết kết quả."
                        : step.kind === "working" && order
                          ? undefined
                          : step.detail
                    }
                    actions={
                      !terminal && (
                        <details className="sm-request-menu">
                          <summary>Thao tác khác</summary>
                          <div>
                            {available("request-info") && (
                              <button
                                disabled={extrasDisabled}
                                onClick={() => {
                                  setView("info");
                                  setReason("");
                                }}
                              >
                                Yêu cầu bổ sung
                              </button>
                            )}
                            {!request.onsite &&
                              request.status === "REVIEWING" &&
                              request.branchId &&
                              !order && (
                                <button
                                  disabled={extrasDisabled}
                                  onClick={() => setView("inspection")}
                                >
                                  Khảo sát tại máy
                                </button>
                              )}
                            {available("assess-warranty") &&
                              request.coverageAssessment && (
                                <button
                                  disabled={extrasDisabled}
                                  onClick={() => setView("assessment")}
                                >
                                  Thẩm định lại sự cố
                                </button>
                              )}
                            {available("warranty-check") && (
                              <button
                                disabled={extrasDisabled}
                                onClick={() => {
                                  setAction("warranty-check");
                                  setReason("");
                                  dialog.current?.showModal();
                                }}
                              >
                                Kiểm tra lại bảo hành
                              </button>
                            )}
                            {available("confirm") && (
                              <button
                                disabled={extrasDisabled}
                                onClick={() => {
                                  setAction("confirm");
                                  setReason("");
                                  dialog.current?.showModal();
                                }}
                              >
                                Ghi nhận xác nhận thay khách
                              </button>
                            )}
                            {available("reopen") && (
                              <button
                                disabled={extrasDisabled}
                                onClick={() => {
                                  setAction("reopen");
                                  setReason("");
                                  dialog.current?.showModal();
                                }}
                              >
                                Yêu cầu xử lý tiếp
                              </button>
                            )}
                            {["reject", "cancel"].filter(available).map((a) => (
                              <button
                                className="sd-danger"
                                key={a}
                                disabled={extrasDisabled}
                                onClick={() => {
                                  setAction(a);
                                  setReason("");
                                  dialog.current?.showModal();
                                }}
                              >
                                {a === "reject"
                                  ? "Từ chối tiếp nhận"
                                  : "Hủy yêu cầu"}
                              </button>
                            ))}
                          </div>
                        </details>
                      )
                    }
                  >
                    {["review", "dispatch", "assign"].includes(step.kind) && (
                      <div className="sq-coverage">
                        <strong>{equipment?.assetCode}</strong>
                        <span>
                          {!request.warrantyCheck && data.warranty.loading
                            ? "Đang tra cứu bảo hành…"
                            : warrantyLabel(warranty, explicitNone)}
                        </span>
                        {request.onsite && warranty === "IN_WARRANTY" && (
                          <small>Cần xác minh nguyên nhân tại máy.</small>
                        )}
                      </div>
                    )}
                    {request.coverageAssessment &&
                      ["accept", "dispatch", "estimate"].includes(
                        step.kind,
                      ) && (
                        <p>
                          <strong>
                            {request.coverageAssessment.decision === "COVERED"
                              ? "Sự cố được bảo hành"
                              : "Sự cố không thuộc bảo hành"}
                          </strong>{" "}
                          · {request.coverageAssessment.reason}
                        </p>
                      )}
                    {inspection && step.stage === 1 && (
                      <div className="sm-request-warning">
                        <strong>
                          Đã hoàn tất khảo sát {inspection.workOrderNo}
                        </strong>
                        <p>
                          {request.resolutionSummary ||
                            "Đọc báo cáo khảo sát trước khi chốt phương án."}
                        </p>
                        <Link to={`/app/work-orders/${inspection.id}`}>
                          Xem báo cáo khảo sát →
                        </Link>
                      </div>
                    )}
                    {mutation.pending ? (
                      <button
                        className="ws-button ws-button--secondary"
                        disabled={mutation.busy}
                        onClick={() => void reconcile()}
                      >
                        Kiểm tra kết quả đã ghi nhận
                      </button>
                    ) : showDispatch ? (
                      <ManagerDispatchStep
                        activityChanged={setChildBusy}
                        key={`${id}:${order?.id ?? (view === "inspection" ? "inspection" : "new")}`}
                        request={request}
                        order={order}
                        inspection={
                          view === "inspection" || order?.type === "INSPECTION"
                        }
                        address={address}
                        changed={data.refresh}
                      />
                    ) : showEstimate ? (
                      <DataState
                        {...data.estimates}
                        retry={() => void refresh()}
                      >
                        {data.estimates.data && (
                          <ManagerEstimateStep
                            activityChanged={setChildBusy}
                            request={request}
                            estimates={data.estimates.data}
                            modelId={equipment?.modelId}
                            equipmentSummary={
                              equipment
                                ? `${equipment.assetCode} · ${equipment.displayName ?? equipment.model?.name ?? equipment.serialNumber}`
                                : undefined
                            }
                            changed={data.refresh}
                          />
                        )}
                      </DataState>
                    ) : view === "info" ? (
                      <form
                        className="sm-request-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (reason.trim())
                            void run("request-info", { reason: reason.trim() });
                        }}
                      >
                        <label>
                          Thông tin cần khách hàng bổ sung
                          <textarea
                            required
                            maxLength={2000}
                            rows={4}
                            placeholder="Ví dụ: Vui lòng gửi ảnh màn hình lỗi và thời điểm bắt đầu xảy ra."
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                          />
                        </label>
                        <button
                          className="ws-button"
                          disabled={extrasDisabled || !reason.trim()}
                        >
                          Gửi yêu cầu bổ sung
                        </button>
                      </form>
                    ) : step.kind === "assessment" || view === "assessment" ? (
                      <ManagerAssessmentStep
                        request={request}
                        busy={extrasDisabled}
                        save={(body) => run("warranty-assessment", body)}
                      />
                    ) : ["review", "warranty", "accept"].includes(step.kind) ? (
                      <button
                        className="ws-button"
                        disabled={
                          extrasDisabled ||
                          (step.kind === "review" &&
                            (data.warranty.loading ||
                              Boolean(data.warranty.error)))
                        }
                        onClick={() =>
                          void run(
                            step.kind === "review"
                              ? "review"
                              : step.kind === "accept"
                                ? "accept"
                                : "warranty-check",
                          )
                        }
                      >
                        {mutation.busy ? "Đang lưu…" : step.action}
                      </button>
                    ) : step.kind === "working" && order ? (
                      <ManagerOrderSummary order={order} />
                    ) : step.kind === "result" || step.kind === "finished" ? (
                      <>
                        <p>
                          <strong>
                            {serviceLabels[request.resolutionResult ?? ""] ??
                              (step.kind === "result"
                                ? "Kết quả đã công bố"
                                : "Hồ sơ kết thúc")}
                          </strong>
                        </p>
                        <p className="sd-prose">
                          {request.resolutionSummary ||
                            "Xem lịch sử để biết lý do và kết quả xử lý."}
                        </p>
                        {request.resolutionResult === "PARTIALLY_RESOLVED" && (
                          <p className="sm-request-warning">
                            Mới xử lý một phần. Kiểm tra phần còn lại trước khi
                            ghi nhận khách xác nhận.
                          </p>
                        )}
                        {request.confirmation && (
                          <p>
                            Xác nhận lúc{" "}
                            {formatDate(request.confirmation.recordedAt, true)}
                          </p>
                        )}
                        <details>
                          <summary>Tệp kết quả công bố cho khách</summary>
                          <AttachmentsPanel
                            kind="SERVICE_REQUEST_RESULT"
                            requestId={id}
                          />
                        </details>
                      </>
                    ) : step.kind === "waiting-info" ? (
                      <p>
                        Đọc câu hỏi và phản hồi trong phần trao đổi bên dưới.
                        Làm mới sau khi khách bổ sung.
                      </p>
                    ) : step.kind === "blocked" ? (
                      <>
                        {request.activeWorkOrderId && (
                          <Link
                            to={`/app/work-orders/${request.activeWorkOrderId}`}
                          >
                            Mở lệnh đang liên kết
                          </Link>
                        )}
                      </>
                    ) : (
                      <p>{step.detail}</p>
                    )}
                    {view && !dispatchPending && !estimatePending && (
                      <button
                        className="ws-button ws-button--secondary"
                        disabled={mutation.busy || childBusy}
                        onClick={() => setView("")}
                      >
                        Quay lại phương án hiện tại
                      </button>
                    )}
                    {["assessment", "estimate", "accept", "readonly"].includes(
                      step.kind,
                    ) &&
                      !view &&
                      !extrasDisabled &&
                      (available("request-info") ||
                        (request.branchId &&
                          request.status === "REVIEWING")) && (
                        <details className="sm-request-help">
                          <summary>Chưa đủ căn cứ xử lý?</summary>
                          <p>
                            Chọn cách làm rõ thông tin trước khi kết luận hoặc
                            báo giá.
                          </p>
                          <div className="sm-request-actions">
                            {available("request-info") && (
                              <button
                                className="ws-button ws-button--secondary"
                                onClick={() => setView("info")}
                              >
                                Bổ sung từ khách
                              </button>
                            )}
                            {request.branchId &&
                              request.status === "REVIEWING" && (
                                <button
                                  className="ws-button ws-button--secondary"
                                  onClick={() => setView("inspection")}
                                >
                                  Khảo sát tại máy
                                </button>
                              )}
                          </div>
                        </details>
                      )}
                  </ServiceCard>
                </section>
                {request.onsite &&
                  ["PROCESSING", "CLOSED", "REVIEWING"].includes(
                    request.status,
                  ) && <OnsiteSummary requestId={request.id} manager />}
                {foldIncident && (
                  <details className="sm-request-fold">
                    <summary>
                      Nội dung yêu cầu ban đầu ·{" "}
                      {serviceLabels[request.type] ?? request.type}
                    </summary>
                    <PriorityBadge priority={request.priority} />{" "}
                    <small>Gửi lúc {formatDate(request.createdAt, true)}</small>
                    <p className="sd-prose">
                      {request.description || "Chưa có mô tả sự cố."}
                    </p>
                  </details>
                )}
                {request.resolutionResult === "UNRESOLVED" && !inspection && (
                  <ServiceCard title="Lần xử lý trước chưa giải quyết được sự cố">
                    <p className="sd-prose">{request.resolutionSummary}</p>
                    <p>Kiểm tra báo cáo trước khi lập phương án tiếp theo.</p>
                  </ServiceCard>
                )}
                <details
                  className="sm-request-fold"
                  open={
                    step.kind === "waiting-info" ||
                    request.status === "COST_REJECTED"
                  }
                >
                  <summary>Trao đổi với khách hàng & nội bộ</summary>
                  <ManagerRequestComments
                    request={request}
                    revision={data.revision}
                    refresh={() => void refresh()}
                    busy={extrasDisabled}
                    post={(content, visibility) =>
                      run("comments", { content, visibility })
                    }
                  />
                </details>
                <details className="sm-request-fold" open={Boolean(terminal)}>
                  <summary>Lịch sử xử lý yêu cầu</summary>
                  <ManagerRequestHistory
                    id={id}
                    revision={data.revision}
                    refresh={() => void refresh()}
                  />
                </details>
                <details className="sm-request-fold">
                  <summary>Lệnh công việc liên quan</summary>
                  <DataState {...data.previous} retry={() => void refresh()}>
                    <ul>
                      {[...(data.orders.data?.items ?? []), ...previous].map(
                        (o) => (
                          <li key={o.id}>
                            <Link to={`/app/work-orders/${o.id}`}>
                              {o.workOrderNo}
                            </Link>{" "}
                            · {serviceLabels[o.type] ?? o.type} ·{" "}
                            {serviceLabels[o.status] ?? o.status}{" "}
                            {o.currentTechnicianId &&
                              `· ${technicianName(o.currentTechnicianName, o.currentTechnicianEmployeeCode)}`}
                          </li>
                        ),
                      )}
                    </ul>
                    {!previous.length && !order && (
                      <p>Chưa có lệnh đã ghi nhận.</p>
                    )}
                  </DataState>
                </details>
              </div>
              <aside className="sm-request-aside">
                <ServiceCard title="Thiết bị & khách hàng">
                  <DataState {...data.equipment} retry={() => void refresh()}>
                    {equipment && (
                      <>
                        <Link
                          className="ws-text-link"
                          to={`/app/equipment/${equipment.id}`}
                        >
                          {equipment.displayName ||
                            equipment.model?.name ||
                            equipment.assetCode}
                        </Link>
                        <ServiceFacts
                          items={[
                            {
                              label: "Mã thiết bị",
                              value: equipment.assetCode,
                            },
                            { label: "Serial", value: equipment.serialNumber },
                            ...(equipment.displayName &&
                            equipment.displayName !== equipment.model?.name
                              ? [
                                  {
                                    label: "Model",
                                    value:
                                      equipment.model?.name ?? "Chưa ghi nhận",
                                  },
                                ]
                              : []),
                            {
                              label: "Khách hàng",
                              value: (
                                <RelatedName
                                  area="organization"
                                  path={`/customers/${request.customerId}`}
                                  initial={equipment.customerDisplay?.name}
                                  fallback="Chưa tải được tên khách hàng"
                                />
                              ),
                            },
                            {
                              label: "Địa điểm",
                              value: equipment.siteDisplay?.name || (
                                <RelatedName
                                  area="organization"
                                  path={`/sites/${equipment.customerSiteId}`}
                                  fallback="Chưa tải được địa điểm"
                                />
                              ),
                            },
                            ...(address
                              ? [{ label: "Địa chỉ", value: address }]
                              : []),
                            ...(equipment.locationDisplay?.name
                              ? [
                                  {
                                    label: "Vị trí",
                                    value: equipment.locationDisplay.name,
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </>
                    )}
                  </DataState>
                </ServiceCard>
                <ServiceCard title="Bảo hành của thiết bị">
                  {request.warrantyCheck ? (
                    <>
                      <strong>{warrantyLabel(warranty, explicitNone)}</strong>
                      <p>
                        Kết quả khi tiếp nhận ·{" "}
                        {formatDate(request.warrantyCheck.checkedAt, true)}
                      </p>
                      <p>
                        Đến ngày:{" "}
                        {formatDate(request.warrantyCheck.warrantyEndDate)}
                      </p>
                    </>
                  ) : (
                    <DataState {...data.warranty} retry={() => void refresh()}>
                      <strong>
                        {warrantyLabel(
                          data.warranty.data?.result,
                          explicitNone,
                        )}
                      </strong>
                      {data.warranty.data?.endDate && (
                        <p>
                          Đến ngày: {formatDate(data.warranty.data.endDate)}
                        </p>
                      )}
                      <p>
                        Tra cứu ngày {formatDate(data.warranty.data?.date)};
                        chưa ghi nhận quyết định xử lý.
                      </p>
                    </DataState>
                  )}
                  {warranty === "NO_WARRANTY" && (
                    <p>
                      {explicitNone
                        ? "Nguồn bàn giao đã ghi nhận không kèm bảo hành."
                        : "Chưa có bản ghi bảo hành. Đối chiếu hồ sơ bàn giao trước khi chọn phương án; thiếu dữ liệu chưa phải kết luận thu phí."}
                    </p>
                  )}
                  {warranty === "IN_WARRANTY" && (
                    <p>
                      Thời hạn của máy và kết luận bảo hành cho sự cố được kiểm
                      tra riêng.
                    </p>
                  )}
                  {request.warrantyCheck && data.warranty.error && (
                    <p role="alert">
                      Chưa tra cứu được bảo hành hiện tại. Kết quả tiếp nhận
                      được giữ nguyên.
                    </p>
                  )}
                  {request.warrantyCheck &&
                    data.warranty.data &&
                    (data.warranty.data.result !== warranty ||
                      data.warranty.data.endDate !==
                        request.warrantyCheck.warrantyEndDate) && (
                      <p className="sm-request-warning">
                        Hồ sơ bảo hành hiện tại đã thay đổi:{" "}
                        {warrantyLabel(data.warranty.data.result, explicitNone)}
                        . Kết quả tiếp nhận chưa bị ghi đè.
                      </p>
                    )}
                  <details>
                    <summary>Điều khoản đã áp dụng</summary>
                    <AppliedRequestTerms
                      recorded={Boolean(request.warrantyCheck)}
                      policy={
                        request.warrantyCheck
                          ? request.appliedWarrantyPolicy
                          : data.warranty.data?.policySnapshot
                      }
                    />
                  </details>
                </ServiceCard>
                {request.liveEstimate?.status === "APPROVED" &&
                  step.kind !== "estimate" && (
                    <ServiceCard title="Chi phí khách đã chấp thuận">
                      <p>Phiên bản {request.liveEstimate.revisionNo}</p>
                      <strong>
                        {formatServiceMoney(
                          request.liveEstimate.totalAmount,
                          request.liveEstimate.currency,
                        )}
                      </strong>
                      <details>
                        <summary>Phạm vi đã thống nhất</summary>
                        <p>{request.liveEstimate.notes}</p>
                        <ul>
                          {request.liveEstimate.items.map((i, index) => (
                            <li key={index}>
                              {i.description} · {i.quantity}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </ServiceCard>
                  )}
              </aside>
            </div>
            <ServiceQualityPanel requestId={id} />
            <dialog
              className="sm-request-dialog"
              ref={dialog}
              aria-labelledby="sm-request-action-title"
              onCancel={(e) => {
                if (mutation.busy) e.preventDefault();
              }}
            >
              <form
                className="sm-request-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (action === "confirm") {
                    if (!reason.trim()) return;
                    void (async () => {
                      const evidence = await run("comments", {
                        content: `Căn cứ xác nhận thay khách: ${reason.trim()}`,
                        visibility: "INTERNAL",
                      });
                      if (evidence) await run("confirm");
                    })();
                  } else
                    void run(
                      action,
                      reason.trim() ? { reason: reason.trim() } : undefined,
                    );
                }}
              >
                <h2 id="sm-request-action-title">
                  {
                    (
                      {
                        reject: "Từ chối tiếp nhận",
                        cancel: "Hủy yêu cầu",
                        confirm: "Ghi nhận xác nhận thay khách",
                        reopen: "Yêu cầu xử lý tiếp",
                        "warranty-check": "Kiểm tra lại bảo hành",
                      } as Record<string, string>
                    )[action]
                  }
                </h2>
                <p>
                  {action === "confirm"
                    ? "Chỉ ghi nhận khi đã có xác nhận thực tế từ khách bên ngoài portal. Ghi căn cứ để lưu vào lịch sử."
                    : action === "warranty-check"
                      ? "Tra cứu và cập nhật lại kết quả bảo hành trong hồ sơ. Kiểm tra căn cứ trước khi xác nhận."
                      : "Thao tác và lý do được lưu trong lịch sử yêu cầu."}
                </p>
                {action !== "warranty-check" && (
                  <label>
                    {action === "confirm"
                      ? "Căn cứ xác nhận của khách"
                      : "Lý do"}
                    <textarea
                      required
                      rows={3}
                      maxLength={2000}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                )}
                {mutation.error && <p role="alert">{mutation.error}</p>}
                <div className="sm-request-actions">
                  <button
                    type="button"
                    className="ws-button ws-button--secondary"
                    disabled={mutation.busy}
                    onClick={() => dialog.current?.close()}
                  >
                    Quay lại
                  </button>
                  <button
                    className={
                      ["cancel", "reject"].includes(action)
                        ? "sd-danger"
                        : "ws-button"
                    }
                    disabled={extrasDisabled}
                  >
                    {mutation.busy ? "Đang lưu…" : "Xác nhận"}
                  </button>
                </div>
              </form>
            </dialog>
          </>
        )}
      </DataState>
    </div>
  );
}
