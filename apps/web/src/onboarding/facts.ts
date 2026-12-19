// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ kiện cho checklist người mới, đọc từ API có sẵn của HOLO Carwash (chỉ GET, không sửa server).
// Mỗi dữ kiện đọc riêng: lỗi/thiếu quyền => undefined (coi như chưa biết, việc đó chưa đánh dấu).
import { apiGet } from './adapter.ts';
import type { Facts, Viewer } from './types.ts';

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

// Phiếu xe lọc theo ngày nhận: lấy khoảng rộng để biết tiệm đã từng có phiếu chưa (máy chủ trả tối đa 1000 phiếu).
const ALL_DAYS = 'from=2000-01-01&to=2999-12-31';

export async function loadFacts(v: Viewer): Promise<Facts> {
  const has = (p: string) => v.permissions.includes(p);
  const [shop, services, staff, tickets, done] = await Promise.all([
    safe(() => apiGet<{ phone?: string | null; address?: string | null }>('/shop')),
    safe(() => apiGet<unknown[]>('/services')),
    safe(() => apiGet<{ active?: boolean; isWasher?: boolean }[]>('/staff')),
    has('ticket.create') ? safe(() => apiGet<{ tickets: unknown[] }>(`/tickets?${ALL_DAYS}`)) : undefined,
    has('ticket.create') ? safe(() => apiGet<{ tickets: unknown[] }>(`/tickets?${ALL_DAYS}&status=delivered`)) : undefined,
  ]);
  return {
    shopInfo: shop ? !!(shop.phone?.trim() || shop.address?.trim()) : undefined,
    hasService: Array.isArray(services) ? services.length > 0 : undefined,
    hasStaff: Array.isArray(staff) ? staff.some((s) => s.active !== false && s.isWasher !== false) : undefined,
    hasTicket: tickets && Array.isArray(tickets.tickets) ? tickets.tickets.length > 0 : undefined,
    hasDelivered: done && Array.isArray(done.tickets) ? done.tickets.length > 0 : undefined,
  };
}
