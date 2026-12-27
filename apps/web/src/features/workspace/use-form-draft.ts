import { useEffect, useRef, useState, type SetStateAction } from "react";
import { useSession } from "../../auth/session";
import { clearDraft, draftKey, loadDraft, storeDraft } from "./ui-draft";

/** Same-tab drafts are isolated by tenant, customer, user and resource. */
export function useFormDraft<T extends object>(
  form: string,
  initial: T,
  acceptDraft?: (saved: T) => boolean,
) {
  const { profile } = useSession();
  const key = draftKey(profile, form);
  function restore() {
    const saved = loadDraft(key, initial);
    return acceptDraft && !acceptDraft(saved) ? initial : saved;
  }
  const [state, setState] = useState(() => ({
    key,
    values: restore(),
  }));
  const values = state.key === key ? state.values : restore();
  const current = useRef({ key, values });
  const [saved, setSaved] = useState<boolean | null>(null);
  useEffect(() => {
    current.current = { key, values };
  }, [key, values]);
  function setValues(next: SetStateAction<T>) {
    const previous =
      current.current.key === key
        ? current.current.values
        : restore();
    const updated = typeof next === "function" ? next(previous) : next;
    current.current = { key, values: updated };
    const ok = storeDraft(key, updated);
    setSaved(ok);
    setState({ key, values: updated });
    return ok;
  }
  return [
    values,
    setValues,
    {
      saved: state.key === key ? saved : null,
      clear: () => clearDraft(key),
      save: (next: T) => setValues(next),
    },
  ] as const;
}
