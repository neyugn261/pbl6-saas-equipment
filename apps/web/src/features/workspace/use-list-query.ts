import { useState } from "react";
import { useSearchParams } from "react-router-dom";

export function useListQuery() {
  const [params, setParams] = useSearchParams();
  const rawPage = Number(params.get("page") || 1);
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const [revision, setRevision] = useState(0);
  function change(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    next.delete("page");
    next.delete("preview");
    next.delete("focus");
    next.delete("view");
    Object.entries(values).forEach(([key, value]) =>
      value ? next.set(key, value) : next.delete(key),
    );
    setParams(next);
  }
  return {
    params,
    page,
    revision,
    change,
    refresh: () => setRevision((v) => v + 1),
    turnPage: (page: number) =>
      setParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set("page", String(page));
        next.delete("focus");
        next.delete("preview");
        next.delete("view");
        return next;
      }),
  };
}
