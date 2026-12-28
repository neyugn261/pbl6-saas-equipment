import "./maintenance-checks.css";
import { maintenanceLabel } from "../features/equipment/maintenance-label";
import { Plus } from "lucide-react";
import { ServicePackageEditor } from "./ServicePackageEditor";
import type { ServicePackageBody } from "../features/equipment/maintenance-package-form";
import { useRef, useState } from "react";
import { StatusBadge } from "../components/Badges";
import {
  ServiceCard,
  ServiceFacts,
} from "../features/workspace/ServiceDetailUI";
import { api } from "../api/client";
import { getSessionGeneration, useSession } from "../auth/session";
import {
  useDirectory,
  errorText,
  type DirectoryRow,
} from "./registration-data";
import { SetupPage, LoadState } from "./registration-shared";

interface Package {
  id: string;
  code: string;
  revision: number;
  status: string;
  body: ServicePackageBody;
}
type ModelPolicy = {
  id: string;
  modelId: string;
  model?: { name: string; modelCode: string };
  code: string;
  revision: string;
  body: Record<string, string>;
};
type CatalogueModel = DirectoryRow & {
  manufacturerName?: string;
  categoryName?: string;
  category?: string;
};
export function ServiceModelDetail({
  modelId,
  back,
}: {
  modelId: string;
  back: string;
}) {
  const { profile } = useSession();
  const canManagePackages = !!profile?.roles.some(
    (role) => role === "TENANT_ADMIN" || role === "SERVICE_MANAGER",
  );
  const [revision, refresh] = useState(0);
  const [showRetired, setShowRetired] = useState(false);
  const [editingPackage, setEditingPackage] = useState<{
    existing?: Package;
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [activeAction, setActiveAction] = useState(""),
    [feedbackAction, setFeedbackAction] = useState("");
  const [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const guard = useRef(false),
    generation = getSessionGeneration();
  const model = useDirectory<CatalogueModel>(
    "assetM2",
    `/equipment-models/${modelId}`,
    revision,
  );
  const warranty = useDirectory<{ items: ModelPolicy[] }>(
    "assetM2",
    `/service-catalogue?modelId=${encodeURIComponent(modelId)}&page=1`,
    revision,
  );
  const packages = useDirectory<{ items: Package[] }>(
    "maintenance",
    `/maintenance-packages/models/${modelId}`,
    revision,
  );
  const policy = warranty.value?.items[0];
  const canPublishPackage = canManagePackages && model.value?.status === "ACTIVE";
  async function action(work: () => Promise<void>, kind = "save") {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setActiveAction(kind);
    setFeedbackAction(kind);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally {
      guard.current = false;
      if (generation === getSessionGeneration()) {
        setBusy(false);
        setActiveAction("");
      }
    }
  }
  async function savePackage(input: {
    code: string;
    expectedRevision: number;
    body: ServicePackageBody;
  }) {
    await api.maintenance(`/maintenance-packages/models/${modelId}`, {
      method: "POST",
      body: input,
    });
    if (generation !== getSessionGeneration()) return;
    refresh((v) => v + 1);
    setNotice(
      "Đã lưu gói bảo trì. Quyền lợi của các thiết bị đã tiếp nhận được giữ nguyên.",
    );
  }
  return (
    <SetupPage
      title={model.value?.name || "Chi tiết model"}
      back={{
        to: back,
        label: back.startsWith("/dashboard")
          ? "Về Bàn làm việc"
          : "Về danh sách model",
      }}
      wide
      className="service-catalogue-page"
      description="Thông tin model, chính sách bảo hành và các gói bảo trì áp dụng."
    >
      <LoadState {...model} />
      {model.value && (
        <>
          <ServiceCard
            title="Thông tin model"
            actions={<StatusBadge status={model.value.status || "INACTIVE"} />}
          >
            <ServiceFacts
              items={[
                {
                  label: "Hãng sản xuất",
                  value:
                    model.value.manufacturerName ||
                    model.value.manufacturer ||
                    "Chưa có",
                },
                {
                  label: "Loại thiết bị",
                  value:
                    model.value.categoryName ||
                    model.value.category ||
                    "Chưa có",
                },
                { label: "Tên model", value: model.value.name },
                {
                  label: "Mã model",
                  value: model.value.modelCode || "Chưa có",
                },
              ]}
            />
          </ServiceCard>
          <ServiceCard title="Chính sách bảo hành">
            <LoadState {...warranty} />
            {policy && (
              <>
                <div className="service-catalogue-policy-heading">
                  <strong>
                    {policy.code} · Phiên bản {policy.revision}
                  </strong>
                  <StatusBadge
                    status={
                      policy.body.status === "NO" ? "NO_WARRANTY" : "ACTIVE"
                    }
                    label={
                      policy.body.status === "NO"
                        ? "Không kèm bảo hành"
                        : "Đang áp dụng"
                    }
                  />
                </div>
                <dl className="service-catalogue-policy-facts">
                  {[
                    "durationMonths",
                    "startBasis",
                    "scope",
                    "coveredCauses",
                    "exclusions",
                    "customerTerms",
                  ]
                    .filter((key) => policy.body[key])
                    .map((key) => (
                      <div key={key}>
                        <dt>
                          {
                            {
                              durationMonths: "Thời hạn",
                              startBasis: "Mốc tính bảo hành",
                              scope: "Phạm vi",
                              coveredCauses: "Nguyên nhân được bảo hành",
                              exclusions: "Loại trừ",
                              customerTerms: "Điều kiện áp dụng",
                            }[key]
                          }
                        </dt>
                        <dd>
                          {key === "durationMonths"
                            ? `${policy.body[key]} tháng`
                            : key === "startBasis"
                              ? policy.body[key] === "PURCHASE"
                                ? "Ngày mua"
                                : "Ngày bàn giao"
                              : policy.body[key]}
                        </dd>
                      </div>
                    ))}
                </dl>
              </>
            )}
            {!warranty.loading && !warranty.error && !policy && (
              <p className="service-catalogue-empty">
                Model chưa có chính sách bảo hành. Nhập file bảo hành model từ
                trang danh mục.
              </p>
            )}
          </ServiceCard>
          <ServiceCard
            title="Gói bảo trì theo model"
            description="Gói dùng chung cho các chi nhánh. Khi bàn giao, mỗi thiết bị áp dụng phiên bản đã chọn. Tạo phiên bản mới hoặc ngừng gói vẫn giữ quyền lợi đã chốt."
            actions={
              canPublishPackage && (
                <button
                  type="button"
                  className="ws-button"
                  disabled={busy}
                  onClick={() => {
                    setNotice("");
                    setError("");
                    setEditingPackage({});
                  }}
                >
                  <Plus size={16} aria-hidden="true" />
                  Tạo gói bảo trì
                </button>
              )
            }
          >
            {notice && (
              <p role="status" className="service-catalogue-result">
                {notice}
              </p>
            )}
            {!modelId && (
              <p className="service-catalogue-empty">
                Chọn một model để xem và cấu hình các gói bảo trì.
              </p>
            )}
            {modelId && (
              <>
                <LoadState {...packages} />
                {packages.value && packages.value.items.length === 0 && (
                  <p className="service-catalogue-empty">
                    Model này chưa có gói bảo trì.
                  </p>
                )}
                {packages.value?.items.some(old => old.status !== "ACTIVE" &&
                  packages.value?.items.some(current => current.code === old.code && current.status === "ACTIVE")) && (
                  <button className="ws-button ws-button--secondary" type="button" aria-expanded={showRetired}
                    onClick={() => setShowRetired(value => !value)}>
                    {showRetired ? "Ẩn phiên bản cũ" : "Xem thêm phiên bản cũ"}
                  </button>
                )}
                <div className="service-package-list">
                  {packages.value?.items.filter(item => showRetired || item.status === "ACTIVE" ||
                    !packages.value?.items.some(other => other.code === item.code && other.status === "ACTIVE"))
                    .map((item) => (
                    <article key={item.id}>
                      <header className="service-package-heading">
                        <div>
                          <h3>{maintenanceLabel(item.body.name)}</h3>
                          <p>
                            {item.code} · Phiên bản {item.revision}
                          </p>
                        </div>
                        <StatusBadge
                          status={item.status}
                          label={
                            item.status === "ACTIVE"
                              ? "Đang áp dụng"
                              : "Đã ngừng áp dụng"
                          }
                        />
                      </header>
                      <p className="service-package-terms">
                        {item.body.durationMonths} tháng ·{" "}
                        {item.body.occurrenceCount} lần · Chu kỳ{" "}
                        {item.body.frequencyValue}{" "}
                        {{
                          DAY: "ngày",
                          WEEK: "tuần",
                          MONTH: "tháng",
                          YEAR: "năm",
                        }[item.body.frequencyUnit] ??
                          item.body.frequencyUnit}{" "}
                        · {Number(item.body.price).toLocaleString("vi-VN")}{" "}
                        đ/thiết bị
                      </p>
                      <details className="service-package-workplans">
                        <summary>
                          Xem hạng mục theo kỳ ({item.body.plans.length} nhóm công việc)
                        </summary>
                        <div className="mc-plans">
                          {item.body.plans.map(plan => (
                            <section key={plan.id}>
                              <header><strong>{maintenanceLabel(plan.name)}</strong><span>{plan.checklist.length} hạng mục</span></header>
                              <p>Kỳ {plan.occurrences.join(", ")}</p>
                              <ol className="mc-list">
                                {plan.checklist.map(task => (
                                  <li key={task.id}><div>
                                    <strong>{task.title}</strong>
                                    <p>{task.instructions}</p>
                                  </div></li>
                                ))}
                              </ol>
                            </section>
                          ))}
                        </div>
                      </details>
                      {error && feedbackAction === `retire:${item.id}` && (
                        <p className="m1-error" role="alert">
                          {error}
                        </p>
                      )}
                      <div className="service-catalogue-actions">
                        {canPublishPackage && (
                          <button
                            className="ws-button ws-button--secondary"
                            type="button"
                            disabled={
                              busy ||
                              packages.value!.items.some(
                                (other) =>
                                  other.code === item.code &&
                                  other.revision > item.revision,
                              )
                            }
                            onClick={() => {
                              setNotice("");
                              setError("");
                              setEditingPackage({ existing: item });
                            }}
                          >
                            Tạo phiên bản mới
                          </button>
                        )}
                        {canManagePackages && item.status === "ACTIVE" && (
                          <button
                            className="ws-button ws-button--danger"
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void action(async () => {
                                await api.maintenance(
                                  `/maintenance-packages/${item.id}/retire`,
                                  { method: "POST" },
                                );
                                if (generation === getSessionGeneration())
                                  refresh((v) => v + 1);
                              }, `retire:${item.id}`)
                            }
                          >
                            {activeAction === `retire:${item.id}`
                              ? "Đang ngừng áp dụng…"
                              : "Ngừng áp dụng"}
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </ServiceCard>
        </>
      )}
      {editingPackage && canPublishPackage && model.value && (
        <ServicePackageEditor
          key={editingPackage.existing?.id ?? "new"}
          modelName={model.value.name}
          existing={editingPackage.existing}
          close={() => setEditingPackage(null)}
          save={savePackage}
        />
      )}
    </SetupPage>
  );
}
