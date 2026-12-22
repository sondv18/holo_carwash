// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất Excel danh sách đơn hằng ngày, cất cạnh bản sao lưu (tùy chọn trong Cài đặt > Sao lưu, mặc định bật).
// File Excel đọc được bằng Excel/Google Sheets mà không cần phần mềm: phòng khi máy hỏng hoặc cần đối chiếu nhanh.
//
// KHUÔN CHUNG cho các app HOLO: phần riêng của từng ngành chỉ là hàm dailyOrderSheets() bên dưới
// (đơn là gì, cột nào). Phần còn lại (lịch xuất, tên file, giữ 5 bản, tải về) giữ nguyên.
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { TICKET_STATUS_LABELS, VEHICLE_TYPE_LABELS, dayOf, type TicketStatus, type VehicleType } from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { backupOptions } from '../core/backup.ts';
import { badRequest, notFound } from '../core/errors.ts';
import type { Row } from '../db/database.ts';
import { requirePerm } from './perm.ts';
import { getShop } from './shop.ts';

/** Số file Excel giữ lại. */
export const ORDERS_EXCEL_KEEP = 5;
/** Khi máy tắt nhiều ngày, lúc bật lại xuất bù tối đa từng này ngày gần nhất. */
const CATCH_UP_DAYS = ORDERS_EXCEL_KEEP;
const SETTING = 'backupOrdersExcel';
const NAME_RE = /^DonHang_\d{4}-\d{2}-\d{2}\.xlsx$/;

type ColType = 'text' | 'money' | 'int' | 'datetime';
export interface Sheet {
  title: string;
  columns: { key: string; header: string; type?: ColType }[];
  rows: Record<string, unknown>[];
}

export function ordersExcelEnabled(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>(SETTING, true);
}

export function setOrdersExcelEnabled(ctx: AppContext, actor: Actor, enabled: boolean): void {
  requirePerm(actor, 'settings.manage');
  ctx.db.tx(() => {
    ctx.setSetting(SETTING, enabled);
    ctx.audit(actor, 'settings.orders_excel', 'settings', SETTING, { enabled });
  });
}

export function ordersExcelDir(ctx: AppContext): string {
  const d = path.join(backupOptions(ctx.opts.dataDir).dir, 'excel');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const tzOf = (ctx: AppContext) => getShop(ctx).timezone || undefined;

/** Ngày (yyyy-mm-dd) cách hôm nay `back` ngày; hôm nay theo múi giờ của tiệm, lùi ngày trên lịch (không lệch giờ mùa hè). */
function dayBefore(ctx: AppContext, back: number): string {
  const [y, m, d] = dayOf(ctx.now(), tzOf(ctx)).split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! - back)).toISOString().slice(0, 10);
}

const METHOD: Record<string, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', card: 'Thẻ ngân hàng' };
const methods = (s: unknown) => [...new Set(String(s ?? '').split(',').filter(Boolean))].map((m) => METHOD[m] ?? m).join(', ');

/**
 * PHẦN RIÊNG TỪNG APP: các trang tính cho đơn của một ngày (theo cột ngày làm việc của chứng từ).
 * HOLO Carwash: Phiếu rửa xe (phiếu thu tiền trong ngày theo paid_day; phiếu chưa thu / đã hủy theo ngày nhận xe,
 * cả phiếu đã hủy kèm lý do) + Dịch vụ của các phiếu đó + Thẻ rửa bán / hủy trong ngày + Hoàn tiền trong ngày.
 */
export function dailyOrderSheets(ctx: AppContext, day: string): Sheet[] {
  const WHERE = '(t.paid_day = ? OR (t.paid_day IS NULL AND t.day = ?))';
  const tickets = ctx.db.all<Row>(
    `SELECT t.*, c.name AS customer_name, c.phone AS customer_phone, b.name AS bay_name, u.full_name AS cashier,
            (SELECT GROUP_CONCAT(s.name, ', ') FROM ticket_team tt JOIN staff s ON s.id = tt.staff_id WHERE tt.ticket_id = t.id) AS team,
            (SELECT GROUP_CONCAT(p.method) FROM payments p WHERE p.ticket_id = t.id) AS methods,
            (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.ticket_id = t.id) AS paid
     FROM tickets t LEFT JOIN customers c ON c.id = t.customer_id LEFT JOIN bays b ON b.id = t.bay_id LEFT JOIN users u ON u.id = COALESCE(t.delivered_by, t.created_by)
     WHERE ${WHERE} ORDER BY COALESCE(t.delivered_at, t.received_at)`,
    day,
    day,
  );
  const lines = ctx.db.all<Row>(
    `SELECT t.code, t.plate, t.status, l.* FROM tickets t JOIN ticket_lines l ON l.ticket_id = t.id
     WHERE ${WHERE} ORDER BY COALESCE(t.delivered_at, t.received_at), l.sort`,
    day,
    day,
  );
  const cards = ctx.db.all<Row>(
    `SELECT w.*, s.name AS service_name, c.name AS customer_name, u.full_name AS seller FROM wash_cards w
     LEFT JOIN services s ON s.id = w.service_id LEFT JOIN customers c ON c.id = w.customer_id LEFT JOIN users u ON u.id = w.sold_by
     WHERE w.sold_day = ? OR w.cancel_day = ? ORDER BY w.sold_at`,
    day,
    day,
  );
  const refunds = ctx.db.all<Row>(
    `SELECT a.*, t.code, t.plate, u.full_name AS staff FROM ticket_adjustments a JOIN tickets t ON t.id = a.ticket_id LEFT JOIN users u ON u.id = a.created_by
     WHERE a.day = ? ORDER BY a.created_at`,
    day,
  );
  const st = (s: string) => TICKET_STATUS_LABELS[s as TicketStatus] ?? s;
  return [
    {
      title: 'Phiếu rửa xe',
      columns: [
        { key: 'code', header: 'Số phiếu' },
        { key: 'received', header: 'Giờ nhận xe', type: 'datetime' },
        { key: 'delivered', header: 'Giờ giao xe', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'plate', header: 'Biển số' },
        { key: 'vehicle', header: 'Loại xe' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'phone', header: 'Điện thoại' },
        { key: 'bay', header: 'Khoang rửa' },
        { key: 'team', header: 'Thợ' },
        { key: 'subtotal', header: 'Tiền dịch vụ', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'card', header: 'Trừ thẻ rửa', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'tip', header: 'Tip', type: 'money' },
        { key: 'paid', header: 'Khách trả', type: 'money' },
        { key: 'refunded', header: 'Đã hoàn', type: 'money' },
        { key: 'methods', header: 'Hình thức' },
        { key: 'cashier', header: 'Thu ngân' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: tickets.map((r) => ({
        code: r.code,
        received: r.received_at,
        delivered: r.delivered_at,
        status: st(r.status),
        plate: r.plate,
        vehicle: VEHICLE_TYPE_LABELS[r.vehicle_type as VehicleType] ?? r.vehicle_type,
        customer: r.customer_name ?? '',
        phone: r.customer_phone ?? '',
        bay: r.bay_name ?? '',
        team: r.team ?? '',
        subtotal: r.subtotal,
        discount: r.discount,
        card: r.card_amount,
        total: r.total,
        tip: r.tip_total,
        paid: r.paid,
        refunded: r.refunded,
        methods: methods(r.methods),
        cashier: r.cashier ?? '',
        note: [r.status === 'cancelled' && r.cancel_reason ? `Lý do hủy: ${r.cancel_reason}` : '', r.note].filter(Boolean).join(' · '),
      })),
    },
    {
      title: 'Dịch vụ',
      columns: [
        { key: 'code', header: 'Số phiếu' },
        { key: 'plate', header: 'Biển số' },
        { key: 'name', header: 'Dịch vụ' },
        { key: 'qty', header: 'Số lượng', type: 'int' },
        { key: 'price', header: 'Đơn giá', type: 'money' },
        { key: 'amount', header: 'Thành tiền', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'card', header: 'Trừ thẻ rửa' },
        { key: 'status', header: 'Trạng thái' },
      ],
      rows: lines.map((r) => ({
        code: r.code,
        plate: r.plate,
        name: r.name,
        qty: r.qty,
        price: r.price,
        amount: r.amount,
        discount: r.discount_share,
        card: r.card_id ? 'Có' : '',
        status: r.removed_at ? `Đã bỏ${r.remove_reason ? `: ${r.remove_reason}` : ''}` : st(r.status),
      })),
    },
    {
      title: 'Thẻ rửa',
      columns: [
        { key: 'code', header: 'Mã thẻ' },
        { key: 'at', header: 'Giờ bán', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'plate', header: 'Biển số' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'service', header: 'Dịch vụ' },
        { key: 'kind', header: 'Loại thẻ' },
        { key: 'validTo', header: 'Hạn dùng' },
        { key: 'price', header: 'Giá bán', type: 'money' },
        { key: 'method', header: 'Hình thức' },
        { key: 'refund', header: 'Hoàn khi hủy', type: 'money' },
        { key: 'seller', header: 'Người bán' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: cards.map((r) => ({
        code: r.code,
        at: r.sold_at,
        status: r.status === 'cancelled' ? 'Đã hủy' : 'Đang dùng',
        plate: r.plate,
        customer: r.customer_name ?? '',
        service: r.service_name ?? '',
        kind: r.kind === 'monthly' ? 'Theo tháng' : `${r.visits_total} lượt`,
        validTo: r.valid_to,
        price: r.price,
        method: METHOD[r.method] ?? r.method,
        refund: r.refund,
        seller: r.seller ?? '',
        note: [r.status === 'cancelled' && r.cancel_reason ? `Lý do hủy: ${r.cancel_reason}` : '', r.note].filter(Boolean).join(' · '),
      })),
    },
    {
      title: 'Hoàn tiền',
      columns: [
        { key: 'code', header: 'Số phiếu' },
        { key: 'at', header: 'Giờ', type: 'datetime' },
        { key: 'plate', header: 'Biển số' },
        { key: 'amount', header: 'Số tiền', type: 'money' },
        { key: 'method', header: 'Hình thức' },
        { key: 'reason', header: 'Lý do' },
        { key: 'staff', header: 'Người hoàn' },
      ],
      rows: refunds.map((r) => ({ code: r.code, at: r.created_at, plate: r.plate, amount: r.amount, method: METHOD[r.method] ?? r.method, reason: r.reason, staff: r.staff ?? '' })),
    },
  ];
}

/** Ngày giờ theo múi giờ tiệm, dạng Date có các thành phần UTC = giờ đồng hồ của tiệm (Excel không có múi giờ). */
function wallDate(ms: number, tz?: string): Date {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(ms));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return new Date(Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')));
}

async function sheetsToXlsx(sheets: Sheet[], tz?: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HOLO Carwash';
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.title.slice(0, 31));
    ws.addRow(s.columns.map((c) => c.header));
    ws.getRow(1).font = { bold: true };
    for (const r of s.rows)
      ws.addRow(
        s.columns.map((c) => {
          const v = r[c.key];
          if (v === null || v === undefined) return '';
          if (c.type === 'datetime') return typeof v === 'number' ? wallDate(v, tz) : '';
          return v;
        }),
      );
    s.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.type === 'money' ? 14 : c.type === 'datetime' ? 18 : Math.max(10, c.header.length + 2);
      if (c.type === 'money' || c.type === 'int') col.numFmt = '#,##0';
      if (c.type === 'datetime') col.numFmt = 'hh:mm dd/mm/yyyy';
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(ORDERS_EXCEL_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Ghi file Excel của một ngày yyyy-mm-dd (ghi đè nếu đã có). Ngày không có đơn thì không tạo file. Trả tên file hoặc null. */
export async function exportOrdersExcel(ctx: AppContext, day: string): Promise<string | null> {
  const sheets = dailyOrderSheets(ctx, day);
  if (sheets.every((s) => s.rows.length === 0)) return null;
  const name = `DonHang_${day}.xlsx`;
  const buf = await sheetsToXlsx(sheets, tzOf(ctx));
  const dir = ordersExcelDir(ctx);
  const tmp = path.join(dir, `${name}.tmp`);
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, path.join(dir, name));
  prune(dir);
  return name;
}

/**
 * Gọi định kỳ (cùng nhịp sao lưu hằng ngày). Xuất các ngày đã kết thúc chưa xuất, tối đa CATCH_UP_DAYS ngày gần nhất.
 * Ngày hôm nay chưa xuất vì còn đang làm việc.
 */
export async function runDailyOrdersExcel(ctx: AppContext): Promise<string[]> {
  if (!ordersExcelEnabled(ctx)) return [];
  const yesterday = dayBefore(ctx, 1);
  const last = ctx.getMeta('orders_excel_last_day') ?? '';
  if (last >= yesterday) return [];
  const done: string[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back--) {
    const day = dayBefore(ctx, back);
    if (day <= last) continue;
    const name = await exportOrdersExcel(ctx, day);
    if (name) done.push(name);
  }
  ctx.setMeta('orders_excel_last_day', yesterday);
  return done;
}

/** Kiểm tra mỗi giờ (lần đầu sau 1 phút). */
export function scheduleDailyOrdersExcel(ctx: AppContext, log: (msg: string, err?: unknown) => void): NodeJS.Timeout {
  const tick = () => {
    runDailyOrdersExcel(ctx).then(
      (files) => files.length && log(`orders excel ok: ${files.join(', ')}`),
      (e) => log('daily orders excel failed', e),
    );
  };
  setTimeout(tick, 60_000).unref();
  const t = setInterval(tick, 3600_000);
  t.unref();
  return t;
}

export function listOrdersExcel(ctx: AppContext, actor: Actor) {
  requirePerm(actor, 'settings.manage');
  const dir = ordersExcelDir(ctx);
  const items = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, createdAt: st.mtimeMs };
    });
  return { enabled: ordersExcelEnabled(ctx), keep: ORDERS_EXCEL_KEEP, items };
}

export function readOrdersExcel(ctx: AppContext, actor: Actor, name: string): Buffer {
  requirePerm(actor, 'settings.manage');
  if (!NAME_RE.test(name)) throw badRequest('Tên file không hợp lệ');
  const f = path.join(ordersExcelDir(ctx), name);
  if (!fs.existsSync(f)) throw notFound('File');
  return fs.readFileSync(f);
}
