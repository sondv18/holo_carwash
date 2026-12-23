// SPDX-License-Identifier: GPL-3.0-or-later
// Hộp thoại dùng chung của phiếu xe: giao khoang + nhóm thợ (BR-11, BR-12, BR-51), nhập lý do.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import type { TicketDto } from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { toast, useApp } from '../lib/store.ts';
import { useQueue } from '../lib/carwash.ts';
import { useRotation } from '../pages/Rotation.tsx';
import { Button, Field, Input, Modal, Switch, Textarea, cx } from './ui.tsx';

/** Giao việc (mode start) hoặc đổi khoang / nhóm thợ (mode team). */
export function TeamDialog({ tk, mode, onClose, onDone }: { tk: TicketDto; mode: 'start' | 'team'; onClose: () => void; onDone?: (t: TicketDto) => void }) {
  const qc = useQueryClient();
  const queue = useQueue();
  const rot = useRotation();
  const can = useApp((s) => s.can);
  const [bayId, setBayId] = useState<string | null>(tk.bayId);
  const [team, setTeam] = useState<string[]>(tk.team.map((m) => m.staffId));
  const [useShares, setUseShares] = useState(tk.team.length > 1 && new Set(tk.team.map((m) => m.share)).size > 1);
  const [shares, setShares] = useState<Record<string, number>>(Object.fromEntries(tk.team.map((m) => [m.staffId, m.share])));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const r = rot.data;
  // Thợ rửa tự bắt đầu xe (BR-80): chọn sẵn chính mình trong nhóm
  const meId = r?.queue.find((s) => s.isMe)?.staffId;
  useEffect(() => {
    if (mode === 'start' && meId && !can('ticket.create')) setTeam((x) => (x.length ? x : [meId]));
  }, [mode, meId, can]);
  const bays = queue.data?.bays ?? [];
  const toggle = (id: string) => setTeam((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
  const shareSum = team.reduce((a, id) => a + (shares[id] ?? 0), 0);
  const needBay = mode === 'start' || tk.status !== 'ready';
  const valid = team.length > 0 && (!needBay || bayId) && (!useShares || shareSum === 100);
  const save = async () => {
    setBusy(true);
    try {
      const body = { bayId, team: team.map((staffId) => ({ staffId, ...(useShares ? { share: shares[staffId] ?? 0 } : {}) })), reason };
      const res = await api.post<TicketDto>(`/tickets/${tk.id}/${mode}`, body);
      toast(mode === 'start' ? t('Xe {plate} bắt đầu làm', { plate: tk.plate }) : t('Đã đổi khoang, thợ'));
      void qc.invalidateQueries({ queryKey: ['queue'] });
      void qc.invalidateQueries({ queryKey: ['rotation'] });
      qc.setQueryData(['ticket', tk.id], res);
      onDone?.(res);
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const chip = (id: string, name: string, pos: number | null, busyPlate: string | null) => {
    const on = team.includes(id);
    return (
      <button
        key={id}
        type="button"
        onClick={() => toggle(id)}
        className={cx(
          'flex min-h-11 items-center gap-2 rounded-lg border-2 px-3 py-1.5 text-left',
          on ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-800 hover:border-brand-300',
        )}
      >
        {on ? <Check size={16} /> : pos !== null && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-100 px-1 text-xs font-semibold text-slate-500">{pos + 1}</span>}
        <span className="leading-tight">
          <span className="block font-semibold">{name}</span>
          {busyPlate ? (
            <span className={cx('block text-[11px]', on ? 'text-white/80' : 'text-amber-700')}>{t('đang làm {plate}', { plate: busyPlate })}</span>
          ) : (
            pos === 0 && <span className={cx('block text-[11px]', on ? 'text-white/80' : 'text-slate-500')}>{t('đến lượt')}</span>
          )}
        </span>
      </button>
    );
  };
  const others = [...(r?.onBreak ?? []), ...(r?.off ?? [])];
  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'start' ? t('Bắt đầu làm xe {plate}', { plate: tk.plate }) : t('Đổi khoang, thợ xe {plate}', { plate: tk.plate })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!valid}>
            {mode === 'start' ? t('Bắt đầu') : t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {needBay && (
          <section>
            <h4 className="mb-2 text-sm font-semibold text-slate-500">{t('Khoang')}</h4>
            {bays.length === 0 ? (
              <p className="text-sm text-amber-700">{t('Chưa có khoang. Thêm ở Cài đặt → Gói và khoang.')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {bays.map((b) => {
                  const taken = !!b.ticketId && b.ticketId !== tk.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={taken}
                      onClick={() => setBayId(b.id)}
                      className={cx(
                        'min-h-11 rounded-lg border-2 px-4 py-1.5 text-left',
                        bayId === b.id ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white hover:border-brand-300',
                        taken && 'cursor-not-allowed opacity-50',
                      )}
                    >
                      <span className="block font-semibold">{b.name}</span>
                      <span className="block text-[11px]">{taken ? b.plate : t('Trống')}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
        <section>
          <h4 className="mb-2 text-sm font-semibold text-slate-500">{t('Nhóm thợ (chọn một hoặc nhiều người)')}</h4>
          {!r ? null : r.queue.length + others.length === 0 ? (
            <p className="text-sm text-amber-700">{t('Chưa có thợ. Thêm ở màn Nhân viên.')}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">{r.queue.map((s, i) => chip(s.staffId, s.name, i, s.busyPlate))}</div>
              {others.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-slate-500">{t('Thợ khác (đang nghỉ, chưa vào ca)')}</summary>
                  <div className="mt-2 flex flex-wrap gap-2">{others.map((s) => chip(s.staffId, s.name, null, s.busyPlate))}</div>
                </details>
              )}
            </>
          )}
        </section>
        {team.length > 1 && (
          <section className="rounded-lg bg-slate-50 p-3">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={useShares} onChange={setUseShares} label={t('Chia tiền công theo tỷ lệ (mặc định chia đều)')} />
              <span>{t('Chia tiền công theo tỷ lệ (mặc định chia đều)')}</span>
            </label>
            {useShares && (
              <div className="mt-2 space-y-2">
                {team.map((id) => (
                  <div key={id} className="flex items-center gap-2 text-sm">
                    <span className="flex-1">{[...(r?.queue ?? []), ...others].find((s) => s.staffId === id)?.name ?? tk.team.find((m) => m.staffId === id)?.name}</span>
                    <Input type="number" min={0} max={100} value={shares[id] ?? ''} onChange={(e) => setShares({ ...shares, [id]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className="h-9 w-20!" />
                    <span>%</span>
                  </div>
                ))}
                <div className={cx('text-right text-sm', shareSum === 100 ? 'text-emerald-700' : 'text-red-600')}>{t('Tổng {n}%', { n: shareSum })}</div>
              </div>
            )}
          </section>
        )}
        {mode === 'team' && (
          <Field label={t('Lý do')}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

/** Hộp thoại nhập lý do (bắt buộc) rồi gửi. */
export function ReasonDialog({
  title,
  label,
  confirm,
  danger,
  optional,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  confirm: string;
  danger?: boolean;
  optional?: boolean;
  onSubmit: (reason: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await onSubmit(reason.trim());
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
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Thôi')}
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={go} loading={busy} disabled={!optional && !reason.trim()}>
            {confirm}
          </Button>
        </>
      }
    >
      <Field label={label}>
        <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      </Field>
    </Modal>
  );
}
