export function equipmentCatalogueTarget(search: string, modelId?: string) {
  const previous = new URLSearchParams(search);
  const view = previous.get("view");
  const next = new URLSearchParams({
    view: !modelId && (view === "manufacturers" || view === "categories") ? view : "models",
  });
  for (const key of ["q", "page", "manufacturerId", "categoryId", "manufacturerName", "categoryName"]) {
    const value = previous.get(key);
    if (value) next.set(key, value);
  }
  const filterName = previous.get("filterName");
  if (filterName) {
    if (next.has("manufacturerId") && !next.has("manufacturerName")) next.set("manufacturerName", filterName);
    else if (next.has("categoryId") && !next.has("categoryName")) next.set("categoryName", filterName);
  }
  if (modelId) next.set("modelId", modelId);
  return `/app/service-catalogue?${next}`;
}
