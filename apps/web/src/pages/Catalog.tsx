// SPDX-License-Identifier: GPL-3.0-or-later
// Cài đặt: gói dịch vụ với giá theo loại xe (BR-03), khoang / cầu rửa (BR-10).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { VEHICLE_TYPES, VEHICLE_TYPE_LABELS, type BayDto, type ServiceDto, type VehicleType } from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtVnd } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { Button, Card, Field, Input, Loading, Modal, Select, Switch, cx } from '../components/ui.tsx';

const SHORT: Record<VehicleType, string> = { moto: 'Xe máy', car4: '4 chỗ', car7: '7 chỗ', large: 'Xe lớn' };

function useSave(after: () => void) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      toast(t('Đã lưu'));
      after();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

const Footer = ({ onClose, onSave, busy }: { onClose: () => void; onSave: () => void; busy: boolean }) => (
  <>
    <Button variant="ghost" onClick={onClose}>
      {t('Hủy')}
    </Button>
    <Button onClick={onSave} loading={busy}>
      {t('Lưu')}
    </Button>
  </>
);

// ---------- dịch vụ
export function ServicesTab() {
  const q = useQuery({ queryKey: ['services'], queryFn: () => api.get<ServiceDto[]>('/services') });
  const qc = useQueryClient();
  const [edit, setEdit] = useState<ServiceDto | 'new' | null>(null);
  // Bật/tắt nhanh: đổi ngay trên màn hình rồi lưu; lỗi thì trả lại như cũ
  const toggle = async (s: ServiceDto, active: boolean) => {
    qc.setQueryData<ServiceDto[]>(['services'], (old) => old?.map((x) => (x.id === s.id ? { ...x, active } : x)));
    try {
      const { id: _id, ...body } = s;
      await api.put(`/services/${s.id}`, { ...body, active });
      toast(active ? t('Đã bật {name}', { name: s.name }) : t('Đã tắt {name}, không hiện trên màn nhận xe', { name: s.name }));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
    void qc.invalidateQueries({ queryKey: ['services'] });
    void qc.invalidateQueries({ queryKey: ['services-popular'] });
  };
  if (!q.data) return <Loading />;
  const byGroup = new Map<string, ServiceDto[]>();
  // Giữ nguyên chỗ khi bật/tắt (máy chủ xếp dịch vụ tắt xuống cuối)
  const sorted = [...q.data].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'vi'));
  for (const x of sorted) byGroup.set(x.groupName, [...(byGroup.get(x.groupName) ?? []), x]);
  const groups = [...byGroup.entries()];
  return (
    <div className="space-y-4">
    <Card title={t('Gói dịch vụ & giá theo loại xe')} actions={<Button data-tour="services-add" onClick={() => setEdit('new')}>{t('+ Thêm gói')}</Button>}>
      <p className="mb-3 text-sm text-slate-500">
        {t('Gói hiện trên màn nhận xe theo đúng loại xe; loại xe để trống giá thì gói không áp dụng. Hoa hồng chia cho nhóm thợ làm xe.')}{' '}
        {t('Công tắc bên phải: tắt dịch vụ không còn làm, phiếu cũ vẫn giữ.')}
      </p>
      {q.data.length === 0 ? (
        <p className="text-sm text-slate-500">{t('Chưa có gói dịch vụ nào.')}</p>
      ) : (
        // Màn rộng: mỗi nhóm một cột
        <div className="grid items-start gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {groups.map(([g, list]) => (
            <div key={g} className="rounded-lg border border-slate-200">
              <div className="border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-600">
                {g || t('Khác')} <span className="font-normal text-slate-400">· {list.length}</span>
              </div>
              <div className="divide-y divide-slate-100">
                {list.map((s) => (
                  <div key={s.id} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50">
                    <button className={cx('flex min-w-0 flex-1 items-center gap-3 text-left', !s.active && 'opacity-50')} onClick={() => setEdit(s)}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{s.name}</span>
                        <span className="block text-xs text-slate-500">
                          {VEHICLE_TYPES.filter((v) => s.prices[v] != null)
                            .map((v) => `${t(SHORT[v])} ${fmtVnd(s.prices[v]!)}`)
                            .join(' · ')}
                        </span>
                      </span>
                      <span className="text-right text-xs text-slate-500">
                        {s.minutes}′ · {s.commissionKind === 'percent' ? `${s.commissionValue}%` : fmtVnd(s.commissionValue)}
                      </span>
                    </button>
                    <Switch checked={s.active} onChange={(v) => void toggle(s, v)} label={s.active ? t('Đang bán, bấm để tắt') : t('Đã tắt, bấm để bật')} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {edit && <ServiceDialog s={edit === 'new' ? null : edit} groups={[...new Set(q.data.map((x) => x.groupName).filter(Boolean))]} onClose={() => setEdit(null)} />}
    </Card>
    <BaysCard />
    </div>
  );
}

function ServiceDialog({ s, groups, onClose }: { s: ServiceDto | null; groups: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: s?.name ?? '',
    groupName: s?.groupName ?? '',
    prices: s?.prices ?? { moto: null, car4: null, car7: null, large: null },
    minutes: s?.minutes ?? 30,
    commissionKind: s?.commissionKind ?? 'percent',
    commissionValue: s?.commissionValue ?? 0,
    sort: s?.sort ?? 0,
    active: s?.active ?? true,
  });
  const { busy, run } = useSave(() => {
    void qc.invalidateQueries({ queryKey: ['services'] });
    onClose();
  });
  const save = () => run(() => (s ? api.put(`/services/${s.id}`, f) : api.post('/services', f)));
  const num = (v: string) => Math.max(0, Number(v) || 0);
  return (
    <Modal open onClose={onClose} title={s ? t('Sửa gói dịch vụ') : t('Thêm gói dịch vụ')} footer={<Footer onClose={onClose} onSave={save} busy={busy} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tên gói')} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </Field>
        <Field label={t('Nhóm')} hint={t('Ví dụ: Rửa, Nội thất, Phủ bóng')}>
          <Input value={f.groupName} list="sv-groups" onChange={(e) => setF({ ...f, groupName: e.target.value })} />
          <datalist id="sv-groups">
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </Field>
        <Field label={t('Thời gian làm (phút)')} hint={t('Dùng để ước tính giờ giao xe')}>
          <Input type="number" min={1} value={f.minutes} onChange={(e) => setF({ ...f, minutes: Math.max(1, num(e.target.value)) })} />
        </Field>
        <div className="sm:col-span-2">
          <div className="mb-1 text-sm font-medium text-slate-700">{t('Giá theo loại xe (đồng), để trống nếu không làm loại xe đó')}</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {VEHICLE_TYPES.map((v) => (
              <Field key={v} label={t(VEHICLE_TYPE_LABELS[v])}>
                <Input
                  type="number"
                  min={0}
                  step={1000}
                  value={f.prices[v] ?? ''}
                  onChange={(e) => setF({ ...f, prices: { ...f.prices, [v]: e.target.value === '' ? null : num(e.target.value) } })}
                />
              </Field>
            ))}
          </div>
        </div>
        <Field label={t('Cách tính hoa hồng')}>
          <Select value={f.commissionKind} onChange={(e) => setF({ ...f, commissionKind: e.target.value as 'percent' | 'fixed' })}>
            <option value="percent">{t('Phần trăm tiền dịch vụ')}</option>
            <option value="fixed">{t('Số tiền cố định mỗi lần')}</option>
          </Select>
        </Field>
        <Field label={f.commissionKind === 'percent' ? t('Phần trăm (%)') : t('Số tiền (đồng)')}>
          <Input type="number" min={0} value={f.commissionValue} onChange={(e) => setF({ ...f, commissionValue: num(e.target.value) })} />
        </Field>
        <Field label={t('Thứ tự hiển thị')}>
          <Input type="number" min={0} value={f.sort} onChange={(e) => setF({ ...f, sort: num(e.target.value) })} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {t('Đang dùng')}
        </label>
      </div>
    </Modal>
  );
}

// ---------- khoang / cầu rửa
function BaysCard() {
  const q = useQuery({ queryKey: ['bays'], queryFn: () => api.get<BayDto[]>('/bays') });
  const [edit, setEdit] = useState<BayDto | 'new' | null>(null);
  return (
    <Card title={t('Khoang / cầu rửa')} actions={<Button data-tour="bays-add" onClick={() => setEdit('new')}>{t('+ Thêm khoang')}</Button>}>
      <p className="mb-3 text-sm text-slate-500">{t('Mỗi khoang chỉ rửa một xe một lúc. Khoang đang có xe thì không tắt được.')}</p>
      {!q.data ? (
        <Loading />
      ) : q.data.length === 0 ? (
        <p className="text-sm text-slate-500">{t('Chưa có khoang nào.')}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {q.data.map((b) => (
            <button key={b.id} onClick={() => setEdit(b)} className={cx('rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium hover:border-brand-300', !b.active && 'opacity-50')}>
              {b.name}
            </button>
          ))}
        </div>
      )}
      {edit && <BayDialog b={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </Card>
  );
}

function BayDialog({ b, onClose }: { b: BayDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: b?.name ?? '', sort: b?.sort ?? 0, active: b?.active ?? true });
  const { busy, run } = useSave(() => {
    void qc.invalidateQueries({ queryKey: ['bays'] });
    void qc.invalidateQueries({ queryKey: ['queue'] });
    onClose();
  });
  const save = () => run(() => (b ? api.put(`/bays/${b.id}`, f) : api.post('/bays', f)));
  return (
    <Modal open onClose={onClose} title={b ? t('Sửa khoang') : t('Thêm khoang')} footer={<Footer onClose={onClose} onSave={save} busy={busy} />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tên khoang')} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        </Field>
        <Field label={t('Thứ tự hiển thị')}>
          <Input type="number" min={0} value={f.sort} onChange={(e) => setF({ ...f, sort: Math.max(0, Number(e.target.value) || 0) })} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> {t('Đang dùng')}
        </label>
      </div>
    </Modal>
  );
}
