import { useRef, useState } from "react";
import { api } from "../api/client";
import { getSessionGeneration } from "../auth/session";
import {
  demoPackageBody,
  demoPackages,
} from "../features/equipment/catalogue-demo";
import { AdminDialog } from "./administration-ui";
import { errorText, type DirectoryRow } from "./registration-data";

type Result = { message: string; failed?: boolean };
type PackageRow = { code: string; status: string; revision: number };

async function createMissing(
  item: (typeof demoPackages)[number],
  generation: number,
): Promise<Result> {
  const query = new URLSearchParams({
    q: item.modelCode,
    page: "1",
    pageSize: "100",
  });
  const models = await api.assetM2<{ items: DirectoryRow[] }>(
    `/equipment-models?${query}`,
  );
  const model = models.items.find((row) => row.modelCode === item.modelCode);
  if (!model) throw new Error("Chưa tìm thấy model. Hãy nhập file 01.");
  if (model.status !== "ACTIVE") throw new Error("Model đã ngừng hoạt động.");
  if (generation !== getSessionGeneration())
    throw new Error("Phiên đăng nhập đã thay đổi.");
  const path = `/maintenance-packages/models/${model.id}`;
  const { items } = await api.maintenance<{ items: PackageRow[] }>(path);
  const existing = items.find((row) => row.code === item.code);
  if (existing) {
    if (existing.status !== "ACTIVE" || existing.revision !== 1)
      throw new Error(
        "Đã có mã gói nhưng phiên bản 1 không còn áp dụng. Kiểm tra lại file 02.",
      );
    return { message: "Đã có, giữ nguyên" };
  }
  if (generation !== getSessionGeneration())
    throw new Error("Phiên đăng nhập đã thay đổi.");
  await api.maintenance(path, {
    method: "POST",
    body: { code: item.code, expectedRevision: 0, body: demoPackageBody(item) },
  });
  return { message: "Đã tạo phiên bản 1" };
}

export function DemoPackageButton({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Record<string, Result>>({});
  const guard = useRef(false);
  const ready = demoPackages.every(
    ({ code }) => results[code] && !results[code].failed,
  );

  async function create() {
    if (guard.current) return;
    guard.current = true;
    const generation = getSessionGeneration();
    setBusy(true);
    setResults({});
    try {
      for (const item of demoPackages) {
        let result: Result;
        try {
          result = await createMissing(item, generation);
        } catch (error) {
          result = { failed: true, message: errorText(error) };
        }
        if (generation !== getSessionGeneration()) return;
        setResults((prev) => ({ ...prev, [item.code]: result }));
      }
      onCreated();
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="ws-button ws-button--secondary"
        onClick={() => {
          setResults({});
          setOpen(true);
        }}
      >
        Tạo gói bảo trì demo
      </button>
      {open && (
        <AdminDialog
          title="Tạo gói bảo trì demo"
          busy={busy}
          close={() => setOpen(false)}
          className="excel-import-dialog"
        >
          <div className="excel-import-body">
            <p>
              Nhập file 01 trước khi tạo gói. Mỗi gói có thời hạn 12 tháng và áp
              dụng cùng một checklist cho mọi lần bảo trì. Gói đã có sẽ được giữ
              nguyên.
            </p>
            <ul aria-live="polite">
              {demoPackages.map(({ code, cycle, price, count }) => (
                <li key={code}>
                  <strong>{code}</strong> · {cycle} tháng/lần · {count} lần ·{" "}
                  {Number(price).toLocaleString("vi-VN")} ₫
                  {results[code] && (
                    <div
                      className={results[code].failed ? "m1-error" : undefined}
                    >
                      {results[code].message}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {ready && (
              <p role="status">
                Đã đủ 3 gói. Bạn có thể nhập file 02 tại mục Thiết bị.
              </p>
            )}
          </div>
          <footer className="excel-import-footer">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Đóng
            </button>
            {!ready && (
              <button
                type="button"
                className="ws-button"
                disabled={busy}
                onClick={create}
              >
                {busy ? "Đang kiểm tra và tạo gói…" : "Tạo các gói còn thiếu"}
              </button>
            )}
          </footer>
        </AdminDialog>
      )}
    </>
  );
}
