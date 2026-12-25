import { RequestForm } from "./LazyRequestForm";
import { Suspense, useState } from "react";
import { Link } from "react-router-dom";
import type { Issue } from "./SiteIssues";

export function useSupportRequest(refresh?: () => void, equipmentId?: string) {
  const [active, setActive] = useState<{ issue: Issue | null } | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  function open(issue: Issue | null = null) {
    setCreated(null);
    setActive({ issue });
  }

  const content = active ? (
    <Suspense fallback={<p role="status">Đang mở biểu mẫu…</p>}>
      <RequestForm
        issue={active.issue}
        popup={{
          equipmentId,
          close: () => setActive(null),
          created: (id) => {
            setActive(null);
            setCreated(id);
            refresh?.();
          },
        }}
      />
    </Suspense>
  ) : created ? (
    <p role="status" className="support-success">
      Đã gửi yêu cầu hỗ trợ.{" "}
      <Link className="ws-text-link" to={"/portal/requests/" + created}>
        Xem yêu cầu
      </Link>
      <button
        type="button"
        aria-label="Đóng thông báo"
        onClick={() => setCreated(null)}
      >
        ×
      </button>
    </p>
  ) : null;
  return { open, content };
}
