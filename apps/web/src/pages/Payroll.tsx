// SPDX-License-Identifier: GPL-3.0-or-later
// Bảng tiền công theo kỳ (BR-55): thợ xem của mình, quản lý xem tất cả, nhập thưởng/phạt/tạm ứng (lương cứng khai ở Nhân viên), chủ tiệm chốt kỳ.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Lock, Plus, Printer, Trash2, Unlock } from 'lucide-react';
import { PAYROLL_KIND_LABELS, PAYROLL_KINDS, type PayrollDto, type PayrollKind, type PayrollPeriodDto, type StaffDto } from '@carwash/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t, viDates } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtVnd, todayIso } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { PeriodPicker, monthPeriod, type Period } from '../components/PeriodPicker.tsx';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, cx } from '../components/ui.tsx';

const COLS: { k: keyof PayrollDto['total']; label: string; money?: boolean; minus?: boolean }[] = [
  { k: 'cars', label: 'Số xe' },
  { k: 'revenue', label: 'Doanh thu', money: true },
  { k: 'commission', label: 'Hoa hồng', money: true },
  { k: 'tips', label: 'Tip', money: true },
  { k: 'bonus', label: 'Thưởng', money: true },
  { k: 'salary', label: 'Lương cứng', money: true },
  { k: 'penalty', label: 'Phạt', money: true, minus: true },
  { k: 'advance', label: 'Tạm ứng', money: true, minus: true },
];

export default function Payroll() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [p, setP] = useState<Period>(monthPeriod);
  const q = useQuery({ queryKey: ['payroll', p.from, p.to], queryFn: () => api.get<PayrollDto>(`/payroll?from=${p.from}&to=${p.to}`), retry: false });
  const [add, setAdd] = useState(false);
  const [reopen, setReopen] = useState<PayrollPeriodDto | null>(null);
  const all = can('payroll.view_all');
  const d = q.data;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['payroll'] });

  const close = async () => {
    if (!confirm(t('Chốt kỳ lương {from} đến {to}? Sau khi chốt, phiếu và khoản tiền công trong kỳ không sửa được nữa.', { from: p.from, to: p.to }))) return;
    try {
      await api.post('/payroll/periods', p);
      toast(t('Đã chốt kỳ lương'));
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const del = async (id: string) => {
    if (!confirm(t('Xóa khoản này?'))) return;
    try {
      await api.del(`/payroll/items/${id}`);
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  return (
    <div>
      <PageHeader
        title={t('Tiền công')}
        subtitle={all ? t('Còn nhận = hoa hồng + tip + thưởng + lương cứng − phạt − tạm ứng. Hoa hồng tính sẵn trên từng phiếu lúc lưu.') : t('Tiền công của bạn trong kỳ.')}
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            {can('payroll.manage') && (
              <Button variant="outline" onClick={() => setAdd(true)}>
                <Plus size={16} /> {t('Thưởng, phạt, tạm ứng')}
              </Button>
            )}
            <Button variant="outline" onClick={() => window.print()}>
              <Printer size={16} /> {t('In')}
            </Button>
            <Button variant="outline" onClick={() => void download(`/payroll/export?from=${p.from}&to=${p.to}`, 'tien-cong.xlsx').catch((e) => toast(errMsg(e), 'error'))}>
              <Download size={16} /> {t('Excel')}
            </Button>
            {can('payroll.close') && d && d.closed.length === 0 && (
              <Button onClick={close}>
                <Lock size={16} /> {t('Chốt kỳ')}
              </Button>
            )}
          </div>
        }
      />
      <div data-tour="payroll-period" className="mb-4 print:hidden">
        <PeriodPicker value={p} onChange={setP} />
      </div>
      <div className="mb-3 hidden text-sm print:block">
        {t('Kỳ')} {fmtDate(p.from)} → {fmtDate(p.to)}
      </div>
      {/* Khung data-tour có ngay từ lúc vào màn: bấm ❓ khi bảng lương đang tải không làm mất bước của tour */}
      <div data-tour="payroll-table" className="mb-4">
        {q.error ? (
          <Card>
            <Empty title={errMsg(q.error)} />
          </Card>
        ) : !d ? (
          <Loading />
        ) : (
          <>
            {d.closed.map((c) => (
              <div key={c.id} className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <Lock size={16} />
                {t('Kỳ {from} đến {to} đã chốt bởi {by} lúc {at}.', { from: c.from, to: c.to, by: c.closedBy ?? '', at: fmtDateTime(c.closedAt) })}
                {can('payroll.close') && (
                  <Button size="xs" variant="outline" className="ml-auto print:hidden" onClick={() => setReopen(c)}>
                    <Unlock size={14} /> {t('Mở chốt')}
                  </Button>
                )}
              </div>
            ))}
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full text-sm tabular">
                  <thead className="text-right text-xs text-slate-500">
                    <tr>
                      <th className="py-1 pr-3 text-left">{t('Nhân viên')}</th>
                      {COLS.map((c) => (
                        <th key={c.k} className="whitespace-nowrap pr-3">
                          {t(c.label)}
                        </th>
                      ))}
                      <th className="whitespace-nowrap">{t('Còn nhận')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-right">
                    {d.rows.map((r) => (
                      <tr key={r.staffId}>
                        <td className="py-2 pr-3 text-left font-medium">{r.name}</td>
                        {COLS.map((c) => (
                          <td key={c.k} className={cx('whitespace-nowrap pr-3', c.minus && r[c.k] ? 'text-red-600' : '', !r[c.k] && 'text-slate-300')}>
                            {c.money ? (r[c.k] ? (c.minus ? '−' : '') + fmtVnd(r[c.k]) : '0') : r[c.k]}
                          </td>
                        ))}
                        <td className="whitespace-nowrap font-bold text-slate-900">{fmtVnd(r.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {all && d.rows.length > 1 && (
                    <tfoot className="border-t-2 border-slate-200 text-right font-semibold">
                      <tr>
                        <td className="py-2 pr-3 text-left">{t('Tổng')}</td>
                        {COLS.map((c) => (
                          <td key={c.k} className="whitespace-nowrap pr-3">
                            {c.money ? fmtVnd(d.total[c.k]) : d.total[c.k]}
                          </td>
                        ))}
                        <td className="whitespace-nowrap">{fmtVnd(d.total.net)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </Card>
          </>
        )}
      </div>
      {d && !q.error && (
        <Card title={t('Khoản điều chỉnh trong kỳ')}>
          {d.items.length === 0 ? (
            <p className="text-sm text-slate-500">{t('Chưa có thưởng, phạt, tạm ứng trong kỳ.')}</p>
          ) : (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {d.items.map((i) => (
                  <tr key={i.id}>
                    <td className="whitespace-nowrap py-1.5 pr-3 text-slate-500">{viDates(i.day)}</td>
                    <td className="pr-3 font-medium">{i.staffName}</td>
                    <td className="pr-3">
                      <Badge color={i.kind === 'penalty' || i.kind === 'advance' ? 'red' : 'emerald'}>{t(PAYROLL_KIND_LABELS[i.kind])}</Badge>
                    </td>
                    <td className="whitespace-nowrap pr-3 text-right font-semibold">{fmtVnd(i.amount)}</td>
                    <td className="pr-3 text-slate-600">{i.note}</td>
                    <td className="pr-3 text-xs text-slate-400">{i.createdBy}</td>
                    <td className="w-8 text-right print:hidden">
                      {can('payroll.manage') && d.closed.length === 0 && (
                        <button className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => void del(i.id)} aria-label={t('Xóa')}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
      {add && <ItemDialog onClose={() => setAdd(false)} onSaved={refresh} />}
      {reopen && <ReopenDialog c={reopen} onClose={() => setReopen(null)} onSaved={refresh} />}
    </div>
  );
}

function ItemDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api.get<StaffDto[]>('/staff') });
  const [f, setF] = useState({ staffId: '', day: todayIso(), kind: 'bonus' as PayrollKind, amount: 0, note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/payroll/items', f);
      toast(t('Đã lưu'));
      onSaved();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Thưởng, phạt, tạm ứng')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!f.staffId || !f.amount}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Nhân viên')}>
          <Select value={f.staffId} onChange={(e) => setF({ ...f, staffId: e.target.value })}>
            <option value="">{t('Chọn thợ')}</option>
            {(staff.data ?? [])
              .filter((s) => s.active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t('Ngày')}>
          <Input type="date" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
        </Field>
        <Field label={t('Loại')} className="sm:col-span-2">
          {/* Lương cứng khai ở hồ sơ nhân viên và tự tính theo kỳ; ở đây chỉ còn thưởng, phạt, tạm ứng */}
          <div className="grid grid-cols-3 gap-2">
            {PAYROLL_KINDS.filter((k) => k !== 'salary').map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setF({ ...f, kind: k })}
                className={cx('h-10 rounded-md border-2 text-sm font-semibold', f.kind === k ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-700')}
              >
                {t(PAYROLL_KIND_LABELS[k])}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{t('Lương cứng khai trong hồ sơ ở màn Nhân viên, bảng tiền công tự chia theo số ngày của kỳ.')}</p>
        </Field>
        <Field label={t('Số tiền (đồng)')}>
          <Input type="number" min={0} step={1000} value={f.amount || ''} onChange={(e) => setF({ ...f, amount: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function ReopenDialog({ c, onClose, onSaved }: { c: PayrollPeriodDto; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post(`/payroll/periods/${c.id}/reopen`, { reason });
      toast(t('Đã mở chốt kỳ lương'));
      onSaved();
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Mở chốt kỳ {from} đến {to}', { from: c.from, to: c.to })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!reason.trim()}>
            {t('Mở chốt')}
          </Button>
        </>
      }
    >
      <Field label={t('Lý do (bắt buộc)')} hint={t('Mở chốt được ghi vào nhật ký. Sửa xong nhớ chốt lại.')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </Field>
    </Modal>
  );
}
