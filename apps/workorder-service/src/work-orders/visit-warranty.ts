import type { ReferencesClient } from '../references/references.client';
import { conflict } from '../common/errors';
import type { Visit } from './onsite';

// Only migrated active orders need an API lookup. A successful diagnosis
// persists the snapshot together with the first version of the visit.
export async function hydrateVisit(
  refs: Pick<ReferencesClient, 'request'>,
  token: string,
  order: {
    serviceRequestId: string | null;
    equipmentId: string;
    customerId: string;
    onsite?: unknown;
  },
) {
  const visit = order.onsite as Visit | undefined;
  if (visit?.warranty !== 'PENDING') return;
  const source =
    order.serviceRequestId &&
    (await refs.request(order.serviceRequestId, token));
  if (
    !source ||
    !source.onsite ||
    !source.warrantyResult ||
    source.id !== order.serviceRequestId ||
    source.equipmentId !== order.equipmentId ||
    source.customerId !== order.customerId
  ) {
    throw conflict(
      'WARRANTY_UNAVAILABLE',
      'Cần kiểm tra lại bảo hành trên yêu cầu dịch vụ.',
    );
  }
  visit.warranty = source.warrantyResult;
  visit.policy = source.policy ?? null;
}
