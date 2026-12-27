import { useEffect, useState } from 'react';
import { api } from '../../../api/client';
import { calendar, instant, loadVisits, type VisitSlot } from './dispatch-calendar';

export type Selection = { day: string; start: string; end: string };
export function useDispatchCalendar(technicianId: string, excludeId: string | undefined, selection: Selection) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!technicianId) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [technicianId]);
  const [revision, setRevision] = useState(0);
  const key = technicianId + ':' + revision;
  const [result, setResult] = useState<{ key: string; rows?: VisitSlot[] }>();
  useEffect(() => {
    if (!technicianId) return;
    let cancelled = false;
    loadVisits(technicianId, path => api.workorders(path), () => cancelled)
      .then(rows => {
        if (cancelled) return;
        setNow(Date.now());
        setResult({ key, rows });
      })
      .catch(() => { if (!cancelled) setResult({ key }); });
    return () => { cancelled = true; };
  }, [key, technicianId]);
  const loading = result?.key !== key;
  const rows = loading ? undefined : result?.rows;
  const start = instant(selection.start), end = instant(selection.end);
  const visits = rows?.filter(row => row.id !== excludeId) ?? [];
  const timeline = calendar(visits, selection.day, start, end);
  return { ...selection, ...timeline, visits, now, loading, failed: !loading && !rows,
    valid: !!rows && !!technicianId && start >= now && end > start && !timeline.conflict && selection.start.slice(0, 10) === selection.day,
    refresh: () => setRevision(v => v + 1) };
}
