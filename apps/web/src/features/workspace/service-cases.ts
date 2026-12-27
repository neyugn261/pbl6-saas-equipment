import type { Page } from "../../types/domain";
import type { Row } from "./workspace-data";

export const stages = {
  intake: "Cần tiếp nhận",
  customer: "Chờ khách hàng",
  dispatch: "Chờ phân công",
  working: "Đang thực hiện",
  paused: "Tạm dừng",
  confirmation: "Chờ xác nhận",
  done: "Hoàn tất",
};
const closed = ["CLOSED", "CANCELLED", "REJECTED"];
const ended = (order: Row) => ["COMPLETED", "CANCELLED"].includes(String(order.status));
const time = (row: Row) => Date.parse(String(row.createdAt)) || 0;

export async function readPages<T extends {id: unknown}>(
  read: (path:string) => Promise<Page<T>>, path: string, current: () => boolean,
) {
  const rows = new Map<unknown,T>();
  const separator = path.includes("?") ? "&" : "?";
  let pages = 1;
  for(let page = 1; page <= pages && current(); page++) {
    const result = await read(path + separator + "pageSize=100&page=" + page);
    if (!current()) return [];
    if (result.page !== page || !(result.pageSize > 0) || !Number.isSafeInteger(result.total))
      throw new Error("Dữ liệu phân trang không hợp lệ.");
    if(page === 1) pages = Math.ceil(result.total/result.pageSize);
    for(const item of result.items) rows.set(item.id,item);
    if(page === pages && rows.size !== result.total)
      throw new Error("Danh sách vừa thay đổi. Vui lòng tải lại.");
  }
  return Array.from(rows.values());
}

function stage(status: string, showOrder: boolean, request?: Row): keyof typeof stages {
  if (closed.includes(status) || status === "COMPLETED") return "done";
  if (status === "RESOLVED") return "confirmation";
  if (status === "ON_HOLD") return "paused";
  if (status === "CREATED") return "dispatch";
  if (showOrder || status === "PROCESSING") return "working";
  if (["AWAITING_INFO","AWAITING_CUSTOMER_APPROVAL"].includes(status)) return "customer";
  if (status === "ACCEPTED" || (status === "REVIEWING" && request?.onsite && request.branchId)) return "dispatch";
  return "intake";
}
function serviceCase(request: Row | undefined, orders: Row[]) {
  orders.sort((a,b) => Number(ended(a))-Number(ended(b)) || time(b)-time(a));
  const order = orders[0] as Row | undefined;
  const base = request ?? order!;
  const showOrder = !request || Boolean(order && !ended(order) &&
    ![...closed,"RESOLVED","AWAITING_INFO","AWAITING_CUSTOMER_APPROVAL"].includes(String(request.status)));
  const status = String(showOrder ? order!.status : base.status);
  const code = [request?.requestNo, order?.workOrderNo].filter(Boolean).join(" · ");
  return {
    ...base, id: String(base.id), request, order, orders, showOrder, status, code,
    stage: stage(status,showOrder,request),
    href: (request ? "/app/service-requests/" : "/app/work-orders/") + base.id,
    search: [base.requestNo,base.title,base.description,...orders.flatMap(o=>[o.workOrderNo,o.title])].join(" ").toLocaleLowerCase("vi"),
  };
}
export type ServiceCase = ReturnType<typeof serviceCase> & Row;

export function mergeCases(requests: Row[], orders: Row[]): ServiceCase[] {
  const groups = new Map<string,Row[]>();
  for (const order of orders) {
    const key = order.serviceRequestId ? "sr:"+order.serviceRequestId :
      order.maintenanceTaskId ? "task:"+order.maintenanceTaskId : "wo:"+order.id;
    const group = groups.get(key) ?? [];
    group.push(order);
    groups.set(key,group);
  }
  const cases = requests.map(request => {
    const key = "sr:"+request.id;
    const result = serviceCase(request,groups.get(key) ?? []);
    groups.delete(key);
    return result;
  });
  for(const group of groups.values()) cases.push(serviceCase(undefined,group));
  return cases;
}

const priorities = ["LOW","NORMAL","HIGH","URGENT"];
export function filterCases(cases: ServiceCase[], params: URLSearchParams) {
  const value = (key:string) => params.get(key) || "";
  const query = value("q").trim().toLocaleLowerCase("vi");
  const sort = value("sort") || "-createdAt";
  const matches = (key:string,field:unknown) => !value(key) || value(key).split(",").includes(String(field));
  const from = value("scheduledFrom"), to = value("scheduledTo");
  const orderFilter = ["orderStatus","orderType","technicianId","scheduledFrom","scheduledTo","serviceRequestId"].some(k=>value(k));
  return cases.filter(c=>{
    if (!c.search.includes(query) || !matches("stage",c.stage) || !matches("priority",c.priority) ||
        !matches("status",c.request?.status) || (value("siteId") && !c.request)) return false;
    if (value("type") === "INSPECTION" ? !c.orders.some(o=>o.type==="INSPECTION") && c.type !== "INSPECTION" : !matches("type",c.type)) return false;
    if(orderFilter && !c.orders.some(o=>{
      const start = Date.parse(String(o.scheduledStart));
      return matches("orderStatus",o.status) && matches("orderType",o.type) &&
        matches("technicianId",o.currentTechnicianId) && matches("serviceRequestId",o.serviceRequestId) &&
        (!from || start >= Date.parse(from)) && (!to || start <= Date.parse(to));
    })) return false;
    return true;
  }).sort((a,b)=>{
    const direction = sort.startsWith("-") ? -1 : 1;
    if(sort.endsWith("priority")) {
      const diff = priorities.indexOf(String(a.priority))-priorities.indexOf(String(b.priority));
      if(diff) return direction*diff;
    }
    if(sort.endsWith("scheduledStart")) {
      const x = a.order?.scheduledStart, y = b.order?.scheduledStart;
      if(!x || !y) return Number(!!y)-Number(!!x);
      return direction*(Date.parse(String(x))-Date.parse(String(y)));
    }
    return (sort==="createdAt"?1:-1)*(time(a)-time(b)) || a.id.localeCompare(b.id);
  });
}
