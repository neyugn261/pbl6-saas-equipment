import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { getSessionGeneration, useSession } from "../auth/session";
import {
  useDirectory,
  errorText,
  type DirectoryRow,
} from "./registration-data";
import { LoadState, SetupPage } from "./registration-shared";
import {
  catalogueImportRows,
  serviceCatalogueWorkbook,
  serviceHandoverWorkbook,
} from "../features/equipment/service-catalogue-file";
import {
  downloadBlob,
  makeXlsxWorkbook,
  parseXlsxWorkbook,
} from "../features/equipment/spreadsheet";
import type { Page } from "../types/domain";
import "./equipment-registration.css";
import "./service-catalogue.css";

interface WorkPlan {
  id: string;
  name: string;
  occurrences: number[];
  checklist: {
    id: string;
    title: string;
    action: string;
    instructions: string;
    required: boolean;
    allowNotApplicable: boolean;
  }[];
}
interface PackageBody {
  name: string;
  durationMonths: number;
  frequencyUnit: string;
  frequencyValue: number;
  occurrenceCount: number;
  price: string;
  currency: string;
  plans: WorkPlan[];
}
interface Package {
  id: string;
  code: string;
  revision: number;
  status: string;
  body: PackageBody;
}
type ModelPolicy = {
  id: string;
  modelId: string;
  model?: { name: string; modelCode: string };
  code: string;
  revision: string;
  body: Record<string, string>;
};
const newPlan = (): WorkPlan => ({
  id: crypto.randomUUID(),
  name: "",
  occurrences: [],
  checklist: [
    {
      id: crypto.randomUUID(),
      title: "",
      action: "INSPECT",
      instructions: "",
      required: true,
      allowNotApplicable: false,
    },
  ],
});
const initial = (): PackageBody => ({
  name: "",
  durationMonths: 12,
  frequencyUnit: "MONTH",
  frequencyValue: 3,
  occurrenceCount: 4,
  price: "0",
  currency: "VND",
  plans: [newPlan()],
});
const download = (sample: boolean, stage: 1 | 2 = 1) =>
  downloadBlob(
    new Blob([makeXlsxWorkbook((stage === 1 ? serviceCatalogueWorkbook : serviceHandoverWorkbook)(sample)) as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    stage === 2 ? "SERVIO-02-Thiet-bi-ban-giao-va-goi-bao-tri-demo.xlsx" : sample
      ? "SERVIO-01-Danh-muc-model-va-bao-hanh-demo.xlsx"
      : "SERVIO-01-Danh-muc-model-va-bao-hanh.xlsx",
  );

export function ServiceCataloguePage() {
  const { profile } = useSession();
  const canWrite = !!profile?.roles.some((role) =>
    ["TENANT_ADMIN", "SERVICE_MANAGER"].includes(role),
  );
  const canManagePackages = !!profile?.roles.includes("SERVICE_MANAGER");
  const [modelId, setModelId] = useState(""),
    [page, setPage] = useState(1),
    [revision, refresh] = useState(0);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<ReturnType<
    typeof catalogueImportRows
  > | null>(null);
  const [check, setCheck] = useState<{
    valid: boolean;
    count: number;
    errors: { row: number; message: string }[];
  } | null>(null);
  const [code, setCode] = useState(""),
    [expectedRevision, setExpectedRevision] = useState(0),
    [body, setBody] = useState<PackageBody>(initial);
  const [occurrenceInputs, setOccurrenceInputs] = useState<
    Record<string, string>
  >({});
  const [modelSearch, setModelSearch] = useState("");
  const guard = useRef(false),
    readSequence = useRef(0),
    generation = getSessionGeneration();
  const models = useDirectory<Page<DirectoryRow>>(
    "assetM2",
    `/equipment-models?${new URLSearchParams({ pageSize: "100", status: "ACTIVE", ...(modelSearch.trim() ? { q: modelSearch.trim() } : {}) })}`,
    revision,
  );
  const serials = useDirectory<{ items: ModelPolicy[]; total: number }>(
    "assetM2",
    `/service-catalogue?${new URLSearchParams({ page: String(page), ...(modelId ? { modelId } : {}) })}`,
    revision,
  );
  const packages = useDirectory<{ items: Package[] }>(
    "maintenance",
    modelId ? `/maintenance-packages/models/${modelId}` : null,
    revision,
  );
  async function action(work: () => Promise<void>) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally {
      guard.current = false;
      if (generation === getSessionGeneration()) setBusy(false);
    }
  }
  async function read(file: File) {
    const sequence = ++readSequence.current;
    setRows(null);
    setCheck(null);
    setError("");
    if (!file.name.toLowerCase().endsWith(".xlsx") || file.size > 5000000) {
      setError("Chọn file XLSX tối đa 5 MB.");
      return;
    }
    await action(async () => {
      const parsed = catalogueImportRows(await parseXlsxWorkbook(file));
      if (
        sequence !== readSequence.current ||
        generation !== getSessionGeneration()
      )
        return;
      setRows(parsed);
      const result = await api.assetM2<NonNullable<typeof check>>(
        "/service-catalogue/preview",
        { method: "POST", body: { rows: parsed } },
      );
      if (
        sequence === readSequence.current &&
        generation === getSessionGeneration()
      )
        setCheck(result);
    });
  }
  function selectModel(id: string) {
    setModelId(id);
    setPage(1);
    setBody(initial());
    setCode("");
    setExpectedRevision(0);
    setError("");
  }
  function changePlan(index: number, plan: WorkPlan) {
    setBody((current) => ({
      ...current,
      plans: current.plans.map((item, i) => (i === index ? plan : item)),
    }));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    await action(async () => {
      await api.maintenance(`/maintenance-packages/models/${modelId}`, {
        method: "POST",
        body: { code, expectedRevision, body },
      });
      if (generation !== getSessionGeneration()) return;
      refresh((v) => v + 1);
      setNotice(
        "Đã lưu phiên bản gói. Các thiết bị đã tiếp nhận giữ bản chốt trước đó.",
      );
      setCode("");
      setExpectedRevision(0);
      setBody(initial());
    });
  }
  return (
    <SetupPage
      title="Chính sách và gói dịch vụ theo model"
      wide
      description="Nhập file 01 gồm hãng, loại, model và bảo hành. Tạo gói bảo trì cùng kế hoạch công việc, sau đó nhập file 02 để tiếp nhận thiết bị đã bàn giao."
      actions={
        <Link className="m1-button" to="/app/equipment?import=1">
          Tiếp nhận khách hàng từ Excel
        </Link>
      }
    >
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <section
        className="service-catalogue-card"
        aria-labelledby="catalogue-import-heading"
      >
        <h2 id="catalogue-import-heading">1. Danh mục thiết bị và bảo hành</h2>
        <p>
          File 01 có hãng, loại, model và chính sách bảo hành, không có serial.
          Ngày bảo hành chỉ được xác lập khi tiếp nhận khách hàng.
        </p>
        <div className="registration-actions">
          <button type="button" onClick={() => download(false)}>
            Tải mẫu Excel
          </button>
          <button type="button" onClick={() => download(true)}>
            Tải file 01 · 14 model
          </button>
          <button type="button" onClick={() => download(true, 2)}>
            Tải file 02 · 50 thiết bị bàn giao
          </button>
          <label>
            Chọn file Excel
            <input
              type="file"
              accept=".xlsx"
              disabled={busy || !canWrite}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void read(file);
              }}
            />
          </label>
        </div>
        {check && (
          <>
            <p role="status">
              {check.count} model ·{" "}
              {check.valid
                ? "Đủ điều kiện nhập"
                : `${check.errors.length} lỗi cần sửa`}
            </p>
            <ul>
              {check.errors.map((item, index) => (
                <li key={index}>
                  Dòng {item.row}: {item.message}
                </li>
              ))}
            </ul>
            <button
              disabled={!check.valid || busy || !rows || !canWrite}
              onClick={() =>
                void action(async () => {
                  const result = await api.assetM2<{
                    imported: number;
                    existing: number;
                  }>("/service-catalogue/import", {
                    method: "POST",
                    body: { rows },
                  });
                  if (generation !== getSessionGeneration()) return;
                  refresh((v) => v + 1);
                  setRows(null);
                  setCheck(null);
                  setNotice(
                    `Đã nhập ${result.imported} chính sách model được xác lập; ${result.existing} model đã có được giữ nguyên.`,
                  );
                })
              }
            >
              Nhập danh mục
            </button>
          </>
        )}
      </section>
      <section className="service-catalogue-card">
        <h2>2. Model và các gói bảo trì</h2>
        <label>
          Tìm model
          <input
            type="search"
            value={modelSearch}
            disabled={busy}
            onChange={(e) => setModelSearch(e.target.value)}
            placeholder="Tên hoặc mã model"
          />
        </label>
        <label>
          Model
          <select
            value={modelId}
            disabled={busy}
            onChange={(e) => selectModel(e.target.value)}
          >
            <option value="">Chọn model</option>
            {models.value?.items.map((model) => (
              <option key={model.id} value={model.id}>
                {String(model.modelCode ?? "")} · {model.name}
              </option>
            ))}
          </select>
        </label>
        <LoadState {...models} />
        {modelId && (
          <>
            <LoadState {...packages} />
            <div className="service-package-list">
              {packages.value?.items.map((item) => (
                <article key={item.id}>
                  <h3>
                    {item.code} · Phiên bản {item.revision}
                  </h3>
                  <p>
                    {item.body.name} ·{" "}
                    {item.status === "ACTIVE"
                      ? "Đang áp dụng"
                      : "Đã ngừng áp dụng"}
                  </p>
                  <p>
                    {item.body.durationMonths} tháng ·{" "}
                    {item.body.occurrenceCount} lần · Chu kỳ{" "}
                    {item.body.frequencyValue}{" "}
                    {{ DAY: "ngày", WEEK: "tuần", MONTH: "tháng", YEAR: "năm" }[
                      item.body.frequencyUnit
                    ] ?? item.body.frequencyUnit}{" "}
                    · {Number(item.body.price).toLocaleString("vi-VN")} đ/thiết
                    bị
                  </p>
                  <ul>
                    {item.body.plans.map((plan) => (
                      <li key={plan.id}>
                        {plan.name} · Kỳ {plan.occurrences.join(", ")}
                        <ul>
                          {plan.checklist.map((task) => (
                            <li key={task.id}>
                              {task.title}
                              {task.instructions && `: ${task.instructions}`}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                  {canManagePackages && (
                    <button
                      disabled={
                        busy ||
                        packages.value!.items.some(
                          (other) =>
                            other.code === item.code &&
                            other.revision > item.revision,
                        )
                      }
                      onClick={() => {
                        setCode(item.code);
                        setExpectedRevision(item.revision);
                        setBody(structuredClone(item.body));
                      }}
                    >
                      Tạo phiên bản mới
                    </button>
                  )}
                  {canManagePackages && item.status === "ACTIVE" && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await api.maintenance(
                            `/maintenance-packages/${item.id}/retire`,
                            { method: "POST" },
                          );
                          if (generation === getSessionGeneration())
                            refresh((v) => v + 1);
                        })
                      }
                    >
                      Ngừng áp dụng
                    </button>
                  )}
                </article>
              ))}
            </div>
            {canManagePackages && (
              <form onSubmit={save} className="service-package-form">
                <fieldset disabled={busy}>
                  <legend>
                    {expectedRevision
                      ? `Phiên bản mới của ${code}`
                      : "Tạo gói bảo trì"}
                  </legend>
                  <div className="service-package-fields">
                    <label>
                      Mã gói
                      <input
                        required
                        pattern="[A-Za-z0-9][A-Za-z0-9._-]{0,99}"
                        maxLength={100}
                        value={code}
                        readOnly={expectedRevision > 0}
                        onChange={(e) => setCode(e.target.value.toUpperCase())}
                      />
                    </label>
                    <label>
                      Tên gói
                      <input
                        required
                        maxLength={200}
                        value={body.name}
                        onChange={(e) =>
                          setBody({ ...body, name: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Thời gian (tháng)
                      <input
                        required
                        type="number"
                        min={1}
                        max={120}
                        value={body.durationMonths}
                        onChange={(e) =>
                          setBody({
                            ...body,
                            durationMonths: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Chu kỳ
                      <input
                        required
                        type="number"
                        min={1}
                        max={10000}
                        value={body.frequencyValue}
                        onChange={(e) =>
                          setBody({
                            ...body,
                            frequencyValue: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Đơn vị
                      <select
                        value={body.frequencyUnit}
                        onChange={(e) =>
                          setBody({ ...body, frequencyUnit: e.target.value })
                        }
                      >
                        <option value="MONTH">Tháng</option>
                        <option value="YEAR">Năm</option>
                        <option value="WEEK">Tuần</option>
                        <option value="DAY">Ngày</option>
                      </select>
                    </label>
                    <label>
                      Số lần/thiết bị
                      <input
                        required
                        type="number"
                        min={1}
                        max={120}
                        value={body.occurrenceCount}
                        onChange={(e) =>
                          setBody({
                            ...body,
                            occurrenceCount: Number(e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Giá trọn gói (VND/thiết bị)
                      <input
                        required
                        inputMode="numeric"
                        pattern="[0-9]{1,12}"
                        value={body.price}
                        onChange={(e) =>
                          setBody({ ...body, price: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <p>
                    Kỳ đầu sau một chu kỳ kể từ ngày bàn giao. Phân mỗi kỳ cho
                    đúng một kế hoạch dưới đây.
                  </p>
                  {body.plans.map((plan, index) => (
                    <fieldset key={plan.id}>
                      <legend>Kế hoạch công việc {index + 1}</legend>
                      <label>
                        Tên kế hoạch
                        <input
                          required
                          maxLength={200}
                          value={plan.name}
                          onChange={(e) =>
                            changePlan(index, { ...plan, name: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Kỳ áp dụng (ví dụ 1,3)
                        <input
                          required
                          value={
                            occurrenceInputs[plan.id] ??
                            plan.occurrences.join(",")
                          }
                          pattern="[0-9]+(,[0-9]+)*"
                          onChange={(e) => {
                            setOccurrenceInputs({
                              ...occurrenceInputs,
                              [plan.id]: e.target.value,
                            });
                            changePlan(index, {
                              ...plan,
                              occurrences: e.target.value
                                .split(",")
                                .map(Number)
                                .filter(Boolean),
                            });
                          }}
                        />
                      </label>
                      {plan.checklist.map((task, n) => (
                        <div
                          className="service-package-checklist"
                          key={task.id}
                        >
                          <label>
                            Công việc {n + 1}
                            <input
                              required
                              maxLength={200}
                              value={task.title}
                              onChange={(e) =>
                                changePlan(index, {
                                  ...plan,
                                  checklist: plan.checklist.map((item, i) =>
                                    i === n
                                      ? { ...item, title: e.target.value }
                                      : item,
                                  ),
                                })
                              }
                            />
                          </label>
                          <label>
                            Hướng dẫn
                            <textarea
                              maxLength={2000}
                              value={task.instructions}
                              onChange={(e) =>
                                changePlan(index, {
                                  ...plan,
                                  checklist: plan.checklist.map((item, i) =>
                                    i === n
                                      ? {
                                          ...item,
                                          instructions: e.target.value,
                                        }
                                      : item,
                                  ),
                                })
                              }
                            />
                          </label>
                          <button
                            type="button"
                            disabled={plan.checklist.length === 1}
                            onClick={() =>
                              changePlan(index, {
                                ...plan,
                                checklist: plan.checklist.filter(
                                  (_, i) => i !== n,
                                ),
                              })
                            }
                          >
                            Bỏ công việc
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          changePlan(index, {
                            ...plan,
                            checklist: [
                              ...plan.checklist,
                              newPlan().checklist[0],
                            ],
                          })
                        }
                      >
                        Thêm công việc
                      </button>
                      <button
                        type="button"
                        disabled={body.plans.length === 1}
                        onClick={() =>
                          setBody({
                            ...body,
                            plans: body.plans.filter((_, i) => i !== index),
                          })
                        }
                      >
                        Bỏ kế hoạch
                      </button>
                    </fieldset>
                  ))}
                  <div className="registration-actions">
                    <button
                      type="button"
                      onClick={() =>
                        setBody({ ...body, plans: [...body.plans, newPlan()] })
                      }
                    >
                      Thêm kế hoạch công việc
                    </button>
                    <button type="submit">Lưu phiên bản gói</button>
                  </div>
                </fieldset>
              </form>
            )}
          </>
        )}
      </section>
      <section className="service-catalogue-card">
        <h2>Bảo hành hiện hành theo model</h2>
        <LoadState {...serials} />
        <div className="service-catalogue-table">
          <table>
            <thead>
              <tr>
                <th>Model</th>
                <th>Bảo hành</th>
                <th>Mốc tính bảo hành</th>
              </tr>
            </thead>
            <tbody>
              {serials.value?.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.model?.name ??
                      models.value?.items.find(
                        (model) => model.id === row.modelId,
                      )?.name ??
                      "Model chưa tải"}
                  </td>
                  <td>
                    {row.code} · {row.revision}
                    {row.body.durationMonths &&
                      ` · ${row.body.durationMonths} tháng`}
                    <details>
                      <summary>Điều kiện bảo hành</summary>
                      {Object.entries(row.body)
                        .filter(([key]) =>
                          [
                            "scope",
                            "coveredCauses",
                            "exclusions",
                            "customerTerms",
                          ].includes(key),
                        )
                        .map(([key, value]) => (
                          <p key={key}>
                            {
                              {
                                scope: "Phạm vi",
                                coveredCauses: "Nguyên nhân",
                                exclusions: "Loại trừ",
                                customerTerms: "Điều kiện",
                              }[key]
                            }
                            : {value}
                          </p>
                        ))}
                    </details>
                  </td>
                  <td>
                    {row.body.status === "NO"
                      ? "Không kèm bảo hành"
                      : row.body.startBasis === "PURCHASE"
                        ? "Ngày mua"
                        : "Ngày bàn giao"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="registration-actions">
          <button
            disabled={page === 1 || busy}
            onClick={() => setPage(page - 1)}
          >
            Trước
          </button>
          <span>
            Trang {page} · {serials.value?.total ?? 0} model
          </span>
          <button
            disabled={busy || page * 50 >= (serials.value?.total ?? 0)}
            onClick={() => setPage(page + 1)}
          >
            Sau
          </button>
        </div>
      </section>
    </SetupPage>
  );
}
