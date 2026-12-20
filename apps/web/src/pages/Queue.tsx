// SPDX-License-Identifier: GPL-3.0-or-later
// Hàng chờ xe theo biển số: Chờ rửa → Đang làm (theo khoang) → Kiểm tra → Chờ giao (docs/02-dac-ta.md BR-10 đến BR-17).
// Nhận xe ngay trên màn này; bấm vào xe để xem phiếu, thêm phát sinh, giao xe thu tiền.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Camera, Car, CheckCircle2, Clock, Megaphone, MonitorPlay, Play, Plus, RotateCcw, Search, Trash2, Wrench, X } from 'lucide-react';
import {
  VEHICLE_TYPES,
  VEHICLE_TYPE_LABELS,
  isValidPlate,
  normalizePlate,
  type QueueDto,
  type ServiceDto,
  type ShopDto,
  type TicketDto,
  type VehicleLookupDto,
  type VehicleType,
} from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtVnd, todayIso } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { compressImage, fold, hhmm, minutesSince, useQueue, useServices } from '../lib/carwash.ts';
import { printUrl } from '../lib/print.ts';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Textarea, TimeInput, cx } from '../components/ui.tsx';
import { ReasonDialog, TeamDialog } from '../components/CarwashDialogs.tsx';
import { RotationPanel } from './Rotation.tsx';

export default function Queue() {
  const can = useApp((s) => s.can);
  const q = useQueue();
  const nav = useNavigate();
  const [receiving, setReceiving] = useState(false);
  const [find, setFind] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(i);
  }, []);
  const d = q.data;
  const all = useMemo(() => (d ? [...d.waiting, ...d.washing, ...d.checking, ...d.ready] : []), [d]);
  const k = normalizePlate(find);
  const match = (x: TicketDto) => !k || x.plateKey.includes(k) || fold(x.customerName ?? '').includes(fold(find));
  const go = () => {
    const hit = all.filter(match);
    if (hit.length === 1) nav(`/tickets/${hit[0]!.id}`);
  };
  return (
    <div>
      <PageHeader
        title={t('Hàng chờ xe')}
        subtitle={d ? t('{n} xe trong tiệm · xe mới chờ khoảng {m} phút', { n: all.length, m: d.waitMinutes }) : undefined}
        actions={
          <>
            <div data-tour="queue-search" className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <Input value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} placeholder={t('Tìm biển số…')} className="h-10 w-44! pl-8" />
            </div>
            <Link data-tour="queue-tv" to="/board" target="_blank" className="inline-flex h-10 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50">
              <MonitorPlay size={16} /> {t('Màn hình TV')}
            </Link>
            {can('ticket.create') && (
              <Button data-tour="queue-receive" onClick={() => setReceiving(true)} className="h-12 px-6 text-base">
                <Plus size={18} /> {t('Nhận xe')}
              </Button>
            )}
          </>
        }
      />
      {/* Khung data-tour có ngay từ lúc vào màn: bấm ❓ khi hàng chờ đang tải không làm mất bước của tour */}
      <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <div data-tour="queue-bays">{d ? <BayStrip d={d} /> : <Loading />}</div>
          <div data-tour="queue-lanes" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {d && (
              <>
                <Lane title={t('Chờ rửa')} color="slate" list={d.waiting.filter(match)} now={now} />
                <Lane title={t('Đang làm')} color="blue" list={d.washing.filter(match)} now={now} />
                <Lane title={t('Kiểm tra')} color="violet" list={d.checking.filter(match)} now={now} />
                <Lane title={t('Chờ giao')} color="emerald" list={d.ready.filter(match)} now={now} />
              </>
            )}
          </div>
          {d && <Delivered list={d.deliveredToday.filter(match)} />}
        </div>
        <div data-tour="queue-staff" className="2xl:sticky 2xl:top-0">
          <RotationPanel compact />
        </div>
      </div>
      {receiving && <ReceiveDialog onClose={() => setReceiving(false)} waitMinutes={d?.waitMinutes ?? 0} />}
    </div>
  );
}

function BayStrip({ d }: { d: QueueDto }) {
  if (!d.bays.length) return <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{t('Chưa có khoang rửa. Chủ tiệm thêm ở Cài đặt → Gói và khoang.')}</div>;
  return (
    <div className="flex flex-wrap gap-2">
      {d.bays.map((b) => (
        <Link
          key={b.id}
          to={b.ticketId ? `/tickets/${b.ticketId}` : '#'}
          className={cx('min-w-32 rounded-lg border px-3 py-2 text-sm', b.ticketId ? 'border-blue-200 bg-blue-50' : 'border-emerald-200 bg-emerald-50')}
        >
          <div className="font-semibold text-slate-800">{b.name}</div>
          <div className={cx('text-xs', b.ticketId ? 'font-mono font-semibold text-blue-800' : 'text-emerald-700')}>{b.plate ?? t('Trống')}</div>
        </Link>
      ))}
    </div>
  );
}

const LANE_BG: Record<string, string> = { slate: 'bg-slate-100', blue: 'bg-blue-50', violet: 'bg-violet-50', emerald: 'bg-emerald-50' };

function Lane({ title, color, list, now }: { title: string; color: string; list: TicketDto[]; now: number }) {
  return (
    <section className={cx('rounded-xl p-2', LANE_BG[color])}>
      <h3 className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold text-slate-700">
        {title} <Badge color={color}>{list.length}</Badge>
      </h3>
      <div className="space-y-2">
        {list.length === 0 && <p className="px-1 py-3 text-center text-xs text-slate-400">{t('Không có xe')}</p>}
        {list.map((x) => (
          <TicketCard key={x.id} tk={x} now={now} />
        ))}
      </div>
    </section>
  );
}

function TicketCard({ tk, now }: { tk: TicketDto; now: number }) {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const nav = useNavigate();
  const [dialog, setDialog] = useState<'start' | 'rework' | null>(null);
  const [busy, setBusy] = useState(false);
  const late = tk.expectedAt && tk.status !== 'ready' && now > tk.expectedAt;
  const act = async (path: string, msg: string, body: unknown = {}) => {
    setBusy(true);
    try {
      await api.post(`/tickets/${tk.id}/${path}`, body);
      toast(msg);
      void qc.invalidateQueries({ queryKey: ['queue'] });
      void qc.invalidateQueries({ queryKey: ['rotation'] });
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const since = tk.status === 'waiting' ? tk.receivedAt : tk.status === 'ready' ? tk.readyAt : tk.startedAt;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2.5 shadow-sm">
      <button type="button" className="block w-full text-left" onClick={() => nav(`/tickets/${tk.id}`)}>
        <div className="flex items-start gap-2">
          <span className="font-mono text-lg font-bold tracking-wide text-slate-900">{tk.plate}</span>
          {tk.priority && <Badge color="amber">{t('Ưu tiên')}</Badge>}
          <span className="ml-auto flex items-center gap-1 text-xs text-slate-500" title={t('Thời gian ở bước này')}>
            <Clock size={12} /> {minutesSince(since, now)}′
          </span>
        </div>
        <div className="text-xs text-slate-500">
          {t(VEHICLE_TYPE_LABELS[tk.vehicleType])}
          {tk.vehicleNote && ` · ${tk.vehicleNote}`}
        </div>
        <div className="mt-1 text-sm text-slate-700">{tk.lines.map((l) => (l.qty > 1 ? `${l.name} ×${l.qty}` : l.name)).join(', ')}</div>
        {(tk.bayName || tk.team.length > 0) && (
          <div className="mt-1 text-xs text-blue-800">
            {tk.bayName}
            {tk.team.length > 0 && ` · ${tk.team.map((m) => m.name).join(', ')}`}
          </div>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs">
          {tk.status !== 'ready' && tk.expectedAt && <span className={cx(late ? 'font-semibold text-red-600' : 'text-slate-500')}>{t('Hẹn {time}', { time: hhmm(tk.expectedAt) })}</span>}
          {tk.reworkCount > 0 && <span className="text-amber-700">{t('Làm lại {n}', { n: tk.reworkCount })}</span>}
          {tk.callCount > 0 && <span className="text-emerald-700">{t('Đã gọi {n} lần', { n: tk.callCount })}</span>}
          <span className="ml-auto font-semibold text-slate-800">{fmtVnd(tk.total)}</span>
        </div>
      </button>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {/* BR-80: thợ rửa cũng bắt đầu được xe mình làm */}
        {tk.status === 'waiting' && (can('ticket.create') || can('ticket.progress')) && (
          <Button size="sm" onClick={() => setDialog('start')}>
            <Play size={14} /> {t('Bắt đầu')}
          </Button>
        )}
        {tk.status === 'washing' && can('ticket.progress') && (
          <Button size="sm" loading={busy} onClick={() => void act('finish', t('Xe {plate} xong rửa', { plate: tk.plate }))}>
            <Wrench size={14} /> {t('Xong rửa')}
          </Button>
        )}
        {tk.status === 'checking' && can('ticket.check') && (
          <>
            <Button size="sm" loading={busy} onClick={() => void act('pass', t('Xe {plate} chờ giao', { plate: tk.plate }))}>
              <CheckCircle2 size={14} /> {t('Đạt')}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setDialog('rework')}>
              <RotateCcw size={14} /> {t('Làm lại')}
            </Button>
          </>
        )}
        {tk.status === 'ready' && can('ticket.create') && (
          <Button size="sm" variant="outline" loading={busy} onClick={() => void act('call', t('Đã gọi khách xe {plate}', { plate: tk.plate }))}>
            <Megaphone size={14} /> {t('Gọi khách')}
          </Button>
        )}
        {tk.status === 'ready' && can('ticket.deliver') && (
          <Button size="sm" onClick={() => nav(`/tickets/${tk.id}?deliver=1`)}>
            <Car size={14} /> {t('Giao xe')}
          </Button>
        )}
      </div>
      {dialog === 'start' && <TeamDialog tk={tk} mode="start" onClose={() => setDialog(null)} />}
      {dialog === 'rework' && (
        <ReasonDialog
          title={t('Làm lại xe {plate}', { plate: tk.plate })}
          label={t('Chưa đạt ở đâu (bắt buộc)')}
          confirm={t('Làm lại')}
          onSubmit={(reason) => act('rework', t('Xe {plate} quay lại làm', { plate: tk.plate }), { reason })}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

function Delivered({ list }: { list: TicketDto[] }) {
  if (!list.length) return null;
  return (
    <Card title={t('Đã giao hôm nay ({n})', { n: list.length })}>
      <div className="flex flex-wrap gap-2">
        {list.map((x) => (
          <Link key={x.id} to={`/tickets/${x.id}`} className="rounded-md border border-slate-200 px-2 py-1 text-sm hover:bg-slate-50">
            <span className="font-mono font-semibold">{x.plate}</span> <span className="text-xs text-slate-500">{hhmm(x.deliveredAt)}</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}

// ---------- nhận xe (BR-01 đến BR-07)
interface Line {
  serviceId: string;
  qty: number;
}

function ReceiveDialog({ onClose, waitMinutes }: { onClose: () => void; waitMinutes: number }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const services = useServices();
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const [key] = useState(newKey);
  const [plate, setPlate] = useState('');
  const [type, setType] = useState<VehicleType>('car4');
  const [lines, setLines] = useState<Line[]>([]);
  const [vehicleNote, setVehicleNote] = useState('');
  const [condition, setCondition] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [eta, setEta] = useState<string>('');
  const [svcQ, setSvcQ] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Gõ biển số: nhận ra xe quen (BR-07)
  const pk = normalizePlate(plate);
  const [lookKey, setLookKey] = useState('');
  useEffect(() => {
    const h = setTimeout(() => setLookKey(pk.length >= 4 ? pk : ''), 300);
    return () => clearTimeout(h);
  }, [pk]);
  const look = useQuery({ queryKey: ['vehicle', lookKey], queryFn: () => api.get<VehicleLookupDto>(`/vehicles/lookup?plate=${encodeURIComponent(lookKey)}`), enabled: !!lookKey });
  const applied = useRef('');
  useEffect(() => {
    const v = look.data?.vehicle;
    if (!v || applied.current === v.plateKey) return;
    applied.current = v.plateKey;
    setType(v.vehicleType);
    if (v.note) setVehicleNote(v.note);
    if (v.customerId) {
      setCustomerId(v.customerId);
      setName(v.customerName ?? '');
      setPhone(v.customerPhone ?? '');
    }
  }, [look.data]);

  const svcById = useMemo(() => new Map((services.data ?? []).map((s) => [s.id, s])), [services.data]);
  const active = (services.data ?? []).filter((s) => s.active);
  const shown = svcQ.trim() ? active.filter((s) => fold(`${s.name} ${s.groupName}`).includes(fold(svcQ.trim()))) : active;
  const priceOf = (s: ServiceDto) => s.prices[type];
  const valid = lines.filter((l) => svcById.get(l.serviceId) && priceOf(svcById.get(l.serviceId)!) !== null);
  const total = valid.reduce((a, l) => a + (priceOf(svcById.get(l.serviceId)!) ?? 0) * l.qty, 0);
  const minutes = valid.reduce((a, l) => a + (svcById.get(l.serviceId)?.minutes ?? 0) * l.qty, 0);
  const autoEta = Date.now() + (waitMinutes + minutes) * 60_000;
  const etaMs = eta ? new Date(`${todayIso()}T${eta}`).getTime() : null;
  const add = (s: ServiceDto) => setLines((ls) => (ls.some((l) => l.serviceId === s.id) ? ls.map((l) => (l.serviceId === s.id ? { ...l, qty: l.qty + 1 } : l)) : [...ls, { serviceId: s.id, qty: 1 }]));
  const missing = !isValidPlate(plate)
    ? t('Nhập biển số')
    : look.data?.openTicket
      ? t('Xe này đang có phiếu {code} chưa giao', { code: look.data.openTicket.code })
      : valid.length === 0
        ? t('Chọn ít nhất một gói')
        : '';

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    const out: string[] = [];
    for (const f of [...files].slice(0, 6 - photos.length)) {
      try {
        out.push(await compressImage(f));
      } catch (e) {
        toast(errMsg(e), 'error');
      }
    }
    setPhotos((p) => [...p, ...out].slice(0, 6));
  };

  const save = async () => {
    if (missing) return toast(missing, 'error');
    setBusy(true);
    try {
      const tk = await api.post<TicketDto>('/tickets', {
        clientKey: key,
        plate,
        vehicleType: type,
        vehicleNote,
        conditionNote: condition,
        lines: valid,
        customerId,
        customerName: customerId ? '' : name,
        customerPhone: customerId ? '' : phone,
        expectedAt: etaMs && etaMs > Date.now() ? etaMs : null,
        note,
      });
      for (const data of photos) {
        try {
          await api.post(`/tickets/${tk.id}/photos`, { kind: 'in', data });
        } catch (e) {
          toast(errMsg(e), 'error');
        }
      }
      toast(t('Đã nhận xe {plate} · phiếu {code}', { plate: tk.plate, code: tk.code }));
      if (shop.data?.autoPrint) void printUrl(`/print/receipt/${tk.id}`);
      void qc.invalidateQueries({ queryKey: ['queue'] });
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
      wide="full"
      title={t('Nhận xe')}
      footer={
        <div className="flex w-full flex-wrap items-center gap-3">
          <div className="mr-auto text-sm">
            {missing && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-800">
                <AlertTriangle size={16} /> {missing}
              </span>
            )}
          </div>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} className={cx('h-12 min-w-48 px-6 text-base', missing && 'opacity-60')}>
            {t('Nhận xe')} · {fmtVnd(total)}
          </Button>
        </div>
      }
    >
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <section>
            <h4 className="mb-2 text-sm font-semibold text-slate-500">{t('1. Biển số và loại xe')}</h4>
            <Input
              value={plate}
              onChange={(e) => setPlate(e.target.value.toUpperCase())}
              placeholder={t('Ví dụ 51A-123.45')}
              className="h-14 font-mono text-2xl! font-bold tracking-wider"
              autoFocus
            />
            {look.data?.openTicket && (
              <button type="button" className="mt-2 text-sm font-medium text-red-700 underline" onClick={() => nav(`/tickets/${look.data!.openTicket!.id}`)}>
                {t('Xe này đang có phiếu {code} chưa giao, mở phiếu', { code: look.data.openTicket.code })}
              </button>
            )}
            {look.data?.vehicle && (
              <div className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                <b>{t('Khách quen')}</b>: {look.data.vehicle.customerName || t('(chưa có tên)')} {look.data.vehicle.customerPhone} ·{' '}
                {t('{n} lần rửa', { n: look.data.vehicle.visits })}
                {look.data.recent[0] && ` · ${t('lần gần nhất {day}: {s}', { day: fmtDate(look.data.recent[0].day), s: look.data.recent[0].services })}`}
              </div>
            )}
            {look.data && look.data.cards.length > 0 && (
              <div className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900">
                {look.data.cards.map((c) => (
                  <div key={c.id}>
                    {t('Thẻ {code}: {svc}', { code: c.code, svc: c.serviceName })} ·{' '}
                    {c.kind === 'visits' ? t('còn {n} lượt', { n: c.visitsLeft }) : c.usedToday ? t('thẻ tháng, hôm nay đã dùng') : t('thẻ tháng')} · {t('hạn {d}', { d: fmtDate(c.validTo) })}
                  </div>
                ))}
              </div>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {VEHICLE_TYPES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setType(v)}
                  className={cx('min-h-12 rounded-lg border-2 px-2 text-sm font-semibold', type === v ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700')}
                >
                  {t(VEHICLE_TYPE_LABELS[v])}
                </button>
              ))}
            </div>
          </section>
          <section>
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <h4 className="text-sm font-semibold text-slate-500">{t('2. Gói dịch vụ')}</h4>
              {active.length > 8 && (
                <div className="relative min-w-40 flex-1">
                  <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <Input value={svcQ} onChange={(e) => setSvcQ(e.target.value)} placeholder={t('Tìm gói…')} className="h-9 pl-8" />
                </div>
              )}
            </div>
            {active.length === 0 && <p className="text-sm text-slate-500">{t('Chưa có gói. Thêm ở Cài đặt → Gói và khoang.')}</p>}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
              {shown.map((s) => {
                const p = priceOf(s);
                const n = lines.find((l) => l.serviceId === s.id)?.qty ?? 0;
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={p === null}
                    onClick={() => add(s)}
                    className={cx(
                      'relative min-h-14 rounded-lg border-2 py-1.5 pl-3 pr-8 text-left',
                      p === null ? 'cursor-not-allowed border-slate-100 bg-slate-50 opacity-50' : n ? 'border-brand-500 bg-brand-50' : 'border-slate-200 bg-white hover:border-brand-300',
                    )}
                  >
                    <div className="font-semibold leading-tight text-slate-900">{s.name}</div>
                    <div className="text-sm text-slate-500">{p === null ? t('Không áp dụng') : `${fmtVnd(p)} · ${s.minutes}′`}</div>
                    {n > 0 && <span className="absolute right-1.5 top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-brand-600 px-1 text-xs font-bold text-white">{n}</span>}
                  </button>
                );
              })}
            </div>
          </section>
          <section>
            <h4 className="mb-2 text-sm font-semibold text-slate-500">{t('3. Tình trạng xe lúc nhận')}</h4>
            <Textarea rows={2} value={condition} onChange={(e) => setCondition(e.target.value)} placeholder={t('Trầy, móp, đồ để trong xe…')} />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {photos.map((p, i) => (
                <div key={i} className="relative">
                  <img src={p} alt="" className="h-20 w-28 rounded-md object-cover" />
                  <button type="button" className="absolute right-0.5 top-0.5 rounded bg-black/50 p-0.5 text-white" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label={t('Bỏ ảnh')}>
                    <X size={12} />
                  </button>
                </div>
              ))}
              {photos.length < 6 && (
                <Button variant="outline" onClick={() => fileRef.current?.click()}>
                  <Camera size={16} /> {t('Chụp ảnh ({n}/6)', { n: photos.length })}
                </Button>
              )}
              <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void onFiles(e.target.files)} />
            </div>
          </section>
        </div>
        <div className="space-y-3 rounded-xl bg-slate-50 p-3">
          <section>
            <h4 className="mb-2 text-sm font-semibold text-slate-500">{t('Báo giá')}</h4>
            {valid.length === 0 ? (
              <p className="text-sm text-slate-400">{t('Bấm vào gói để thêm.')}</p>
            ) : (
              <ul className="space-y-1.5">
                {valid.map((l) => {
                  const s = svcById.get(l.serviceId)!;
                  return (
                    <li key={l.serviceId} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1.5 text-sm shadow-sm">
                      <span className="flex-1 font-medium">
                        {s.name} {l.qty > 1 && `×${l.qty}`}
                      </span>
                      <span>{fmtVnd((priceOf(s) ?? 0) * l.qty)}</span>
                      <button type="button" className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={() => setLines(lines.filter((x) => x.serviceId !== l.serviceId))} aria-label={t('Bỏ')}>
                        <Trash2 size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-slate-500">{t('Tạm tính')}</span>
              <span className="text-2xl font-bold">{fmtVnd(total)}</span>
            </div>
          </section>
          <Field label={t('Dự kiến giao')} hint={t('Máy ước tính {time} (chờ {w} phút + làm {m} phút). Sửa nếu khách hẹn giờ khác.', { time: hhmm(autoEta), w: waitMinutes, m: minutes })}>
            <TimeInput value={eta} onChange={setEta} emptyLabel={t('Theo máy')} />
          </Field>
          <Field label={t('Hiệu xe, màu')}>
            <Input value={vehicleNote} onChange={(e) => setVehicleNote(e.target.value)} placeholder={t('Ví dụ Vios trắng')} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('Tên khách')}>
              <Input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setCustomerId(null);
                }}
              />
            </Field>
            <Field label={t('Số điện thoại')}>
              <Input
                value={phone}
                inputMode="tel"
                onChange={(e) => {
                  setPhone(e.target.value);
                  setCustomerId(null);
                }}
              />
            </Field>
          </div>
          <Field label={t('Ghi chú')}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
