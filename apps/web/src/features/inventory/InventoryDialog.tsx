import type { ReactNode, RefObject } from "react";
import { AdminDialog } from "../../routes/administration-ui";

export function RequiredMark() {
  return <span aria-hidden="true" className="inventory-required-mark">*</span>;
}

export function InventoryDialog({
  dialogRef,
  title,
  context,
  wide,
  busy,
  onClose,
  children,
}: {
  dialogRef?: RefObject<HTMLDialogElement | null>;
  title: string;
  context?: string;
  wide?: boolean;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <AdminDialog
      dialogRef={dialogRef}
      className={wide ? "inventory-dialog inventory-dialog--wide" : "inventory-dialog"}
      title={title}
      description={context}
      busy={busy}
      close={onClose}
    >
      {children}
    </AdminDialog>
  );
}
