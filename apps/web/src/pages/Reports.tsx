// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo theo ngày, tuần, tháng (BR-70): doanh thu theo xe, loại xe, gói, thợ; thẻ rửa; thời gian chờ; làm lại, khiếu nại; cách thanh toán, thu chi và lãi lỗ đơn giản.
// Hiện ngay trên màn Tổng quan (Dashboard) cho người có quyền xem báo cáo.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { PAY_METHOD_LABELS, PAY_METHODS, VEHICLE_TYPE_LABELS, type ReportDto } from '@carwash/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t, viDates } from '../lib/i18n.ts';
import { fmtDate, fmtNum, fmtVnd } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { PeriodPicker, presets, type Period } from '../components/PeriodPicker.tsx';
import { Button, Card, Loading, cx } from '../components/ui.tsx';

/** Khối báo cáo: chọn kỳ (mặc định hôm nay), In, Excel và các bảng số liệu. */
export function ReportSection() {
  const [p, setP] = useState<Period>(() => presets()[0]!.p);
  const q = useQuery({ queryKey: ['report', p.from, p.to], queryFn: () => api.get<ReportDto>(`/reports?from=${p.from}&to=${p.to}`) });
  const r = q.data;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div data-tour="reports-period">
          <PeriodPicker value={p} onChange={setP} />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer size={16} /> {t('In')}
          </Button>
          <Button data-tour="reports-export" variant="outline" onClick={() => void download(`/reports/export?from=${p.from}&to=${p.to}`, 'bao-cao.xlsx').catch((e) => toast(errMsg(e), 'error'))}>
            <Download size={16} /> {t('Excel')}
          </Button>
        </div>
      </div>
      <div className="mb-3 hidden text-sm print:block">
        {fmtDate(p.from)} → {fmtDate(p.to)}
      </div>
      {/* Khung data-tour có ngay từ lúc vào màn: bấm ❓ khi số liệu đang tải không làm mất bước của tour */}
      <div data-tour="reports-stats" className="mb-4">
        {!r ? (
          <Loading />
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label={t('Doanh thu')} value={fmtVnd(r.revenue)} sub={r.discount ? t('đã trừ giảm giá {n}', { n: fmtVnd(r.discount) }) : undefined} strong />
            <Tile label={t('Số xe đã giao')} value={fmtNum(r.tickets)} sub={r.cancelled ? t('{n} phiếu hủy', { n: r.cancelled }) : undefined} />
            <Tile label={t('Trung bình mỗi xe')} value={fmtVnd(r.tickets ? Math.round(r.revenue / r.tickets) : 0)} />
            <Tile label={t('Lãi lỗ')} value={fmtVnd(r.profit)} sub={t('tiền thực thu − chi')} tone={r.profit < 0 ? 'red' : undefined} />
          </div>
        )}
      </div>
      {r && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label={t('Chờ trung bình')} value={t('{n} phút', { n: r.avgWait })} sub={t('nhận xe → bắt đầu rửa')} />
            <Tile label={t('Rửa trung bình')} value={t('{n} phút', { n: r.avgWork })} sub={t('bắt đầu → xong')} />
            <Tile label={t('Làm lại')} value={fmtNum(r.reworks)} sub={r.complaints ? t('{n} khiếu nại, {m} chưa xử lý', { n: r.complaints, m: r.complaintsOpen }) : t('không có khiếu nại')} tone={r.complaintsOpen ? 'red' : undefined} />
            <Tile label={t('Bán thẻ rửa')} value={fmtVnd(r.cardSales.amount)} sub={t('{n} thẻ, {m} lượt dùng', { n: r.cardSales.count, m: r.cardSales.uses })} />
          </div>

          <Card title={t('Doanh thu theo ngày')}>
            <DayBars data={r.byDay} from={r.from} to={r.to} />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={t('Theo thợ')}>
              <table className="w-full text-sm tabular">
                <thead className="text-right text-xs text-slate-500">
                  <tr>
                    <th className="py-1 pr-3 text-left">{t('Thợ')}</th>
                    <th className="pr-3">{t('Số xe')}</th>
                    <th className="pr-3">{t('Doanh thu')}</th>
                    <th className="pr-3">{t('Hoa hồng')}</th>
                    <th>{t('Tip')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-right">
                  {r.byStaff.map((s) => (
                    <tr key={s.staffId}>
                      <td className="py-1.5 pr-3 text-left font-medium">{s.name}</td>
                      <td className="pr-3">{s.cars}</td>
                      <td className="pr-3 font-semibold">{fmtVnd(s.revenue)}</td>
                      <td className="pr-3">{fmtVnd(s.commission)}</td>
                      <td>{fmtVnd(s.tips)}</td>
                    </tr>
                  ))}
                  {r.byStaff.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-3 text-left text-slate-500">
                        {t('Không có phiếu trong kỳ.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </Card>
            <Card title={t('Theo loại xe')}>
              <Bars rows={r.byVehicle.map((v) => ({ label: t(VEHICLE_TYPE_LABELS[v.vehicleType]), value: v.revenue, note: `×${v.tickets}` }))} empty={t('Không có phiếu trong kỳ.')} />
            </Card>
            <Card title={t('Gói bán chạy')}>
              <Bars rows={r.services.slice(0, 10).map((s) => ({ label: s.name, value: s.amount, note: `×${s.qty}` }))} empty={t('Không có phiếu trong kỳ.')} />
            </Card>
            <Card title={t('Theo cách thanh toán')}>
              <Bars rows={PAY_METHODS.map((m) => ({ label: t(PAY_METHOD_LABELS[m]), value: r.byMethod[m] }))} empty="" />
              {r.tips > 0 && <p className="mt-3 text-xs text-slate-500">{t('Khách trả gồm cả tip {n} (tip của thợ, không tính doanh thu).', { n: fmtVnd(r.tips) })}</p>}
            </Card>
            <Card title={t('Thu chi và lãi lỗ')}>
              <dl className="space-y-1.5 text-sm tabular">
                <Line label={t('Doanh thu dịch vụ')} value={fmtVnd(r.revenue)} />
                {r.cardAmount > 0 && <Line label={t('− Trả bằng thẻ rửa (đã thu lúc bán thẻ)')} value={`−${fmtVnd(r.cardAmount)}`} muted />}
                {r.refunds > 0 && <Line label={t('− Hoàn tiền theo điều chỉnh')} value={`−${fmtVnd(r.refunds)}`} muted />}
                {r.cardSales.amount > 0 && <Line label={t('+ Bán thẻ rửa')} value={fmtVnd(r.cardSales.amount)} muted />}
                {r.cardSales.refund > 0 && <Line label={t('− Hoàn thẻ')} value={`−${fmtVnd(r.cardSales.refund)}`} muted />}
                {r.cash
                  .filter((c) => c.kind === 'in')
                  .map((c) => (
                    <Line key={'i' + c.category} label={`+ ${c.category}`} value={fmtVnd(c.amount)} muted />
                  ))}
                {r.cash
                  .filter((c) => c.kind === 'out')
                  .map((c) => (
                    <Line key={'o' + c.category} label={`− ${c.category}`} value={`−${fmtVnd(c.amount)}`} muted />
                  ))}
                <div className="border-t border-slate-200 pt-1.5">
                  <Line label={t('Lãi lỗ')} value={fmtVnd(r.profit)} strong />
                </div>
              </dl>
              <p className="mt-3 text-xs text-slate-500">
                {t('Hoa hồng thợ trong kỳ {n}: chỉ trừ vào lãi lỗ khi đã lập phiếu chi Lương.', { n: fmtVnd(r.commission) })}
                {r.newCustomers > 0 && ` ${t('Khách mới: {n}.', { n: r.newCustomers })}`}
              </p>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub, strong, tone }: { label: string; value: string; sub?: string; strong?: boolean; tone?: 'red' }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={cx('mt-0.5 font-bold tabular', strong ? 'text-2xl text-brand-700' : 'text-xl text-slate-900', tone === 'red' && 'text-red-600')}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function Line({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className={muted ? 'text-slate-500' : 'text-slate-700'}>{label}</dt>
      <dd className={strong ? 'text-base font-bold' : 'font-semibold'}>{value}</dd>
    </div>
  );
}

/** Thanh ngang so sánh (một chuỗi, một màu): nhãn và số liệu bằng chữ thường, thanh chỉ thể hiện độ lớn. */
function Bars({ rows, empty }: { rows: { label: string; value: number; note?: string }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length || rows.every((r) => !r.value)) return <p className="text-sm text-slate-500">{empty || t('Không có số liệu.')}</p>;
  return (
    <ul className="space-y-2 text-sm">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${fmtVnd(r.value)}`}>
          <div className="mb-0.5 flex justify-between gap-2">
            <span className="truncate">
              {r.label} {r.note && <span className="text-slate-400">{r.note}</span>}
            </span>
            <span className="font-semibold tabular">{fmtVnd(r.value)}</span>
          </div>
          <div className="h-2 rounded-r bg-slate-100">
            <div className="h-2 rounded-r bg-brand-500" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Cột doanh thu theo ngày, có chú thích khi rê chuột. */
function DayBars({ data: raw, from, to }: { data: ReportDto['byDay']; from: string; to: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!raw.length) return <p className="text-sm text-slate-500">{t('Không có phiếu trong kỳ.')}</p>;
  // Đủ mọi ngày trong kỳ (ngày không có phiếu = 0) để thấy nhịp theo ngày; kỳ quá dài thì chỉ vẽ ngày có số liệu
  const days: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); days.length <= 92 && d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const byDay = new Map(raw.map((d) => [d.day, d]));
  const data = days.length <= 92 ? days.map((day) => byDay.get(day) ?? { day, tickets: 0, revenue: 0 }) : raw;
  const max = Math.max(1, ...data.map((d) => d.revenue));
  const h = hover !== null ? data[hover]! : null;
  return (
    <div>
      <div className="mb-2 h-5 text-sm text-slate-600">{h ? `${viDates(h.day)} · ${fmtVnd(h.revenue)} · ${t('{n} phiếu', { n: h.tickets })}` : t('Rê chuột vào cột để xem số liệu')}</div>
      <div className="flex h-40 items-end gap-[2px] border-b border-slate-200" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <div key={d.day} className="flex h-full min-w-0 flex-1 cursor-default items-end" onMouseEnter={() => setHover(i)}>
            {d.revenue > 0 && <div className={cx('mx-auto w-full max-w-10 rounded-t', hover === i ? 'bg-brand-700' : 'bg-brand-500')} style={{ height: `${Math.max(2, (d.revenue / max) * 100)}%` }} />}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate-400">
        <span>{viDates(data[0]!.day)}</span>
        {data.length > 1 && <span>{viDates(data[data.length - 1]!.day)}</span>}
      </div>
    </div>
  );
}
