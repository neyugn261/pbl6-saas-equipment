import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Selection, useDispatchCalendar } from './use-dispatch-calendar';
import { category, monthDays, suggestedStarts, instant, nextDay, todayVN, vnLocal, type VisitSlot } from './dispatch-calendar';

const durations = [30, 60, 120, 180, 240];
const clock = (ms: number) => vnLocal(ms).slice(11);

const kinds = { repair: 'Sửa chữa / bảo hành', maintenance: 'Bảo trì', inspection: 'Khảo sát' };
const formatDay = (date: string) => date.split('-').reverse().join('/');

function MonthPicker({ day, visits, onPick }: {
  day: string; visits: VisitSlot[]; onPick: (date: string) => void;
}) {
  const [compact, setCompact] = useState(false);
  const [anchor, setAnchor] = useState(day);
  const today = todayVN();
  const cells = monthDays(anchor, compact, visits);
  const month = anchor.slice(0, 7);
  function browse(offset: number) {
    setAnchor(compact ? nextDay(anchor, offset * 7)
      : new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1 + offset, 1)).toISOString().slice(0, 10));
  }
  function pick(date: string) { setAnchor(date); onPick(date); }
  return <div className="sm-month">
    <div className="sm-month-nav">
      <button type="button" aria-label={compact ? 'Tuần trước' : 'Tháng trước'} onClick={() => browse(-1)}>‹</button>
      <strong aria-live="polite">Tháng {+month.slice(5)}, {month.slice(0, 4)}</strong>
      <button type="button" aria-label={compact ? 'Tuần sau' : 'Tháng sau'} onClick={() => browse(1)}>›</button>
    </div>
    <div className="sm-month-grid">
      {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(name => <strong key={name}>{name}</strong>)}
      {cells.map(({ date, kinds: markers }) => <button type="button" key={date}
        aria-label={[formatDay(date), ...Object.entries(kinds).filter(([key]) => markers.has(key)).map(([, name]) => name)].join(', ')}
        aria-pressed={day === date} aria-current={today === date ? 'date' : undefined}
        data-adjacent={!compact && !date.startsWith(month)} onClick={() => pick(date)}>
        {+date.slice(-2)}
        <span aria-hidden="true">{Object.keys(kinds).filter(k => markers.has(k)).map(k => <i key={k} data-kind={k} />)}</span>
      </button>)}
    </div>
    <div className="sm-month-footer">
      <button type="button" onClick={() => pick(today)}>Hôm nay</button>
      <button type="button" aria-expanded={!compact} onClick={() => { setAnchor(day); setCompact(!compact); }}>{compact ? 'Xem cả tháng' : 'Thu gọn'}</button>
    </div>
  </div>;
}

export function DispatchCalendar({ state, change }: {
  state: ReturnType<typeof useDispatchCalendar>; change: (selection: Selection) => void;
}) {
  const { day, start, end, slots, until, conflict, missing, loading, failed } = state;
  const jobs = slots.filter(slot => slot.visit);
  const timeRange = (slot: typeof slots[number]) =>
    clock(slot.from) + ' – ' + (slot.until === until ? '24:00' : clock(slot.until));
  const duration = (instant(end) - instant(start)) / 60000;
  const [preferred, setPreferred] = useState(60);
  const [custom, setCustom] = useState(false);
  const pastDay = day < vnLocal(state.now).slice(0, 10);
  const expired = instant(start) < state.now;
  const minutes = !expired && duration > 0 ? duration : preferred;
  const suggestions = suggestedStarts(slots, day, minutes, state.now);
  function choose(value: string, length = minutes) {
    change({ day, start: value, end: value ? vnLocal(instant(value) + length * 60000) : '' });
  }
  function move(date: string) {
    if (date === day) return;
    setPreferred(minutes);
    change({ day: date, start: '', end: '' });
  }
  return <div className="sm-calendar">
    <div className="sm-calendar-dates">
      <MonthPicker day={day} visits={state.visits} onPick={move} />
      <div className="sm-calendar-legend">{Object.entries(kinds).map(([key, label]) =>
        <span data-kind={key} key={key}>{label}</span>)}</div>
    </div>
    <div className="sm-calendar-day">
      <div className="sm-calendar-head" aria-live="polite">
        <strong>{formatDay(day)} · Giờ Việt Nam</strong>
        {!loading && !failed && <span>{jobs.length} công việc</span>}
      </div>
      {loading ? <p role="status">Đang kiểm tra lịch…</p> : failed ? <p role="alert">Không tải được lịch. <button type="button" onClick={state.refresh}>Thử lại</button></p> :
        <>
        {jobs.length ? <div className="sm-calendar-jobs" role="list" aria-label="Công việc trong ngày">
          {jobs.map(slot => slot.visit && <div key={slot.visit.id} role="listitem"
            data-kind={category(slot.visit.type)} className={slot.conflict ? 'conflict' : 'occupied'}>
            <strong>{timeRange(slot)}</strong>
            <span className="sm-job-title">{slot.visit.title}</span>
            <Link to={'/app/work-orders/' + slot.visit.id} target="_blank" rel="noopener noreferrer">
              {slot.visit.workOrderNo} ↗
            </Link>
          </div>)}
        </div> : <p>Chưa có công việc được xếp lịch trong ngày này.</p>}
        {!!missing && <p role="status">Có {missing} lệnh chưa đủ giờ bắt đầu và kết thúc.</p>}
        {pastDay ? <p role="status">Ngày này đã qua. Chọn hôm nay hoặc một ngày sắp tới để xếp lịch.</p> : <>
          <div className="sm-calendar-fields">
            <label>Thời lượng
              <select value={custom || !durations.includes(minutes) ? 'custom' : minutes}
                onChange={e => {
                  const value = e.target.value;
                  setCustom(value === 'custom');
                  if (value === 'custom') return;
                  setPreferred(Number(value));
                  if (start) choose(expired ? '' : start, Number(value));
                }}>
                {durations.map(n => <option key={n} value={n}>{n === 30 ? '30 phút' : n / 60 + ' giờ'}</option>)}
                <option value="custom">Tùy chỉnh</option>
              </select>
            </label>
            <label>Giờ bắt đầu
              <input type="time" required step={60} value={start.slice(11)}
                onChange={e => choose(e.target.value ? day + 'T' + e.target.value : '')} />
            </label>
          </div>
          {suggestions.length > 0 ? <div className="sm-start-options" role="group" aria-label="Gợi ý giờ bắt đầu">
            <strong>Gợi ý giờ bắt đầu</strong>
            {suggestions.map(time => <button key={time} type="button" aria-pressed={instant(start) === time}
              onClick={() => choose(vnLocal(time))}>{clock(time)}</button>)}
          </div> : <p>Không có giờ gợi ý phù hợp. Bạn có thể nhập giờ khác hoặc đổi ngày.</p>}
          {start && !expired && (custom || !durations.includes(minutes) || !(duration > 0)) &&
            <label>Kết thúc dự kiến<input required type="datetime-local" value={end}
              onChange={e => change({ day, start, end: e.target.value })} /></label>}
          {start && <p className={state.valid ? 'sm-calendar-result valid' : 'sm-calendar-result warning'} role="status">
            {expired ? 'Giờ đã qua. Chọn giờ bắt đầu khác.' : !(duration > 0) ? 'Giờ kết thúc phải sau giờ bắt đầu.'
              : conflict ? 'Trùng lịch kỹ thuật viên. Chọn giờ khác.'
              : <><strong>{start.slice(11)} – {end.slice(11)}</strong> · {formatDay(day)}
                {end.slice(0, 10) !== day && ' đến ' + formatDay(end.slice(0, 10))}</>}
          </p>}
        </>}
        </>}
    </div>
  </div>;
}
