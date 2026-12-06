/**
 * Pure helpers for estimate lines priced from the Inventory catalogue
 * (ADR 0029). PART lines always carry the catalogue standard price; the
 * Service Manager chooses the part and quantity, never the price.
 */

export type EstimateLine = {
  itemType: string;
  description: string;
  quantity: string;
  unitPrice: string;
  amount?: string;
  partId?: string | null;
  partSku?: string | null;
  partUnit?: string | null;
  allowFractional?: boolean;
};

export type CatalogPart = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  status: string;
  allowFractional: boolean;
  standardPrice: string | null;
  pricingVersion: number;
};

export type PriceChange = { partId: string; catalogPrice: string | null };

export const blankLine = (): EstimateLine => ({
  itemType: "LABOR",
  description: "",
  quantity: "1",
  unitPrice: "0",
});

export function isPricedPart(part: CatalogPart): boolean {
  return part.status === "ACTIVE" && part.standardPrice !== null;
}

/** Switching to or from PART drops values that belong to the other kind. */
export function changeLineType(line: EstimateLine, itemType: string): EstimateLine {
  if (itemType === line.itemType) return line;
  if (itemType === "PART")
    return { itemType, description: "", quantity: line.quantity || "1", unitPrice: "" };
  if (line.itemType === "PART")
    return { itemType, description: "", quantity: line.quantity || "1", unitPrice: "0" };
  return { ...line, itemType };
}

export function lineFromPart(line: EstimateLine, part: CatalogPart): EstimateLine {
  const quantity =
    !part.allowFractional && !Number.isInteger(Number(line.quantity))
      ? String(Math.max(1, Math.round(Number(line.quantity) || 1)))
      : line.quantity || "1";
  return {
    itemType: "PART",
    description: `${part.sku} · ${part.name}`,
    quantity,
    unitPrice: part.standardPrice ?? "",
    partId: part.id,
    partSku: part.sku,
    partUnit: part.unit,
    allowFractional: part.allowFractional,
  };
}

/** Message for a PART line that cannot be saved yet, otherwise null. */
export function partLineProblem(line: EstimateLine): string | null {
  if (line.itemType !== "PART") return null;
  return line.partId
    ? null
    : "Chọn phụ tùng từ danh mục kho cho mọi dòng phụ tùng, hoặc đổi dòng sang loại Khác.";
}

/** Request body for one line; PART lines send the price only as a check. */
export function estimateLineBody(line: EstimateLine) {
  return line.itemType === "PART"
    ? {
        itemType: "PART",
        partId: line.partId,
        quantity: line.quantity,
        ...(line.unitPrice ? { unitPrice: line.unitPrice } : {}),
      }
    : {
        itemType: line.itemType,
        description: line.description.trim(),
        quantity: line.quantity,
        unitPrice: line.unitPrice,
      };
}

/** Lines from a stored estimate, ready for the editor. */
export function editableLines(items: EstimateLine[]): EstimateLine[] {
  return items.map((item) => ({
    itemType: item.itemType,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
    ...(item.partId
      ? { partId: item.partId, partSku: item.partSku, partUnit: item.partUnit }
      : {}),
  }));
}

function samePrice(a: string | null | undefined, b: string | null | undefined) {
  return a != null && b != null && Number(a) === Number(b);
}

/**
 * Applies the current catalogue to PART lines: new standard prices, unit and
 * fractional rule. Returns how many prices changed so the editor can say so.
 */
export function refreshLinePrices(
  lines: EstimateLine[],
  parts: CatalogPart[],
): { lines: EstimateLine[]; changed: number; unavailable: number } {
  const byId = new Map(parts.map((part) => [part.id.toLowerCase(), part]));
  let changed = 0,
    unavailable = 0;
  const next = lines.map((line) => {
    if (line.itemType !== "PART" || !line.partId) return line;
    const part = byId.get(line.partId.toLowerCase());
    if (!part || !isPricedPart(part)) {
      unavailable++;
      return line;
    }
    if (!samePrice(part.standardPrice, line.unitPrice)) changed++;
    return { ...line, unitPrice: part.standardPrice!, partUnit: part.unit, allowFractional: part.allowFractional };
  });
  return { lines: next, changed, unavailable };
}

/** Applies ESTIMATE_PART_PRICE_CHANGED details returned by the server. */
export function applyPriceChanges(lines: EstimateLine[], changes: PriceChange[]): EstimateLine[] {
  const prices = new Map(
    changes
      .filter((change) => change.catalogPrice !== null)
      .map((change) => [change.partId.toLowerCase(), change.catalogPrice!]),
  );
  return lines.map((line) =>
    line.itemType === "PART" && line.partId && prices.has(line.partId.toLowerCase())
      ? { ...line, unitPrice: prices.get(line.partId.toLowerCase())! }
      : line,
  );
}

export function priceChanges(details: unknown): PriceChange[] {
  return Array.isArray(details)
    ? details.filter(
        (item): item is PriceChange =>
          !!item && typeof item === "object" && typeof (item as PriceChange).partId === "string",
      )
    : [];
}

type PartTotal = {
  partId: string;
  quantityApproved: string;
  quantityOpenToFulfill: string;
  quantityPendingIssue: string;
  quantityIssued: string;
};

/**
 * Quantity still worth requesting per approved part on this Work Order:
 * approved minus open requests, pending issues and what was already issued.
 * Returned parts are not added back, so the suggestion never inflates demand.
 */
export function suggestedRequestQuantities(totals: PartTotal[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const total of totals) {
    const remaining =
      Number(total.quantityApproved) -
      Number(total.quantityOpenToFulfill) -
      Number(total.quantityPendingIssue) -
      Number(total.quantityIssued);
    if (remaining > 0) result.set(total.partId, String(Math.round(remaining * 100) / 100));
  }
  return result;
}

/** Part data the Work Order part-request form needs to prefill a line. */
export type RecommendedRequestLine = {
  part: { id: string; sku: string; name: string; unit: string; allowFractional: boolean };
  quantity: string;
};

type ApprovedParts = {
  state: string;
  partTotals?: PartTotal[];
  lines: {
    partId: string;
    part: { name: string; sku: string; unit: string; status: string; allowFractional: boolean } | null;
  }[];
};

/** Approved lines still worth requesting, one per active part. */
export function recommendedRequestLines(data: ApprovedParts): RecommendedRequestLine[] {
  if (data.state !== "APPROVED") return [];
  const remaining = suggestedRequestQuantities(data.partTotals ?? []);
  const seen = new Set<string>();
  return data.lines.flatMap((line) => {
    const part = line.part;
    const quantity = remaining.get(line.partId);
    if (!part || part.status !== "ACTIVE" || !quantity || seen.has(line.partId)) return [];
    seen.add(line.partId);
    return [
      {
        part: { id: line.partId, sku: part.sku, name: part.name, unit: part.unit, allowFractional: part.allowFractional },
        quantity,
      },
    ];
  });
}
