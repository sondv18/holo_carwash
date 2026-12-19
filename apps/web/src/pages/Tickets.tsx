// SPDX-License-Identifier: GPL-3.0-or-later
// Lịch sử phiếu xe: lọc theo ngày nhận, trạng thái, tìm biển số / mã / khách; xuất Excel. Tab khiếu nại (BR-65).
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ReceiptText, Search } from 'lucide-react';
import { TICKET_STATUSES, TICKET_STATUS_LABELS, VEHICLE_TYPE_LABELS, type ComplaintDto, type TicketListDto } from '@carwash/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtVnd, todayIso } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { STATUS_COLOR, hhmm } from '../lib/carwash.ts';
import { Badge, Button, Card, Empty, Input, Loading, PageHeader, Select, Tabs, cx } from '../components/ui.tsx';
import { ReasonDialog } from '../components/CarwashDialogs.tsx';

export default function Tickets() {
  const can = useApp((s) => s.can);
  const [tab, setTab] = useState<'list' | 'complaints'>('list');
  return (
    <div>
      <PageHeader title={t('Phiếu xe')} subtitle={t('Tra cứu phiếu theo ngày nhận xe, biển số, khách.')} />
      {can('complaint.manage') && (
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { id: 'list', label: t('Danh sách phiếu') },
            { id: 'complaints', label: t('Khiếu nại') },
          ]}
        />
      )}
      {tab === 'list' ? <List /> : <Complaints />}
    </div>
  );
}

function List() {
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(todayIso());
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const qs = `from=${from}&to=${to}${status ? `&status=${status}` : ''}${query ? `&q=${encodeURIComponent(query)}` : ''}`;
  const list = useQuery({ queryKey: ['tickets', qs], queryFn: () => api.get<TicketListDto>(`/tickets?${qs}`) });
  const d = list.data;
  return (
    <>
      <div data-tour="tickets-filters" className="mb-4 flex flex-wrap items-end gap-2">
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40!" />
        <span className="pb-2 text-slate-400">→</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40!" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-40!">
          <option value="">{t('Mọi trạng thái')}</option>
          {TICKET_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(TICKET_STATUS_LABELS[s])}
            </option>
          ))}
        </Select>
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(q.trim());
          }}
        >
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => setQuery(q.trim())} placeholder={t('Biển số, mã, tên, SĐT…')} className="w-60! pl-8" />
        </form>
        <Button variant="outline" className="ml-auto" onClick={() => void download(`/tickets/export?${qs}`, 'phieu-xe.xlsx').catch((e) => toast(errMsg(e), 'error'))}>
          <Download size={16} /> {t('Xuất Excel')}
        </Button>
      </div>
      {!d ? (
        <Loading />
      ) : (
        <div data-tour="tickets-list">
        <Card>
          <div className="mb-3 text-sm text-slate-600">{t('{n} phiếu · {m} xe đã giao · doanh thu {r}', { n: d.tickets.length, m: d.count, r: fmtVnd(d.revenue) })}</div>
          {d.tickets.length === 0 ? (
            <Empty icon={<ReceiptText size={32} />} title={t('Không có phiếu nào')} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="py-1 pr-3">{t('Mã')}</th>
                    <th className="pr-3">{t('Biển số')}</th>
                    <th className="pr-3">{t('Nhận')}</th>
                    <th className="pr-3">{t('Gói')}</th>
                    <th className="pr-3">{t('Thợ')}</th>
                    <th className="pr-3">{t('Trạng thái')}</th>
                    <th className="pr-3 text-right">{t('Tổng')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {d.tickets.map((tk) => (
                    <tr key={tk.id} className={cx('hover:bg-slate-50', tk.status === 'cancelled' && 'text-slate-400')}>
                      <td className="whitespace-nowrap py-2 pr-3 font-mono text-xs">
                        <Link to={`/tickets/${tk.id}`} className="text-brand-700 hover:underline">
                          {tk.code}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap pr-3">
                        <span className="font-mono font-semibold">{tk.plate}</span>
                        <div className="text-xs text-slate-500">{t(VEHICLE_TYPE_LABELS[tk.vehicleType])}</div>
                      </td>
                      <td className="whitespace-nowrap pr-3" title={fmtDateTime(tk.receivedAt)}>
                        {hhmm(tk.receivedAt)}
                      </td>
                      <td className="pr-3">{tk.lines.map((l) => (l.qty > 1 ? `${l.name} ×${l.qty}` : l.name)).join(', ')}</td>
                      <td className="pr-3 text-xs">{tk.team.map((m) => m.name).join(', ')}</td>
                      <td className="pr-3">
                        <Badge color={STATUS_COLOR[tk.status]}>{t(TICKET_STATUS_LABELS[tk.status])}</Badge>
                        {tk.refunded > 0 && <Badge color="red">{t('Đã hoàn')}</Badge>}
                      </td>
                      <td className={cx('whitespace-nowrap pr-3 text-right font-semibold', tk.status === 'cancelled' && 'line-through')}>{fmtVnd(tk.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        </div>
      )}
    </>
  );
}

function Complaints() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<'open' | 'resolved' | 'all'>('open');
  const [resolving, setResolving] = useState<ComplaintDto | null>(null);
  const [adding, setAdding] = useState(false);
  const [plate, setPlate] = useState('');
  const list = useQuery({ queryKey: ['complaints', status], queryFn: () => api.get<ComplaintDto[]>(`/complaints?status=${status}`) });
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="w-40!">
          <option value="open">{t('Đang mở')}</option>
          <option value="resolved">{t('Đã xử lý')}</option>
          <option value="all">{t('Tất cả')}</option>
        </Select>
        <Input value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder={t('Biển số')} className="ml-auto w-40! font-mono" />
        <Button variant="outline" disabled={!plate.trim()} onClick={() => setAdding(true)}>
          {t('Ghi khiếu nại theo biển số')}
        </Button>
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty title={t('Không có khiếu nại')} />
      ) : (
        <Card>
          <ul className="divide-y divide-slate-100">
            {list.data.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div>
                    <Badge color={c.status === 'open' ? 'red' : 'emerald'}>{c.status === 'open' ? t('Đang mở') : t('Đã xử lý')}</Badge> <span className="font-mono font-semibold">{c.plate}</span>{' '}
                    {c.ticketId && (
                      <Link to={`/tickets/${c.ticketId}`} className="font-mono text-xs text-brand-700 hover:underline">
                        {c.ticketCode}
                      </Link>
                    )}
                  </div>
                  <div className="mt-1">{c.content}</div>
                  {c.resolution && <div className="text-slate-600">→ {c.resolution}</div>}
                  <div className="text-xs text-slate-500">
                    {fmtDateTime(c.createdAt)} · {c.createdBy}
                    {c.resolvedAt && ` · ${t('xử lý {time} bởi {name}', { time: fmtDateTime(c.resolvedAt), name: c.resolvedBy ?? '' })}`}
                  </div>
                </div>
                {c.status === 'open' && (
                  <Button size="sm" variant="outline" onClick={() => setResolving(c)}>
                    {t('Xử lý')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {resolving && (
        <ReasonDialog
          title={t('Xử lý khiếu nại')}
          label={t('Cách xử lý')}
          confirm={t('Đã xử lý')}
          onSubmit={async (resolution) => {
            await api.post(`/complaints/${resolving.id}/resolve`, { resolution });
            void qc.invalidateQueries({ queryKey: ['complaints'] });
          }}
          onClose={() => setResolving(null)}
        />
      )}
      {adding && (
        <ReasonDialog
          title={t('Khiếu nại xe {plate}', { plate })}
          label={t('Nội dung khiếu nại')}
          confirm={t('Lưu')}
          onSubmit={async (content) => {
            await api.post('/complaints', { plate, content });
            void qc.invalidateQueries({ queryKey: ['complaints'] });
            setPlate('');
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}
