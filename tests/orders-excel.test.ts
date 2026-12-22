// SPDX-License-Identifier: GPL-3.0-or-later
// Excel đơn hàng hằng ngày: tùy chọn trong Cài đặt > Sao lưu, mặc định bật, giữ 5 bản gần nhất.
// Với tiệm rửa xe: phiếu rửa xe + dịch vụ + thẻ rửa + hoàn tiền của ngày làm việc.
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { exportOrdersExcel, ordersExcelDir, runDailyOrdersExcel } from '../apps/server/src/app/ordersExcel.ts';
import { Client, makeApp, setupOwner, type TestApp } from './helpers.ts';

// exceljs là phụ thuộc của apps/server, nạp từ đó để đọc lại file đã xuất.
const ExcelJS = createRequire(new URL('../apps/server/package.json', import.meta.url))('exceljs') as typeof import('exceljs');
const DAY = 86400_000;
const clock = { now: 0 };
let dir: string;
let t: TestApp;
let c: Client;
const svc: Record<string, string> = {};
const staff: Record<string, string> = {};
let bay = '';
let n = 0;

beforeEach(async () => {
  clock.now = Date.UTC(2026, 11, 14, 3, 30); // 10:30 ngày 14/12/2026 giờ Việt Nam
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-xl-'));
  t = await makeApp();
  t.ctx.opts.now = () => clock.now;
  t.ctx.opts.dataDir = dir;
  c = await setupOwner(t.app);
  await c.ok('PUT', '/shop', { name: 'Rửa Xe Thử', timezone: 'Asia/Ho_Chi_Minh' });
  svc.rua = (await c.ok('POST', '/services', { name: 'Rửa thường', prices: { moto: 30000, car4: 80000, car7: 100000, large: null }, minutes: 20, commissionKind: 'percent', commissionValue: 30 })).id;
  svc.hut = (await c.ok('POST', '/services', { name: 'Hút bụi nội thất', prices: { moto: null, car4: 50000, car7: 70000, large: null }, minutes: 15, commissionKind: 'percent', commissionValue: 20 })).id;
  bay = (await c.ok('POST', '/bays', { name: 'Khoang 1' })).id;
  staff.An = (await c.ok('POST', '/staff', { name: 'An' })).id;
});
afterEach(async () => {
  await t.app.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Một xe rửa + hút bụi (130.000, tiền mặt, giao trong ngày) và một xe bị hủy có lý do. */
async function oneDay() {
  await c.req('POST', `/rotation/${staff.An}/shift`, { action: 'check_in' });
  const plate = `51A-${String(10000 + ++n * 2).slice(0, 3)}.${String(10 + n).slice(0, 2)}`;
  const a = await c.ok('POST', '/tickets', { clientKey: randomUUID(), plate, vehicleType: 'car4', lines: [{ serviceId: svc.rua, qty: 1 }, { serviceId: svc.hut, qty: 1 }], customerName: 'Anh Tuấn', customerPhone: '0900000002' });
  await c.ok('POST', `/tickets/${a.id}/start`, { bayId: bay, team: [{ staffId: staff.An }] });
  await c.ok('POST', `/tickets/${a.id}/finish`);
  await c.ok('POST', `/tickets/${a.id}/pass`, {});
  clock.now += 30 * 60_000;
  await c.ok('POST', `/tickets/${a.id}/deliver`, { clientKey: randomUUID(), payments: [{ method: 'cash', amount: 130000 }] });
  const b = await c.ok('POST', '/tickets', { clientKey: randomUUID(), plate: `59X-${100 + n}.99`, vehicleType: 'moto', lines: [{ serviceId: svc.rua, qty: 1 }] });
  await c.ok('POST', `/tickets/${b.id}/cancel`, { reason: 'Khách đổi ý' });
  return a;
}

describe('Excel đơn hàng hằng ngày', () => {
  it('mặc định bật; hôm nay chưa xuất, qua ngày thì xuất đúng 1 file có phiếu và dịch vụ; chạy lại không trùng', async () => {
    expect((await c.ok('GET', '/admin/orders-excel')).enabled).toBe(true);
    const tk = await oneDay();
    expect(await runDailyOrdersExcel(t.ctx)).toEqual([]); // ngày đang làm chưa xuất
    clock.now += DAY;
    expect(await runDailyOrdersExcel(t.ctx)).toEqual(['DonHang_2026-12-14.xlsx']);
    expect(await runDailyOrdersExcel(t.ctx)).toEqual([]);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(ordersExcelDir(t.ctx), 'DonHang_2026-12-14.xlsx'));
    const ws = wb.getWorksheet('Phiếu rửa xe')!;
    expect(ws.rowCount).toBe(3);
    expect(ws.getRow(1).getCell(14).value).toBe('Tổng tiền');
    expect(ws.getRow(2).getCell(1).value).toBe(tk.code);
    expect(ws.getRow(2).getCell(5).value).toBe(tk.plate);
    expect(ws.getRow(2).getCell(7).value).toBe('Anh Tuấn');
    expect(ws.getRow(2).getCell(10).value).toBe('An');
    expect(ws.getRow(2).getCell(14).value).toBe(130000);
    expect(ws.getRow(2).getCell(16).value).toBe(130000);
    expect(ws.getRow(2).getCell(18).value).toBe('Tiền mặt');
    const at = ws.getRow(2).getCell(2).value as Date; // giờ tiệm (10:30), không theo giờ máy chủ
    expect([at.getUTCHours(), at.getUTCMinutes(), at.getUTCDate()]).toEqual([10, 30, 14]);
    expect(ws.getColumn(14).numFmt).toBe('#,##0');
    expect(String(ws.getRow(3).getCell(20).value)).toContain('Khách đổi ý');
    const lines = wb.getWorksheet('Dịch vụ')!;
    expect(lines.rowCount).toBe(4);
    expect(lines.getRow(2).getCell(3).value).toBe('Rửa thường');
    expect(lines.getRow(2).getCell(6).value).toBe(80000);
  });

  it('máy tắt nhiều ngày: xuất bù các ngày có phiếu, ghi nhớ ngày đã xuất', async () => {
    await oneDay();
    clock.now += 2 * DAY;
    await oneDay();
    clock.now += 3 * DAY;
    expect(await runDailyOrdersExcel(t.ctx)).toEqual(['DonHang_2026-12-14.xlsx', 'DonHang_2026-12-16.xlsx']);
    expect(t.ctx.getMeta('orders_excel_last_day')).toBe('2026-12-18');
  });

  it('API liệt kê và tải về; người không có quyền cài đặt bị chặn; tên file lạ bị chặn', async () => {
    await oneDay();
    clock.now += DAY;
    await runDailyOrdersExcel(t.ctx);
    const list = await c.ok('GET', '/admin/orders-excel');
    expect(list.keep).toBe(5);
    expect(list.items.map((f: { name: string }) => f.name)).toEqual(['DonHang_2026-12-14.xlsx']);
    const dl = await c.req('GET', '/admin/orders-excel/DonHang_2026-12-14.xlsx/download');
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toContain('spreadsheetml');
    expect(dl.rawPayload.subarray(0, 2).toString()).toBe('PK');
    expect((await c.req('GET', '/admin/orders-excel/..%2Fcarwash.db/download')).statusCode).toBe(422);
    expect((await c.req('GET', '/admin/orders-excel/DonHang_2020-01-01.xlsx/download')).statusCode).toBe(404);
    for (const role of ['manager', 'cashier']) {
      await c.ok('POST', '/users', { username: `u_${role}`, fullName: role, role, password: 'matkhau123' });
      const u = new Client(t.app);
      await u.login(`u_${role}`, 'matkhau123');
      expect((await u.req('GET', '/admin/orders-excel')).statusCode).toBe(403);
      expect((await u.req('GET', '/admin/orders-excel/DonHang_2026-12-14.xlsx/download')).statusCode).toBe(403);
      expect((await u.req('PUT', '/admin/orders-excel', { enabled: false })).statusCode).toBe(403);
    }
  });

  it('giữ 5 bản gần nhất, không xóa file khác', async () => {
    await oneDay();
    const xl = ordersExcelDir(t.ctx);
    for (let d = 1; d <= 6; d++) fs.writeFileSync(path.join(xl, `DonHang_2026-12-0${d}.xlsx`), 'x');
    fs.writeFileSync(path.join(xl, 'ghi-chu.txt'), 'không phải file Excel đơn, không được xóa');
    expect(await exportOrdersExcel(t.ctx, '2026-12-14')).toBe('DonHang_2026-12-14.xlsx');
    const kept = fs.readdirSync(xl).filter((f) => f.startsWith('DonHang_')).sort();
    expect(kept).toEqual(['DonHang_2026-12-03.xlsx', 'DonHang_2026-12-04.xlsx', 'DonHang_2026-12-05.xlsx', 'DonHang_2026-12-06.xlsx', 'DonHang_2026-12-14.xlsx']);
    expect(fs.existsSync(path.join(xl, 'ghi-chu.txt'))).toBe(true);
  });

  it('ngày không có phiếu không tạo file; tắt tùy chọn thì không xuất', async () => {
    expect(await exportOrdersExcel(t.ctx, '2026-12-14')).toBeNull();
    expect((await c.ok('PUT', '/admin/orders-excel', { enabled: false })).enabled).toBe(false);
    expect((await c.ok('GET', '/admin/orders-excel')).enabled).toBe(false);
    await oneDay();
    clock.now += DAY;
    expect(await runDailyOrdersExcel(t.ctx)).toEqual([]);
    expect(fs.readdirSync(ordersExcelDir(t.ctx))).toEqual([]);
  });
});
