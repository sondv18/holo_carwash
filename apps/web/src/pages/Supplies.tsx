// SPDX-License-Identifier: GPL-3.0-or-later
// Hóa chất, vật tư: tồn kho, nhập (tùy chọn ghi phiếu chi), xuất dùng, kiểm kê, cảnh báo dưới mức (BR-60).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FlaskConical, Pencil, Plus } from 'lucide-react';
import type { SupplyDto, SupplyMoveDto, SupplyMoveKind } from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtNum, fmtVnd } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Switch } from '../components/ui.tsx';

const KIND_LABEL: Record<SupplyMoveKind, string> = { in: 'Nhập kho', out: 'Xuất dùng', adjust: 'Kiểm kê' };

export default function Supplies() {
  const can = useApp((s) => s.can);
  const list = useQuery({ queryKey: ['supplies'], queryFn: () => api.get<SupplyDto[]>('/supplies') });
  const moves = useQuery({ queryKey: ['supply-moves'], queryFn: () => api.get<SupplyMoveDto[]>('/supply-moves') });
  const [edit, setEdit] = useState<SupplyDto | 'new' | null>(null);
  const [move, setMove] = useState<{ s: SupplyDto; kind: SupplyMoveKind } | null>(null);
  const low = (list.data ?? []).filter((s) => s.low);
  return (
    <div>
      <PageHeader
        title={t('Hóa chất, vật tư')}
        subtitle={t('Nước rửa, dung dịch phủ bóng, khăn, bàn chải… Nhập kho, xuất dùng theo ca, kiểm kê.')}
        actions={
          can('supply.manage') && (
            <Button data-tour="supplies-add" onClick={() => setEdit('new')}>
              <Plus size={16} /> {t('Thêm vật tư')}
            </Button>
          )
        }
      />
      {low.length > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle size={16} /> {t('Sắp hết: {list}', { list: low.map((s) => s.name).join(', ') })}
        </div>
      )}
      <div data-tour="supplies-list">
        {!list.data ? (
          <Loading />
        ) : list.data.length === 0 ? (
          <Empty icon={<FlaskConical size={32} />} title={t('Chưa có vật tư')} />
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="py-1 pr-3">{t('Tên')}</th>
                    <th className="pr-3 text-right">{t('Tồn')}</th>
                    <th className="pr-3 text-right">{t('Tối thiểu')}</th>
                    <th className="pr-3 text-right">{t('Giá nhập gần nhất')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.data.map((s) => (
                    <tr key={s.id} className={s.active ? '' : 'text-slate-400'}>
                      <td className="py-2 pr-3 font-medium">
                        {s.name} {s.low && <Badge color="amber">{t('Sắp hết')}</Badge>}
                      </td>
                      <td className="pr-3 text-right font-semibold">
                        {fmtNum(s.stock)} {s.unit}
                      </td>
                      <td className="pr-3 text-right">{fmtNum(s.minStock)}</td>
                      <td className="pr-3 text-right">{s.lastCost ? fmtVnd(s.lastCost) : ''}</td>
                      <td className="whitespace-nowrap text-right">
                        {s.active && (
                          <>
                            {can('supply.manage') && (
                              <Button size="xs" variant="outline" onClick={() => setMove({ s, kind: 'in' })}>
                                {t('Nhập')}
                              </Button>
                            )}{' '}
                            <Button size="xs" variant="outline" onClick={() => setMove({ s, kind: 'out' })}>
                              {t('Xuất dùng')}
                            </Button>{' '}
                            {can('supply.manage') && (
                              <Button size="xs" variant="ghost" onClick={() => setMove({ s, kind: 'adjust' })}>
                                {t('Kiểm kê')}
                              </Button>
                            )}
                          </>
                        )}
                        {can('supply.manage') && (
                          <Button size="xs" variant="ghost" onClick={() => setEdit(s)} aria-label={t('Sửa')}>
                            <Pencil size={14} />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
      <div data-tour="supplies-moves" className="mt-4">
        <Card title={t('Nhập xuất gần đây')}>
          {!moves.data ? (
            <Loading />
          ) : moves.data.length === 0 ? (
            <p className="text-sm text-slate-400">{t('Chưa có.')}</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {moves.data.slice(0, 50).map((m) => (
                <li key={m.id} className="flex gap-3 py-1.5">
                  <span className="w-32 shrink-0 text-xs text-slate-500">{fmtDateTime(m.createdAt)}</span>
                  <Badge color={m.kind === 'in' ? 'emerald' : m.kind === 'out' ? 'blue' : 'violet'}>{t(KIND_LABEL[m.kind])}</Badge>
                  <span className="flex-1">
                    {m.supplyName} <b>{m.qty > 0 ? `+${fmtNum(m.qty)}` : fmtNum(m.qty)}</b>
                    {m.note && <span className="text-slate-500"> · {m.note}</span>}
                  </span>
                  <span className="text-xs text-slate-500">{m.userName}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {edit && <EditDialog s={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {move && <MoveDialog s={move.s} kind={move.kind} onClose={() => setMove(null)} />}
    </div>
  );
}

function EditDialog({ s, onClose }: { s: SupplyDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(s?.name ?? '');
  const [unit, setUnit] = useState(s?.unit ?? 'lít');
  const [minStock, setMinStock] = useState(s?.minStock ?? 0);
  const [active, setActive] = useState(s?.active ?? true);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = { name, unit, minStock, active };
      if (s) await api.put(`/supplies/${s.id}`, body);
      else await api.post('/supplies', body);
      void qc.invalidateQueries({ queryKey: ['supplies'] });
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
      title={s ? t('Sửa vật tư') : t('Thêm vật tư')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!name.trim() || !unit.trim()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('Tên')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Đơn vị')} hint={t('Ví dụ lít, chai, cái')}>
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} />
          </Field>
          <Field label={t('Mức tối thiểu')}>
            <Input type="number" min={0} value={minStock} onChange={(e) => setMinStock(Math.max(0, Number(e.target.value) || 0))} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={active} onChange={setActive} label={t('Đang dùng')} />
          <span>{t('Đang dùng')}</span>
        </label>
      </div>
    </Modal>
  );
}

function MoveDialog({ s, kind, onClose }: { s: SupplyDto; kind: SupplyMoveKind; onClose: () => void }) {
  const qc = useQueryClient();
  const [qty, setQty] = useState(kind === 'adjust' ? s.stock : 0);
  const [unitCost, setUnitCost] = useState(s.lastCost);
  const [recordExpense, setRecordExpense] = useState(true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.post(`/supplies/${s.id}/moves`, { kind, qty, unitCost: kind === 'in' ? unitCost : 0, recordExpense: kind === 'in' && recordExpense, note });
      toast(t('Đã lưu'));
      void qc.invalidateQueries({ queryKey: ['supplies'] });
      void qc.invalidateQueries({ queryKey: ['supply-moves'] });
      void qc.invalidateQueries({ queryKey: ['cash'] });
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
      title={`${t(KIND_LABEL[kind])} · ${s.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={(kind !== 'adjust' && qty <= 0) || (kind === 'adjust' && !note.trim())}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-500">{t('Tồn hiện tại: {n} {u}', { n: fmtNum(s.stock), u: s.unit })}</p>
        <Field label={kind === 'adjust' ? t('Số tồn đếm được ({u})', { u: s.unit }) : t('Số lượng ({u})', { u: s.unit })}>
          <Input type="number" min={0} value={qty || (kind === 'adjust' ? 0 : '')} onChange={(e) => setQty(Math.max(0, Number(e.target.value) || 0))} autoFocus />
        </Field>
        {kind === 'in' && (
          <>
            <Field label={t('Đơn giá nhập (đồng)')} hint={unitCost && qty ? t('Thành tiền {n}', { n: fmtVnd(unitCost * qty) }) : undefined}>
              <Input type="number" min={0} step={1000} value={unitCost || ''} onChange={(e) => setUnitCost(Math.max(0, Number(e.target.value) || 0))} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={recordExpense} onChange={setRecordExpense} label={t('Ghi phiếu chi Vật tư vào sổ quỹ (trả tiền mặt)')} />
              <span>{t('Ghi phiếu chi Vật tư vào sổ quỹ (trả tiền mặt)')}</span>
            </label>
          </>
        )}
        <Field label={kind === 'adjust' ? t('Lý do kiểm kê (bắt buộc)') : t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
