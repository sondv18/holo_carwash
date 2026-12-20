// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ tiệm rửa xe: gói theo loại xe, khoang, thợ, hàng chờ xe theo biển số, phiếu xe (docs/02-dac-ta.md).
// Tiền là số nguyên đồng, thời gian là mili-giây UTC.
import { z } from 'zod';

const str = (max: number) => z.string().trim().max(max);
const money = z.number().int().min(0).max(1_000_000_000);
const id = z.string().min(1).max(64);
const optId = z
  .string()
  .max(64)
  .nullish()
  .transform((v) => v || null);

// ---------- loại xe, biển số
export const VEHICLE_TYPES = ['moto', 'car4', 'car7', 'large'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];
export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  moto: 'Xe máy',
  car4: 'Ô tô 4-5 chỗ',
  car7: 'Ô tô 7 chỗ, bán tải',
  large: 'Xe lớn (16 chỗ, tải nhỏ)',
};

/** BR-01: biển số chuẩn hóa để so khớp: viết hoa, chỉ giữ chữ và số (bỏ khoảng trắng, dấu chấm, gạch). */
export function normalizePlate(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}
export function isValidPlate(raw: string): boolean {
  const p = normalizePlate(raw);
  return p.length >= 4 && p.length <= 12 && /\d/.test(p);
}
/** Dạng hiển thị: viết hoa, gộp khoảng trắng, giữ dấu gạch/chấm người dùng gõ. */
export function displayPlate(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, ' ');
}

// ---------- gói dịch vụ (giá theo loại xe, BR-03)
export const COMMISSION_KINDS = ['percent', 'fixed'] as const;
export type CommissionKind = (typeof COMMISSION_KINDS)[number];

/** Giá theo loại xe; null = gói không áp dụng cho loại xe đó. */
export const PricesSchema = z.object({
  moto: money.nullable().default(null),
  car4: money.nullable().default(null),
  car7: money.nullable().default(null),
  large: money.nullable().default(null),
});
export type Prices = z.infer<typeof PricesSchema>;

export const ServiceInput = z.object({
  name: str(120).min(1, 'Nhập tên gói'),
  groupName: str(60).default(''),
  prices: PricesSchema,
  /** Thời gian làm tham khảo (phút), để ước tính giờ giao (BR-04). */
  minutes: z.number().int().min(0).max(24 * 60).default(20),
  /** Hoa hồng cho nhóm thợ: phần trăm (0–100) hoặc số tiền cố định mỗi lần làm (BR-50). */
  commissionKind: z.enum(COMMISSION_KINDS).default('percent'),
  commissionValue: money.default(0),
  sort: z.number().int().min(0).max(100000).default(0),
  active: z.boolean().default(true),
});
export interface ServiceDto extends z.infer<typeof ServiceInput> {
  id: string;
}
export function priceFor(s: Pick<ServiceDto, 'prices'>, type: VehicleType): number | null {
  return s.prices[type] ?? null;
}

// ---------- khoang / cầu rửa
export const BayInput = z.object({
  name: str(40).min(1, 'Nhập tên khoang'),
  sort: z.number().int().min(0).max(100000).default(0),
  active: z.boolean().default(true),
});
export interface BayDto extends z.infer<typeof BayInput> {
  id: string;
}

// ---------- thợ
export const StaffInput = z.object({
  name: str(80).min(1, 'Nhập tên thợ'),
  phone: str(30).default(''),
  /** Tài khoản đăng nhập của chính thợ (không bắt buộc): để thợ tự vào ca, xem tiền công của mình. */
  userId: optId,
  sort: z.number().int().min(0).max(100000).default(0),
  active: z.boolean().default(true),
  /** Thợ rửa: có trong danh sách giao việc, nhận tiền công theo xe. Không phải thợ (quản lý, thu ngân): chỉ để tính lương. */
  isWasher: z.boolean().default(true),
});
export interface StaffDto extends z.infer<typeof StaffInput> {
  id: string;
}

// ---------- thợ trong ca (gợi ý theo xoay tua, BR-12)
export type ShiftState = 'off' | 'on' | 'break';
export type RotationLogKind = 'turn' | 'turn_undo' | 'check_in' | 'break' | 'resume' | 'check_out' | 'manual';

export const PolicySchema = z.object({
  /** BR-12: giao việc thì mỗi thợ trong nhóm xuống cuối danh sách gợi ý. */
  rotateOnStart: z.boolean().default(true),
  /** BR-12: hủy phiếu đang làm thì hoàn lượt cho thợ. */
  cancelRefund: z.boolean().default(true),
  /** Lần vào ca đầu tiên của ngày mới thì xếp xuống cuối (mặc định giữ thứ tự hôm trước). */
  dayReset: z.boolean().default(false),
  /** BR-13: bắt buộc qua bước Kiểm tra trước khi chờ giao. */
  requireCheck: z.boolean().default(true),
});
export type Policy = z.infer<typeof PolicySchema>;

export interface RotationStaffDto {
  staffId: string;
  name: string;
  state: ShiftState;
  seq: number;
  /** Số xe đã giao việc hôm nay. */
  carsToday: number;
  /** Đang làm xe nào (biển số), nếu có. */
  busyPlate: string | null;
  lastTurnAt: number | null;
  isMe: boolean;
}
export interface RotationDto {
  day: string;
  queue: RotationStaffDto[];
  onBreak: RotationStaffDto[];
  off: RotationStaffDto[];
  policy: Policy;
  shopName: string;
  serverTime: number;
}
export const ShiftActionInput = z.object({ action: z.enum(['check_in', 'break', 'resume', 'check_out']) });
export const ReorderInput = z.object({
  order: z.array(id).min(1).max(200),
  reason: str(300).min(1, 'Nhập lý do chỉnh thứ tự thợ'),
});
export interface RotationLogDto {
  id: string;
  staffId: string;
  staffName: string;
  kind: RotationLogKind;
  seqBefore: number | null;
  seqAfter: number | null;
  ticketId: string | null;
  ticketCode: string | null;
  userName: string | null;
  reason: string | null;
  createdAt: number;
}

// ---------- thanh toán
export const PAY_METHODS = ['cash', 'transfer', 'card'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const PAY_METHOD_LABELS: Record<PayMethod, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ ngân hàng' };
export const PaymentsSchema = z
  .array(z.object({ method: z.enum(PAY_METHODS), amount: money }))
  .min(1)
  .max(3);

// ---------- phiếu xe (BR-13)
export const TICKET_STATUSES = ['waiting', 'washing', 'checking', 'ready', 'delivered', 'cancelled'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const OPEN_STATUSES: TicketStatus[] = ['waiting', 'washing', 'checking', 'ready'];
export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  waiting: 'Chờ rửa',
  washing: 'Đang làm',
  checking: 'Kiểm tra',
  ready: 'Chờ giao',
  delivered: 'Đã giao',
  cancelled: 'Đã hủy',
};
export const CONSENT_WAYS = ['onsite', 'phone', 'message'] as const;
export type ConsentWay = (typeof CONSENT_WAYS)[number];
export const CONSENT_LABELS: Record<ConsentWay, string> = { onsite: 'Tại chỗ', phone: 'Gọi điện', message: 'Tin nhắn' };

export const LineInput = z.object({
  serviceId: id,
  qty: z.number().int().min(1).max(20).default(1),
  /** Giá; bỏ trống = giá theo loại xe trong bảng giá. Khác bảng giá cần quyền sửa giá. */
  price: money.optional(),
});
export const TeamSchema = z
  .array(z.object({ staffId: id, share: z.number().int().min(0).max(100).optional() }))
  .max(10)
  .default([]);

export const ReceiveInput = z.object({
  /** Chống gửi trùng (BR-06). */
  clientKey: z.string().min(8).max(64),
  plate: str(20).refine(isValidPlate, 'Biển số không hợp lệ'),
  vehicleType: z.enum(VEHICLE_TYPES),
  /** Hiệu xe, màu… */
  vehicleNote: str(120).default(''),
  /** Tình trạng lúc nhận: trầy, móp, đồ để trong xe (BR-05). */
  conditionNote: str(500).default(''),
  lines: z.array(LineInput).min(1, 'Chọn ít nhất một gói').max(20),
  customerId: optId,
  /** Khách mới: tên, số điện thoại (tạo khách theo số điện thoại). */
  customerName: str(80).default(''),
  customerPhone: str(20).default(''),
  /** Dự kiến giao (ms); bỏ trống = máy tự ước tính (BR-04). */
  expectedAt: z.number().int().positive().nullish(),
  note: str(500).default(''),
});
export const TicketInfoInput = z.object({
  plate: str(20).refine(isValidPlate, 'Biển số không hợp lệ'),
  vehicleType: z.enum(VEHICLE_TYPES),
  vehicleNote: str(120).default(''),
  conditionNote: str(500).default(''),
  customerId: optId,
  expectedAt: z.number().int().positive().nullish(),
  note: str(500).default(''),
  reason: str(300).default(''),
});
export const StartInput = z.object({ bayId: id, team: TeamSchema });
export const TeamInput = z.object({ bayId: optId, team: TeamSchema, reason: str(300).default('') });
export const AddLineInput = LineInput.extend({
  /** BR-20: xe đã vào làm thì phải ghi khách đồng ý. */
  consent: z.boolean().default(false),
  consentWay: z.enum(CONSENT_WAYS).optional(),
  consentNote: str(200).default(''),
});
export const RemoveLineInput = z.object({ reason: str(300).default('') });
export const LinePriceInput = z.object({ price: money, reason: str(300).default('') });
export const ReasonInput = z.object({ reason: str(300).min(1, 'Nhập lý do') });
export const NoteInput = z.object({ note: str(300).default('') });
export const PriorityInput = z.object({ reason: str(300).min(1, 'Nhập lý do ưu tiên') });

export const DeliverInput = z.object({
  clientKey: z.string().min(8).max(64),
  discount: money.default(0),
  /** Dòng trả bằng thẻ rửa trả trước (BR-42): lineId → cardId. */
  cardUses: z
    .array(z.object({ lineId: id, cardId: id }))
    .max(20)
    .default([]),
  payments: z.array(z.object({ method: z.enum(PAY_METHODS), amount: money })).max(3),
  tips: z
    .array(z.object({ staffId: id, amount: money }))
    .max(10)
    .default([]),
  note: str(300).default(''),
});
export const AdjustInput = z.object({
  clientKey: z.string().min(8).max(64),
  amount: money.min(1, 'Nhập số tiền hoàn'),
  method: z.enum(PAY_METHODS).default('cash'),
  reason: str(300).min(1, 'Nhập lý do điều chỉnh'),
});

export interface TicketLineDto {
  id: string;
  serviceId: string;
  name: string;
  price: number;
  qty: number;
  amount: number;
  minutes: number;
  extra: boolean;
  consentWay: ConsentWay | null;
  consentNote: string;
  consentBy: string | null;
  consentAt: number | null;
  cardId: string | null;
  cardCode: string | null;
  discountShare: number;
  commission: number;
}
export interface TicketTeamDto {
  staffId: string;
  name: string;
  share: number;
  /** Tiền công đã chia cho người này (lúc giao xe). */
  commission: number;
}
export interface TicketEventDto {
  id: string;
  kind: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  userName: string | null;
  createdAt: number;
}
export interface TicketPhotoDto {
  id: string;
  kind: 'in' | 'out';
  createdAt: number;
}
export interface AdjustmentDto {
  id: string;
  amount: number;
  method: PayMethod;
  reason: string;
  day: string;
  userName: string | null;
  createdAt: number;
}
export interface ComplaintDto {
  id: string;
  ticketId: string | null;
  ticketCode: string | null;
  plate: string;
  content: string;
  status: 'open' | 'resolved';
  resolution: string;
  createdBy: string | null;
  createdAt: number;
  resolvedBy: string | null;
  resolvedAt: number | null;
}
export interface TicketDto {
  id: string;
  code: string;
  day: string;
  paidDay: string | null;
  plate: string;
  plateKey: string;
  vehicleType: VehicleType;
  vehicleNote: string;
  conditionNote: string;
  status: TicketStatus;
  bayId: string | null;
  bayName: string | null;
  queueSeq: number;
  priority: boolean;
  lines: TicketLineDto[];
  team: TicketTeamDto[];
  subtotal: number;
  discount: number;
  total: number;
  cardAmount: number;
  tipTotal: number;
  refunded: number;
  payments: { method: PayMethod; amount: number }[];
  tips: { staffId: string; staffName: string; amount: number }[];
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  expectedAt: number | null;
  receivedAt: number;
  startedAt: number | null;
  readyAt: number | null;
  calledAt: number | null;
  callCount: number;
  deliveredAt: number | null;
  reworkCount: number;
  note: string;
  createdBy: string | null;
  cancelReason: string | null;
  photos: TicketPhotoDto[];
  events?: TicketEventDto[];
  adjustments?: AdjustmentDto[];
  complaints?: ComplaintDto[];
}
export interface QueueDto {
  day: string;
  waiting: TicketDto[];
  washing: TicketDto[];
  checking: TicketDto[];
  ready: TicketDto[];
  deliveredToday: TicketDto[];
  bays: (BayDto & { ticketId: string | null; plate: string | null })[];
  /** Ước tính phút chờ cho xe nhận mới (BR-04). */
  waitMinutes: number;
  policy: Policy;
  shopName: string;
  serverTime: number;
}
export interface TicketListDto {
  tickets: TicketDto[];
  count: number;
  revenue: number;
}

// ---------- ảnh (BR-05)
export const MAX_PHOTOS = 6;
export const MAX_PHOTO_CHARS = 800_000;
export const PhotoInput = z.object({
  kind: z.enum(['in', 'out']).default('in'),
  /** data:image/jpeg;base64,… đã nén ở trình duyệt. */
  data: z
    .string()
    .max(MAX_PHOTO_CHARS, 'Ảnh quá lớn')
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Ảnh không hợp lệ'),
});

// ---------- tính toán thuần
/** Ngày yyyy-mm-dd theo múi giờ (không phụ thuộc múi giờ của máy). */
export function dayOf(ms: number, timeZone?: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const get = (k: string) => p.find((x) => x.type === k)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Hoa hồng một dòng (BR-50): phần trăm trên số tiền sau giảm giá, hoặc cố định theo số lần làm. */
export function lineCommission(kind: CommissionKind, value: number, amountAfterDiscount: number, qty: number): number {
  return kind === 'percent' ? Math.round((amountAfterDiscount * Math.min(value, 100)) / 100) : value * qty;
}

/** Chia một số tiền theo trọng số, tổng khớp từng đồng; phần lẻ dồn cho trọng số lớn trước (BR-31, BR-51). */
export function splitByWeights(weights: number[], amount: number): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total || !amount) return weights.map(() => 0);
  const parts = weights.map((w) => Math.floor((w * amount) / total));
  let rest = amount - parts.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => [w, i] as const).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) {
    const i = order[k]![1];
    parts[i] = parts[i]! + 1;
  }
  return parts;
}
/** Chia giảm giá của phiếu cho các dòng theo tỷ lệ tiền (BR-31). */
export const splitDiscount = (amounts: number[], discount: number) => splitByWeights(amounts, discount);

/** BR-51: tỷ lệ chia của nhóm thợ: để trống thì chia đều; có nhập thì tổng phải bằng 100. */
export function teamShares(team: { share?: number | null }[]): number[] | null {
  if (!team.length) return [];
  const given = team.map((m) => m.share ?? null);
  if (given.every((s) => s === null)) {
    const base = Math.floor(100 / team.length);
    const out = team.map(() => base);
    for (let i = 0; i < 100 - base * team.length; i++) out[i] = out[i]! + 1;
    return out;
  }
  if (given.some((s) => s === null)) return null;
  const sum = (given as number[]).reduce((a, b) => a + b, 0);
  return sum === 100 ? (given as number[]) : null;
}

/** BR-04: ước tính phút chờ = tổng phút các xe ở trước (chưa xong) chia số khoang đang hoạt động. */
export function estimateWait(minutesAhead: number[], activeBays: number): number {
  const sum = minutesAhead.reduce((a, b) => a + b, 0);
  return Math.ceil(sum / Math.max(1, activeBays));
}

/** Mã phiếu theo ngày: RX-yyMMdd-001 (BR-32). */
export function ticketCodePrefix(day: string): string {
  return `RX-${day.slice(2, 4)}${day.slice(5, 7)}${day.slice(8, 10)}-`;
}

/** Cộng số ngày vào yyyy-mm-dd. */
export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
