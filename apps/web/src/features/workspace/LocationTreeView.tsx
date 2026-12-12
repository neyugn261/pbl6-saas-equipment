import { useEffect, useState } from "react";
import { Building2, DoorOpen, Layers, MapPin } from "lucide-react";
import { api } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { useDirectory } from "../../routes/registration-data";
import type { Page } from "../../types/domain";
import {
  buildLocationTree,
  type LocationNode,
  type LocationRow,
} from "./location-tree";
import "./management.css";

const labels: Record<string, string> = {
  BUILDING: "Tòa nhà",
  FLOOR: "Tầng",
  ROOM: "Phòng",
  AREA: "Khu vực",
};
type LocationSelection = { occupiedOnly?: boolean; selectedLocationId?: string; onSelectLocation?: (locationId: string) => void };
function TreeNode({ node, selectedLocationId, onSelectLocation }: { node: LocationNode } & LocationSelection) {
  const Icon =
    node.type === "BUILDING"
      ? Building2
      : node.type === "FLOOR"
        ? Layers
        : node.type === "ROOM"
          ? DoorOpen
          : MapPin;
  const label = (
    <>
      <Icon size={16} aria-hidden="true" />
      <span>
        <strong>{node.name}</strong>
        <small>
          {" "}
          · {labels[node.type ?? ""] || "Vị trí"}{node.code ? ` · ${node.code}` : ""}
          {node.status === "INACTIVE" ? " · Ngừng dùng" : ""}
        </small>
      </span>
      <small className="management-tree__count">
        {node.equipmentCount == null
          ? "Số máy chưa tải được"
          : `${node.equipmentCount} thiết bị`}
      </small>
    </>
  );
  const content = onSelectLocation ? <button type="button" className="management-tree__select" aria-pressed={selectedLocationId === node.id} onClick={event => {
    event.preventDefault(); event.stopPropagation(); onSelectLocation(node.id);
  }}>{label}</button> : label;
  return (
    <li>
      {node.children.length ? (
        <details open>
          <summary>{content}</summary>
          <ul>
            {node.children.map((child) => (
              <TreeNode key={child.id} node={child} selectedLocationId={selectedLocationId} onSelectLocation={onSelectLocation} />
            ))}
          </ul>
        </details>
      ) : (
        <div className="management-tree__leaf">{content}</div>
      )}
    </li>
  );
}
export function LocationTreeView({
  locations,
  equipmentCounts,
  occupiedOnly,
  selectedLocationId,
  onSelectLocation,
}: {
  locations: LocationRow[];
  equipmentCounts?: Record<string, number>;
} & LocationSelection) {
  const { roots, invalidAncestry } = buildLocationTree(
    locations,
    equipmentCounts,
    occupiedOnly,
  );
  return (
    <>
      {invalidAncestry && (
        <p role="alert">
          Một số vị trí có liên kết cấp trên không hợp lệ; đang hiển thị riêng
          để kiểm tra.
        </p>
      )}
      <ul className="management-tree" aria-label="Cây vị trí lắp đặt">
        {roots.map((node) => (
          <TreeNode key={node.id} node={node} selectedLocationId={selectedLocationId} onSelectLocation={onSelectLocation} />
        ))}
      </ul>
      {!roots.length && <p>{occupiedOnly && equipmentCounts ? "Chưa có vị trí đang đặt thiết bị." : "Chưa có vị trí lắp đặt."}</p>}
    </>
  );
}

export function SiteLocationContents({ siteId, occupiedOnly, selectedLocationId, onSelectLocation }: { siteId: string } & LocationSelection) {
  const locations = useDirectory<LocationRow[]>(
    "organization",
    `/sites/${siteId}/locations`,
  );
  const generation = getSessionGeneration(),
    key = `${generation}:${siteId}`;
  const [state, setState] = useState<{
    key: string;
    counts?: Record<string, number>;
    withoutLocation?: number;
    error?: string;
  }>({ key: "" });
  useEffect(() => {
    let active = true;
    async function read() {
      const counts: Record<string, number> = {};
      let page = 1,
        readCount = 0, withoutLocation = 0;
      let expectedTotal: number | undefined;
      const seen = new Set<string>();
      while (true) {
        const result = await api.assetM2<
          Page<{ id: string; locationId: string | null }>
        >(
          `/equipment?siteId=${siteId}&page=${page}&pageSize=100&sort=assetCode`,
        );
        if (!active || generation !== getSessionGeneration()) return;
        if (expectedTotal !== undefined && expectedTotal !== result.total) throw new Error('Equipment changed during aggregation');
        expectedTotal = result.total;
        for (const item of result.items) {
          if (seen.has(item.id)) throw new Error('Equipment page changed during aggregation');
          seen.add(item.id);
          if (item.locationId)
            counts[item.locationId] = (counts[item.locationId] ?? 0) + 1;
          else withoutLocation++;
        }
        readCount += result.items.length;
        if (readCount >= result.total) break;
        if (!result.items.length)
          throw new Error(
            "Danh sách thiết bị đã thay đổi. Mở lại địa điểm để tải số lượng mới.",
          );
        page++;
      }
      if (active) setState({ key, counts, withoutLocation });
    }
    void read().catch(() => {
      if (active)
        setState({
          key,
          error:
            "Chưa tổng hợp được số thiết bị. Cây vị trí vẫn hiển thị theo dữ liệu địa điểm.",
        });
    });
    return () => {
      active = false;
    };
  }, [siteId, generation, key]);
  return (
    <>
      {locations.loading && <p role="status">Đang tải vị trí…</p>}
      {locations.error && <p role="alert">{locations.error}</p>}
      {state.key === key && state.error && <p role="alert">{state.error}</p>}
      {state.key === key && !!state.withoutLocation && <p>{state.withoutLocation} thiết bị chưa có vị trí chi tiết; chưa được tính vào các nhánh bên dưới.</p>}
      {locations.value && (
        <LocationTreeView
          locations={locations.value}
          occupiedOnly={occupiedOnly}
          equipmentCounts={state.key === key ? state.counts : undefined}
          selectedLocationId={selectedLocationId}
          onSelectLocation={onSelectLocation}
        />
      )}
    </>
  );
}
export default function SiteLocationTree({ siteId, occupiedOnly, selectedLocationId, onSelectLocation }: { siteId: string } & LocationSelection) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        className="ws-text-link"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Thu gọn vị trí lắp đặt" : "Xem vị trí lắp đặt"}
      </button>
      {open && <SiteLocationContents occupiedOnly={occupiedOnly} siteId={siteId} selectedLocationId={selectedLocationId} onSelectLocation={onSelectLocation} />}
    </div>
  );
}
