import type { DayPolicy, TimeWindow, WeeklySchedule } from '../../shared/model';
import { WEEKDAY_LABELS } from '../../shared/model';
import { dayBlocksAt } from '../../main/engine/schedule';
import { inputToMinute, minuteToInput } from '../lib/format';
import { IconClose, IconPlus } from '../lib/icons';

/** Renders a day as allowed/blocked segments on a 24-hour bar. */
export function DayTimeline({ policy }: { policy: DayPolicy }) {
  const segs: { blocked: boolean; len: number }[] = [];
  for (let m = 0; m < 1440; m += 15) {
    const blocked = dayBlocksAt(policy, m);
    const last = segs[segs.length - 1];
    if (last && last.blocked === blocked) last.len += 15;
    else segs.push({ blocked, len: 15 });
  }
  return (
    <div>
      <div className="timeline" role="img" aria-label="Allowed and blocked times">
        {segs.map((s, i) => <span key={i} className={s.blocked ? 'block' : 'allow'} style={{ width: `${(s.len / 1440) * 100}%` }} />)}
      </div>
      <div className="timeline-scale"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>12a</span></div>
    </div>
  );
}

/** Week overview: 7 rows x 24 hours, blocked hours highlighted. */
export function WeekGrid({ schedule }: { schedule: WeeklySchedule }) {
  return (
    <div className="week-grid" aria-label="Weekly schedule overview">
      <span />
      {Array.from({ length: 24 }, (_, h) => <span key={h} className="lbl" style={{ justifyContent: 'center' }}>{h % 6 === 0 ? h : ''}</span>)}
      {schedule.map((day, d) => (
        <div key={d} style={{ display: 'contents' }}>
          <span className="lbl">{WEEKDAY_LABELS[d]!.slice(0, 3)}</span>
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className={`cell ${dayBlocksAt(day, h * 60 + 30) ? 'block' : 'allow'}`} title={`${WEEKDAY_LABELS[d]} ${h}:00`} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function ScheduleEditor({ value, onChange }: { value: WeeklySchedule; onChange: (s: WeeklySchedule) => void }) {
  const setDay = (i: number, p: DayPolicy) => onChange(value.map((d, j) => (j === i ? p : d)));
  const copyTo = (from: number, targets: number[]) =>
    onChange(value.map((d, j) => (targets.includes(j) ? structuredClone(value[from]!) : d)));

  return (
    <div className="sched">
      <div className="row wrap" style={{ gap: 6 }}>
        <span className="faint" style={{ fontSize: 12.5 }}>Copy Monday to:</span>
        <button className="btn sm" type="button" onClick={() => copyTo(0, [1, 2, 3, 4])}>Weekdays</button>
        <button className="btn sm" type="button" onClick={() => copyTo(0, [1, 2, 3, 4, 5, 6])}>All days</button>
        <span className="faint" style={{ fontSize: 12.5, marginLeft: 8 }}>Copy Saturday to Sunday:</span>
        <button className="btn sm" type="button" onClick={() => copyTo(5, [6])}>Copy</button>
      </div>
      {value.map((day, i) => {
        const windows = day.mode === 'windows' ? day.windows : [];
        const setWindows = (ws: TimeWindow[]) => setDay(i, { mode: 'windows', windows: ws });
        return (
          <div key={i} className="sched-day">
            <div className="sched-day-name">{WEEKDAY_LABELS[i]}</div>
            <select className="input" aria-label={`${WEEKDAY_LABELS[i]} mode`} value={day.mode}
              onChange={(e) => {
                const mode = e.target.value as DayPolicy['mode'];
                if (mode === 'windows') setDay(i, { mode, windows: [{ start: 18 * 60, end: 20 * 60, effect: 'allow' }] });
                else setDay(i, { mode });
              }}>
              <option value="block_all">Block all day</option>
              <option value="allow_all">Allow all day</option>
              <option value="windows">Custom times</option>
            </select>
            <div className="stack" style={{ gap: 8 }}>
              {day.mode === 'windows' && (
                <div className="sched-windows">
                  {windows.map((w, j) => (
                    <div key={j} className="sched-window">
                      <select className="input" aria-label="Window effect" value={w.effect}
                        onChange={(e) => setWindows(windows.map((x, k) => (k === j ? { ...x, effect: e.target.value as 'allow' | 'block' } : x)))}>
                        <option value="allow">Allow</option>
                        <option value="block">Block</option>
                      </select>
                      <input className="input" type="time" aria-label="From" value={minuteToInput(w.start)}
                        onChange={(e) => {
                          const start = inputToMinute(e.target.value);
                          setWindows(windows.map((x, k) => (k === j ? { ...x, start, end: Math.max(x.end, start + 1) } : x)));
                        }} />
                      <span className="faint">to</span>
                      <input className="input" type="time" aria-label="To" value={minuteToInput(w.end)}
                        onChange={(e) => {
                          const end = Math.max(inputToMinute(e.target.value, true), w.start + 1);
                          setWindows(windows.map((x, k) => (k === j ? { ...x, end: Math.min(1440, end) } : x)));
                        }} />
                      <button className="btn ghost sm" type="button" aria-label="Remove time window" onClick={() => setWindows(windows.filter((_, k) => k !== j))}>
                        <IconClose size={12} />
                      </button>
                    </div>
                  ))}
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn sm" type="button" onClick={() => setWindows([...windows, { start: 10 * 60, end: 12 * 60, effect: 'allow' }])}>
                      <IconPlus size={12} />Allowed time
                    </button>
                    <button className="btn sm" type="button" onClick={() => setWindows([...windows, { start: 9 * 60, end: 17 * 60, effect: 'block' }])}>
                      <IconPlus size={12} />Blocked time
                    </button>
                  </div>
                  {windows.some((w) => w.effect === 'allow') && (
                    <span className="faint" style={{ fontSize: 12 }}>Outside allowed times the site is blocked. Blocked times win where they overlap.</span>
                  )}
                </div>
              )}
              <DayTimeline policy={day} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const PRESET_SCHEDULES: { name: string; schedule: WeeklySchedule }[] = [
  { name: 'Block all the time', schedule: Array.from({ length: 7 }, () => ({ mode: 'block_all' as const })) },
  {
    name: 'Work hours (Mon–Fri 9–6 blocked)',
    schedule: [
      ...Array.from({ length: 5 }, () => ({ mode: 'windows' as const, windows: [{ start: 540, end: 1080, effect: 'block' as const }] })),
      { mode: 'allow_all' as const }, { mode: 'allow_all' as const },
    ],
  },
  {
    name: 'Evenings only (6–8 PM)',
    schedule: Array.from({ length: 7 }, () => ({ mode: 'windows' as const, windows: [{ start: 1080, end: 1200, effect: 'allow' as const }] })),
  },
  {
    name: 'Weekends only',
    schedule: [...Array.from({ length: 5 }, () => ({ mode: 'block_all' as const })), { mode: 'allow_all' as const }, { mode: 'allow_all' as const }],
  },
];
