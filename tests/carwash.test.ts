// SPDX-License-Identifier: GPL-3.0-or-later
// Hàng chờ xe theo biển số, phiếu xe, thẻ rửa, tiền công nhóm thợ, vật tư, khiếu nại, sổ quỹ.
// Mỗi test đặt tên theo mã quy tắc trong docs/02-dac-ta.md.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { estimateWait, normalizePlate, splitByWeights, teamShares } from '@carwash/shared';
import { Client, makeApp, setupOwner, type TestApp } from './helpers.ts';

let t: TestApp;
let owner: Client;
let clock = Date.UTC(2026, 11, 15, 2, 0, 0); // 09:00 giờ Việt Nam
const staff: Record<string, string> = {};
const svc: Record<string, string> = {};
const bay: Record<string, string> = {};

// exceljs là thư viện của máy chủ (apps/server), đọc file Excel xuất ra để kiểm nội dung
const ExcelJS = createRequire(path.resolve(__dirname, '../apps/server/package.json'))('exceljs') as typeof import('exceljs');
const tick = (min: number) => (clock += min * 60_000);
const receive = (plate: string, opts: { type?: string; services?: string[]; key?: string; c?: Client; phone?: string; name?: string } = {}) =>
  (opts.c ?? owner).req('POST', '/tickets', {
    clientKey: opts.key ?? randomUUID(),
    plate,
    vehicleType: opts.type ?? 'car4',
    lines: (opts.services ?? ['rua']).map((s) => ({ serviceId: svc[s]!, qty: 1 })),
    customerName: opts.name ?? '',
    customerPhone: opts.phone ?? '',
  });
const ok = async (p: Promise<{ statusCode: number; body: string; json: () => any }>) => {
  const r = await p;
  if (r.statusCode >= 300) throw new Error(`${r.statusCode} ${r.body}`);
  return r.json();
};
const start = (id: string, b: string, team: string[], c: Client = owner) => c.req('POST', `/tickets/${id}/start`, { bayId: bay[b], team: team.map((n) => ({ staffId: staff[n] })) });
/** Đưa phiếu tới chờ giao: bắt đầu → xong rửa → kiểm tra đạt. */
const toReady = async (id: string, b = 'k1', team = ['An']) => {
  await ok(start(id, b, team));
  await ok(owner.req('POST', `/tickets/${id}/finish`));
  return ok(owner.req('POST', `/tickets/${id}/pass`, {}));
};
const deliver = (id: string, body: Record<string, unknown>, c: Client = owner) => c.req('POST', `/tickets/${id}/deliver`, { clientKey: randomUUID(), payments: [], ...body });

beforeEach(async () => {
  clock = Date.UTC(2026, 11, 15, 2, 0, 0);
  t = await makeApp();
  (t.ctx.opts as { now?: () => number }).now = () => clock++;
  owner = await setupOwner(t.app);
  await owner.ok('PUT', '/shop', { name: 'Rửa Xe Thử', timezone: 'Asia/Ho_Chi_Minh' });
  for (const [k, name, prices, minutes, kind, value] of [
    ['rua', 'Rửa thường', { moto: 30000, car4: 80000, car7: 100000, large: null }, 20, 'percent', 30],
    ['hut', 'Hút bụi nội thất', { moto: null, car4: 50000, car7: 70000, large: null }, 15, 'percent', 20],
    ['phu', 'Phủ bóng', { moto: null, car4: 300000, car7: 350000, large: null }, 60, 'fixed', 50000],
  ] as const) {
    svc[k] = (await owner.ok('POST', '/services', { name, prices, minutes, commissionKind: kind, commissionValue: value })).id;
  }
  for (const n of ['k1', 'k2']) bay[n] = (await owner.ok('POST', '/bays', { name: n === 'k1' ? 'Khoang 1' : 'Khoang 2' })).id;
  for (const n of ['An', 'Bình', 'Cường']) {
    staff[n] = (await owner.ok('POST', '/staff', { name: n })).id;
    await owner.ok('POST', `/rotation/${staff[n]}/shift`, { action: 'check_in' });
  }
});
afterEach(async () => {
  await t.app.close();
});

describe('nhận xe', () => {
  it('BR-01 biển số chuẩn hóa: khớp dù gõ khác cách', async () => {
    expect(normalizePlate('51a-123.45')).toBe('51A12345');
    expect(normalizePlate(' 59-X1 234.56 ')).toBe('59X123456');
    const a = await ok(receive('51a-123.45'));
    expect(a.plate).toBe('51A-123.45');
    expect(a.plateKey).toBe('51A12345');
    expect((await receive('ab')).statusCode).toBe(422);
    const look = await owner.ok('GET', '/vehicles/lookup?plate=' + encodeURIComponent('51A 12345'));
    expect(look.vehicle.plate).toBe('51A-123.45');
    expect(look.openTicket.code).toBe(a.code);
  });

  it('BR-02 một biển số chỉ có một phiếu đang mở', async () => {
    const a = await ok(receive('51A-11111'));
    const r = await receive('51a11111');
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('PLATE_OPEN');
    await ok(owner.req('POST', `/tickets/${a.id}/cancel`, { reason: 'Khách đổi ý' }));
    await ok(receive('51A-11111'));
  });

  it('BR-03 giá theo loại xe; gói không áp dụng cho loại xe thì không nhận', async () => {
    const moto = await ok(receive('59X1-23456', { type: 'moto' }));
    expect(moto.total).toBe(30000);
    const car7 = await ok(receive('51G-22222', { type: 'car7', services: ['rua', 'hut'] }));
    expect(car7.total).toBe(170000);
    const r = await receive('59X1-99999', { type: 'moto', services: ['hut'] });
    expect(r.statusCode).toBe(422);
    // Đổi loại xe khi còn chờ: giá tính lại theo bảng giá
    const e = await ok(owner.req('PUT', `/tickets/${car7.id}`, { plate: '51G-22222', vehicleType: 'car4' }));
    expect(e.total).toBe(130000);
    // Giá lúc nhận được giữ khi bảng giá đổi sau đó
    await owner.ok('PUT', `/services/${svc.rua}`, { name: 'Rửa thường', prices: { moto: 35000, car4: 90000, car7: 110000, large: null }, minutes: 20 });
    expect((await owner.ok('GET', `/tickets/${moto.id}`)).total).toBe(30000);
  });

  it('BR-04 dự kiến giao = giờ nhận + chờ ước tính + thời gian các gói', async () => {
    expect(estimateWait([20, 35, 60], 2)).toBe(58);
    const a = await ok(receive('51A-00001', { services: ['rua', 'hut'] })); // 35 phút, chưa ai chờ
    expect(Math.round((a.expectedAt - a.receivedAt) / 60000)).toBe(35);
    const b = await ok(receive('51A-00002')); // chờ 35/2 → 18 phút + 20 phút
    expect(Math.round((b.expectedAt - b.receivedAt) / 60000)).toBe(38);
    const q = await owner.ok('GET', '/queue');
    expect(q.waitMinutes).toBe(Math.ceil(55 / 2));
  });

  it('BR-05 ảnh tình trạng: tối đa 6 ảnh, chỉ nhận ảnh hợp lệ', async () => {
    const a = await ok(receive('51A-00003'));
    const img = 'data:image/jpeg;base64,' + Buffer.from('anh-thu').toString('base64');
    for (let i = 0; i < 6; i++) await ok(owner.req('POST', `/tickets/${a.id}/photos`, { kind: 'in', data: img }));
    expect((await owner.req('POST', `/tickets/${a.id}/photos`, { kind: 'in', data: img })).statusCode).toBe(422);
    expect((await owner.req('POST', `/tickets/${a.id}/photos`, { kind: 'out', data: 'javascript:alert(1)' })).statusCode).toBe(422);
    const tk = await owner.ok('GET', `/tickets/${a.id}`);
    expect(tk.photos).toHaveLength(6);
    const ph = await owner.req('GET', `/photos/${tk.photos[0].id}`);
    expect(ph.headers['content-type']).toBe('image/jpeg');
    expect(ph.body).toBe('anh-thu');
  });

  it('BR-06 gửi trùng cùng mã không tạo phiếu thứ hai', async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([ok(receive('51A-00004', { key })), ok(receive('51A-00004', { key }))]);
    expect(a.id).toBe(b.id);
    expect((await owner.ok('GET', '/queue')).waiting).toHaveLength(1);
  });

  it('BR-07 khách quen theo biển số: lần sau tự nhận ra loại xe, khách, lịch sử', async () => {
    const a = await ok(receive('30E-55555', { type: 'car7', phone: '0901 234 567', name: 'Anh Tuấn' }));
    expect(a.customerName).toBe('Anh Tuấn');
    await toReady(a.id);
    await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 100000 }] }));
    const look = await owner.ok('GET', '/vehicles/lookup?plate=30e55555');
    expect(look.vehicle.vehicleType).toBe('car7');
    expect(look.vehicle.customerPhone).toBe('0901234567');
    expect(look.vehicle.visits).toBe(1);
    expect(look.recent[0].code).toBe(a.code);
    // Cùng SĐT không tạo khách thứ hai
    const b = await ok(receive('30E-66666', { phone: '0901234567' }));
    expect(b.customerId).toBe(a.customerId);
    const cust = await owner.ok('GET', '/customers?q=30E5555');
    expect(cust[0].plates).toContain('30E-55555');
    // Gõ liền không dấu thì phiếu mới vẫn hiện biển số theo dạng đã lưu
    const c = await ok(receive('30e55555', { type: 'car7' }));
    expect(c.plate).toBe('30E-55555');
  });
});

describe('hàng chờ, khoang, trạng thái', () => {
  it('BR-10 đến trước làm trước; ưu tiên phải có lý do', async () => {
    const a = await ok(receive('51A-10001'));
    const b = await ok(receive('51A-10002'));
    let q = await owner.ok('GET', '/queue');
    expect(q.waiting.map((x: { id: string }) => x.id)).toEqual([a.id, b.id]);
    expect((await owner.req('POST', `/tickets/${b.id}/priority`, { reason: '' })).statusCode).toBe(422);
    await ok(owner.req('POST', `/tickets/${b.id}/priority`, { reason: 'Khách VIP đặt trước' }));
    q = await owner.ok('GET', '/queue');
    expect(q.waiting.map((x: { id: string }) => x.id)).toEqual([b.id, a.id]);
    expect(q.waiting[0].priority).toBe(true);
  });

  it('BR-11 một khoang chỉ một xe đang làm; phải có thợ', async () => {
    const a = await ok(receive('51A-20001'));
    const b = await ok(receive('51A-20002'));
    expect((await start(a.id, 'k1', [])).statusCode).toBe(422);
    await ok(start(a.id, 'k1', ['An']));
    const r = await start(b.id, 'k1', ['Bình']);
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('BAY_BUSY');
    await ok(start(b.id, 'k2', ['Bình']));
    // Xe A sang kiểm tra vẫn giữ khoang; kiểm tra đạt thì khoang trống
    await ok(owner.req('POST', `/tickets/${a.id}/finish`));
    expect((await owner.ok('GET', '/queue')).bays.find((x: { id: string }) => x.id === bay.k1).plate).toBe('51A-20001');
    await ok(owner.req('POST', `/tickets/${a.id}/pass`, {}));
    expect((await owner.ok('GET', '/queue')).bays.find((x: { id: string }) => x.id === bay.k1).ticketId).toBeNull();
  });

  it('BR-12 giao việc thì cả nhóm xuống cuối danh sách gợi ý; hủy thì hoàn lượt', async () => {
    const names = async () => (await owner.ok('GET', '/rotation')).queue.map((x: { name: string }) => x.name);
    expect(await names()).toEqual(['An', 'Bình', 'Cường']);
    const a = await ok(receive('51A-30001'));
    await ok(start(a.id, 'k1', ['An', 'Bình']));
    expect(await names()).toEqual(['Cường', 'An', 'Bình']);
    const rot = await owner.ok('GET', '/rotation');
    expect(rot.queue.find((x: { name: string }) => x.name === 'An').busyPlate).toBe('51A-30001');
    await ok(owner.req('POST', `/tickets/${a.id}/cancel`, { reason: 'Nhầm xe' }));
    expect(await names()).toEqual(['An', 'Bình', 'Cường']);
  });

  it('BR-13 không nhảy cóc trạng thái; mỗi lần chuyển đều ghi nhật ký', async () => {
    const a = await ok(receive('51A-40001'));
    expect((await owner.req('POST', `/tickets/${a.id}/finish`)).statusCode).toBe(409);
    expect((await owner.req('POST', `/tickets/${a.id}/pass`, {})).statusCode).toBe(409);
    expect((await deliver(a.id, {})).statusCode).toBe(409);
    await toReady(a.id);
    const tk = await owner.ok('GET', `/tickets/${a.id}`);
    expect(tk.events.filter((e: { kind: string }) => e.kind === 'status').map((e: { toStatus: string }) => e.toStatus)).toEqual(['washing', 'checking', 'ready']);
    // Tắt bước kiểm tra: xong rửa là chờ giao
    await owner.ok('PUT', '/policy', { requireCheck: false });
    const b = await ok(receive('51A-40002'));
    await ok(start(b.id, 'k2', ['Bình']));
    expect((await ok(owner.req('POST', `/tickets/${b.id}/finish`))).status).toBe('ready');
  });

  it('BR-14 làm lại khi chưa đạt: bắt buộc lý do, đếm số lần, không thêm tiền', async () => {
    const a = await ok(receive('51A-50001'));
    await ok(start(a.id, 'k1', ['An']));
    await ok(owner.req('POST', `/tickets/${a.id}/finish`));
    expect((await owner.req('POST', `/tickets/${a.id}/rework`, { reason: '' })).statusCode).toBe(422);
    const r = await ok(owner.req('POST', `/tickets/${a.id}/rework`, { reason: 'Kính còn vệt nước' }));
    expect(r.status).toBe('washing');
    expect(r.reworkCount).toBe(1);
    expect(r.total).toBe(80000);
  });

  it('BR-15, BR-16 kiểm tra đạt thì chờ giao; gọi khách lấy xe đếm số lần gọi', async () => {
    const a = await ok(receive('51A-60001'));
    expect((await owner.req('POST', `/tickets/${a.id}/call`)).statusCode).toBe(409);
    await toReady(a.id);
    await ok(owner.req('POST', `/tickets/${a.id}/call`));
    const r = await ok(owner.req('POST', `/tickets/${a.id}/call`));
    expect(r.callCount).toBe(2);
    expect(r.calledAt).toBeGreaterThan(0);
    expect((await owner.ok('GET', '/queue')).ready[0].id).toBe(a.id);
  });

  it('BR-17 đổi nhóm thợ khi đang làm: tiền công theo nhóm lúc giao', async () => {
    const a = await ok(receive('51A-70001'));
    await ok(start(a.id, 'k1', ['An']));
    await ok(owner.req('POST', `/tickets/${a.id}/team`, { team: [{ staffId: staff.An }, { staffId: staff['Bình'] }], reason: 'Thêm người' }));
    await ok(owner.req('POST', `/tickets/${a.id}/finish`));
    await ok(owner.req('POST', `/tickets/${a.id}/pass`, {}));
    const d = await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 80000 }] }));
    expect(d.team.map((m: { commission: number }) => m.commission)).toEqual([12000, 12000]);
    expect(d.events.some((e: { kind: string }) => e.kind === 'team')).toBe(true);
  });
});

describe('phát sinh, sửa, hủy, điều chỉnh', () => {
  it('BR-20 phát sinh sau khi vào làm phải ghi khách đồng ý', async () => {
    const a = await ok(receive('51A-80001'));
    // Còn chờ: thêm thoải mái, không phải phát sinh
    const w = await ok(owner.req('POST', `/tickets/${a.id}/lines`, { serviceId: svc.hut, qty: 1 }));
    expect(w.lines[1].extra).toBe(false);
    await ok(start(a.id, 'k1', ['An']));
    expect((await owner.req('POST', `/tickets/${a.id}/lines`, { serviceId: svc.phu, qty: 1 })).statusCode).toBe(422);
    const r = await ok(owner.req('POST', `/tickets/${a.id}/lines`, { serviceId: svc.phu, qty: 1, consent: true, consentWay: 'phone', consentNote: 'Gọi anh Tuấn 10:15' }));
    const x = r.lines[2];
    expect(x.extra).toBe(true);
    expect(x.consentWay).toBe('phone');
    expect(x.consentBy).toBe('Chủ');
    expect(r.total).toBe(430000);
  });

  it('BR-21 bớt dịch vụ, sửa giá sau khi vào làm cần quyền và lý do', async () => {
    await owner.ok('POST', '/users', { username: 'thungan', fullName: 'Thu Ngân', role: 'cashier', password: 'matkhau123' });
    const tn = new Client(t.app);
    await tn.login('thungan', 'matkhau123');
    const a = await ok(receive('51A-90001', { services: ['rua', 'hut'] }));
    expect((await tn.req('POST', `/tickets/${a.id}/lines/${a.lines[0].id}/price`, { price: 70000 })).statusCode).toBe(403);
    await ok(start(a.id, 'k1', ['An']));
    expect((await tn.req('POST', `/tickets/${a.id}/lines/${a.lines[1].id}/remove`, { reason: 'Khách bỏ' })).statusCode).toBe(403);
    expect((await owner.req('POST', `/tickets/${a.id}/lines/${a.lines[1].id}/remove`, { reason: '' })).statusCode).toBe(422);
    const r = await ok(owner.req('POST', `/tickets/${a.id}/lines/${a.lines[1].id}/remove`, { reason: 'Khách bỏ hút bụi' }));
    expect(r.total).toBe(80000);
    expect((await owner.req('POST', `/tickets/${a.id}/lines/${a.lines[0].id}/remove`, { reason: 'x' })).statusCode).toBe(422);
    const p = await ok(owner.req('POST', `/tickets/${a.id}/lines/${a.lines[0].id}/price`, { price: 70000, reason: 'Khách quen' }));
    expect(p.total).toBe(70000);
    expect(p.events.find((e: { kind: string }) => e.kind === 'line_price').note).toBe('Khách quen');
  });

  it('BR-22 hủy phiếu chưa giao cần quyền và lý do; phiếu hủy còn trong danh sách', async () => {
    await owner.ok('POST', '/users', { username: 'thungan', fullName: 'Thu Ngân', role: 'cashier', password: 'matkhau123' });
    const tn = new Client(t.app);
    await tn.login('thungan', 'matkhau123');
    const a = await ok(receive('51A-91001'));
    expect((await tn.req('POST', `/tickets/${a.id}/cancel`, { reason: 'x' })).statusCode).toBe(403);
    expect((await owner.req('POST', `/tickets/${a.id}/cancel`, { reason: '' })).statusCode).toBe(422);
    await ok(owner.req('POST', `/tickets/${a.id}/cancel`, { reason: 'Khách bỏ về' }));
    const list = await owner.ok('GET', '/tickets?from=2026-12-15&to=2026-12-15');
    expect(list.tickets[0].status).toBe('cancelled');
    expect(list.tickets[0].cancelReason).toBe('Khách bỏ về');
  });

  it('BR-23 phiếu đã giao không sửa, không hủy; hoàn tiền bằng phiếu điều chỉnh liên kết', async () => {
    const a = await ok(receive('51A-92001'));
    await toReady(a.id);
    await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 80000 }] }));
    expect((await owner.req('POST', `/tickets/${a.id}/cancel`, { reason: 'x' })).statusCode).toBe(409);
    expect((await owner.req('PUT', `/tickets/${a.id}`, { plate: '51A-92001', vehicleType: 'car4' })).statusCode).toBe(409);
    expect((await owner.req('POST', `/tickets/${a.id}/lines`, { serviceId: svc.hut, qty: 1, consent: true, consentWay: 'onsite' })).statusCode).toBe(409);
    const key = randomUUID();
    const r = await ok(owner.req('POST', `/tickets/${a.id}/adjust`, { clientKey: key, amount: 30000, method: 'cash', reason: 'Khách phàn nàn còn bẩn' }));
    expect(r.refunded).toBe(30000);
    expect(r.adjustments).toHaveLength(1);
    // gửi lại cùng mã không hoàn thêm
    expect((await ok(owner.req('POST', `/tickets/${a.id}/adjust`, { clientKey: key, amount: 30000, method: 'cash', reason: 'x' }))).refunded).toBe(30000);
    expect((await owner.req('POST', `/tickets/${a.id}/adjust`, { clientKey: randomUUID(), amount: 60000, method: 'cash', reason: 'x' })).statusCode).toBe(422);
    const book = await owner.ok('GET', '/cash?day=2026-12-15');
    expect(book.ticketCash).toBe(80000);
    expect(book.refundCash).toBe(30000);
    expect(book.expected).toBe(50000);
  });

  it('BR-24 kỳ lương đã chốt: không giao xe, không điều chỉnh trong kỳ', async () => {
    const a = await ok(receive('51A-93001'));
    await toReady(a.id);
    await owner.ok('POST', '/payroll/periods', { from: '2026-12-01', to: '2026-12-31' });
    const r = await deliver(a.id, { payments: [{ method: 'cash', amount: 80000 }] });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('PERIOD_CLOSED');
  });
});

describe('giao xe, thu tiền', () => {
  it('BR-30, BR-31 tổng trả phải khớp; giảm giá cần quyền, chia khớp từng đồng', async () => {
    const a = await ok(receive('51A-A0001', { services: ['rua', 'hut'] }));
    await toReady(a.id);
    expect((await deliver(a.id, { payments: [{ method: 'cash', amount: 100000 }] })).statusCode).toBe(422);
    const d = await ok(
      deliver(a.id, {
        discount: 10001,
        payments: [
          { method: 'cash', amount: 50000 },
          { method: 'transfer', amount: 89999 },
        ],
        tips: [{ staffId: staff.An, amount: 20000 }],
      }),
    );
    expect(d.status).toBe('delivered');
    expect(d.total).toBe(119999);
    expect(d.lines.reduce((s: number, l: { discountShare: number }) => s + l.discountShare, 0)).toBe(10001);
    expect(d.tipTotal).toBe(20000);
  });

  it('BR-32 ngày doanh thu là ngày giao, mã phiếu theo ngày nhận', async () => {
    const a = await ok(receive('51A-B0001'));
    expect(a.code).toBe('RX-261215-001');
    await toReady(a.id);
    clock = Date.UTC(2026, 11, 15, 18, 0, 0); // 01:00 ngày 16 giờ Việt Nam
    const d = await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 80000 }] }));
    expect(d.day).toBe('2026-12-15');
    expect(d.paidDay).toBe('2026-12-16');
    const r = await owner.ok('GET', '/reports?from=2026-12-16&to=2026-12-16');
    expect(r.revenue).toBe(80000);
  });

  it('BR-06 giao xe gửi lại cùng mã không thu hai lần', async () => {
    const a = await ok(receive('51A-C0001'));
    await toReady(a.id);
    const key = randomUUID();
    const body = { clientKey: key, payments: [{ method: 'cash', amount: 80000 }] };
    await ok(owner.req('POST', `/tickets/${a.id}/deliver`, body));
    const again = await ok(owner.req('POST', `/tickets/${a.id}/deliver`, body));
    expect(again.payments).toHaveLength(1);
  });
});

describe('thẻ rửa', () => {
  const sell = (plate: string, kind: 'visits' | 'monthly', extra: Record<string, unknown> = {}) =>
    owner.req('POST', '/cards', {
      clientKey: randomUUID(),
      plate,
      vehicleType: 'car4',
      serviceId: svc.rua,
      kind,
      visits: 3,
      validFrom: '2026-12-01',
      validTo: '2026-12-31',
      price: 700000,
      method: 'cash',
      ...extra,
    });

  it('BR-40, BR-41 bán thẻ gắn biển số, thu tiền vào sổ quỹ ngày bán', async () => {
    const c = await ok(sell('51K-12345', 'visits'));
    expect(c.code).toBe('TR-00001');
    expect(c.visitsLeft).toBe(3);
    expect((await sell('51K-12345', 'visits', { serviceId: svc.hut, vehicleType: 'moto' })).statusCode).toBe(422);
    const book = await owner.ok('GET', '/cash?day=2026-12-15');
    expect(book.cardCash).toBe(700000);
    const look = await owner.ok('GET', '/vehicles/lookup?plate=51k12345');
    expect(look.cards[0].id).toBe(c.id);
  });

  it('BR-42 dùng thẻ lúc giao: đúng xe, đúng gói, còn hạn, còn lượt', async () => {
    const c = await ok(sell('51K-22222', 'visits', { visits: 1 }));
    const other = await ok(sell('51K-99999', 'visits'));
    const a = await ok(receive('51K-22222', { services: ['rua', 'hut'] }));
    await toReady(a.id);
    const rua = a.lines[0].id;
    const hut = a.lines[1].id;
    expect((await deliver(a.id, { cardUses: [{ lineId: rua, cardId: other.id }], payments: [{ method: 'cash', amount: 50000 }] })).json().code).toBe('CARD_PLATE');
    expect((await deliver(a.id, { cardUses: [{ lineId: hut, cardId: c.id }], payments: [{ method: 'cash', amount: 80000 }] })).json().code).toBe('CARD_SERVICE');
    const d = await ok(deliver(a.id, { cardUses: [{ lineId: rua, cardId: c.id }], payments: [{ method: 'cash', amount: 50000 }] }));
    expect(d.cardAmount).toBe(80000);
    expect(d.lines[0].cardCode).toBe('TR-00001');
    expect((await owner.ok('GET', `/cards/${c.id}`)).visitsLeft).toBe(0);
    // Hết lượt
    const b = await ok(receive('51K-22222'));
    await toReady(b.id, 'k2');
    expect((await deliver(b.id, { cardUses: [{ lineId: b.lines[0].id, cardId: c.id }], payments: [] })).json().code).toBe('CARD_EMPTY');
    // Hết hạn
    const e = await ok(sell('51K-33333', 'visits', { validFrom: '2026-11-01', validTo: '2026-11-30' }));
    const x = await ok(receive('51K-33333'));
    await toReady(x.id, 'k1');
    expect((await deliver(x.id, { cardUses: [{ lineId: x.lines[0].id, cardId: e.id }], payments: [] })).json().code).toBe('CARD_EXPIRED');
  });

  it('BR-43 chống trừ trùng: thẻ tháng một lượt mỗi ngày; gửi lại không trừ thêm', async () => {
    const m = await ok(sell('51K-44444', 'monthly'));
    const a = await ok(receive('51K-44444'));
    await toReady(a.id);
    const key = randomUUID();
    const body = { clientKey: key, cardUses: [{ lineId: a.lines[0].id, cardId: m.id }], payments: [] };
    await ok(owner.req('POST', `/tickets/${a.id}/deliver`, body));
    await ok(owner.req('POST', `/tickets/${a.id}/deliver`, body));
    expect((await owner.ok('GET', `/cards/${m.id}`)).uses).toHaveLength(1);
    const b = await ok(receive('51K-44444'));
    await toReady(b.id);
    expect((await deliver(b.id, { cardUses: [{ lineId: b.lines[0].id, cardId: m.id }], payments: [] })).json().code).toBe('CARD_TODAY');
    // Thẻ lượt: hai dòng cùng phiếu không trừ cùng một thẻ
    const v = await ok(sell('51K-55555', 'visits'));
    const c = await ok(receive('51K-55555', { services: ['rua'] }));
    await ok(owner.req('POST', `/tickets/${c.id}/lines`, { serviceId: svc.rua, qty: 1 }));
    await toReady(c.id, 'k2');
    const cc = await owner.ok('GET', `/tickets/${c.id}`);
    const r = await deliver(c.id, { cardUses: cc.lines.map((l: { id: string }) => ({ lineId: l.id, cardId: v.id })), payments: [] });
    expect(r.json().code).toBe('CARD_TWICE');
  });

  it('BR-44 hủy thẻ có lý do, hoàn tiền không vượt giá bán, ghi sổ quỹ', async () => {
    await owner.ok('POST', '/users', { username: 'thungan', fullName: 'Thu Ngân', role: 'cashier', password: 'matkhau123' });
    const tn = new Client(t.app);
    await tn.login('thungan', 'matkhau123');
    const c = await ok(sell('51K-66666', 'visits'));
    expect((await tn.req('POST', `/cards/${c.id}/cancel`, { reason: 'x' })).statusCode).toBe(403);
    expect((await owner.req('POST', `/cards/${c.id}/cancel`, { reason: 'x', refund: 800000 })).statusCode).toBe(422);
    const r = await ok(owner.req('POST', `/cards/${c.id}/cancel`, { reason: 'Khách bán xe', refund: 500000 }));
    expect(r.status).toBe('cancelled');
    expect((await owner.ok('GET', '/cash?day=2026-12-15')).refundCash).toBe(500000);
  });

  it('BR-45 lọc thẻ sắp hết hạn, sắp hết lượt', async () => {
    await ok(sell('51K-77777', 'visits', { visits: 10, validTo: '2026-12-20' }));
    await ok(sell('51K-88888', 'visits', { visits: 2, validTo: '2027-06-30' }));
    await ok(sell('51K-99998', 'visits', { visits: 10, validTo: '2027-06-30' }));
    const exp = await owner.ok('GET', '/cards?filter=expiring');
    expect(exp.map((c: { plate: string }) => c.plate).sort()).toEqual(['51K-77777', '51K-88888']);
  });
});

describe('tiền công nhóm thợ', () => {
  it('BR-50, BR-51 chia đều hoặc theo tỷ lệ, khớp từng đồng', async () => {
    expect(teamShares([{}, {}, {}])).toEqual([34, 33, 33]);
    expect(teamShares([{ share: 60 }, { share: 30 }])).toBeNull();
    expect(splitByWeights([34, 33, 33], 10001)).toEqual([3401, 3300, 3300]);
    const a = await ok(receive('51A-D0001', { services: ['rua', 'phu'] }));
    expect((await start(a.id, 'k1', ['An', 'Bình'], owner)).statusCode).toBe(200);
    await ok(owner.req('POST', `/tickets/${a.id}/team`, { team: [{ staffId: staff.An, share: 70 }, { staffId: staff['Bình'], share: 30 }] }));
    expect((await owner.req('POST', `/tickets/${a.id}/team`, { team: [{ staffId: staff.An, share: 70 }, { staffId: staff['Bình'], share: 20 }] })).statusCode).toBe(422);
    await ok(owner.req('POST', `/tickets/${a.id}/finish`));
    await ok(owner.req('POST', `/tickets/${a.id}/pass`, {}));
    const d = await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 380000 }] }));
    // Rửa 80.000 × 30% = 24.000; Phủ bóng cố định 50.000 → tổng 74.000, chia 70/30
    const com = d.team.map((m: { commission: number }) => m.commission);
    expect(com).toEqual([51800, 22200]);
    const p = await owner.ok('GET', '/payroll?from=2026-12-15&to=2026-12-15');
    const an = p.rows.find((r: { name: string }) => r.name === 'An');
    expect(an.cars).toBe(1);
    expect(an.commission).toBe(51800);
    expect(an.revenue + p.rows.find((r: { name: string }) => r.name === 'Bình').revenue).toBe(380000);
  });

  it('BR-52 tiền công lưu cố định lúc giao; đổi mức sau không đổi tiền cũ', async () => {
    const a = await ok(receive('51A-E0001'));
    await toReady(a.id);
    await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 80000 }] }));
    await owner.ok('PUT', `/services/${svc.rua}`, { name: 'Rửa thường', prices: { moto: 30000, car4: 80000, car7: 100000, large: null }, minutes: 20, commissionKind: 'percent', commissionValue: 50 });
    const p = await owner.ok('GET', '/payroll?from=2026-12-15&to=2026-12-15');
    expect(p.rows.find((r: { name: string }) => r.name === 'An').commission).toBe(24000);
  });

  it('BR-53 tip 100% cho thợ, thợ chỉ xem tiền công của mình', async () => {
    const u = await owner.ok('POST', '/users', { username: 'thoan', fullName: 'An', role: 'washer', password: 'matkhau123' });
    await owner.ok('PUT', `/staff/${staff.An}`, { name: 'An', userId: u.id });
    const a = await ok(receive('51A-F0001'));
    await toReady(a.id);
    await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 100000 }], tips: [{ staffId: staff.An, amount: 20000 }] }));
    const tho = new Client(t.app);
    await tho.login('thoan', 'matkhau123');
    const p = await tho.ok('GET', '/payroll?from=2026-12-15&to=2026-12-15');
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0].tips).toBe(20000);
    expect(p.rows[0].net).toBe(44000);
    // thợ bấm xong rửa được, không giao xe được
    const b = await ok(receive('51A-F0002'));
    await ok(start(b.id, 'k1', ['An']));
    await ok(tho.req('POST', `/tickets/${b.id}/finish`));
    await ok(owner.req('POST', `/tickets/${b.id}/pass`, {}));
    expect((await deliver(b.id, { payments: [{ method: 'cash', amount: 80000 }] }, tho)).statusCode).toBe(403);
  });
  it('BR-80 thợ rửa tự bắt đầu xe mình làm, không giao xe cho người khác', async () => {
    const u = await owner.ok('POST', '/users', { username: 'thobinh', fullName: 'Bình', role: 'washer', password: 'matkhau123' });
    await owner.ok('PUT', `/staff/${staff.Bình}`, { name: 'Bình', userId: u.id });
    const tho = new Client(t.app);
    await tho.login('thobinh', 'matkhau123');
    const a = await ok(receive('51A-F0010'));
    // không có tên mình trong nhóm: bị chặn
    const other = await tho.req('POST', `/tickets/${a.id}/start`, { bayId: bay.k1, team: [{ staffId: staff.An }] });
    expect(other.statusCode).toBe(403);
    // có tên mình (kèm thợ khác): bắt đầu được, rồi báo xong rửa
    const s = await ok(tho.req('POST', `/tickets/${a.id}/start`, { bayId: bay.k1, team: [{ staffId: staff.Bình }, { staffId: staff.An }] }));
    expect(s.status).toBe('washing');
    expect((await ok(tho.req('POST', `/tickets/${a.id}/finish`))).status).not.toBe('washing');
    // tài khoản thợ chưa gắn với thợ nào thì không bắt đầu được
    await owner.ok('POST', '/users', { username: 'thomoi', fullName: 'Mới', role: 'washer', password: 'matkhau123' });
    const moi = new Client(t.app);
    await moi.login('thomoi', 'matkhau123');
    const b = await ok(receive('51A-F0011'));
    expect((await moi.req('POST', `/tickets/${b.id}/start`, { bayId: bay.k2, team: [{ staffId: staff.Cường }] })).statusCode).toBe(403);
    // thợ vẫn không nhận xe được
    expect((await receive('51A-F0012', { c: tho })).statusCode).toBe(403);
  });
});

describe('vật tư, khiếu nại, báo cáo', () => {
  it('BR-60 nhập kho ghi phiếu chi, xuất dùng không âm, kiểm kê có lý do', async () => {
    const s = await owner.ok('POST', '/supplies', { name: 'Nước rửa xe bọt tuyết', unit: 'lít', minStock: 5 });
    const a = await owner.ok('POST', `/supplies/${s.id}/moves`, { kind: 'in', qty: 20, unitCost: 45000, recordExpense: true });
    expect(a.stock).toBe(20);
    expect((await owner.ok('GET', '/cash?day=2026-12-15')).entries[0].amount).toBe(900000);
    const o = await owner.ok('POST', `/supplies/${s.id}/moves`, { kind: 'out', qty: 16, note: 'Ca sáng' });
    expect(o.low).toBe(true);
    expect((await owner.req('POST', `/supplies/${s.id}/moves`, { kind: 'out', qty: 5 })).statusCode).toBe(409);
    expect((await owner.req('POST', `/supplies/${s.id}/moves`, { kind: 'adjust', qty: 3 })).statusCode).toBe(422);
    const k = await owner.ok('POST', `/supplies/${s.id}/moves`, { kind: 'adjust', qty: 3, note: 'Kiểm kê cuối tuần' });
    expect(k.stock).toBe(3);
    const moves = await owner.ok('GET', `/supply-moves?supplyId=${s.id}`);
    expect(moves[0].qty).toBe(-1);
  });

  it('BR-65 khiếu nại gắn phiếu, xử lý có ghi người và cách xử lý', async () => {
    const a = await ok(receive('51A-G0001'));
    const c = await owner.ok('POST', '/complaints', { ticketId: a.id, content: 'Xe còn vết bẩn ở mâm' });
    expect(c.plate).toBe('51A-G0001');
    expect((await owner.ok('GET', `/tickets/${a.id}`)).complaints).toHaveLength(1);
    const r = await owner.ok('POST', `/complaints/${c.id}/resolve`, { resolution: 'Rửa lại mâm miễn phí' });
    expect(r.status).toBe('resolved');
    expect(r.resolvedBy).toBe('Chủ');
    expect(await owner.ok('GET', '/complaints?status=open')).toHaveLength(0);
  });

  it('BR-70 báo cáo theo loại xe, gói, thợ, thời gian chờ, thẻ; xuất Excel', async () => {
    const a = await ok(receive('51A-H0001'));
    tick(10);
    await ok(start(a.id, 'k1', ['An']));
    tick(20);
    await ok(owner.req('POST', `/tickets/${a.id}/finish`));
    await ok(owner.req('POST', `/tickets/${a.id}/pass`, {}));
    await ok(deliver(a.id, { payments: [{ method: 'transfer', amount: 80000 }] }));
    const m = await ok(receive('59X1-11111', { type: 'moto' }));
    await toReady(m.id, 'k2', ['Bình']);
    await ok(deliver(m.id, { payments: [{ method: 'cash', amount: 30000 }] }));
    const r = await owner.ok('GET', '/reports?from=2026-12-15&to=2026-12-15');
    expect(r.tickets).toBe(2);
    expect(r.revenue).toBe(110000);
    expect(r.byVehicle.find((v: { vehicleType: string }) => v.vehicleType === 'moto').revenue).toBe(30000);
    expect(r.byMethod.transfer).toBe(80000);
    expect(r.avgWait).toBeGreaterThanOrEqual(5);
    expect(r.byStaff.map((s: { name: string }) => s.name).sort()).toEqual(['An', 'Bình']);
    const x = await owner.req('GET', '/reports/export?from=2026-12-15&to=2026-12-15');
    expect(x.headers['content-type']).toContain('spreadsheetml');
    const y = await owner.req('GET', '/tickets/export?from=2026-12-15&to=2026-12-15&q=51A');
    expect(y.statusCode).toBe(200);
    const l = await owner.ok('GET', '/tickets?from=2026-12-15&to=2026-12-15&q=59x1');
    expect(l.tickets).toHaveLength(1);
  });

  it('BR-70 Excel danh sách phiếu ghi giờ nhận, giờ giao theo giờ tiệm (không phải UTC)', async () => {
    clock = Date.UTC(2026, 11, 15, 2, 0, 0); // 09:00 giờ Việt Nam
    const a = await ok(receive('51A-H0009'));
    await toReady(a.id);
    clock = Date.UTC(2026, 11, 15, 18, 30, 0); // 01:30 ngày 16 giờ Việt Nam
    await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 80000 }] }));
    const y = await owner.req('GET', '/tickets/export?from=2026-12-15&to=2026-12-15');
    expect(y.statusCode).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(y.rawPayload as unknown as ArrayBuffer);
    const cells: string[] = [];
    wb.worksheets[0]!.eachRow((r) => r.eachCell((c) => cells.push(String(c.value))));
    expect(cells).toContain('2026-12-15 09:00');
    expect(cells).toContain('2026-12-16 01:30');
    expect(cells).not.toContain('2026-12-15 02:00');
    expect(cells.some((c) => c.includes('UTC'))).toBe(false);
  });

  it('BR-71 sổ quỹ cuối ca: tiền mặt giao xe + bán thẻ − hoàn + thu − chi; kiểm két ghi chênh lệch', async () => {
    const a = await ok(receive('51A-I0001'));
    await toReady(a.id);
    await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 80000 }] }));
    await owner.ok('POST', '/cards', {
      clientKey: randomUUID(),
      plate: '51A-I0002',
      vehicleType: 'car4',
      serviceId: svc.rua,
      kind: 'monthly',
      validFrom: '2026-12-15',
      validTo: '2027-01-14',
      price: 500000,
      method: 'cash',
    });
    await owner.ok('POST', '/cash/entries', { kind: 'out', category: 'Điện nước', amount: 30000 });
    const b = await owner.ok('GET', '/cash?day=2026-12-15');
    expect(b.expected).toBe(550000);
    const c = await owner.ok('POST', '/cash/count', { day: '2026-12-15', counted: 540000 });
    expect(c.count.diff).toBe(-10000);
  });

  it('BR-80 thu ngân nhận xe, giao xe, bán thẻ; không xem báo cáo, không hủy phiếu', async () => {
    await owner.ok('POST', '/users', { username: 'thungan', fullName: 'Thu Ngân', role: 'cashier', password: 'matkhau123' });
    const tn = new Client(t.app);
    await tn.login('thungan', 'matkhau123');
    const a = await ok(receive('51A-J0001', { c: tn }));
    await ok(start(a.id, 'k1', ['An'], tn));
    await ok(tn.req('POST', `/tickets/${a.id}/finish`));
    await ok(tn.req('POST', `/tickets/${a.id}/pass`, {}));
    await ok(deliver(a.id, { payments: [{ method: 'cash', amount: 80000 }] }, tn));
    expect((await tn.req('GET', '/reports?from=2026-12-15&to=2026-12-15')).statusCode).toBe(403);
    expect((await tn.req('POST', `/tickets/${a.id}/adjust`, { clientKey: randomUUID(), amount: 1000, reason: 'x' })).statusCode).toBe(403);
  });
});
