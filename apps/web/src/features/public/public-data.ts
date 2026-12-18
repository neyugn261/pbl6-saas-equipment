import { useEffect, useState } from "react";
import { bases } from "../../api/config";
import type { Plan } from "../platform/platform-data";
export type PublicPlan = Pick<
  Plan,
  | "id"
  | "code"
  | "name"
  | "description"
  | "monthlyPrice"
  | "equipmentLimit"
  | "userLimit"
  | "branchLimit"
>;
export class PublicApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const fieldLabels: Record<string, string> = {
  legalName: "Tên pháp lý",
  displayName: "Tên hiển thị",
  taxCode: "Mã số thuế (10 hoặc 13 chữ số)",
  address: "Địa chỉ",
  industry: "Lĩnh vực",
  companyEmail: "Email doanh nghiệp",
  companyPhone: "Điện thoại doanh nghiệp",
  contactName: "Họ tên liên hệ",
  contactPosition: "Chức vụ",
  email: "Email liên hệ",
  phone: "Điện thoại liên hệ",
  adminName: "Họ tên quản trị viên",
  adminEmail: "Email quản trị viên",
  interestedPlanId: "Gói quan tâm",
  estimatedEquipment: "Số thiết bị",
  estimatedUsers: "Số tài khoản",
  estimatedBranches: "Số chi nhánh",
  plannedStart: "Ngày dự kiến",
  needs: "Nhu cầu (tối đa 2.000 ký tự)",
  consent: "Đồng ý xử lý thông tin",
};
export async function publicRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${bases.organization}/public${path}`, {
    ...options,
    credentials: "omit",
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new PublicApiError(
      response.status,
      body?.code === "VALIDATION_FAILED" && Array.isArray(body.details)
        ? `Vui lòng kiểm tra: ${[...new Set(body.details.map((s: unknown) => fieldLabels[String(s).split(" ")[0]] ?? "Thông tin nhập"))].join(", ")}.`
        : (body?.message ?? "Chưa thể kết nối. Vui lòng thử lại."), body?.code,
    );
  if (!body || typeof body !== "object")
    throw new PublicApiError(502, "Phản hồi chưa hợp lệ. Vui lòng thử lại.");
  return body as T;
}
export function usePublicPlans() {
  const [revision, refresh] = useState(0),
    [state, set] = useState<{ plans: PublicPlan[] | null; error: string }>({
      plans: null,
      error: "",
    });
  useEffect(() => {
    let active = true;
    const load = async () => {
      const all: PublicPlan[] = [];
      for (let page = 1; page <= 10; page++) {
        const result = await publicRequest<{
          items: PublicPlan[];
          total: number;
          pageSize: number;
        }>(`/plans?page=${page}&pageSize=100`);
        if (
          !Array.isArray(result.items) ||
          !Number.isInteger(result.total) || result.total < 0 ||
          !Number.isInteger(result.pageSize) || result.pageSize <= 0
        ) throw new Error("Chưa tải được danh mục gói hợp lệ. Vui lòng thử lại.");
        all.push(...result.items);
        if (page * result.pageSize >= result.total) return all;
      }
      throw new Error("Danh mục quá lớn; vui lòng chọn cần tư vấn.");
    };
    void load().then(
      (plans) => {
        if (active) set({ plans, error: "" });
      },
      () => {
        if (active) set({
          plans: null,
          error: "Chưa kết nối được bảng giá hiện hành. Vui lòng thử lại sau.",
        });
      },
    );
    return () => {
      active = false;
    };
  }, [revision]);
  return {
    ...state,
    retry: () => {
      set({ plans: null, error: "" });
      refresh((r) => r + 1);
    },
  };
}
