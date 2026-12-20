// SPDX-License-Identifier: GPL-3.0-or-later
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, makeApp, setupOwner, type TestApp } from './helpers.ts';

describe('API', () => {
  let t: TestApp;
  let owner: Client;

  beforeAll(async () => {
    t = await makeApp();
    owner = await setupOwner(t.app);
  });
  afterAll(async () => {
    await t.app.close();
  });

  it('khởi tạo một lần, chặn khởi tạo lại, chặn sai CSRF, sai Host', async () => {
    const again = await t.app.inject({ method: 'POST', url: '/api/v1/setup', headers: { host: '127.0.0.1' }, payload: { fullName: 'X', username: 'xxx', password: 'xxxxxxxx1' } });
    expect(again.statusCode).toBe(409);
    const me = await owner.ok('GET', '/auth/me');
    expect(me.role).toBe('owner');
    expect(me.permissions).toContain('settings.manage');
    const noCsrf = await t.app.inject({ method: 'PUT', url: '/api/v1/shop', headers: { host: '127.0.0.1', cookie: owner.cookie }, payload: { name: 'A' } });
    expect(noCsrf.statusCode).toBe(403);
    const badHost = await t.app.inject({ method: 'GET', url: '/api/v1/health', headers: { host: 'evil.com' } });
    expect(badHost.statusCode).toBe(421);
  });

  it('thông tin tiệm: mặc định, chủ tiệm sửa được', async () => {
    expect((await owner.ok('GET', '/shop')).name).toBe('HOLO Carwash');
    const s = await owner.ok('PUT', '/shop', { name: 'Rửa Xe 68', address: '68 Lê Lợi', phone: '0900000000' });
    expect(s.name).toBe('Rửa Xe 68');
    expect((await owner.req('PUT', '/shop', { name: '' })).statusCode).toBe(422);
  });

  it('tài khoản theo vai trò và phân quyền BR-80', async () => {
    for (const [username, role] of [
      ['quanly', 'manager'],
      ['thungan', 'cashier'],
      ['thoan', 'washer'],
    ] as const) {
      const u = await owner.ok('POST', '/users', { username, fullName: username, role, password: 'matkhau123' });
      expect(u.role).toBe(role);
    }
    expect((await owner.req('POST', '/users', { username: 'x1', fullName: 'X', role: 'owner', password: 'matkhau123' })).statusCode).toBe(422);
    expect((await owner.req('POST', '/users', { username: 'quanly', fullName: 'Trùng', role: 'cashier', password: 'matkhau123' })).statusCode).toBe(409);

    const ql = new Client(t.app);
    const me = await ql.login('quanly', 'matkhau123');
    expect(me.permissions).toContain('ticket.edit');
    expect(me.permissions).not.toContain('settings.manage');
    // Quản lý không sửa thông tin tiệm, không quản lý tài khoản
    expect((await ql.req('PUT', '/shop', { name: 'X' })).statusCode).toBe(403);
    expect((await ql.req('GET', '/users')).statusCode).toBe(403);

    const tho = new Client(t.app);
    expect((await tho.login('thoan', 'matkhau123')).permissions).toEqual(['rotation.view', 'ticket.progress']);
    expect((await tho.ok('GET', '/shop')).name).toBe('Rửa Xe 68');
    // Thợ không xem danh sách phiếu (menu Phiếu xe ẩn theo cùng quyền, xem apps/web/src/components/nav.ts)
    expect((await tho.req('GET', '/tickets?from=2000-01-01&to=2999-12-31')).statusCode).toBe(403);

    // Không khóa được tài khoản chủ tiệm
    const list = await owner.ok('GET', '/users');
    const own = list.find((u: { role: string }) => u.role === 'owner');
    expect((await owner.req('PUT', `/users/${own.id}`, { username: 'owner', fullName: 'Chủ', role: 'manager', active: false })).statusCode).toBe(403);
  });
});
