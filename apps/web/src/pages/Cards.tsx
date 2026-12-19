// SPDX-License-Identifier: GPL-3.0-or-later
// Thẻ rửa trả trước theo biển số: bán thẻ lượt / thẻ tháng, theo dõi hạn và lượt còn, hủy có hoàn tiền (BR-40 đến BR-45).
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Plus, Search } from 'lucide-react';
import {
  CARD_KINDS,
  CARD_KIND_LABELS,
  PAY_METHODS,
  PAY_METHOD_LABELS,
  VEHICLE_TYPES,
  VEHICLE_TYPE_LABELS,
  addDays,
  isValidPlate,
  type CardKind,
  type PayMethod,
  type VehicleType,
  type WashCardDto,
} from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtVnd, todayIso } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { useServices } from '../lib/carwash.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs } from '../components/ui.tsx';

type Filter = 'active' | 'expiring' | 'expired' | 'all';

export default function Cards() {
  const can = useApp((s) => s.can);
  const [filter, setFilter] = useState<Filter>('active');
  const [q, setQ] = useState('');
  const [selling, setSelling] = useState(false);
  const [view, setView] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['cards', filter, q], queryFn: () => api.get<WashCardDto[]>(`/cards?filter=${filter}&q=${encodeURIComponent(q)}`) });
  const today = todayIso();
  return (
    <div>
      <PageHeader
        title={t('Thẻ rửa')}
        subtitle={t('Thẻ trả trước gắn biển số: trừ lượt khi giao xe, mỗi phiếu trừ một lần.')}
        actions={
          can('card.sell') && (
            <Button data-tour="cards-sell" onClick={() => setSelling(true)}>
              <Plus size={16} /> {t('Bán thẻ')}
            </Button>
          )
        }
      />
      <div data-tour="cards-tabs">
      <Tabs
        value={filter}
        onChange={setFilter}
        items={[
          { id: 'active', label: t('Còn hiệu lực') },
          { id: 'expiring', label: t('Sắp hết hạn, hết lượt') },
          { id: 'expired', label: t('Hết hạn, đã hủy') },
          { id: 'all', label: t('Tất cả') },
        ]}
      />
      </div>
      <div className="relative mb-4 w-72">
        <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Biển số hoặc mã thẻ…')} className="pl-8" />
      </div>
      {!list.data ? (
        <Loading />
      ) : list.data.length === 0 ? (
        <Empty icon={<CreditCard size={32} />} title={t('Không có thẻ nào')} />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500">
                <tr>
                  <th className="py-1 pr-3">{t('Mã')}</th>
                  <th className="pr-3">{t('Biển số')}</th>
                  <th className="pr-3">{t('Gói')}</th>
                  <th className="pr-3">{t('Loại')}</th>
                  <th className="pr-3">{t('Còn')}</th>
                  <th className="pr-3">{t('Hạn')}</th>
                  <th className="pr-3 text-right">{t('Giá bán')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.data.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setView(c.id)}>
                    <td className="py-2 pr-3 font-mono text-xs">{c.code}</td>
                    <td className="pr-3 font-mono font-semibold">{c.plate}</td>
                    <td className="pr-3">{c.serviceName}</td>
                    <td className="pr-3">{t(CARD_KIND_LABELS[c.kind])}</td>
                    <td className="pr-3">{c.status === 'cancelled' ? <Badge color="red">{t('Đã hủy')}</Badge> : c.kind === 'visits' ? t('{n}/{m} lượt', { n: c.visitsLeft, m: c.visitsTotal }) : c.usedToday ? t('hôm nay đã dùng') : '∞'}</td>
                    <td className="pr-3">
                      <span className={c.validTo < today ? 'text-red-600' : c.validTo <= addDays(today, 7) ? 'font-semibold text-amber-700' : ''}>{fmtDate(c.validTo)}</span>
                    </td>
                    <td className="pr-3 text-right">{fmtVnd(c.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {selling && <SellDialog onClose={() => setSelling(false)} />}
      {view && <CardView id={view} onClose={() => setView(null)} />}
    </div>
  );
}

function SellDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const services = useServices();
  const [key] = useState(newKey);
  const [plate, setPlate] = useState('');
  const [type, setType] = useState<VehicleType>('car4');
  const [serviceId, setServiceId] = useState('');
  const [kind, setKind] = useState<CardKind>('visits');
  const [visits, setVisits] = useState(10);
  const [validFrom, setValidFrom] = useState(todayIso());
  const [validTo, setValidTo] = useState(addDays(todayIso(), 90));
  const [price, setPrice] = useState(0);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const list = (services.data ?? []).filter((s) => s.active && s.prices[type] !== null);
  const svc = list.find((s) => s.id === serviceId);
  const unit = svc?.prices[type] ?? 0;
  const ok = isValidPlate(plate) && !!svc && price > 0 && validFrom <= validTo;
  const save = async () => {
    setBusy(true);
    try {
      const c = await api.post<WashCardDto>('/cards', { clientKey: key, plate, vehicleType: type, serviceId, kind, visits, validFrom, validTo, price, method, note });
      toast(t('Đã bán thẻ {code} cho xe {plate}', { code: c.code, plate: c.plate }));
      void qc.invalidateQueries({ queryKey: ['cards'] });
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
      title={t('Bán thẻ rửa')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!ok}>
            {t('Thu {n}', { n: fmtVnd(price) })}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Biển số')}>
            <Input value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} className="font-mono" autoFocus />
          </Field>
          <Field label={t('Loại xe')}>
            <Select value={type} onChange={(e) => setType(e.target.value as VehicleType)}>
              {VEHICLE_TYPES.map((v) => (
                <option key={v} value={v}>
                  {t(VEHICLE_TYPE_LABELS[v])}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t('Gói áp dụng')}>
          <Select
            value={serviceId}
            onChange={(e) => {
              setServiceId(e.target.value);
              const s = list.find((x) => x.id === e.target.value);
              if (s && kind === 'visits') setPrice((s.prices[type] ?? 0) * visits);
            }}
          >
            <option value="">{t('Chọn gói')}</option>
            {list.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {fmtVnd(s.prices[type] ?? 0)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Loại thẻ')}>
            <Select value={kind} onChange={(e) => setKind(e.target.value as CardKind)}>
              {CARD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(CARD_KIND_LABELS[k])}
                </option>
              ))}
            </Select>
          </Field>
          {kind === 'visits' ? (
            <Field label={t('Số lượt')}>
              <Input
                type="number"
                min={1}
                max={200}
                value={visits}
                onChange={(e) => {
                  const v = Math.max(1, Math.min(200, Number(e.target.value) || 1));
                  setVisits(v);
                  if (unit) setPrice(unit * v);
                }}
              />
            </Field>
          ) : (
            <p className="self-end pb-2 text-xs text-slate-500">{t('Không giới hạn lượt trong thời hạn, tối đa một lượt mỗi ngày.')}</p>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Từ ngày')}>
            <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
          </Field>
          <Field label={t('Hết hạn')}>
            <Input type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Giá bán (đồng)')} hint={kind === 'visits' && unit ? t('Giá lẻ {n}', { n: fmtVnd(unit * visits) }) : undefined}>
            <Input type="number" min={0} step={1000} value={price || ''} onChange={(e) => setPrice(Math.max(0, Number(e.target.value) || 0))} />
          </Field>
          <Field label={t('Thu bằng')}>
            <Select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
              {PAY_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t(PAY_METHOD_LABELS[m])}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function CardView({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['card', id], queryFn: () => api.get<WashCardDto>(`/cards/${id}`) });
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState(0);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [busy, setBusy] = useState(false);
  const c = q.data;
  const doCancel = async () => {
    setBusy(true);
    try {
      await api.post(`/cards/${id}/cancel`, { reason, refund, method });
      toast(t('Đã hủy thẻ'));
      void qc.invalidateQueries({ queryKey: ['cards'] });
      void qc.invalidateQueries({ queryKey: ['card', id] });
      setCancelling(false);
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
      title={c ? t('Thẻ {code}', { code: c.code }) : t('Thẻ rửa')}
      footer={
        cancelling ? (
          <>
            <Button variant="ghost" onClick={() => setCancelling(false)}>
              {t('Thôi')}
            </Button>
            <Button variant="danger" onClick={doCancel} loading={busy} disabled={!reason.trim()}>
              {t('Xác nhận hủy')}
            </Button>
          </>
        ) : (
          <>
            {c?.status === 'active' && can('card.manage') && (
              <Button variant="outline" className="mr-auto text-red-700" onClick={() => setCancelling(true)}>
                {t('Hủy thẻ')}
              </Button>
            )}
            <Button onClick={onClose}>{t('Đóng')}</Button>
          </>
        )
      }
    >
      {!c ? (
        <Loading />
      ) : (
        <div className="space-y-3 text-sm">
          <dl className="grid grid-cols-[120px_1fr] gap-y-1">
            <dt className="text-slate-500">{t('Biển số')}</dt>
            <dd className="font-mono font-semibold">{c.plate}</dd>
            <dt className="text-slate-500">{t('Gói')}</dt>
            <dd>
              {c.serviceName} · {t(VEHICLE_TYPE_LABELS[c.vehicleType])}
            </dd>
            <dt className="text-slate-500">{t('Loại thẻ')}</dt>
            <dd>{c.kind === 'visits' ? t('{n}/{m} lượt', { n: c.visitsLeft, m: c.visitsTotal }) : t(CARD_KIND_LABELS[c.kind])}</dd>
            <dt className="text-slate-500">{t('Thời hạn')}</dt>
            <dd>
              {fmtDate(c.validFrom)} → {fmtDate(c.validTo)}
            </dd>
            <dt className="text-slate-500">{t('Giá bán')}</dt>
            <dd>
              {fmtVnd(c.price)} · {t(PAY_METHOD_LABELS[c.method])}
            </dd>
            <dt className="text-slate-500">{t('Người bán')}</dt>
            <dd>
              {c.soldBy} · {fmtDateTime(c.soldAt)}
            </dd>
            {c.status === 'cancelled' && (
              <>
                <dt className="text-slate-500">{t('Đã hủy')}</dt>
                <dd className="text-red-700">
                  {c.cancelReason} {c.refund > 0 && `· ${t('hoàn {n}', { n: fmtVnd(c.refund) })}`}
                </dd>
              </>
            )}
          </dl>
          <div>
            <h4 className="mb-1 font-semibold text-slate-600">{t('Lịch sử dùng')}</h4>
            {(c.uses ?? []).length === 0 ? (
              <p className="text-slate-400">{t('Chưa dùng lần nào.')}</p>
            ) : (
              <ul className="space-y-0.5">
                {c.uses!.map((u) => (
                  <li key={u.ticketId}>
                    {fmtDate(u.day)} ·{' '}
                    <Link to={`/tickets/${u.ticketId}`} className="font-mono text-brand-700 hover:underline">
                      {u.ticketCode}
                    </Link>{' '}
                    · {t('{n} lượt', { n: u.qty })}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {cancelling && (
            <div className="space-y-2 rounded-lg bg-red-50 p-3">
              <Field label={t('Lý do hủy (bắt buộc)')}>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label={t('Hoàn cho khách (đồng)')}>
                  <Input type="number" min={0} max={c.price} step={1000} value={refund || ''} onChange={(e) => setRefund(Math.max(0, Math.min(c.price, Number(e.target.value) || 0)))} />
                </Field>
                <Field label={t('Hoàn bằng')}>
                  <Select value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
                    {PAY_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {t(PAY_METHOD_LABELS[m])}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
