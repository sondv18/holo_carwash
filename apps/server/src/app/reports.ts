// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo theo khoảng ngày (ngày, tuần, tháng) và xuất Excel cho báo cáo, bảng tiền công.
import ExcelJS from 'exceljs';
import { PAY_METHODS, PAY_METHOD_LABELS, TICKET_STATUS_LABELS, VEHICLE_TYPE_LABELS, translate, type Lang, type PayMethod, type ReportDto, type VehicleType } from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { requirePerm } from './perm.ts';
import { payroll } from './payroll.ts';
import { getShop } from './shop.ts';
import { listTickets } from './tickets.ts';

export function report(ctx: AppContext, actor: Actor, from: string, to: string): ReportDto {
  requirePerm(actor, 'report.view');
  const q = <T = Row>(sql: string, ...p: (string | number)[]) => ctx.db.all<T & Row>(sql, ...p);
  const one = (sql: string, ...p: (string | number)[]) => ctx.db.get<Row>(sql, ...p)!;
  // Doanh thu ghi theo ngày giao xe (BR-32)
  const done = "t.status = 'delivered' AND t.paid_day >= ? AND t.paid_day <= ?";
  const tot = one(
    `SELECT COUNT(*) AS n, COALESCE(SUM(subtotal),0) AS subtotal, COALESCE(SUM(discount),0) AS discount, COALESCE(SUM(total),0) AS revenue,
       COALESCE(SUM(card_amount),0) AS card, COALESCE(SUM(tip_total),0) AS tips, COALESCE(SUM(rework_count),0) AS reworks,
       AVG((started_at - received_at) / 60000.0) AS wait, AVG((ready_at - started_at) / 60000.0) AS work
     FROM tickets t WHERE ${done}`,
    from,
    to,
  );
  const cancelled = one("SELECT COUNT(*) AS n FROM tickets WHERE status = 'cancelled' AND day >= ? AND day <= ?", from, to).n as number;
  const refunds = one('SELECT COALESCE(SUM(amount), 0) AS s FROM ticket_adjustments WHERE day >= ? AND day <= ?', from, to).s as number;
  const byMethod = Object.fromEntries(PAY_METHODS.map((m) => [m, 0])) as Record<PayMethod, number>;
  for (const r of q(`SELECT p.method, SUM(p.amount) AS s FROM payments p JOIN tickets t ON t.id = p.ticket_id WHERE ${done} GROUP BY p.method`, from, to)) byMethod[r.method as PayMethod] = r.s;
  const byDay = q(`SELECT t.paid_day AS day, COUNT(*) AS tickets, SUM(t.total) AS revenue FROM tickets t WHERE ${done} GROUP BY t.paid_day ORDER BY t.paid_day`, from, to).map((r) => ({
    day: r.day as string,
    tickets: r.tickets as number,
    revenue: r.revenue as number,
  }));
  const byVehicle = q(`SELECT t.vehicle_type, COUNT(*) AS tickets, SUM(t.total) AS revenue FROM tickets t WHERE ${done} GROUP BY t.vehicle_type ORDER BY revenue DESC`, from, to).map((r) => ({
    vehicleType: r.vehicle_type as VehicleType,
    tickets: r.tickets as number,
    revenue: r.revenue as number,
  }));
  const pay = payroll(ctx, actor, from, to);
  const byStaff = pay.rows
    .filter((r) => r.cars || r.revenue || r.tips)
    .map((r) => ({ staffId: r.staffId, name: r.name, cars: r.cars, revenue: r.revenue, commission: r.commission, tips: r.tips }))
    .sort((a, b) => b.revenue - a.revenue);
  const services = q(
    `SELECT l.name, SUM(l.qty) AS qty, SUM(l.amount - l.discount_share) AS amount FROM ticket_lines l JOIN tickets t ON t.id = l.ticket_id WHERE ${done} AND l.removed_at IS NULL GROUP BY l.name ORDER BY amount DESC LIMIT 30`,
    from,
    to,
  ).map((r) => ({ name: r.name as string, qty: r.qty as number, amount: r.amount as number }));
  const sold = one('SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS s FROM wash_cards WHERE sold_day >= ? AND sold_day <= ?', from, to);
  const cardRefund = one('SELECT COALESCE(SUM(refund), 0) AS s FROM wash_cards WHERE cancel_day >= ? AND cancel_day <= ?', from, to).s as number;
  const uses = one('SELECT COALESCE(SUM(qty), 0) AS n FROM card_uses WHERE day >= ? AND day <= ?', from, to).n as number;
  const comp = one("SELECT COUNT(*) AS n, COALESCE(SUM(status = 'open'), 0) AS o FROM complaints WHERE day >= ? AND day <= ?", from, to);
  const supplyIn = one("SELECT COALESCE(SUM(qty * unit_cost), 0) AS s FROM supply_moves WHERE kind = 'in' AND day >= ? AND day <= ?", from, to).s as number;
  const cash = q('SELECT kind, category, SUM(amount) AS amount FROM cash_entries WHERE deleted_at IS NULL AND day >= ? AND day <= ? GROUP BY kind, category ORDER BY kind, amount DESC', from, to).map(
    (r) => ({ kind: r.kind as 'in' | 'out', category: r.category as string, amount: r.amount as number }),
  );
  const cashIn = cash.filter((c) => c.kind === 'in').reduce((a, c) => a + c.amount, 0);
  const cashOut = cash.filter((c) => c.kind === 'out').reduce((a, c) => a + c.amount, 0);
  const newCustomers = one(
    `SELECT COUNT(*) AS n FROM customers c WHERE (SELECT MIN(t.paid_day) FROM tickets t WHERE t.customer_id = c.id AND t.status = 'delivered') BETWEEN ? AND ?`,
    from,
    to,
  ).n as number;
  return {
    from,
    to,
    tickets: tot.n,
    cancelled,
    subtotal: tot.subtotal,
    discount: tot.discount,
    revenue: tot.revenue,
    cardAmount: tot.card,
    refunds,
    tips: tot.tips,
    byMethod,
    byDay,
    byVehicle,
    byStaff,
    services,
    cardSales: { count: sold.n as number, amount: sold.s as number, refund: cardRefund, uses },
    avgWait: Math.round((tot.wait as number) ?? 0),
    avgWork: Math.round((tot.work as number) ?? 0),
    reworks: tot.reworks,
    complaints: comp.n as number,
    complaintsOpen: comp.o as number,
    supplyIn,
    cash,
    cashIn,
    cashOut,
    commission: pay.total.commission,
    profit: tot.revenue - tot.card - refunds + (sold.s as number) - cardRefund + cashIn - cashOut,
    newCustomers,
  };
}

// ---------- Excel
const MONEY = '#,##0';

function sheet(wb: ExcelJS.Workbook, name: string, title: string, head: string[], rows: (string | number)[][], moneyCols: number[]) {
  const ws = wb.addWorksheet(name.slice(0, 31));
  ws.addRow([title]).font = { bold: true, size: 13 };
  ws.addRow([]);
  const h = ws.addRow(head);
  h.font = { bold: true };
  h.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  });
  for (const r of rows) ws.addRow(r);
  ws.columns.forEach((c, i) => {
    c.width = i === 0 ? 24 : 15;
    if (moneyCols.includes(i)) c.numFmt = MONEY;
  });
  return ws;
}

export async function reportXlsx(ctx: AppContext, actor: Actor, from: string, to: string, lang: Lang): Promise<Buffer> {
  const r = report(ctx, actor, from, to);
  const tr = (s: string) => translate(lang, s);
  const shop = getShop(ctx).name;
  const range = `${shop} · ${from} → ${to}`;
  const wb = new ExcelJS.Workbook();
  sheet(
    wb,
    tr('Tổng quan'),
    `${tr('Báo cáo')} ${range}`,
    [tr('Chỉ tiêu'), tr('Giá trị')],
    [
      [tr('Số xe đã giao'), r.tickets],
      [tr('Phiếu đã hủy'), r.cancelled],
      [tr('Tiền dịch vụ'), r.subtotal],
      [tr('Giảm giá'), r.discount],
      [tr('Doanh thu'), r.revenue],
      [tr('Trả bằng thẻ rửa'), r.cardAmount],
      [tr('Hoàn tiền (điều chỉnh)'), r.refunds],
      [tr('Tip cho thợ'), r.tips],
      [tr('Bán thẻ rửa'), r.cardSales.amount],
      [tr('Hoàn tiền thẻ'), r.cardSales.refund],
      [tr('Lượt dùng thẻ'), r.cardSales.uses],
      [tr('Chờ trung bình (phút)'), r.avgWait],
      [tr('Làm trung bình (phút)'), r.avgWork],
      [tr('Lần làm lại'), r.reworks],
      [tr('Khiếu nại'), r.complaints],
      [tr('Nhập vật tư'), r.supplyIn],
      ...PAY_METHODS.map((m) => [tr(PAY_METHOD_LABELS[m]), r.byMethod[m]] as [string, number]),
      [tr('Thu khác'), r.cashIn],
      [tr('Chi'), r.cashOut],
      [tr('Lãi lỗ'), r.profit],
      [tr('Hoa hồng thợ'), r.commission],
      [tr('Khách mới'), r.newCustomers],
    ],
    [1],
  );
  sheet(wb, tr('Theo ngày'), range, [tr('Ngày'), tr('Số phiếu'), tr('Doanh thu')], r.byDay.map((d) => [d.day, d.tickets, d.revenue]), [2]);
  sheet(
    wb,
    tr('Theo loại xe'),
    range,
    [tr('Loại xe'), tr('Số xe'), tr('Doanh thu')],
    r.byVehicle.map((v) => [tr(VEHICLE_TYPE_LABELS[v.vehicleType]), v.tickets, v.revenue]),
    [2],
  );
  sheet(
    wb,
    tr('Theo thợ'),
    range,
    [tr('Thợ'), tr('Số xe'), tr('Doanh thu'), tr('Tiền công'), tr('Tip')],
    r.byStaff.map((s) => [s.name, s.cars, s.revenue, s.commission, s.tips]),
    [2, 3, 4],
  );
  sheet(wb, tr('Gói dịch vụ'), range, [tr('Gói'), tr('Số lượng'), tr('Doanh thu')], r.services.map((s) => [s.name, s.qty, s.amount]), [2]);
  sheet(wb, tr('Thu chi'), range, [tr('Nhóm'), tr('Loại'), tr('Số tiền')], r.cash.map((c) => [c.category, tr(c.kind === 'in' ? 'Thu' : 'Chi'), c.amount]), [2]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function payrollXlsx(ctx: AppContext, actor: Actor, from: string, to: string, lang: Lang): Promise<Buffer> {
  const p = payroll(ctx, actor, from, to);
  const tr = (s: string) => translate(lang, s);
  const wb = new ExcelJS.Workbook();
  const head = [tr('Thợ'), tr('Số xe'), tr('Doanh thu'), tr('Tiền công'), tr('Tip'), tr('Thưởng'), tr('Lương cứng'), tr('Phạt'), tr('Tạm ứng'), tr('Còn nhận')];
  const line = (n: string, r: Omit<(typeof p.rows)[number], 'staffId' | 'name'>) => [n, r.cars, r.revenue, r.commission, r.tips, r.bonus, r.salary, r.penalty, r.advance, r.net];
  const ws = sheet(wb, tr('Tiền công'), `${tr('Bảng tiền công')} ${getShop(ctx).name} · ${from} → ${to}`, head, [...p.rows.map((r) => line(r.name, r)), line(tr('Tổng'), p.total)], [2, 3, 4, 5, 6, 7, 8, 9]);
  ws.lastRow!.font = { bold: true };
  sheet(
    wb,
    tr('Khoản điều chỉnh'),
    `${from} → ${to}`,
    [tr('Ngày'), tr('Thợ'), tr('Loại'), tr('Số tiền'), tr('Ghi chú')],
    p.items.map((i) => [i.day, i.staffName, tr({ bonus: 'Thưởng', penalty: 'Phạt', advance: 'Tạm ứng', salary: 'Lương cứng' }[i.kind]), i.amount, i.note]),
    [3],
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Danh sách phiếu xe theo bộ lọc, xuất Excel. */
export async function ticketsXlsx(ctx: AppContext, actor: Actor, f: { from: string; to: string; status?: string | undefined; q?: string | undefined }, lang: Lang): Promise<Buffer> {
  const list = listTickets(ctx, actor, f);
  const tr = (s: string) => translate(lang, s);
  const wb = new ExcelJS.Workbook();
  // Giờ theo múi giờ của tiệm (như ngày doanh thu), không theo UTC: 9:00 sáng ở tiệm hiện 09:00, không phải 02:00
  const tz = getShop(ctx).timezone || undefined;
  const fmt = (ms: number | null) => {
    if (!ms) return '';
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms);
    const g = (k: string) => p.find((x) => x.type === k)!.value;
    return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`;
  };
  sheet(
    wb,
    tr('Phiếu xe'),
    `${tr('Phiếu xe')} ${getShop(ctx).name} · ${f.from} → ${f.to}`,
    [tr('Mã'), tr('Biển số'), tr('Loại xe'), tr('Trạng thái'), tr('Gói'), tr('Thợ'), tr('Nhận lúc'), tr('Giao lúc'), tr('Tổng'), tr('Trả bằng thẻ'), tr('Hoàn tiền'), tr('Khách')],
    list.tickets.map((t) => [
      t.code,
      t.plate,
      tr(VEHICLE_TYPE_LABELS[t.vehicleType]),
      tr(TICKET_STATUS_LABELS[t.status]),
      t.lines.map((l) => (l.qty > 1 ? `${l.name} x${l.qty}` : l.name)).join(', '),
      t.team.map((m) => m.name).join(', '),
      fmt(t.receivedAt),
      fmt(t.deliveredAt),
      t.total,
      t.cardAmount,
      t.refunded,
      [t.customerName, t.customerPhone].filter(Boolean).join(' '),
    ]),
    [8, 9, 10],
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}
