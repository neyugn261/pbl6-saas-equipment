import { useDirectory } from "../../routes/registration-data";
export function useTenantLabels(ids: string[]) {
  const key = [...new Set(ids)].sort().join(",");
  return useDirectory<{ id: string; name: string; code: string }[]>(
    "organization",
    key ? `/platform/tenant-labels?ids=${key}` : null,
  );
}
