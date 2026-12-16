// SPDX-License-Identifier: GPL-3.0-or-later
// Khách và xe, thẻ rửa, vật tư, thu chi, tiền công, báo cáo (docs/02-dac-ta.md). Tiền là số nguyên đồng.
import { z } from 'zod';
import { type PayMethod, PAY_METHODS, VEHICLE_TYPES, type VehicleType } from './carwash.ts';

const str = (max: number) => z.string().trim().max(max);
const money = z.number().int().min(0).max(1_000_000_000);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ');

// ---------- khách hàng
export const CustomerInput = z.object({
  name: str(80).default(''),
  phone: str(20)
    .default('')
    .transform((v) => v.replace(/[^\d+]/g, '')),
  note: str(500).default(''),
});
export interface CustomerDto {
  id: string;
  name: string;
  phone: string;
  note: string;
  visits: number;
  spent: number;
  lastVisitAt: number | null;
  createdAt: number;
  /** Biển số các xe của khách (khách quen theo biển số, BR-07). */
  plates: string[];
}

// ---------- xe (BR-07)
export interface VehicleDto {
  plateKey: string;
  plate: string;
  vehicleType: VehicleType;
  note: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  visits: number;
  lastVisitAt: number | null;
}
export interface VehicleLookupDto {
  vehicle: VehicleDto | null;
  /** Phiếu đang mở của biển số này (BR-02). */
  openTicket: { id: string; code: string; status: string } | null;
  cards: WashCardDto[];
  recent: { id: string; code: string; day: string; total: number; services: string }[];
}

// ---------- thẻ rửa trả trước (BR-40 đến BR-45)
export const CARD_KINDS = ['visits', 'monthly'] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export const CARD_KIND_LABELS: Record<CardKind, string> = { visits: 'Thẻ lượt', monthly: 'Thẻ tháng' };
export const CardSellInput = z.object({
  clientKey: z.string().min(8).max(64),
  plate: str(20).min(1, 'Nhập biển số'),
  vehicleType: z.enum(VEHICLE_TYPES),
  serviceId: z.string().min(1).max(64),
  kind: z.enum(CARD_KINDS),
  /** Thẻ lượt: số lượt (1–200). Thẻ tháng: bỏ qua. */
  visits: z.number().int().min(1).max(200).default(10),
  validFrom: day,
  validTo: day,
  price: money,
  method: z.enum(PAY_METHODS).default('cash'),
  customerId: z
    .string()
    .max(64)
    .nullish()
    .transform((v) => v || null),
  note: str(300).default(''),
});
export const CardCancelInput = z.object({ reason: str(300).min(1, 'Nhập lý do hủy thẻ'), refund: money.default(0), method: z.enum(PAY_METHODS).default('cash') });
export interface WashCardDto {
  id: string;
  code: string;
  plate: string;
  plateKey: string;
  vehicleType: VehicleType;
  serviceId: string;
  serviceName: string;
  kind: CardKind;
  visitsTotal: number;
  visitsLeft: number;
  validFrom: string;
  validTo: string;
  price: number;
  method: PayMethod;
  status: 'active' | 'cancelled';
  customerId: string | null;
  customerName: string | null;
  note: string;
  soldBy: string | null;
  soldAt: number;
  soldDay: string;
  cancelReason: string | null;
  refund: number;
  /** Đã dùng hôm nay (thẻ tháng tối đa 1 lượt/ngày). */
  usedToday: boolean;
  uses?: { ticketId: string; ticketCode: string; day: string; qty: number; createdAt: number }[];
}

// ---------- hóa chất, vật tư (BR-60)
export const SupplyInput = z.object({
  name: str(120).min(1, 'Nhập tên vật tư'),
  unit: str(20).min(1, 'Nhập đơn vị'),
  minStock: z.number().int().min(0).max(1_000_000_000).default(0),
  active: z.boolean().default(true),
});
export const SUPPLY_MOVE_KINDS = ['in', 'out', 'adjust'] as const;
export type SupplyMoveKind = (typeof SUPPLY_MOVE_KINDS)[number];
export const SupplyMoveInput = z.object({
  kind: z.enum(SUPPLY_MOVE_KINDS),
  /** Nhập/xuất: số dương. Kiểm kê: số tồn thực tế đếm được. */
  qty: z.number().int().min(0).max(1_000_000_000),
  unitCost: money.default(0),
  /** Nhập kho: ghi luôn phiếu chi Vật tư vào sổ quỹ. */
  recordExpense: z.boolean().default(false),
  ticketId: z
    .string()
    .max(64)
    .nullish()
    .transform((v) => v || null),
  note: str(300).default(''),
});
export interface SupplyDto {
  id: string;
  name: string;
  unit: string;
  stock: number;
  minStock: number;
  lastCost: number;
  active: boolean;
  low: boolean;
}
export interface SupplyMoveDto {
  id: string;
  supplyId: string;
  supplyName: string;
  kind: SupplyMoveKind;
  qty: number;
  unitCost: number;
  note: string;
  ticketCode: string | null;
  day: string;
  userName: string | null;
  createdAt: number;
}

// ---------- khiếu nại (BR-65)
export const ComplaintInput = z.object({
  ticketId: z
    .string()
    .max(64)
    .nullish()
    .transform((v) => v || null),
  plate: str(20).default(''),
  content: str(1000).min(1, 'Nhập nội dung khiếu nại'),
});
export const ResolveInput = z.object({ resolution: str(1000).min(1, 'Nhập cách xử lý') });

// ---------- thu chi
export const CASH_KINDS = ['in', 'out'] as const;
export type CashKind = (typeof CASH_KINDS)[number];
/** Nhóm gợi ý; người dùng gõ nhóm khác được. */
export const CASH_CATEGORIES: Record<CashKind, string[]> = {
  in: ['Bán sản phẩm', 'Thu khác'],
  out: ['Mặt bằng', 'Điện nước', 'Vật tư', 'Lương', 'Tạm ứng', 'Nộp ngân hàng', 'Chi khác'],
};
export const CashEntryInput = z.object({
  kind: z.enum(CASH_KINDS),
  category: str(60).min(1, 'Chọn nhóm thu chi'),
  amount: money.min(1, 'Nhập số tiền'),
  method: z.enum(PAY_METHODS).default('cash'),
  note: str(300).default(''),
  day: day.optional(),
});
export interface CashEntryDto {
  id: string;
  day: string;
  kind: CashKind;
  category: string;
  amount: number;
  method: PayMethod;
  note: string;
  createdBy: string | null;
  createdAt: number;
}
export const CashCountInput = z.object({ day, counted: money, note: str(300).default('') });
export interface CashBookDto {
  day: string;
  /** Tồn đầu ngày = số kiểm két gần nhất trước ngày này (0 nếu chưa kiểm lần nào). */
  opening: number;
  openingFrom: string | null;
  ticketCash: number;
  /** Bán thẻ rửa bằng tiền mặt (BR-41). */
  cardCash: number;
  /** Hoàn tiền mặt: phiếu điều chỉnh, hủy thẻ (BR-23). */
  refundCash: number;
  cashIn: number;
  cashOut: number;
  expected: number;
  count: { counted: number; expected: number; diff: number; note: string; by: string | null; at: number } | null;
  entries: CashEntryDto[];
  /** Ngoài tiền mặt: chuyển khoản, thẻ của phiếu trong ngày (để đối chiếu sao kê). */
  ticketTransfer: number;
  ticketCard: number;
}

// ---------- tiền công
export const PAYROLL_KINDS = ['bonus', 'penalty', 'advance', 'salary'] as const;
export type PayrollKind = (typeof PAYROLL_KINDS)[number];
export const PAYROLL_KIND_LABELS: Record<PayrollKind, string> = { bonus: 'Thưởng', penalty: 'Phạt', advance: 'Tạm ứng', salary: 'Lương cứng' };
/** Lương cứng mỗi tháng của thợ, áp dụng từ ngày `from`. Bảng tiền công chia theo số ngày của kỳ trong tháng. */
export const StaffSalaryInput = z.object({ amount: money, from: day });
export interface StaffSalaryDto {
  /** Mức đang áp dụng hôm nay (0 = không có lương cứng). */
  amount: number;
  history: { from: string; amount: number; by: string | null }[];
}

export const PayrollItemInput = z.object({
  staffId: z.string().min(1).max(64),
  day,
  kind: z.enum(PAYROLL_KINDS),
  amount: money.min(1, 'Nhập số tiền'),
  note: str(300).default(''),
});
export interface PayrollItemDto {
  id: string;
  staffId: string;
  staffName: string;
  day: string;
  kind: PayrollKind;
  amount: number;
  note: string;
  createdBy: string | null;
  createdAt: number;
}
export interface PayrollRowDto {
  staffId: string;
  name: string;
  /** Số xe đã giao có thợ này trong nhóm. */
  cars: number;
  /** Phần doanh thu của thợ (tiền dịch vụ sau giảm giá chia theo tỷ lệ nhóm). */
  revenue: number;
  commission: number;
  tips: number;
  bonus: number;
  penalty: number;
  advance: number;
  salary: number;
  /** Còn nhận = hoa hồng + tip + thưởng + lương cứng − phạt − tạm ứng. */
  net: number;
}
export interface PayrollDto {
  from: string;
  to: string;
  rows: PayrollRowDto[];
  total: Omit<PayrollRowDto, 'staffId' | 'name'>;
  items: PayrollItemDto[];
  /** Kỳ đã chốt giao với khoảng đang xem. */
  closed: PayrollPeriodDto[];
}
export const PeriodInput = z.object({ from: day, to: day }).refine((p) => p.from <= p.to, { message: 'Ngày bắt đầu phải trước ngày kết thúc' });
export const ReopenInput = z.object({ reason: str(300).min(1, 'Nhập lý do mở chốt') });
export interface PayrollPeriodDto {
  id: string;
  from: string;
  to: string;
  status: 'closed' | 'reopened';
  closedBy: string | null;
  closedAt: number;
  reopenedBy: string | null;
  reopenedAt: number | null;
  reopenReason: string | null;
}

export function payrollNet(r: Pick<PayrollRowDto, 'commission' | 'tips' | 'bonus' | 'salary' | 'penalty' | 'advance'>): number {
  return r.commission + r.tips + r.bonus + r.salary - r.penalty - r.advance;
}

// ---------- báo cáo (BR-70)
export interface ReportDto {
  from: string;
  to: string;
  tickets: number;
  cancelled: number;
  subtotal: number;
  discount: number;
  /** Doanh thu dịch vụ (sau giảm giá, không gồm tip, chưa trừ điều chỉnh). */
  revenue: number;
  /** Phần trả bằng thẻ rửa (đã thu lúc bán thẻ). */
  cardAmount: number;
  /** Hoàn tiền theo phiếu điều chỉnh. */
  refunds: number;
  tips: number;
  byMethod: Record<PayMethod, number>;
  byDay: { day: string; tickets: number; revenue: number }[];
  byVehicle: { vehicleType: VehicleType; tickets: number; revenue: number }[];
  byStaff: { staffId: string; name: string; cars: number; revenue: number; commission: number; tips: number }[];
  services: { name: string; qty: number; amount: number }[];
  cardSales: { count: number; amount: number; refund: number; uses: number };
  /** Thời gian trung bình (phút): nhận → bắt đầu, bắt đầu → xong. */
  avgWait: number;
  avgWork: number;
  reworks: number;
  complaints: number;
  complaintsOpen: number;
  supplyIn: number;
  cash: { kind: CashKind; category: string; amount: number }[];
  cashIn: number;
  cashOut: number;
  commission: number;
  /** Lãi lỗ đơn giản = doanh thu dịch vụ − phần thẻ − hoàn tiền + bán thẻ − hoàn thẻ + thu khác − phiếu chi. */
  profit: number;
  newCustomers: number;
}
