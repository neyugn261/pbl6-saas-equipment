import { useEffect, useState } from "react";
import type { Division } from "./registration-model";
export function useVietnamDivisions() {
  const [revision, refresh] = useState(0);
  const [state, set] = useState<{ divisions: Division[]; loading: boolean; error: string }>({ divisions: [], loading: true, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void fetch("/data/vietnam-divisions.json", { signal: controller.signal, credentials: "omit" }).then(async response => {
      if (!response.ok) throw new Error("Không tải được danh mục địa chỉ.");
      const data: unknown = await response.json();
      if (!Array.isArray(data) || !data.length || !data.every(item => typeof item.code === "string" && typeof item.name === "string" && Array.isArray(item.wards) && item.wards.every((ward: { code?: unknown; name?: unknown }) => typeof ward.code === "string" && typeof ward.name === "string"))) throw new Error("Danh mục địa chỉ chưa hợp lệ.");
      if (active) set({ divisions: data, loading: false, error: "" });
    }).catch(() => { if (active) set({ divisions: [], loading: false, error: "Chưa tải được danh mục địa chỉ. Thông tin bạn đã nhập vẫn được giữ lại." }); });
    return () => { active = false; controller.abort(); };
  }, [revision]);
  return { ...state, retry: () => { set({ divisions: [], loading: true, error: "" }); refresh(value => value + 1); } };
}