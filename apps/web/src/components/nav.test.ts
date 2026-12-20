// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { roleCan, SYSTEM_ROLES, type SystemRole } from '@carwash/shared';
import { NAV_NEED, navVisible } from './nav.ts';

const menu = (role: SystemRole) => Object.keys(NAV_NEED).filter((to) => navVisible(to, (p) => roleCan(role, p)));

describe('Menu theo quyền (BR-80)', () => {
  it('thợ rửa chỉ thấy tổng quan, hàng chờ xe, tiền công và các trang chung; không thấy Phiếu xe', () => {
    expect(menu('washer')).toEqual(['/dashboard', '/queue', '/payroll', '/settings', '/guide']);
  });

  it('Phiếu xe chỉ hiện cho vai trò được xem danh sách phiếu (ticket.create, như GET /tickets)', () => {
    expect(NAV_NEED['/tickets']).toBe('ticket.create');
    for (const role of SYSTEM_ROLES) expect(menu(role).includes('/tickets')).toBe(roleCan(role, 'ticket.create'));
    expect(SYSTEM_ROLES.filter((r) => menu(r).includes('/tickets'))).toEqual(['owner', 'manager', 'cashier']);
  });

  it('chủ tiệm thấy mọi mục', () => {
    expect(menu('owner')).toEqual(Object.keys(NAV_NEED));
  });
});
