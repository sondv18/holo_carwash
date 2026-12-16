// SPDX-License-Identifier: GPL-3.0-or-later
// Vai trò và quyền của tiệm rửa xe (docs/02-dac-ta.md mục Phân quyền, BR-80).

export type SystemRole = 'owner' | 'manager' | 'cashier' | 'washer';
export const SYSTEM_ROLES: SystemRole[] = ['owner', 'manager', 'cashier', 'washer'];

export const ROLE_LABELS: Record<SystemRole, string> = {
  owner: 'Chủ tiệm',
  manager: 'Quản lý',
  cashier: 'Thu ngân',
  washer: 'Thợ rửa',
};

export type Permission =
  | 'rotation.view' // xem hàng chờ xe, thợ trong ca, màn TV
  | 'rotation.shift' // vào ca / nghỉ / ra ca cho thợ khác
  | 'rotation.reorder' // chỉnh thứ tự gợi ý thợ, đưa xe lên đầu hàng chờ
  | 'ticket.create' // nhận xe, giao việc, thêm phát sinh, gọi khách
  | 'ticket.progress' // bấm xong rửa (đang làm → kiểm tra)
  | 'ticket.check' // kiểm tra đạt / làm lại
  | 'ticket.deliver' // giao xe, thu tiền
  | 'ticket.price' // sửa giá, giảm giá
  | 'ticket.edit' // hủy phiếu, sửa sau khi vào làm, phiếu điều chỉnh
  | 'card.sell' // bán thẻ rửa
  | 'card.manage' // hủy thẻ, hoàn tiền thẻ
  | 'supply.use' // xuất dùng vật tư
  | 'supply.manage' // danh mục vật tư, nhập kho, kiểm kê
  | 'complaint.manage' // ghi và xử lý khiếu nại
  | 'cash.manage' // thu chi, kiểm két
  | 'payroll.view_all'
  | 'payroll.manage'
  | 'payroll.close'
  | 'report.view'
  | 'customer.manage'
  | 'catalog.manage' // gói, giá theo loại xe, khoang, thợ
  | 'settings.manage'
  | 'users.manage';

const ALL: Permission[] = [
  'rotation.view',
  'rotation.shift',
  'rotation.reorder',
  'ticket.create',
  'ticket.progress',
  'ticket.check',
  'ticket.deliver',
  'ticket.price',
  'ticket.edit',
  'card.sell',
  'card.manage',
  'supply.use',
  'supply.manage',
  'complaint.manage',
  'cash.manage',
  'payroll.view_all',
  'payroll.manage',
  'payroll.close',
  'report.view',
  'customer.manage',
  'catalog.manage',
  'settings.manage',
  'users.manage',
];

const MATRIX: Record<SystemRole, Permission[]> = {
  owner: ALL,
  manager: ALL.filter((p) => !['payroll.close', 'catalog.manage', 'settings.manage', 'users.manage'].includes(p)),
  cashier: ['rotation.view', 'rotation.shift', 'ticket.create', 'ticket.progress', 'ticket.check', 'ticket.deliver', 'card.sell', 'supply.use', 'complaint.manage', 'customer.manage'],
  washer: ['rotation.view', 'ticket.progress'],
};

export function roleCan(role: SystemRole, p: Permission): boolean {
  return MATRIX[role]?.includes(p) ?? false;
}

export function permissionsOf(role: SystemRole): Permission[] {
  return [...(MATRIX[role] ?? [])];
}

export const isOwner = (r: SystemRole) => r === 'owner';
