import { useEffect, useState } from 'react';
import { api, getViewKey } from '../../../api/client';
import { getSessionGeneration } from '../../../auth/session';
import type { Page } from '../../../types/domain';
import { readPages } from '../service-cases';
import { activeOrderStatuses, type ManagerEquipment, type ManagerEstimate, type ManagerOrder, type ManagerRequest, type WarrantyLookup } from './workspace-types';

/** Keep a mounted editor while reloading the same resource after a write. */
function useManagerRead<T>(area: 'requestsLive' | 'assetM2' | 'workorders' | 'organization', path: string | null, revision: number, allOrders = false) {
  const generation = getSessionGeneration();
  const key = `${generation}:${area}:${path}:${getViewKey()}`;
  const [state, setState] = useState<{ key: string; revision: number; data?: T; error?: string }>({ key: '', revision: -1 });
  useEffect(() => {
    let active = true;
    const current = () => active && generation === getSessionGeneration() && key === `${generation}:${area}:${path}:${getViewKey()}`;
    if (path) {
      const read = allOrders
        ? readPages(url => api.workorders<Page<ManagerOrder>>(url), path, current).then(items => ({items}) as T)
        : api[area]<T>(path);
      void read.then(data => {
      if (active && generation === getSessionGeneration()) setState({ key, revision, data });
    }, cause => {
      if (active && generation === getSessionGeneration()) setState(old => ({ key, revision, data: old.key === key ? old.data : undefined, error: cause instanceof Error ? cause.message : 'Chưa tải được dữ liệu. Thử lại để tiếp tục.' }));
    });
    }
    return () => { active = false; };
  }, [area, path, key, revision, generation, allOrders]);
  const current = state.key === key ? state : undefined;
  return {
    data: path ? current?.data : undefined, error: path ? current?.error : undefined,
    loading: Boolean(path && !current?.data && !current?.error),
    refreshing: Boolean(path && current?.revision !== revision),
  };
}

export function useServiceRequestWorkspace(id: string) {
  const generation = getSessionGeneration();
  const [revision, setRevision] = useState(0);
  const [override, setOverride] = useState<{ generation: number; request: ManagerRequest }>();
  const request = useManagerRead<ManagerRequest>('requestsLive', `/service-requests/${id}`, 0);
  const current = override?.generation === generation && override.request.id === id ? override.request : request.data;
  const equipment = useManagerRead<ManagerEquipment>('assetM2', current ? `/equipment/${current.equipmentId}` : null, revision);
  const warranty = useManagerRead<WarrantyLookup>('assetM2', current ? `/equipment/${current.equipmentId}/warranty-status` : null, revision);
  const site = useManagerRead<{ name: string; address: string | null }>('organization', equipment.data?.customerSiteId ? `/sites/${equipment.data.customerSiteId}` : null, revision);
  const orders = useManagerRead<{items:ManagerOrder[]}>('workorders', current ? `/work-orders?serviceRequestId=${id}&status=${activeOrderStatuses}&sort=-createdAt` : null, revision, true);
  const previous = useManagerRead<{items:ManagerOrder[]}>('workorders', current ? `/work-orders?serviceRequestId=${id}&status=COMPLETED,CANCELLED&sort=-createdAt` : null, revision, true);
  const estimates = useManagerRead<ManagerEstimate[]>('requestsLive', current ? `/service-requests/${id}/estimates` : null, revision);
  async function refresh() {
    const refreshed = await api.requestsLive<ManagerRequest>(`/service-requests/${id}`);
    if (generation !== getSessionGeneration()) return;
    setOverride({ generation, request: refreshed });
    setRevision(v => v + 1);
    return refreshed;
  }
  return { current, request: current ? { ...request, loading: false, error: undefined } : request, equipment, warranty, site, orders, previous, estimates, revision, refresh };
}
