import { useRef, useState } from 'react';
import { api, ApiError } from '../../../api/client';
import { getSessionGeneration } from '../../../auth/session';
import { useFormDraft } from '../use-form-draft';

export const mutationError = (cause: unknown) => cause instanceof Error ? cause.message : 'Chưa hoàn thành thao tác. Hãy kiểm tra lại hồ sơ.';
export const unknownWrite = (cause: unknown) => !(cause instanceof ApiError) || [401, 408].includes(cause.status) || cause.status >= 500;

/** Persist the write before sending; a failed read after a successful write must not enable a second POST. */
export function useWorkspaceMutation(resource: string) {
  const generation = getSessionGeneration();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useFormDraft(`manager-write:${resource}`, {
    submissionPending: false, confirmed: false, path: '', before: '',
  });
  async function execute<T>(area: 'requestsLive' | 'workorders', path: string, method: string, body: unknown, before: string, changed: () => Promise<unknown>, rejected?: (cause: ApiError) => void, write?: () => Promise<T>) {
    if (lock.current || pending.submissionPending || generation !== getSessionGeneration()) return;
    lock.current = true; setBusy(true); setError('');
    let confirmed = false;
    try {
      if (!setPending({ submissionPending: true, confirmed: false, path, before })) {
        setPending({ submissionPending: false, confirmed: false, path: '', before: '' });
        throw new ApiError(422, 'DRAFT_STORAGE_UNAVAILABLE', 'Không lưu được dấu lần gửi trong tab. Cho phép bộ nhớ trình duyệt rồi thử lại.');
      }
      const result = await (write ? write() : api[area]<T>(path, { method, ...(body !== undefined ? { body } : {}) }));
      if (generation !== getSessionGeneration()) return;
      confirmed = true;
      setPending({ submissionPending: true, confirmed: true, path, before });
      await changed();
      if (generation !== getSessionGeneration()) return;
      setPending({ submissionPending: false, confirmed: false, path: '', before: '' });
      return { ok: true as const, value: result };
    } catch (cause) {
      if (generation !== getSessionGeneration()) return;
      if (!confirmed && !unknownWrite(cause)) {
        setPending({ submissionPending: false, confirmed: false, path: '', before: '' });
        if (cause instanceof ApiError) rejected?.(cause);
      }
      setError(confirmed ? 'Đã ghi nhận thay đổi nhưng chưa tải lại được hồ sơ. Kiểm tra kết quả trước khi tiếp tục.' : unknownWrite(cause) ? 'Chưa rõ kết quả lần gửi. Đã khóa gửi thêm; kiểm tra hồ sơ trước khi tiếp tục.' : mutationError(cause));
      if (cause instanceof ApiError && cause.status === 409) await changed().catch(() => {});
    } finally {
      lock.current = false;
      if (generation === getSessionGeneration()) setBusy(false);
    }
  }
  async function reconcile(check: (pending: { path: string; before: string; confirmed: boolean }) => Promise<boolean>) {
    if (lock.current || generation !== getSessionGeneration()) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const proven = await check(pending);
      if (generation !== getSessionGeneration()) return;
      if (pending.confirmed || proven) setPending({ submissionPending: false, confirmed: false, path: '', before: '' });
      else setError('Chưa xác định được kết quả lần gửi. Tiếp tục kiểm tra hồ sơ; chưa gửi lại thao tác.');
    } catch (cause) { if (generation === getSessionGeneration()) setError(mutationError(cause)); }
    finally { lock.current = false; if (generation === getSessionGeneration()) setBusy(false); }
  }
  return { busy, error, pending: pending.submissionPending, pendingPath: pending.path, execute, reconcile };
}
