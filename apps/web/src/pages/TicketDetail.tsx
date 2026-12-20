// SPDX-License-Identifier: GPL-3.0-or-later
// Phiếu xe: thông tin xe, gói, phát sinh có khách đồng ý (BR-20), ảnh tình trạng (BR-05), khoang + nhóm thợ,
// chuyển trạng thái, giao xe thu tiền + thẻ rửa (BR-30 đến BR-43), điều chỉnh sau giao (BR-23), khiếu nại (BR-65).
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  Camera,
  Car,
  CheckCircle2,
  CircleDollarSign,
  ListPlus,
  Megaphone,
  MessageSquareWarning,
  Pencil,
  Play,
  Printer,
  RotateCcw,
  Star,
  Trash2,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  CONSENT_LABELS,
  CONSENT_WAYS,
  PAY_METHODS,
  PAY_METHOD_LABELS,
  TICKET_STATUS_LABELS,
  VEHICLE_TYPES,
  VEHICLE_TYPE_LABELS,
  type ConsentWay,
  type PayMethod,
  type ServiceDto,
  type ShopDto,
  type TicketDto,
  type VehicleLookupDto,
  type VehicleType,
} from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDate, fmtDateTime, fmtVnd } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { STATUS_COLOR, compressImage, hhmm, useServices, useTicket } from '../lib/carwash.ts';
import { printReceipt, printTicket } from '../lib/print.ts';
import { QrImage } from '../components/QrImage.tsx';
import { Badge, Button, Card, Field, Input, Loading, Modal, Select, Textarea, cx } from '../components/ui.tsx';
import { ReasonDialog, TeamDialog } from '../components/CarwashDialogs.tsx';

type Dialog = null | 'team' | 'start' | 'rework' | 'cancel' | 'priority' | 'info' | 'add' | 'deliver' | 'adjust' | 'complaint' | { remove: string } | { price: string };

export default function TicketDetail() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const q = useTicket(id);
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const nav = useNavigate();
  const [dialog, setDialog] = useState<Dialog>(sp.get('deliver') ? 'deliver' : null);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const tk = q.data;
  if (!tk) return <Loading />;
  const open = ['waiting', 'washing', 'checking', 'ready'].includes(tk.status);
  const refresh = (r?: TicketDto) => {
    if (r) qc.setQueryData(['ticket', tk.id], r);
    void qc.invalidateQueries({ queryKey: ['queue'] });
    void qc.invalidateQueries({ queryKey: ['rotation'] });
  };
  const act = async (path: string, msg: string, body: unknown = {}) => {
    setBusy(path);
    try {
      refresh(await api.post<TicketDto>(`/tickets/${tk.id}/${path}`, body));
      toast(msg);
    } catch (e) {
      toast(errMsg(e), 'error');
      throw e;
    } finally {
      setBusy(null);
    }
  };
  const close = () => {
    setDialog(null);
    if (sp.get('deliver')) setSp({}, { replace: true });
  };
  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const f of [...files]) {
      try {
        refresh(await api.post<TicketDto>(`/tickets/${tk.id}/photos`, { kind: tk.status === 'ready' || tk.status === 'delivered' ? 'out' : 'in', data: await compressImage(f) }));
      } catch (e) {
        toast(errMsg(e), 'error');
        break;
      }
    }
  };
  const lineDialog = dialog && typeof dialog === 'object' ? dialog : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="rounded-md p-2 text-slate-500 hover:bg-slate-100" onClick={() => (history.length > 1 ? nav(-1) : nav('/queue'))} aria-label={t('Quay lại')}>
          <ArrowLeft size={20} />
        </button>
        <h1 className="font-mono text-3xl font-bold tracking-wide text-slate-900">{tk.plate}</h1>
        <Badge color={STATUS_COLOR[tk.status]} className="text-sm">
          {t(TICKET_STATUS_LABELS[tk.status])}
        </Badge>
        {tk.priority && <Badge color="amber">{t('Ưu tiên')}</Badge>}
        <span className="font-mono text-sm text-slate-500">{tk.code}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {tk.status === 'waiting' && (can('ticket.create') || can('ticket.progress')) && (
            <Button onClick={() => setDialog('start')}>
              <Play size={16} /> {t('Bắt đầu')}
            </Button>
          )}
          {tk.status === 'washing' && can('ticket.progress') && (
            <Button loading={busy === 'finish'} onClick={() => void act('finish', t('Xong rửa')).catch(() => undefined)}>
              <Wrench size={16} /> {t('Xong rửa')}
            </Button>
          )}
          {tk.status === 'checking' && can('ticket.check') && (
            <Button loading={busy === 'pass'} onClick={() => void act('pass', t('Kiểm tra đạt, chờ giao')).catch(() => undefined)}>
              <CheckCircle2 size={16} /> {t('Đạt')}
            </Button>
          )}
          {(tk.status === 'checking' || tk.status === 'ready') && can('ticket.check') && (
            <Button variant="outline" onClick={() => setDialog('rework')}>
              <RotateCcw size={16} /> {t('Làm lại')}
            </Button>
          )}
          {tk.status === 'ready' && can('ticket.create') && (
            <Button variant="outline" loading={busy === 'call'} onClick={() => void act('call', t('Đã gọi khách')).catch(() => undefined)}>
              <Megaphone size={16} /> {t('Gọi khách')}
            </Button>
          )}
          {tk.status === 'ready' && can('ticket.deliver') && (
            <Button onClick={() => setDialog('deliver')}>
              <Car size={16} /> {t('Giao xe, thu tiền')}
            </Button>
          )}
          <Button variant="outline" onClick={() => void (tk.status === 'delivered' ? printTicket(tk.id) : printReceipt(tk.id))}>
            <Printer size={16} /> {tk.status === 'delivered' ? t('In hóa đơn') : t('In biên nhận')}
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          <Card
            title={t('Gói dịch vụ')}
            actions={
              open &&
              can('ticket.create') && (
                <Button size="sm" variant="outline" onClick={() => setDialog('add')}>
                  <ListPlus size={14} /> {tk.status === 'waiting' ? t('Thêm gói') : t('Thêm phát sinh')}
                </Button>
              )
            }
          >
            <table className="w-full text-sm">
              <tbody className="divide-y divide-slate-100">
                {tk.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2">
                      <div className="font-medium">
                        {l.name} {l.qty > 1 && `×${l.qty}`} {l.extra && <Badge color="amber">{t('Phát sinh')}</Badge>} {l.cardCode && <Badge color="brand">{t('Thẻ {code}', { code: l.cardCode })}</Badge>}
                      </div>
                      {l.extra && (
                        <div className="text-xs text-slate-500">
                          {t('Khách đồng ý: {way}', { way: l.consentWay ? t(CONSENT_LABELS[l.consentWay]) : '' })}
                          {l.consentNote && ` · ${l.consentNote}`}
                          {l.consentBy && ` · ${l.consentBy} ${hhmm(l.consentAt)}`}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-right">{fmtVnd(l.amount)}</td>
                    {open && (
                      <td className="w-20 text-right">
                        {can('ticket.price') && (
                          <button type="button" className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={() => setDialog({ price: l.id })} aria-label={t('Sửa giá')}>
                            <Pencil size={14} />
                          </button>
                        )}
                        {tk.lines.length > 1 && (tk.status === 'waiting' ? can('ticket.create') : can('ticket.edit')) && (
                          <button type="button" className="rounded p-1 text-slate-400 hover:bg-slate-100" onClick={() => setDialog({ remove: l.id })} aria-label={t('Bớt')}>
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {tk.discount > 0 && (
                  <tr>
                    <td className="py-2 text-slate-500">{t('Giảm giá')}</td>
                    <td className="text-right">-{fmtVnd(tk.discount)}</td>
                  </tr>
                )}
                <tr className="font-bold">
                  <td className="py-2">{tk.status === 'delivered' ? t('Tổng') : t('Tạm tính')}</td>
                  <td className="text-right text-lg">{fmtVnd(tk.total)}</td>
                </tr>
              </tbody>
            </table>
            {tk.status === 'delivered' && (
              <div className="mt-2 space-y-1 text-sm text-slate-600">
                {tk.cardAmount > 0 && <div>{t('Trả bằng thẻ rửa: {n}', { n: fmtVnd(tk.cardAmount) })}</div>}
                <div>{tk.payments.map((p) => `${t(PAY_METHOD_LABELS[p.method])} ${fmtVnd(p.amount)}`).join(' · ') || t('Không thu tiền')}</div>
                {tk.tips.length > 0 && <div>{tk.tips.map((x) => t('Tip {name} {n}', { name: x.staffName, n: fmtVnd(x.amount) })).join(' · ')}</div>}
                {tk.refunded > 0 && <div className="text-red-700">{t('Đã hoàn: {n}', { n: fmtVnd(tk.refunded) })}</div>}
              </div>
            )}
          </Card>

          <Card
            title={t('Ảnh tình trạng xe')}
            actions={
              tk.status !== 'cancelled' &&
              can('ticket.create') && (
                <>
                  <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                    <Camera size={14} /> {t('Thêm ảnh')}
                  </Button>
                  <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void onFiles(e.target.files)} />
                </>
              )
            }
          >
            {tk.conditionNote && <p className="mb-2 text-sm text-slate-700">{tk.conditionNote}</p>}
            {tk.photos.length === 0 ? (
              <p className="text-sm text-slate-400">{t('Chưa có ảnh.')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {tk.photos.map((p) => (
                  <div key={p.id} className="relative">
                    <a href={`/api/v1/photos/${p.id}`} target="_blank" rel="noreferrer">
                      <img src={`/api/v1/photos/${p.id}`} alt="" className="h-24 w-32 rounded-md object-cover" />
                    </a>
                    <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">{p.kind === 'in' ? t('Lúc nhận') : t('Lúc giao')}</span>
                    {can('ticket.edit') && (
                      <button
                        type="button"
                        className="absolute right-1 top-1 rounded bg-black/50 p-0.5 text-white"
                        onClick={() =>
                          void api
                            .del<TicketDto>(`/tickets/${tk.id}/photos/${p.id}`)
                            .then(refresh)
                            .catch((e) => toast(errMsg(e), 'error'))
                        }
                        aria-label={t('Xóa ảnh')}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {tk.events && (
            <Card title={t('Nhật ký phiếu')}>
              <ul className="space-y-1 text-sm">
                {tk.events.map((e) => (
                  <li key={e.id} className="flex gap-3">
                    <span className="w-28 shrink-0 text-xs text-slate-500">{fmtDateTime(e.createdAt)}</span>
                    <span className="flex-1">
                      {eventLabel(e.kind, e.toStatus)}
                      {e.note && <span className="text-slate-600"> · {e.note}</span>}
                    </span>
                    <span className="text-xs text-slate-500">{e.userName}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card
            title={t('Xe và khách')}
            actions={
              open &&
              can('ticket.create') &&
              (tk.status === 'waiting' || can('ticket.edit')) && (
                <Button size="sm" variant="ghost" onClick={() => setDialog('info')}>
                  <Pencil size={14} /> {t('Sửa')}
                </Button>
              )
            }
          >
            <dl className="grid grid-cols-[110px_1fr] gap-y-1 text-sm">
              <dt className="text-slate-500">{t('Loại xe')}</dt>
              <dd>{t(VEHICLE_TYPE_LABELS[tk.vehicleType])}</dd>
              {tk.vehicleNote && (
                <>
                  <dt className="text-slate-500">{t('Hiệu, màu')}</dt>
                  <dd>{tk.vehicleNote}</dd>
                </>
              )}
              <dt className="text-slate-500">{t('Khách')}</dt>
              <dd>{tk.customerId ? `${tk.customerName || t('(chưa có tên)')} ${tk.customerPhone ?? ''}` : t('Khách lẻ')}</dd>
              <dt className="text-slate-500">{t('Nhận lúc')}</dt>
              <dd>{fmtDateTime(tk.receivedAt)}</dd>
              {tk.expectedAt && (
                <>
                  <dt className="text-slate-500">{t('Hẹn giao')}</dt>
                  <dd className={cx(tk.status !== 'delivered' && Date.now() > tk.expectedAt && 'font-semibold text-red-600')}>{fmtDateTime(tk.expectedAt)}</dd>
                </>
              )}
              {tk.startedAt && (
                <>
                  <dt className="text-slate-500">{t('Bắt đầu')}</dt>
                  <dd>{fmtDateTime(tk.startedAt)}</dd>
                </>
              )}
              {tk.readyAt && (
                <>
                  <dt className="text-slate-500">{t('Xong lúc')}</dt>
                  <dd>{fmtDateTime(tk.readyAt)}</dd>
                </>
              )}
              {tk.deliveredAt && (
                <>
                  <dt className="text-slate-500">{t('Giao lúc')}</dt>
                  <dd>{fmtDateTime(tk.deliveredAt)}</dd>
                </>
              )}
              {tk.reworkCount > 0 && (
                <>
                  <dt className="text-slate-500">{t('Làm lại')}</dt>
                  <dd>{t('{n} lần', { n: tk.reworkCount })}</dd>
                </>
              )}
              {tk.note && (
                <>
                  <dt className="text-slate-500">{t('Ghi chú')}</dt>
                  <dd>{tk.note}</dd>
                </>
              )}
              {tk.createdBy && (
                <>
                  <dt className="text-slate-500">{t('Người nhận')}</dt>
                  <dd>{tk.createdBy}</dd>
                </>
              )}
            </dl>
            {tk.cancelReason && <div className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{t('Đã hủy: {r}', { r: tk.cancelReason })}</div>}
          </Card>

          <Card
            title={t('Khoang và thợ')}
            actions={
              ['washing', 'checking', 'ready'].includes(tk.status) &&
              can('ticket.create') && (
                <Button size="sm" variant="ghost" onClick={() => setDialog('team')}>
                  <Users size={14} /> {t('Đổi')}
                </Button>
              )
            }
          >
            {tk.team.length === 0 ? (
              <p className="text-sm text-slate-400">{t('Chưa giao việc.')}</p>
            ) : (
              <div className="space-y-1 text-sm">
                {tk.bayName && <div className="font-semibold">{tk.bayName}</div>}
                {tk.team.map((m) => (
                  <div key={m.staffId} className="flex justify-between">
                    <span>
                      {m.name} <span className="text-xs text-slate-500">{m.share}%</span>
                    </span>
                    {tk.status === 'delivered' && <span className="text-slate-600">{t('Tiền công {n}', { n: fmtVnd(m.commission) })}</span>}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {(tk.adjustments?.length ?? 0) > 0 && (
            <Card title={t('Phiếu điều chỉnh')}>
              {tk.adjustments!.map((a) => (
                <div key={a.id} className="text-sm">
                  <b>-{fmtVnd(a.amount)}</b> {t(PAY_METHOD_LABELS[a.method])} · {fmtDate(a.day)} · {a.userName}
                  <div className="text-slate-600">{a.reason}</div>
                </div>
              ))}
            </Card>
          )}

          <Card
            title={t('Khiếu nại')}
            actions={
              can('complaint.manage') && (
                <Button size="sm" variant="ghost" onClick={() => setDialog('complaint')}>
                  <MessageSquareWarning size={14} /> {t('Ghi khiếu nại')}
                </Button>
              )
            }
          >
            {(tk.complaints?.length ?? 0) === 0 ? (
              <p className="text-sm text-slate-400">{t('Không có.')}</p>
            ) : (
              tk.complaints!.map((c) => (
                <div key={c.id} className="mb-2 text-sm">
                  <Badge color={c.status === 'open' ? 'red' : 'emerald'}>{c.status === 'open' ? t('Đang mở') : t('Đã xử lý')}</Badge> {c.content}
                  {c.resolution && <div className="text-slate-600">→ {c.resolution}</div>}
                </div>
              ))
            )}
          </Card>

          <div className="flex flex-wrap gap-2">
            {tk.status === 'waiting' && can('rotation.reorder') && !tk.priority && (
              <Button variant="outline" onClick={() => setDialog('priority')}>
                <Star size={16} /> {t('Ưu tiên lên đầu')}
              </Button>
            )}
            {open && can('ticket.edit') && (
              <Button variant="outline" className="text-red-700" onClick={() => setDialog('cancel')}>
                <Ban size={16} /> {t('Hủy phiếu')}
              </Button>
            )}
            {tk.status === 'delivered' && can('ticket.edit') && tk.total - tk.cardAmount - tk.refunded > 0 && (
              <Button variant="outline" onClick={() => setDialog('adjust')}>
                <CircleDollarSign size={16} /> {t('Lập phiếu điều chỉnh')}
              </Button>
            )}
            {tk.customerId && can('customer.manage') && (
              <Link to={`/customers?id=${tk.customerId}`} className="inline-flex h-10 items-center rounded-md px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50">
                {t('Hồ sơ khách')}
              </Link>
            )}
          </div>
        </div>
      </div>

      {(dialog === 'start' || dialog === 'team') && <TeamDialog tk={tk} mode={dialog} onClose={close} onDone={refresh} />}
      {dialog === 'rework' && (
        <ReasonDialog title={t('Làm lại xe {plate}', { plate: tk.plate })} label={t('Chưa đạt ở đâu (bắt buộc)')} confirm={t('Làm lại')} onSubmit={(reason) => act('rework', t('Xe quay lại làm'), { reason })} onClose={close} />
      )}
      {dialog === 'cancel' && (
        <ReasonDialog title={t('Hủy phiếu {code}', { code: tk.code })} label={t('Lý do hủy (bắt buộc)')} confirm={t('Xác nhận hủy')} danger onSubmit={(reason) => act('cancel', t('Đã hủy phiếu'), { reason })} onClose={close} />
      )}
      {dialog === 'priority' && (
        <ReasonDialog title={t('Đưa xe {plate} lên đầu hàng chờ', { plate: tk.plate })} label={t('Lý do ưu tiên (bắt buộc)')} confirm={t('Ưu tiên')} onSubmit={(reason) => act('priority', t('Đã ưu tiên'), { reason })} onClose={close} />
      )}
      {dialog === 'complaint' && (
        <ReasonDialog
          title={t('Ghi khiếu nại xe {plate}', { plate: tk.plate })}
          label={t('Nội dung khiếu nại')}
          confirm={t('Lưu')}
          onSubmit={async (content) => {
            await api.post('/complaints', { ticketId: tk.id, content });
            toast(t('Đã ghi khiếu nại'));
            refresh();
            void qc.invalidateQueries({ queryKey: ['ticket', tk.id] });
          }}
          onClose={close}
        />
      )}
      {lineDialog && 'remove' in lineDialog && (
        <ReasonDialog
          title={t('Bớt {name}', { name: tk.lines.find((l) => l.id === lineDialog.remove)?.name ?? '' })}
          label={tk.status === 'waiting' ? t('Lý do (không bắt buộc)') : t('Lý do (bắt buộc)')}
          optional={tk.status === 'waiting'}
          confirm={t('Bớt')}
          danger
          onSubmit={(reason) => act(`lines/${lineDialog.remove}/remove`, t('Đã bớt dịch vụ'), { reason })}
          onClose={close}
        />
      )}
      {lineDialog && 'price' in lineDialog && <PriceDialog tk={tk} lineId={lineDialog.price} onClose={close} onDone={refresh} />}
      {dialog === 'info' && <InfoDialog tk={tk} onClose={close} onDone={refresh} />}
      {dialog === 'add' && <AddLineDialog tk={tk} onClose={close} onDone={refresh} />}
      {dialog === 'deliver' && tk.status === 'ready' && <DeliverDialog tk={tk} onClose={close} onDone={refresh} />}
      {dialog === 'adjust' && <AdjustDialog tk={tk} onClose={close} onDone={refresh} />}
    </div>
  );
}

function eventLabel(kind: string, to: string | null): string {
  if (kind === 'status' && to) return t('Chuyển sang {s}', { s: t(TICKET_STATUS_LABELS[to as keyof typeof TICKET_STATUS_LABELS]) });
  const m: Record<string, string> = {
    receive: 'Nhận xe',
    edit: 'Sửa thông tin xe',
    priority: 'Ưu tiên lên đầu',
    team: 'Đổi khoang, thợ',
    call: 'Gọi khách lấy xe',
    extra: 'Thêm phát sinh',
    line_add: 'Thêm gói',
    line_remove: 'Bớt dịch vụ',
    line_price: 'Sửa giá',
    adjust: 'Phiếu điều chỉnh',
    photo: 'Thêm ảnh',
    photo_delete: 'Xóa ảnh',
  };
  return t(m[kind] ?? kind);
}

function PriceDialog({ tk, lineId, onClose, onDone }: { tk: TicketDto; lineId: string; onClose: () => void; onDone: (t: TicketDto) => void }) {
  const l = tk.lines.find((x) => x.id === lineId)!;
  const [price, setPrice] = useState(l.price);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onDone(await api.post<TicketDto>(`/tickets/${tk.id}/lines/${lineId}/price`, { price, reason }));
      toast(t('Đã sửa giá'));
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
      title={t('Sửa giá {name}', { name: l.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={tk.status !== 'waiting' && !reason.trim()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('Đơn giá (đồng)')}>
          <Input type="number" min={0} step={1000} value={price} onChange={(e) => setPrice(Math.max(0, Number(e.target.value) || 0))} />
        </Field>
        <Field label={tk.status === 'waiting' ? t('Lý do') : t('Lý do (bắt buộc)')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function InfoDialog({ tk, onClose, onDone }: { tk: TicketDto; onClose: () => void; onDone: (t: TicketDto) => void }) {
  const [plate, setPlate] = useState(tk.plate);
  const [type, setType] = useState<VehicleType>(tk.vehicleType);
  const [vehicleNote, setVehicleNote] = useState(tk.vehicleNote);
  const [condition, setCondition] = useState(tk.conditionNote);
  const [note, setNote] = useState(tk.note);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onDone(
        await api.put<TicketDto>(`/tickets/${tk.id}`, { plate, vehicleType: type, vehicleNote, conditionNote: condition, customerId: tk.customerId, note, reason }),
      );
      toast(t('Đã lưu'));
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
      title={t('Sửa thông tin xe')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={tk.status !== 'waiting' && !reason.trim()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('Biển số')}>
          <Input value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} className="font-mono" />
        </Field>
        <Field label={t('Loại xe')} hint={tk.status !== 'waiting' ? t('Xe đã vào làm, không đổi loại xe được') : t('Đổi loại xe thì giá tính lại theo bảng giá')}>
          <Select value={type} onChange={(e) => setType(e.target.value as VehicleType)} disabled={tk.status !== 'waiting'}>
            {VEHICLE_TYPES.map((v) => (
              <option key={v} value={v}>
                {t(VEHICLE_TYPE_LABELS[v])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Hiệu xe, màu')}>
          <Input value={vehicleNote} onChange={(e) => setVehicleNote(e.target.value)} />
        </Field>
        <Field label={t('Tình trạng lúc nhận')}>
          <Textarea rows={2} value={condition} onChange={(e) => setCondition(e.target.value)} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {tk.status !== 'waiting' && (
          <Field label={t('Lý do sửa (bắt buộc)')}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function AddLineDialog({ tk, onClose, onDone }: { tk: TicketDto; onClose: () => void; onDone: (t: TicketDto) => void }) {
  const services = useServices();
  const extra = tk.status !== 'waiting';
  const [sel, setSel] = useState<ServiceDto | null>(null);
  const [qty, setQty] = useState(1);
  const [consent, setConsent] = useState(false);
  const [way, setWay] = useState<ConsentWay>('onsite');
  const [consentNote, setConsentNote] = useState('');
  const [busy, setBusy] = useState(false);
  const list = (services.data ?? []).filter((s) => s.active && s.prices[tk.vehicleType] !== null);
  const save = async () => {
    if (!sel) return;
    setBusy(true);
    try {
      onDone(await api.post<TicketDto>(`/tickets/${tk.id}/lines`, { serviceId: sel.id, qty, consent, consentWay: extra ? way : undefined, consentNote }));
      toast(extra ? t('Đã thêm phát sinh {name}', { name: sel.name }) : t('Đã thêm {name}', { name: sel.name }));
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
      wide
      title={extra ? t('Thêm phát sinh cho xe {plate}', { plate: tk.plate }) : t('Thêm gói cho xe {plate}', { plate: tk.plate })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!sel || (extra && !consent)}>
            {t('Thêm')} {sel && `· ${fmtVnd((sel.prices[tk.vehicleType] ?? 0) * qty)}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
          {list.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSel(s)}
              className={cx('min-h-14 rounded-lg border-2 px-3 py-1.5 text-left', sel?.id === s.id ? 'border-brand-600 bg-brand-50' : 'border-slate-200 bg-white hover:border-brand-300')}
            >
              <div className="font-semibold leading-tight">{s.name}</div>
              <div className="text-sm text-slate-500">{fmtVnd(s.prices[tk.vehicleType] ?? 0)}</div>
            </button>
          ))}
        </div>
        <Field label={t('Số lượng')}>
          <Input type="number" min={1} max={20} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(20, Number(e.target.value) || 1)))} className="w-24!" />
        </Field>
        {extra && (
          <section className="rounded-lg bg-amber-50 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-amber-900">
              <input type="checkbox" className="h-4 w-4" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              {t('Khách đã đồng ý làm thêm và giá tiền')}
            </label>
            <div className="mt-2 flex flex-wrap gap-2">
              {CONSENT_WAYS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWay(w)}
                  className={cx('rounded-full border px-3 py-1 text-sm', way === w ? 'border-amber-600 bg-amber-600 text-white' : 'border-amber-300 bg-white text-amber-900')}
                >
                  {t(CONSENT_LABELS[w])}
                </button>
              ))}
            </div>
            <Input className="mt-2" value={consentNote} onChange={(e) => setConsentNote(e.target.value)} placeholder={t('Ghi chú: ai đồng ý, lúc nào')} />
          </section>
        )}
      </div>
    </Modal>
  );
}

function DeliverDialog({ tk, onClose, onDone }: { tk: TicketDto; onClose: () => void; onDone: (t: TicketDto) => void }) {
  const can = useApp((s) => s.can);
  const [key] = useState(newKey);
  const look = useQuery({ queryKey: ['vehicle', tk.plateKey], queryFn: () => api.get<VehicleLookupDto>(`/vehicles/lookup?plate=${encodeURIComponent(tk.plateKey)}`) });
  const [discount, setDiscount] = useState(0);
  const [cardUses, setCardUses] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<PayMethod>('cash');
  const [split, setSplit] = useState<Record<PayMethod, number> | null>(null);
  const [tips, setTips] = useState<{ staffId: string; amount: number }[]>([]);
  const [busy, setBusy] = useState(false);
  const cards = useMemo(() => look.data?.cards ?? [], [look.data]);
  // Giảm giá chia theo tỷ lệ các dòng (giống máy chủ) để tính phần thẻ trả
  const shares = useMemo(() => {
    const total = tk.subtotal;
    if (!total || !discount) return tk.lines.map(() => 0);
    const parts = tk.lines.map((l) => Math.floor((l.amount * discount) / total));
    let rest = discount - parts.reduce((a, b) => a + b, 0);
    const order = tk.lines.map((l, i) => [l.amount, i] as const).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
    for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) parts[order[k]![1]]! += 1;
    return parts;
  }, [tk, discount]);
  const total = tk.subtotal - discount;
  const cardAmount = tk.lines.reduce((a, l, i) => a + (cardUses[l.id] ? l.amount - shares[i]! : 0), 0);
  const tipTotal = tips.reduce((a, x) => a + x.amount, 0);
  const due = total - cardAmount + tipTotal;
  const payments = split ? PAY_METHODS.filter((m) => split[m] > 0).map((m) => ({ method: m, amount: split[m] })) : due > 0 ? [{ method, amount: due }] : [];
  const paid = payments.reduce((a, p) => a + p.amount, 0);
  const transfer = payments.find((p) => p.method === 'transfer')?.amount ?? 0;
  const qr = useQuery({
    queryKey: ['vietqr', transfer],
    queryFn: () => api.get<{ payload: string | null; accountNo?: string; accountName?: string }>(`/vietqr?amount=${transfer}`),
    enabled: transfer > 0,
  });
  const usedCards = new Set(Object.values(cardUses));
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post<TicketDto>(`/tickets/${tk.id}/deliver`, {
        clientKey: key,
        discount,
        cardUses: Object.entries(cardUses).map(([lineId, cardId]) => ({ lineId, cardId })),
        payments,
        tips: tips.filter((x) => x.amount > 0),
      });
      onDone(r);
      toast(t('Đã giao xe {plate}', { plate: tk.plate }));
      // In hóa đơn ngay khi bật Tự in phiếu (Cài đặt → Tiệm); không thì bấm In ở phiếu
      if (shop.data?.autoPrint) void printTicket(r.id);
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
      wide
      title={t('Giao xe {plate}, thu tiền', { plate: tk.plate })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={paid !== due} className="h-12 min-w-48 text-base">
            {t('Giao xe')} · {fmtVnd(due)}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {tk.lines.map((l) => {
                const usable = cards.filter((c) => c.serviceId === l.serviceId && (c.kind === 'monthly' ? !c.usedToday && l.qty === 1 : c.visitsLeft >= l.qty));
                return (
                  <tr key={l.id}>
                    <td className="py-1.5">
                      {l.name} {l.qty > 1 && `×${l.qty}`}
                      {usable.length > 0 && (
                        <Select
                          value={cardUses[l.id] ?? ''}
                          onChange={(e) => {
                            const v = e.target.value;
                            setCardUses((x) => {
                              const n = { ...x };
                              if (v) n[l.id] = v;
                              else delete n[l.id];
                              return n;
                            });
                          }}
                          className="mt-1 h-8 text-xs"
                        >
                          <option value="">{t('Trả tiền')}</option>
                          {usable.map((c) => (
                            <option key={c.id} value={c.id} disabled={usedCards.has(c.id) && cardUses[l.id] !== c.id}>
                              {t('Trừ thẻ {code}', { code: c.code })} ({c.kind === 'visits' ? t('còn {n} lượt', { n: c.visitsLeft }) : t('thẻ tháng')})
                            </option>
                          ))}
                        </Select>
                      )}
                    </td>
                    <td className={cx('text-right', cardUses[l.id] && 'text-slate-400 line-through')}>{fmtVnd(l.amount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {can('ticket.price') && (
            <Field label={t('Giảm giá (đồng)')}>
              <Input type="number" min={0} step={1000} value={discount || ''} onChange={(e) => setDiscount(Math.max(0, Math.min(tk.subtotal, Number(e.target.value) || 0)))} />
            </Field>
          )}
          <section>
            {tips.map((tp, i) => (
              <div key={i} className="mb-2 flex items-center gap-2">
                <span className="w-10 text-sm text-slate-500">{t('Tip')}</span>
                <Input type="number" min={0} step={1000} value={tp.amount || ''} onChange={(e) => setTips(tips.map((x, j) => (j === i ? { ...x, amount: Math.max(0, Number(e.target.value) || 0) } : x)))} className="h-9 w-28!" />
                <Select value={tp.staffId} onChange={(e) => setTips(tips.map((x, j) => (j === i ? { ...x, staffId: e.target.value } : x)))} className="h-9 flex-1 text-xs">
                  {tk.team.map((m) => (
                    <option key={m.staffId} value={m.staffId}>
                      {t('Cho {name}', { name: m.name })}
                    </option>
                  ))}
                </Select>
                <button type="button" className="rounded p-1 text-slate-400 hover:bg-slate-200" onClick={() => setTips(tips.filter((_, j) => j !== i))} aria-label={t('Bỏ tip')}>
                  <X size={14} />
                </button>
              </div>
            ))}
            {tk.team.length > 0 && (
              <button type="button" className="text-xs text-brand-700 hover:underline" onClick={() => setTips([...tips, { staffId: tk.team[0]!.staffId, amount: 0 }])}>
                + {t('Khách tip cho thợ')}
              </button>
            )}
          </section>
        </div>
        <div className="space-y-3 rounded-xl bg-slate-50 p-3">
          <div className="space-y-0.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">{t('Tổng')}</span>
              <span className="font-semibold">{fmtVnd(total)}</span>
            </div>
            {cardAmount > 0 && (
              <div className="flex justify-between text-brand-700">
                <span>{t('Trả bằng thẻ rửa')}</span>
                <span>-{fmtVnd(cardAmount)}</span>
              </div>
            )}
            {tipTotal > 0 && (
              <div className="flex justify-between">
                <span>{t('Tip')}</span>
                <span>{fmtVnd(tipTotal)}</span>
              </div>
            )}
            <div className="flex items-baseline justify-between pt-1">
              <span className="text-slate-500">{t('Khách trả')}</span>
              <span className="text-2xl font-bold">{fmtVnd(due)}</span>
            </div>
          </div>
          {due > 0 && (
            <section>
              {!split ? (
                <div className="grid grid-cols-3 gap-2">
                  {PAY_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={cx('min-h-12 rounded-lg border-2 px-2 text-sm font-semibold', method === m ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 bg-white text-slate-700')}
                    >
                      {t(PAY_METHOD_LABELS[m])}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {PAY_METHODS.map((m) => (
                    <div key={m} className="flex items-center gap-2">
                      <span className="w-28 text-sm">{t(PAY_METHOD_LABELS[m])}</span>
                      <Input type="number" min={0} step={1000} value={split[m] || ''} onChange={(e) => setSplit({ ...split, [m]: Math.max(0, Number(e.target.value) || 0) })} className="h-9" />
                    </div>
                  ))}
                  <div className={cx('text-right text-sm', paid === due ? 'text-emerald-700' : 'text-red-600')}>{t('Đã nhập {paid} / {total}', { paid: fmtVnd(paid), total: fmtVnd(due) })}</div>
                </div>
              )}
              <button
                type="button"
                className="mt-2 text-xs text-brand-700 hover:underline"
                onClick={() => setSplit(split ? null : (Object.fromEntries(PAY_METHODS.map((m) => [m, m === method ? due : 0])) as Record<PayMethod, number>))}
              >
                {split ? t('Trả một cách') : t('Khách trả nhiều cách')}
              </button>
              {transfer > 0 && (
                <div className="mt-3 flex flex-col items-center rounded-lg bg-white p-3 text-center text-sm">
                  {qr.data?.payload ? (
                    <>
                      <QrImage text={qr.data.payload} size={150} />
                      <div className="mt-1 font-semibold">{fmtVnd(transfer)}</div>
                      <div className="text-xs text-slate-500">
                        {qr.data.accountName} · {qr.data.accountNo}
                      </div>
                    </>
                  ) : qr.data ? (
                    <span className="text-xs text-slate-500">{t('Nhập tài khoản ngân hàng ở Cài đặt → Thông tin tiệm để hiện mã QR chuyển khoản.')}</span>
                  ) : null}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </Modal>
  );
}

function AdjustDialog({ tk, onClose, onDone }: { tk: TicketDto; onClose: () => void; onDone: (t: TicketDto) => void }) {
  const [key] = useState(newKey);
  const max = tk.total - tk.cardAmount - tk.refunded;
  const [amount, setAmount] = useState(0);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onDone(await api.post<TicketDto>(`/tickets/${tk.id}/adjust`, { clientKey: key, amount, method, reason }));
      toast(t('Đã lập phiếu điều chỉnh'));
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
      title={t('Phiếu điều chỉnh cho {code}', { code: tk.code })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy} disabled={amount <= 0 || amount > max || !reason.trim()}>
            {t('Hoàn tiền')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-500">{t('Phiếu đã giao không sửa được. Hoàn tiền cho khách bằng phiếu điều chỉnh, ghi vào sổ quỹ hôm nay.')}</p>
      <div className="space-y-3">
        <Field label={t('Số tiền hoàn (tối đa {n})', { n: fmtVnd(max) })}>
          <Input type="number" min={0} max={max} step={1000} value={amount || ''} onChange={(e) => setAmount(Math.max(0, Number(e.target.value) || 0))} />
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
        <Field label={t('Lý do (bắt buộc)')}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
