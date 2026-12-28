import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import ServiceManagerWorkOrder from "../ServiceManagerWorkOrder";
import { statusNames } from "../workspace-data";
import { serviceLabels } from "../service-detail-data";
import type { ManagerOrder } from "./workspace-types";

type Props = {
  requestId: string;
  resultSection?: string;
  orders: ManagerOrder[];
  activeId?: string | null;
  revision: number;
  changed: () => void;
  canCoordinate: boolean;
};

export default function ManagerOrderSummary({
  resultSection, requestId, orders, activeId, revision, changed, canCoordinate,
}: Props) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const selected = orders.find(order => order.id === params.get("order"));
  const id = selected?.id ?? activeId ?? orders[0]?.id;
  if (!id) return null;
  return <section id="service-orders" className="sd-stack" aria-label="Lệnh công việc">
    {orders.length > 1 && <label className="sm-order-selector">
      Lệnh công việc
      <select value={id} onChange={event => {
        const next = new URLSearchParams(params);
        next.set("order",event.target.value);
        navigate(
          { pathname: location.pathname, search: next.toString(), hash: location.hash },
          { replace: true, state: location.state, preventScrollReset: true },
        );
      }}>
        {orders.map(o => <option key={o.id} value={o.id}>
          {o.workOrderNo} · {serviceLabels[o.type] ?? o.type} · {statusNames[o.status] ?? o.status}
        </option>)}
      </select>
    </label>}
    <ServiceManagerWorkOrder resultSection={resultSection} key={id+":"+revision} embeddedId={id} requestId={requestId}
      readOnly={!canCoordinate || id !== activeId} changed={changed} />
  </section>;
}
