// SPDX-License-Identifier: GPL-3.0-or-later
// Thu chi ngoài phiếu, sổ quỹ tiền mặt theo ngày, kiểm két cuối ngày.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, Minus, Plus, Trash2 } from 'lucide-react';
import { CASH_CATEGORIES, PAY_METHOD_LABELS, PAY_METHODS, type CashBookDto, type CashKind, type PayMethod } from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtVnd, loc } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, cx } from '../components/ui.tsx';

export default function Cash() {
  const qc = useQueryClient();
  const [day, setDay] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['cash', day], queryFn: () => api.get<CashBookDto>(`/cash${day ? `?day=${day}` : ''}`) });
  const [entry, setEntry] = useState<CashKind | null>(null);
  const [count, setCount] = useState(false);
  const b = q.data;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['cash'] });
  const del = async (id: string) => {
    if (!confirm(t('Xóa phiếu thu chi này?'))) return;
    try {
      await api.del(`/cash/entries/${id}`);
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div>
      <PageHeader
        title={t('Thu chi')}
        subtitle={t('Tiền mặt của phiếu tự vào sổ quỹ. Ghi thêm các khoản thu chi khác, cuối ngày kiểm két.')}
        actions={
          <>
            <Input type="date" value={day ?? b?.day ?? ''} onChange={(e) => setDay(e.target.value || null)} className="w-44!" />
            <Button data-tour="cash-entry" variant="outline" onClick={() => setEntry('in')}>
              <Plus size={16} /> {t('Phiếu thu')}
            </Button>
            <Button variant="outline" onClick={() => setEntry('out')}>
              <Minus size={16} /> {t('Phiếu chi')}
            </Button>
            <Button data-tour="cash-count" onClick={() => setCount(true)} disabled={!b}>
              <Calculator size={16} /> {t('Kiểm két')}
            </Button>
          </>
        }
      />
      {!b ? (
        <Loading />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
          <div data-tour="cash-book">
          <Card title={t('Sổ quỹ tiền mặt')}>
            <dl className="space-y-2 text-sm tabular">
              <Row label={b.openingFrom ? t('Tồn đầu (kiểm két {day})', { day: b.openingFrom }) : t('Tồn đầu')} value={fmtVnd(b.opening)} />
              <Row label={t('Tiền mặt từ phiếu')} value={`+${fmtVnd(b.ticketCash)}`} />
              <Row label={t('Thu khác (tiền mặt)')} value={`+${fmtVnd(b.cashIn)}`} />
              <Row label={t('Chi (tiền mặt)')} value={`−${fmtVnd(b.cashOut)}`} red />
              <div className="border-t border-slate-200 pt-2">
                <Row label={t('Tồn cuối dự kiến')} value={fmtVnd(b.expected)} strong />
              </div>
              {b.count && (
                <div className={cx('rounded-lg px-3 py-2', b.count.diff === 0 ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900')}>
                  <Row label={t('Đếm thực tế')} value={fmtVnd(b.count.counted)} strong />
                  <Row label={t('Chênh lệch')} value={(b.count.diff > 0 ? '+' : '') + fmtVnd(b.count.diff)} />
                  <div className="mt-1 text-xs">
                    {b.count.by} · {fmtDateTime(b.count.at)}
                    {b.count.note && ` · ${b.count.note}`}
                  </div>
                  {b.count.expected !== b.expected && <div className="mt-1 text-xs">{t('Sổ đã thay đổi sau lần kiểm, hãy kiểm lại.')}</div>}
                </div>
              )}
            </dl>
            <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
              {t('Đối chiếu sao kê')}: {t('Chuyển khoản')} {fmtVnd(b.ticketTransfer)} · {t('Thẻ')} {fmtVnd(b.ticketCard)}
            </div>
          </Card>
          </div>
          <Card title={t('Phiếu thu chi trong ngày')}>
            {b.entries.length === 0 ? (
              <p className="text-sm text-slate-500">{t('Chưa có phiếu thu chi nào.')}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {b.entries.map((e) => (
                    <tr key={e.id}>
                      <td className="whitespace-nowrap py-2 pr-3 text-slate-500">{new Date(e.createdAt).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', hour12: false })}</td>
                      <td className="pr-3">
                        <Badge color={e.kind === 'in' ? 'emerald' : 'red'}>{e.kind === 'in' ? t('Thu') : t('Chi')}</Badge>
                      </td>
                      <td className="pr-3 font-medium">
                        {e.category}
                        {e.note && <div className="text-xs font-normal text-slate-500">{e.note}</div>}
                      </td>
                      <td className="pr-3 text-xs text-slate-500">{t(PAY_METHOD_LABELS[e.method])}</td>
                      <td className={cx('whitespace-nowrap pr-3 text-right font-semibold', e.kind === 'out' && 'text-red-600')}>
                        {e.kind === 'out' ? '−' : '+'}
                        {fmtVnd(e.amount)}
                      </td>
                      <td className="pr-3 text-xs text-slate-400">{e.createdBy}</td>
                      <td className="w-8 text-right">
                        <button className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => void del(e.id)} aria-label={t('Xóa')}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}
      {entry && b && <EntryDialog kind={entry} day={b.day} onClose={() => setEntry(null)} onSaved={refresh} />}
      {count && b && <CountDialog b={b} onClose={() => setCount(false)} onSaved={refresh} />}
    </div>
  );
}

function Row({ label, value, strong, red }: { label: string; value: string; strong?: boolean; red?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-slate-600">{label}</dt>
      <dd className={cx(strong ? 'text-base font-bold' : 'font-semibold', red && 'text-red-600')}>{value}</dd>
    </div>
  );
}

function EntryDialog({ kind, day, onClose, onSaved }: { kind: CashKind; day: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ category: '', amount: 0, method: 'cash' as PayMethod, note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/cash/entries', { ...f, kind, day });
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
      title={kind === 'in' ? t('Phiếu thu') : t('Phiếu chi')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!f.category.trim() || !f.amount}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('Nhóm')}>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {CASH_CATEGORIES[kind].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setF({ ...f, category: t(c) })}
                className={cx('rounded-full border px-3 py-1 text-sm', f.category === t(c) ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 text-slate-700 hover:border-brand-400')}
              >
                {t(c)}
              </button>
            ))}
          </div>
          <Input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder={t('Hoặc gõ nhóm khác')} />
        </Field>
        <Field label={t('Số tiền (đồng)')}>
          <Input type="number" min={0} step={1000} value={f.amount || ''} onChange={(e) => setF({ ...f, amount: Math.max(0, Number(e.target.value) || 0) })} autoFocus />
        </Field>
        <Field label={t('Cách trả')}>
          <div className="grid grid-cols-3 gap-2">
            {PAY_METHODS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setF({ ...f, method: m })}
                className={cx('h-10 rounded-md border-2 text-sm font-semibold', f.method === m ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-700')}
              >
                {t(PAY_METHOD_LABELS[m])}
              </button>
            ))}
          </div>
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function CountDialog({ b, onClose, onSaved }: { b: CashBookDto; onClose: () => void; onSaved: () => void }) {
  const [counted, setCounted] = useState<number>(b.count?.counted ?? 0);
  const [note, setNote] = useState(b.count?.note ?? '');
  const [busy, setBusy] = useState(false);
  const diff = counted - b.expected;
  const save = async () => {
    setBusy(true);
    try {
      await api.post('/cash/count', { day: b.day, counted, note });
      toast(t('Đã lưu kiểm két'));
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
      title={t('Kiểm két ngày {day}', { day: b.day })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex justify-between text-sm">
          <span className="text-slate-600">{t('Tồn cuối dự kiến')}</span>
          <b>{fmtVnd(b.expected)}</b>
        </div>
        <Field label={t('Tiền mặt đếm được trong két')}>
          <Input type="number" min={0} step={1000} value={counted || ''} onChange={(e) => setCounted(Math.max(0, Number(e.target.value) || 0))} autoFocus />
        </Field>
        <div className={cx('rounded-md px-3 py-2 text-sm font-semibold', diff === 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')}>
          {diff === 0 ? t('Khớp sổ') : diff > 0 ? t('Thừa {n}', { n: fmtVnd(diff) }) : t('Thiếu {n}', { n: fmtVnd(-diff) })}
        </div>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <p className="text-xs text-slate-500">{t('Số đếm được là tồn đầu của ngày hôm sau.')}</p>
      </div>
    </Modal>
  );
}
