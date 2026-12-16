// SPDX-License-Identifier: GPL-3.0-or-later
// Chọn khoảng ngày: hôm nay, tuần này, tháng này, tháng trước hoặc tự chọn.
import { t } from '../lib/i18n.ts';
import { Input, cx } from './ui.tsx';

export interface Period {
  from: string;
  to: string;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function presets(): { id: string; label: string; p: Period }[] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const monday = new Date(y, m, now.getDate() - ((now.getDay() + 6) % 7));
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return [
    { id: 'today', label: t('Hôm nay'), p: { from: iso(now), to: iso(now) } },
    { id: 'week', label: t('Tuần này'), p: { from: iso(monday), to: iso(sunday) } },
    { id: 'month', label: t('Tháng này'), p: { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) } },
    { id: 'last', label: t('Tháng trước'), p: { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) } },
  ];
}

export const monthPeriod = (): Period => presets()[2]!.p;

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const list = presets();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex overflow-hidden rounded-md border border-slate-300 bg-white">
        {list.map((x) => {
          const on = x.p.from === value.from && x.p.to === value.to;
          return (
            <button
              key={x.id}
              type="button"
              onClick={() => onChange(x.p)}
              className={cx('h-10 border-r border-slate-200 px-3 text-sm font-semibold last:border-r-0', on ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-50')}
            >
              {x.label}
            </button>
          );
        })}
      </div>
      <Input type="date" value={value.from} onChange={(e) => e.target.value && onChange({ from: e.target.value, to: value.to < e.target.value ? e.target.value : value.to })} className="w-40!" aria-label={t('Từ ngày')} />
      <span className="text-slate-400">→</span>
      <Input type="date" value={value.to} onChange={(e) => e.target.value && onChange({ from: value.from > e.target.value ? e.target.value : value.from, to: e.target.value })} className="w-40!" aria-label={t('Đến ngày')} />
    </div>
  );
}
