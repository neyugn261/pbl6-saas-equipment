import type { Page } from '../../../types/domain';

export type VisitSlot = {
  id: string; type: string; workOrderNo: string; title: string;
  scheduledStart?: string | null; scheduledEnd?: string | null;
};
export const activeVisits = 'ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD';
export const vnLocal = (ms: number) => new Date(ms + 7 * 3600000).toISOString().slice(0, 16);
export const instant = (local: string) => Date.parse(local + '+07:00');
export const todayVN = () => vnLocal(Date.now()).slice(0, 10);
export const nextDay = (day: string, offset: number) =>
  vnLocal(instant(day + 'T00:00') + offset * 86400000).slice(0, 10);

export async function loadVisits(technicianId: string, read: (path: string) => Promise<Page<VisitSlot>>, cancelled: () => boolean) {
  const rows = new Map<string, VisitSlot>();
  for (let page = 1; !cancelled(); page++) {
    const query = new URLSearchParams({ technicianId, status: activeVisits, page: String(page), pageSize: '50', sort: 'scheduledStart' });
    const data = await read('/work-orders?' + query);
    const previous = rows.size;
    for (const row of data.items) rows.set(row.id, row);
    if (rows.size >= data.total) break;
    if (previous === rows.size) throw new Error('Incomplete schedule');
  }
  return [...rows.values()];
}

export function calendar(rows: VisitSlot[], day: string, start: number, end: number) {
  const from = instant(day + 'T00:00'), until = from + 86400000;
  const slots: { from: number; until: number; visit?: VisitSlot; conflict?: boolean }[] = [];
  let conflict = false, missing = 0;
  const occupied = [];
  for (const visit of rows) {
    const a = Date.parse(visit.scheduledStart ?? ''), b = Date.parse(visit.scheduledEnd ?? '');
    if (!(a < b)) { missing++; continue; }
    const overlaps = end > start && a < end && b > start;
    conflict ||= overlaps;
    if (a < until && b > from) occupied.push({ from: Math.max(a, from), until: Math.min(b, until), visit, conflict: overlaps });
  }
  let cursor = from;
  for (const slot of occupied.sort((a, b) => a.from - b.from)) {
    if (cursor < slot.from) slots.push({ from: cursor, until: slot.from });
    slots.push(slot);
    cursor = Math.max(cursor, slot.until);
  }
  if (cursor < until) slots.push({ from: cursor, until });
  return { slots, conflict, missing, until };
}

// Offer the next quarter-hour in each gap, then evenly spaced alternatives.
// 08:00 is a suggestion only. Earlier and overnight visits can be entered manually.
export function suggestedStarts(slots: ReturnType<typeof calendar>['slots'], day: string, minutes: number, now: number) {
  const options: number[] = [];
  const quarter = 15 * 60000;
  const morning = instant(day + 'T08:00');
  for (const slot of slots) {
    if (slot.visit) continue;
    const first = Math.ceil(Math.max(now, slot.from) / quarter) * quarter;
    const last = slot.until - minutes * 60000;
    const start = Math.max(morning, first);
    for (let at = start; at <= last; at += 3600000) options.push(at);
  }
  if (options.length <= 8) return options;
  const daytime = options.filter(t => t >= morning && t < morning + 10 * 3600000);
  const choices = daytime.length >= 8 ? daytime : options;
  return Array.from({ length: 8 }, (_, i) => choices[Math.round(i * (choices.length - 1) / 7)]);
}

export const category = (type: string) =>
  type === 'MAINTENANCE' ? 'maintenance' : type === 'INSPECTION' ? 'inspection' : 'repair';

export function monthDays(anchor: string, compact: boolean, visits: VisitSlot[]) {
  const first = compact ? anchor : anchor.slice(0, 7) + '-01';
  const weekday = (new Date(first).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(+first.slice(0, 4), +first.slice(5, 7), 0)).getUTCDate();
  const count = compact ? 7 : Math.ceil((weekday + days) / 7) * 7;
  return Array.from({ length: count }, (_, index) => {
    const date = nextDay(first, index - weekday);
    const from = instant(date + 'T00:00');
    const kinds = new Set<string>();
    for (const visit of visits) {
      const a = Date.parse(visit.scheduledStart ?? ''), b = Date.parse(visit.scheduledEnd ?? '');
      if (a < b && a < from + 86400000 && b > from) kinds.add(category(visit.type));
    }
    return { date, kinds };
  });
}
