import { useState } from "react";
import { Link } from "react-router-dom";
import { technicianName } from "../../../display-names";
import { Badge, DataState } from "../WorkspaceUI";
import { ServiceFacts } from "../ServiceDetailUI";
import { formatDate, useWorkspaceData, type Row } from "../workspace-data";
import { serviceLabels, workOrderNextStep } from "../service-detail-data";
import type { ManagerOrder } from "./workspace-types";

export default function ManagerOrderSummary({ order }: { order: ManagerOrder }) {
  const [revision, setRevision] = useState(0);
  const state = useWorkspaceData<Row[]>("workorders", `/work-orders/${order.id}/history`, revision);
  const last = state.data?.at(-1);
  const reason = String(last?.reason ?? "");
  return (
    <div>
      <div className="sq-line">
        <strong>
          {order.workOrderNo} · {workOrderNextStep(order)[0]}
        </strong>
        <Badge status={order.status} />
      </div>
      <ServiceFacts
        items={[
          { label: "Loại công việc", value: serviceLabels[order.type] ?? order.type },
          {
            label: "Kỹ thuật viên",
            value: order.currentTechnicianId
              ? technicianName(order.currentTechnicianName, order.currentTechnicianEmployeeCode)
              : "Chưa phân công",
          },
          {
            label: "Lịch dự kiến",
            value: order.scheduledStart
              ? [order.scheduledStart, order.scheduledEnd]
                  .filter(Boolean)
                  .map((t) => formatDate(t, true))
                  .join(" – ")
              : "Chưa lên lịch",
          },
        ]}
      />
      {["ON_HOLD", "CREATED"].includes(order.status) && (
        <DataState {...state} retry={() => setRevision((v) => v + 1)}>
          {reason && <p className="sm-request-warning">Lý do cập nhật gần nhất: {reason}</p>}
        </DataState>
      )}
      <Link className="ws-button" to={`/app/work-orders/${order.id}`}>
        Mở lệnh công việc →
      </Link>
    </div>
  );
}
