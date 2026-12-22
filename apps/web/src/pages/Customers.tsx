// SPDX-License-Identifier: GPL-3.0-or-later
// Khách hàng: tìm theo số điện thoại hoặc tên, biển số xe, ghi chú xe/thói quen, lịch sử phiếu, tổng chi tiêu.
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, UserRound, X } from 'lucide-react';
import type { CustomerDto, TicketDto } from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtVnd } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Textarea, cx } from '../components/ui.tsx';

function useDebounced<T>(v: T, ms = 250): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const h = setTimeout(() => setD(v), ms);
    return () => clearTimeout(h);
  }, [v, ms]);
  return d;
}

export const useCustomerSearch = (q: string, enabled = true) => {
  const dq = useDebounced(q.trim());
  return useQuery({ queryKey: ['customers', dq], queryFn: () => api.get<CustomerDto[]>(`/customers?q=${encodeURIComponent(dq)}`), enabled });
};

export default function Customers() {
  const [q, setQ] = useState('');
  const list = useCustomerSearch(q);
  const [open, setOpen] = useState<string | 'new' | null>(null);
  return (
    <div>
      <PageHeader
        title={t('Khách hàng')}
        subtitle={t('Không bắt buộc trên phiếu. Gắn khách để biết khách quen, lần đến gần nhất và tổng chi tiêu.')}
        actions={
          <Button data-tour="customers-add" onClick={() => setOpen('new')}>
            <Plus size={16} /> {t('Thêm khách')}
          </Button>
        }
      />
      <div data-tour="customers-search" className="relative mb-4 max-w-md">
        <Search size={16} className="absolute left-3 top-3 text-slate-400" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Tìm số điện thoại hoặc tên')} className="pl-9" inputMode="search" />
      </div>
      <Card>
        {!list.data ? (
          <Loading />
        ) : list.data.length === 0 ? (
          <Empty icon={<UserRound size={32} />} title={q ? t('Không tìm thấy khách') : t('Chưa có khách hàng')} />
        ) : (
          <div data-tour="customers-list" className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-1 pr-3">{t('Khách')}</th>
                  <th className="pr-3">{t('Số điện thoại')}</th>
                  <th className="pr-3 text-right">{t('Số lần đến')}</th>
                  <th className="pr-3 text-right">{t('Tổng chi tiêu')}</th>
                  <th className="pr-3">{t('Lần gần nhất')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.data.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(c.id)}>
                    <td className="py-2 pr-3 font-medium">
                      {c.name || t('(chưa có tên)')}
                      {c.note && <div className="max-w-sm truncate text-xs font-normal text-slate-500">{c.note}</div>}
                    </td>
                    <td className="pr-3 font-mono text-xs">{c.phone}</td>
                    <td className="pr-3 text-right">{c.visits}</td>
                    <td className="pr-3 text-right font-semibold">{fmtVnd(c.spent)}</td>
                    <td className="pr-3 text-slate-500">{c.lastVisitAt ? fmtDateTime(c.lastVisitAt) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <CustomerDialog id={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
    </div>
  );
}

export function CustomerDialog({ id, initial, onClose, onSaved }: { id: string | null; initial?: { name?: string; phone?: string }; onClose: () => void; onSaved?: (c: CustomerDto) => void }) {
  const qc = useQueryClient();
  const d = useQuery({ queryKey: ['customer', id], queryFn: () => api.get<CustomerDto & { tickets: TicketDto[] }>(`/customers/${id}`), enabled: !!id });
  const [f, setF] = useState({ name: initial?.name ?? '', phone: initial?.phone ?? '', note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (d.data) setF({ name: d.data.name, phone: d.data.phone, note: d.data.note });
  }, [d.data]);
  const save = async () => {
    setBusy(true);
    try {
      const c = id ? await api.put<CustomerDto>(`/customers/${id}`, f) : await api.post<CustomerDto>('/customers', f);
      toast(t('Đã lưu'));
      void qc.invalidateQueries({ queryKey: ['customers'] });
      void qc.invalidateQueries({ queryKey: ['customer', id] });
      onSaved?.(c);
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  if (id && !d.data) return null;
  return (
    <Modal
      open
      onClose={onClose}
      wide={!!id}
      title={id ? f.name || f.phone : t('Thêm khách')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!f.name.trim() && !f.phone.trim()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className={cx('grid gap-5', id && 'lg:grid-cols-[320px_1fr]')}>
        <div className="space-y-3">
          <Field label={t('Số điện thoại')}>
            <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" autoFocus={!id} />
          </Field>
          <Field label={t('Tên khách')}>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label={t('Ghi chú')} hint={t('Ví dụ: xe hay để đồ trong cốp, thích phủ bóng, gọi trước khi giao')}>
            <Textarea rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
          {d.data && (
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-xs text-slate-500">{t('Số lần đến')}</div>
                <div className="font-bold">{d.data.visits}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2">
                <div className="text-xs text-slate-500">{t('Tổng chi tiêu')}</div>
                <div className="font-bold">{fmtVnd(d.data.spent)}</div>
              </div>
            </div>
          )}
        </div>
        {d.data && (
          <div>
            <h4 className="mb-2 text-sm font-semibold text-slate-500">{t('Lịch sử')}</h4>
            {d.data.tickets.length === 0 ? (
              <p className="text-sm text-slate-500">{t('Chưa có phiếu nào.')}</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {d.data.tickets.map((tk) => (
                  <li key={tk.id} className={cx('flex gap-3 py-2', tk.status === 'cancelled' && 'text-slate-400 line-through')}>
                    <span className="w-28 shrink-0 text-slate-500">{fmtDateTime(tk.receivedAt)}</span>
                    <span className="flex-1">
                      <span className="font-mono font-semibold">{tk.plate}</span> · {tk.lines.map((l) => l.name).join(', ')}
                      {tk.team.length > 0 && <span className="text-slate-500"> · {tk.team.map((m) => m.name).join(', ')}</span>}
                    </span>
                    <span className="font-semibold">{fmtVnd(tk.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Ô chọn khách trên phiếu: gõ số điện thoại, chọn khách có sẵn hoặc thêm nhanh. */
export function CustomerPicker({ value, onChange }: { value: { id: string; name: string; phone: string } | null; onChange: (c: { id: string; name: string; phone: string } | null) => void }) {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const res = useCustomerSearch(q, q.trim().length >= 3);
  if (value)
    return (
      <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-sm shadow-sm">
        <UserRound size={16} className="text-brand-600" />
        <span className="flex-1">
          <b>{value.name || t('(chưa có tên)')}</b> <span className="text-slate-500">{value.phone}</span>
        </span>
        <button className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={() => onChange(null)} aria-label={t('Bỏ chọn khách')}>
          <X size={14} />
        </button>
      </div>
    );
  const digits = q.replace(/\D/g, '');
  return (
    <div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Số điện thoại khách (không bắt buộc)')} inputMode="tel" className="h-9" />
      {q.trim().length >= 3 && res.data && (
        <ul className="mt-1 divide-y divide-slate-100 rounded-lg bg-white text-sm shadow-sm">
          {res.data.slice(0, 5).map((c) => (
            <li key={c.id}>
              <button type="button" className="flex w-full gap-2 px-3 py-2 text-left hover:bg-slate-50" onClick={() => onChange({ id: c.id, name: c.name, phone: c.phone })}>
                <span className="flex-1 font-medium">{c.name || t('(chưa có tên)')}</span>
                <span className="text-slate-500">{c.phone}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="w-full px-3 py-2 text-left text-brand-700 hover:bg-slate-50" onClick={() => setAdding(true)}>
              + {t('Thêm khách mới')} {digits.length >= 8 && digits}
            </button>
          </li>
        </ul>
      )}
      {adding && (
        <CustomerDialog
          id={null}
          initial={digits.length >= 3 ? { phone: digits } : { name: q }}
          onClose={() => setAdding(false)}
          onSaved={(c) => {
            onChange({ id: c.id, name: c.name, phone: c.phone });
            setQ('');
          }}
        />
      )}
    </div>
  );
}
