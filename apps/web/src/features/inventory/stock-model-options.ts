import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import type { Page } from "../../types/domain";

export type StockModelOption = {
  id: string;
  name: string;
  modelCode: string;
  manufacturerId?: string | null;
  manufacturer: string;
  manufacturerName?: string | null;
  categoryId?: string | null;
  category?: string | null;
  categoryName?: string | null;
  status: string;
};

export function useStockModelOptions(enabled: boolean, revision: number) {
  const generation = getSessionGeneration();
  const key = JSON.stringify([generation, revision]);
  const [state, setState] = useState<{ key: string; items: StockModelOption[]; error?: boolean }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const current = () => active && getSessionGeneration() === generation;
    async function load() {
      const items = new Map<string, StockModelOption>();
      const query = new URLSearchParams({ pageSize: "100" });
      try {
        for (let page = 1; current(); page++) {
          query.set("page", String(page));
          const result = await api.assetM2<Page<StockModelOption>>(`/equipment-models?${query}`);
          for (const item of result.items) items.set(item.id, item);
          if (!result.items.length || page * result.pageSize >= result.total) break;
        }
        if (current()) setState({ key, items: [...items.values()] });
      } catch {
        if (current()) setState({ key, items: [], error: true });
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [enabled, generation, key]);
  return state?.key === key
    ? { items: state.items, error: Boolean(state.error), loading: false }
    : { items: [], error: false, loading: enabled };
}
