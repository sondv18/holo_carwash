// SPDX-License-Identifier: GPL-3.0-or-later
// Thợ trong ca, theo thứ tự gợi ý giao việc (xoay tua, BR-12): giao xe cho nhóm thì cả nhóm xuống cuối.
// Nằm trong màn Hàng chờ xe (cột phải ở màn rộng).
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Coffee, GripVertical, History, LogIn, LogOut, Play, Shuffle } from 'lucide-react';
import type { RotationDto, RotationLogDto, RotationLogKind, RotationStaffDto } from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, loc, todayIso } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, cx } from '../components/ui.tsx';

export const useRotation = () => useQuery({ queryKey: ['rotation'], queryFn: () => api.get<RotationDto>('/rotation'), refetchInterval: 30_000 });

const time = (ms: number | null) => (ms ? new Date(ms).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', hour12: false }) : '');

/** Thợ trong ca kèm nút Chỉnh thứ tự, Lịch sử. compact: một cột, đặt cạnh hàng chờ. */
export function RotationPanel({ compact }: { compact?: boolean }) {
  const can = useApp((s) => s.can);
  const q = useRotation();
  const [reorder, setReorder] = useState(false);
  const [logs, setLogs] = useState(false);
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold text-slate-900" title={t('Người đứng đầu được gợi ý nhận xe tiếp theo. Giao việc xong, cả nhóm thợ tự xuống cuối.')}>
          {t('Thợ trong ca')}
        </h2>
        {can('rotation.reorder') && q.data && q.data.queue.length > 1 && (
          <Button size="sm" variant="outline" onClick={() => setReorder(true)} title={t('Chỉnh thứ tự')}>
            <Shuffle size={14} /> {!compact && t('Chỉnh thứ tự')}
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setLogs(true)} title={t('Lịch sử')}>
          <History size={14} /> {!compact && t('Lịch sử')}
        </Button>
      </div>
      {q.data ? <Board r={q.data} compact={compact} /> : <Loading />}
      {reorder && q.data && <ReorderDialog r={q.data} onClose={() => setReorder(false)} />}
      {logs && (
        <Modal open onClose={() => setLogs(false)} title={t('Lịch sử thợ trong ca')} wide>
          <Logs />
        </Modal>
      )}
    </section>
  );
}

function useShift() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (s: RotationStaffDto, action: 'check_in' | 'break' | 'resume' | 'check_out') => {
    if (action === 'check_out' && !confirm(t('{name} ra ca? Vào lại trong ngày sẽ xếp xuống cuối.', { name: s.name }))) return;
    setBusy(s.staffId + action);
    try {
      const r = await api.post<RotationDto>(`/rotation/${s.staffId}/shift`, { action });
      qc.setQueryData(['rotation'], r);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

function Board({ r, compact }: { r: RotationDto; compact?: boolean }) {
  const can = useApp((s) => s.can);
  const { busy, run } = useShift();
  const mine = (s: RotationStaffDto) => s.isMe || can('rotation.shift');
  return (
    <div className={compact ? 'space-y-4' : 'grid gap-4 lg:grid-cols-[1fr_320px]'}>
      <Card title={t('Đang trong ca ({n})', { n: r.queue.length })}>
        {r.queue.length === 0 ? (
          <Empty title={t('Chưa ai vào ca')}>{t('Bấm Vào ca ở danh sách bên dưới khi thợ đến tiệm. Ai vào trước đứng trước.')}</Empty>
        ) : (
          <ol className="space-y-2">
            {r.queue.map((s, i) => (
              <li key={s.staffId} className={cx('flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2', i === 0 ? 'border-brand-300 bg-brand-50' : 'border-slate-200')}>
                <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg font-bold', i === 0 ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700')}>
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900">
                    {s.name} {i === 0 && <Badge color="brand">{t('Đến lượt')}</Badge>} {s.busyPlate && <Badge color="amber">{t('Đang làm')}</Badge>} {s.isMe && <Badge>{t('Tôi')}</Badge>}
                  </div>
                  <div className="text-xs text-slate-500">
                    {t('{n} xe hôm nay', { n: s.carsToday })}
                    {s.busyPlate && ` · ${t('đang làm {plate}', { plate: s.busyPlate })}`}
                    {!s.busyPlate && s.lastTurnAt && ` · ${t('nhận xe gần nhất {time}', { time: time(s.lastTurnAt) })}`}
                  </div>
                </div>
                {mine(s) && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" loading={busy === s.staffId + 'break'} onClick={() => void run(s, 'break')} title={t('Nghỉ tạm: ẩn khỏi danh sách, quay lại giữ nguyên chỗ')}>
                      <Coffee size={14} /> {t('Nghỉ')}
                    </Button>
                    <Button size="sm" variant="ghost" loading={busy === s.staffId + 'check_out'} onClick={() => void run(s, 'check_out')}>
                      <LogOut size={14} /> {t('Ra ca')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </Card>
      <div className="space-y-4">
        <Card title={t('Đang nghỉ tạm ({n})', { n: r.onBreak.length })}>
          {r.onBreak.length === 0 ? (
            <p className="text-sm text-slate-500">{t('Không ai đang nghỉ.')}</p>
          ) : (
            <ul className="space-y-2">
              {r.onBreak.map((s) => (
                <li key={s.staffId} className="flex items-center gap-2">
                  <span className="flex-1 font-medium">{s.name}</span>
                  {mine(s) && (
                    <>
                      <Button size="sm" loading={busy === s.staffId + 'resume'} onClick={() => void run(s, 'resume')}>
                        <Play size={14} /> {t('Quay lại')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void run(s, 'check_out')}>
                        {t('Ra ca')}
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t('Chưa vào ca ({n})', { n: r.off.length })}>
          {r.off.length === 0 ? (
            <p className="text-sm text-slate-500">{can('catalog.manage') ? t('Thêm thợ ở màn Nhân viên.') : t('Không còn ai.')}</p>
          ) : (
            <ul className="space-y-2">
              {r.off.map((s) => (
                <li key={s.staffId} className="flex items-center gap-2">
                  <span className="flex-1 font-medium text-slate-600">{s.name}</span>
                  {mine(s) && (
                    <Button size="sm" variant="outline" loading={busy === s.staffId + 'check_in'} onClick={() => void run(s, 'check_in')}>
                      <LogIn size={14} /> {t('Vào ca')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function ReorderDialog({ r, onClose }: { r: RotationDto; onClose: () => void }) {
  const qc = useQueryClient();
  const [list, setList] = useState(r.queue);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const n = [...list];
    [n[i], n[j]] = [n[j]!, n[i]!];
    setList(n);
  };
  // Kéo thả bằng chuột hoặc ngón tay (Pointer Events): giữ một dòng rồi kéo lên, xuống
  const box = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const onDown = (e: React.PointerEvent<HTMLLIElement>, id: string) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(id);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag || !box.current) return;
    const from = list.findIndex((x) => x.staffId === drag);
    const rows = [...box.current.children] as HTMLElement[];
    // Chèn trước dòng đầu tiên có điểm giữa nằm dưới con trỏ
    let to = rows.findIndex((el) => {
      const b = el.getBoundingClientRect();
      return e.clientY < b.top + b.height / 2;
    });
    if (to === -1) to = list.length - 1;
    else if (to > from) to -= 1;
    if (to === from) return;
    const n = [...list];
    const [it] = n.splice(from, 1);
    n.splice(to, 0, it!);
    setList(n);
  };
  const onUp = () => setDrag(null);
  const changed = list.some((x, i) => x.staffId !== r.queue[i]?.staffId);
  const save = async () => {
    setBusy(true);
    try {
      const res = await api.post<RotationDto>('/rotation/reorder', { order: list.map((s) => s.staffId), reason });
      qc.setQueryData(['rotation'], res);
      toast(t('Đã chỉnh thứ tự'));
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
      void qc.invalidateQueries({ queryKey: ['rotation'] });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Chỉnh thứ tự gợi ý')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!reason.trim() || !changed}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-500">{t('Chỉ dùng khi cần sửa sai (quên vào ca, giao nhầm thợ). Mọi lần chỉnh đều ghi lịch sử kèm lý do.')}</p>
      <p className="mb-2 text-xs text-slate-500">{t('Giữ và kéo một dòng lên xuống, hoặc bấm mũi tên. Người đứng đầu là người đến lượt.')}</p>
      <ol ref={box} className="mb-4 space-y-1 select-none" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {list.map((s, i) => (
          <li
            key={s.staffId}
            onPointerDown={(e) => onDown(e, s.staffId)}
            className={cx(
              'flex touch-none items-center gap-2 rounded-md border px-3 py-1.5',
              drag === s.staffId ? 'cursor-grabbing border-brand-400 bg-brand-50 shadow-md' : 'cursor-grab border-slate-200 bg-white hover:border-slate-300',
            )}
          >
            <GripVertical size={16} className="shrink-0 text-slate-400" />
            <span className="w-6 font-bold text-slate-500">{i + 1}</span>
            <span className="flex-1 font-medium">
              {s.name} {i === 0 && <Badge color="brand">{t('Đến lượt')}</Badge>}
            </span>
            <Button size="xs" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('Lên')}>
              <ArrowUp size={14} />
            </Button>
            <Button size="xs" variant="ghost" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label={t('Xuống')}>
              <ArrowDown size={14} />
            </Button>
          </li>
        ))}
      </ol>
      <Field label={t('Lý do (bắt buộc)')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('Ví dụ: Bình đến trước nhưng quên vào ca')} />
      </Field>
    </Modal>
  );
}

const KIND_LABEL: Record<RotationLogKind, string> = { turn: 'Nhận xe', turn_undo: 'Hoàn lượt', check_in: 'Vào ca', break: 'Nghỉ tạm', resume: 'Quay lại', check_out: 'Ra ca', manual: 'Chỉnh tay' };
const KIND_COLOR: Partial<Record<RotationLogKind, string>> = { turn: 'brand', turn_undo: 'amber', manual: 'violet', check_in: 'emerald' };

function Logs() {
  const [day, setDay] = useState(todayIso());
  const q = useQuery({ queryKey: ['rotation-logs', day], queryFn: () => api.get<RotationLogDto[]>(`/rotation/logs?day=${day}`) });
  return (
    <div>
      <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="mb-3 w-44!" />
      {!q.data ? (
        <Loading />
      ) : q.data.length === 0 ? (
        <p className="text-sm text-slate-500">{t('Không có thay đổi nào trong ngày.')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr>
                <th className="py-1 pr-3">{t('Giờ')}</th>
                <th className="pr-3">{t('Thợ')}</th>
                <th className="pr-3">{t('Việc')}</th>
                <th className="pr-3">{t('Phiếu')}</th>
                <th className="pr-3">{t('Người làm')}</th>
                <th>{t('Lý do')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {q.data.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap py-1.5 pr-3 text-slate-500" title={fmtDateTime(l.createdAt)}>
                    {time(l.createdAt)}
                  </td>
                  <td className="pr-3 font-medium">{l.staffName}</td>
                  <td className="pr-3">
                    <Badge color={KIND_COLOR[l.kind] ?? 'slate'}>{t(KIND_LABEL[l.kind])}</Badge>
                  </td>
                  <td className="pr-3 font-mono text-xs">{l.ticketCode ?? ''}</td>
                  <td className="pr-3 text-slate-600">{l.userName ?? ''}</td>
                  <td className="text-slate-600">{l.reason ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
