// SPDX-License-Identifier: GPL-3.0-or-later
// Tạo dữ liệu mẫu cho máy thử (KHÔNG dùng cho tiệm thật): tài khoản, thợ, gói giá theo loại xe, khoang,
// vật tư, thẻ rửa và các xe ở đủ trạng thái hàng chờ. Máy chủ phải đang chạy và chưa thiết lập lần đầu.
//   node scripts/demo.mjs http://127.0.0.1:48100 [file-ghi-tai-khoan]
// Mật khẩu sinh ngẫu nhiên, chỉ ghi vào file (mặc định .devdata/test-credentials.txt), không in ra màn hình;
// CW_DEMO_OWNER_PASSWORD đặt sẵn mật khẩu chủ tiệm khi thử trên trình duyệt.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';

const [base = 'http://127.0.0.1:48100', outFile = '.devdata/test-credentials.txt'] = process.argv.slice(2);
const pw = () => randomBytes(9).toString('base64url');

class Client {
  cookie = '';
  csrf = '';
  async login(username, password) {
    const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    if (!r.ok) throw new Error(`login ${username}: ${r.status} ${await r.text()}`);
    this.cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
    this.csrf = (await r.json()).csrfToken;
    return this;
  }
  async ok(method, url, body) {
    const r = await fetch(`${base}/api/v1${url}`, {
      method,
      headers: { cookie: this.cookie, 'x-csrf-token': this.csrf, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${await r.text()}`);
    return r.json();
  }
}

const st = await (await fetch(`${base}/api/v1/setup/status`)).json();
if (st.setup) {
  console.error('Máy chủ đã thiết lập rồi; dữ liệu mẫu chỉ chạy trên thư mục dữ liệu trống.');
  process.exit(1);
}
const acc = { owner: process.env.CW_DEMO_OWNER_PASSWORD || pw(), quanly: pw(), thungan: pw(), tho_an: pw(), tivi: pw() };
const r = await fetch(`${base}/api/v1/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fullName: 'Chủ tiệm', username: 'owner', password: acc.owner }) });
if (!r.ok) throw new Error(`setup ${r.status} ${await r.text()}`);
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
fs.writeFileSync(outFile, `Tài khoản dữ liệu mẫu HOLO Carwash (${base}) - chỉ dùng thử\n` + Object.entries(acc).map(([u, p]) => `${u}\t${p}`).join('\n') + '\n');

const owner = await new Client().login('owner', acc.owner);
await owner.ok('PUT', '/shop', {
  name: 'Rửa Xe 68',
  address: '68 Nguyễn Văn Linh, Q.7, TP.HCM',
  phone: '0909 686 868',
  timezone: 'Asia/Ho_Chi_Minh',
  bankBin: '',
  bankAccountNo: '',
  bankAccountName: '',
  paperWidth: '80',
  autoPrint: false,
  receiptFooter: 'Cảm ơn quý khách, hẹn gặp lại!',
});
const users = {};
for (const [u, fullName, role] of [
  ['quanly', 'Trần Quản Lý', 'manager'],
  ['thungan', 'Lê Thu Ngân', 'cashier'],
  ['tho_an', 'Nguyễn Văn An', 'washer'],
  ['tivi', 'Màn hình TV', 'washer'],
])
  users[u] = (await owner.ok('POST', '/users', { username: u, fullName, role, password: acc[u] })).id;

const staff = {};
for (const [k, name, userId] of [
  ['an', 'An', users.tho_an],
  ['binh', 'Bình', null],
  ['cuong', 'Cường', null],
  ['dung', 'Dũng', null],
  ['em', 'Em', null],
])
  staff[k] = (await owner.ok('POST', '/staff', { name, phone: '', userId, isWasher: true })).id;
await owner.ok('POST', '/staff', { name: 'Thu Ngân', userId: users.thungan, isWasher: false });

const svc = {};
for (const [k, name, groupName, moto, car4, car7, large, minutes, kind, value] of [
  ['nhanh', 'Rửa nhanh', 'Rửa', 30000, 80000, 100000, 150000, 15, 'percent', 30],
  ['ky', 'Rửa kỹ + hút bụi', 'Rửa', 50000, 150000, 180000, 250000, 35, 'percent', 30],
  ['gam', 'Rửa gầm', 'Rửa', null, 60000, 80000, 120000, 15, 'fixed', 15000],
  ['noithat', 'Vệ sinh nội thất', 'Nội thất', null, 400000, 500000, 700000, 90, 'percent', 25],
  ['bong', 'Phủ bóng nano', 'Phủ bóng', 120000, 350000, 450000, null, 45, 'percent', 20],
  ['khoang', 'Vệ sinh khoang máy', 'Nội thất', 60000, 250000, 300000, 400000, 40, 'percent', 25],
])
  svc[k] = (
    await owner.ok('POST', '/services', { name, groupName, prices: { moto, car4, car7, large }, minutes, commissionKind: kind, commissionValue: value, sort: 0, active: true })
  ).id;
const bays = [];
for (const name of ['Cầu 1', 'Cầu 2', 'Khoang xe máy']) bays.push((await owner.ok('POST', '/bays', { name, sort: bays.length, active: true })).id);

for (const k of ['an', 'binh', 'cuong', 'dung', 'em']) await owner.ok('POST', `/rotation/${staff[k]}/shift`, { action: 'check_in' });

const sup = {};
for (const [k, name, unit, minStock] of [
  ['nuoc', 'Nước rửa xe bọt tuyết', 'lít', 10],
  ['nano', 'Dung dịch phủ nano', 'chai', 3],
  ['khan', 'Khăn microfiber', 'cái', 20],
])
  sup[k] = (await owner.ok('POST', '/supplies', { name, unit, minStock, active: true })).id;
await owner.ok('POST', `/supplies/${sup.nuoc}/moves`, { kind: 'in', qty: 40, unitCost: 45000, recordExpense: true, note: 'Nhập đầu tháng' });
await owner.ok('POST', `/supplies/${sup.nano}/moves`, { kind: 'in', qty: 4, unitCost: 380000, recordExpense: false, note: '' });
await owner.ok('POST', `/supplies/${sup.khan}/moves`, { kind: 'in', qty: 30, unitCost: 25000, recordExpense: false, note: '' });
await owner.ok('POST', `/supplies/${sup.nano}/moves`, { kind: 'out', qty: 2, note: 'Dùng trong ngày' });

const today = new Date().toISOString().slice(0, 10);
const plus = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
const card1 = await owner.ok('POST', '/cards', {
  clientKey: randomUUID(),
  plate: '51H-678.90',
  vehicleType: 'car4',
  serviceId: svc.ky,
  kind: 'visits',
  visits: 10,
  validFrom: today,
  validTo: plus(90),
  price: 1300000,
  method: 'transfer',
  customerName: 'Phạm Minh Khoa',
  customerPhone: '0912345678',
});
await owner.ok('POST', '/cards', { clientKey: randomUUID(), plate: '59X1-234.56', vehicleType: 'moto', serviceId: svc.nhanh, kind: 'monthly', visits: 1, validFrom: today, validTo: plus(5), price: 250000, method: 'cash' });

const recv = (plate, vehicleType, lines, extra = {}) =>
  owner.ok('POST', '/tickets', { clientKey: randomUUID(), plate, vehicleType, lines: lines.map((serviceId) => ({ serviceId, qty: 1 })), ...extra });
const start = (t, bay, team) => owner.ok('POST', `/tickets/${t.id}/start`, { bayId: bay, team: team.map((k) => ({ staffId: staff[k] })) });

// Đã giao: một xe trả tiền mặt, một xe trừ thẻ rửa
const a = await recv('51H-678.90', 'car4', [svc.ky], { customerName: 'Phạm Minh Khoa', customerPhone: '0912345678', conditionNote: 'Trầy nhẹ cản sau' });
await start(a, bays[0], ['an', 'binh']);
await owner.ok('POST', `/tickets/${a.id}/finish`, {});
await owner.ok('POST', `/tickets/${a.id}/pass`, {});
const aLine = (await owner.ok('GET', `/tickets/${a.id}`)).lines[0];
await owner.ok('POST', `/tickets/${a.id}/deliver`, { clientKey: randomUUID(), cardUses: [{ lineId: aLine.id, cardId: card1.id }], payments: [] });

const b = await recv('30A-111.22', 'car7', [svc.nhanh, svc.gam], { customerName: 'Hoàng Lan', customerPhone: '0987000111' });
await start(b, bays[1], ['cuong']);
await owner.ok('POST', `/tickets/${b.id}/finish`, {});
await owner.ok('POST', `/tickets/${b.id}/pass`, {});
const bt = await owner.ok('GET', `/tickets/${b.id}`);
await owner.ok('POST', `/tickets/${b.id}/deliver`, { clientKey: randomUUID(), payments: [{ method: 'cash', amount: bt.total + 20000 }], tips: [{ staffId: staff.cuong, amount: 20000 }] });
await owner.ok('POST', '/complaints', { ticketId: b.id, content: 'Khách báo còn vệt nước ở kính sau' });

// Chờ giao (đã gọi khách), kiểm tra, đang rửa, đang chờ
const c = await recv('59X1-234.56', 'moto', [svc.nhanh]);
await start(c, bays[2], ['dung']);
await owner.ok('POST', `/tickets/${c.id}/finish`, {});
await owner.ok('POST', `/tickets/${c.id}/pass`, {});
await owner.ok('POST', `/tickets/${c.id}/call`, {});

const d = await recv('51K-246.80', 'car4', [svc.ky, svc.bong], { customerName: 'Đỗ Thành', customerPhone: '0938222333' });
await start(d, bays[0], ['em', 'an']);
await owner.ok('POST', `/tickets/${d.id}/finish`, {});

const e = await recv('43A-135.79', 'large', [svc.ky, svc.khoang]);
await start(e, bays[1], ['binh', 'cuong']);
await owner.ok('POST', `/tickets/${e.id}/lines`, { serviceId: svc.gam, qty: 1, consent: true, consentWay: 'phone', consentNote: 'Khách đồng ý qua điện thoại' });

await recv('51G-999.01', 'car4', [svc.noithat], { conditionNote: 'Có đồ trong cốp, khách dặn không mở' });
await recv('29B1-555.66', 'moto', [svc.nhanh, svc.bong]);
const h = await recv('60A-777.88', 'car7', [svc.nhanh]);
await owner.ok('POST', `/tickets/${h.id}/priority`, { reason: 'Khách quen, cần đi gấp' });

console.log(`Đã tạo dữ liệu mẫu tại ${base}. Tài khoản ghi trong ${outFile}.`);
