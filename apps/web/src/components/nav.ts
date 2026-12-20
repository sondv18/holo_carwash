// SPDX-License-Identifier: GPL-3.0-or-later
import type { Permission } from '@carwash/shared';

/**
 * Quyền cần để thấy từng mục menu (docs/02-dac-ta.md mục 9, BR-80).
 * Phải khớp quyền máy chủ đòi khi mở màn đó, nếu không người dùng bấm vào chỉ gặp lỗi.
 * Danh sách phiếu xe cần ticket.create như GET /tickets; thợ rửa mở chi tiết phiếu từ Hàng chờ xe.
 */
export const NAV_NEED: Readonly<Record<string, Permission | undefined>> = {
  '/dashboard': undefined,
  '/queue': 'rotation.view',
  '/tickets': 'ticket.create',
  '/cards': 'card.sell',
  '/supplies': 'supply.use',
  '/customers': 'customer.manage',
  '/staff': 'users.manage',
  '/cash': 'cash.manage',
  '/payroll': undefined,
  '/settings': undefined,
  '/guide': undefined,
};

export function navVisible(to: string, can: (p: Permission) => boolean): boolean {
  const need = NAV_NEED[to];
  return !need || can(need);
}
