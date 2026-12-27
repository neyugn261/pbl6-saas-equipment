import { useEffect, useState } from "react";
import { api, getViewKey } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { errorText } from "../../routes/registration-data";
import type { Page } from "../../types/domain";
type Named = { id: string; name: string; status?:string; code?:string; address?:string };
export function useBranches(enabled: boolean, revision: number) {
  const key = [getSessionGeneration(), getViewKey(), enabled, revision].join(
    ":",
  );
  const [result, set] = useState<{
    key: string;
    items: Named[];
    error: string;
  }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    async function load() {
      const items: Named[] = [];
      for (let page = 1; active; page++) {
        const part = await api.organization<Page<Named>>(
          "/branches?pageSize=100&page=" + page,
        );
        if (!active) return;
        items.push(...part.items);
        if (items.length >= part.total || !part.items.length) break;
      }
      if (active) set({ key, items, error: "" });
    }
    void load().catch((e) => {
      if (active) set({ key, items: [], error: errorText(e) });
    });
    return () => {
      active = false;
    };
  }, [enabled, key]);
  return result?.key === key
    ? { ...result, loading: false }
    : { items: [], error: "", loading: enabled };
}
