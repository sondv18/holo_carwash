// SPDX-License-Identifier: GPL-3.0-or-later
// Khách hàng và xe theo biển số (khách quen, BR-07): tên, số điện thoại, xe, lịch sử, tổng chi tiêu.
import type { z } from 'zod';
import { normalizePlate, type CustomerDto, type CustomerInput, type TicketDto, type VehicleDto, type VehicleLookupDto, type WashCardDto } from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { ticketsByIds } from './tickets.ts';
import { activeCardsForPlate } from './cards.ts';

const SELECT = `SELECT c.*,
  (SELECT COUNT(*) FROM tickets t WHERE t.customer_id = c.id AND t.status = 'delivered') AS visits,
  (SELECT COALESCE(SUM(t.total - t.refunded), 0) FROM tickets t WHERE t.customer_id = c.id AND t.status = 'delivered') AS spent,
  (SELECT MAX(t.received_at) FROM tickets t WHERE t.customer_id = c.id AND t.status <> 'cancelled') AS last_at,
  (SELECT GROUP_CONCAT(v.plate, '|') FROM vehicles v WHERE v.customer_id = c.id) AS plates
  FROM customers c`;

function dto(r: Row): CustomerDto {
  return { id: r.id, name: r.name, phone: r.phone, note: r.note, visits: r.visits ?? 0, spent: r.spent ?? 0, lastVisitAt: r.last_at ?? null, createdAt: r.created_at, plates: r.plates ? String(r.plates).split('|') : [] };
}

/** Tìm theo số điện thoại (bỏ ký tự khác số) hoặc tên. Trống: khách đến gần nhất. */
export function listCustomers(ctx: AppContext, actor: Actor, q: string): CustomerDto[] {
  requirePerm(actor, 'customer.manage');
  const s = q.trim();
  if (!s) return ctx.db.all<Row>(`${SELECT} ORDER BY COALESCE(last_at, c.created_at) DESC LIMIT 100`).map(dto);
  const digits = s.replace(/\D/g, '');
  const pk = normalizePlate(s);
  return ctx.db
    .all<Row>(
      `${SELECT} WHERE ${digits.length >= 3 ? 'c.phone LIKE ? OR ' : ''}c.name LIKE ? COLLATE NOCASE OR c.id IN (SELECT customer_id FROM vehicles WHERE plate_key LIKE ?) ORDER BY COALESCE(last_at, c.created_at) DESC LIMIT 50`,
      ...(digits.length >= 3 ? [`%${digits}%`] : []),
      `%${s}%`,
      `%${pk || s}%`,
    )
    .map(dto);
}

export function getCustomer(ctx: AppContext, actor: Actor, id: string): CustomerDto & { tickets: TicketDto[] } {
  requirePerm(actor, 'customer.manage');
  const r = ctx.db.get<Row>(`${SELECT} WHERE c.id = ?`, id);
  if (!r) throw notFound('Khách hàng');
  const ids = ctx.db.all<Row>('SELECT id FROM tickets WHERE customer_id = ? ORDER BY received_at DESC LIMIT 100', id).map((x) => x.id as string);
  return { ...dto(r), tickets: ticketsByIds(ctx, ids) };
}

export function saveCustomer(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof CustomerInput>): CustomerDto {
  requirePerm(actor, 'customer.manage');
  if (!i.name && !i.phone) throw badRequest('Nhập tên hoặc số điện thoại khách');
  if (i.phone) {
    const dup = ctx.db.get<Row>('SELECT id, name FROM customers WHERE phone = ? AND id <> ?', i.phone, id ?? '');
    if (dup) throw conflict('PHONE_TAKEN', `Số điện thoại đã có ở khách ${dup.name || dup.id}`);
  }
  const now = ctx.now();
  const cid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      if (!ctx.db.run('UPDATE customers SET name=?, phone=?, note=?, updated_at=? WHERE id=?', i.name, i.phone, i.note, now, id).changes) throw notFound('Khách hàng');
    } else {
      ctx.db.run('INSERT INTO customers(id, name, phone, note, created_at, updated_at) VALUES (?,?,?,?,?,?)', cid, i.name, i.phone, i.note, now, now);
    }
    ctx.audit(actor, id ? 'customer.update' : 'customer.create', 'customer', cid, i);
  });
  return dto(ctx.db.get<Row>(`${SELECT} WHERE c.id = ?`, cid)!);
}

// ---------- xe theo biển số (BR-07)
const V_SELECT = `SELECT v.*, c.name AS customer_name, c.phone AS customer_phone,
  (SELECT COUNT(*) FROM tickets t WHERE t.plate_key = v.plate_key AND t.status = 'delivered') AS visits,
  (SELECT MAX(t.received_at) FROM tickets t WHERE t.plate_key = v.plate_key AND t.status <> 'cancelled') AS last_at
  FROM vehicles v LEFT JOIN customers c ON c.id = v.customer_id`;
const vehicleDto = (r: Row): VehicleDto => ({
  plateKey: r.plate_key,
  plate: r.plate,
  vehicleType: r.vehicle_type,
  note: r.note,
  customerId: r.customer_id,
  customerName: r.customer_name ?? null,
  customerPhone: r.customer_phone ?? null,
  visits: r.visits ?? 0,
  lastVisitAt: r.last_at ?? null,
});

/** Gõ biển số ở màn nhận xe: nhận ra xe quen, phiếu đang mở, thẻ còn hiệu lực, lần rửa gần đây. */
export function lookupVehicle(ctx: AppContext, actor: Actor, plate: string): VehicleLookupDto {
  requirePerm(actor, 'ticket.create');
  const key = normalizePlate(plate);
  const v = key ? ctx.db.get<Row>(`${V_SELECT} WHERE v.plate_key = ?`, key) : undefined;
  const open = key ? ctx.db.get<Row>("SELECT id, code, status FROM tickets WHERE plate_key = ? AND status IN ('waiting','washing','checking','ready') LIMIT 1", key) : undefined;
  const cards: WashCardDto[] = key ? activeCardsForPlate(ctx, key) : [];
  const recent = key
    ? ctx.db
        .all<Row>(
          `SELECT t.id, t.code, t.paid_day AS day, t.total, (SELECT GROUP_CONCAT(l.name, ', ') FROM ticket_lines l WHERE l.ticket_id = t.id AND l.removed_at IS NULL) AS services
           FROM tickets t WHERE t.plate_key = ? AND t.status = 'delivered' ORDER BY t.delivered_at DESC LIMIT 5`,
          key,
        )
        .map((r) => ({ id: r.id, code: r.code, day: r.day, total: r.total, services: r.services ?? '' }))
    : [];
  return { vehicle: v ? vehicleDto(v) : null, openTicket: open ? { id: open.id, code: open.code, status: open.status } : null, cards, recent };
}

export function searchVehicles(ctx: AppContext, actor: Actor, q: string): VehicleDto[] {
  requirePerm(actor, 'ticket.create');
  const key = normalizePlate(q);
  if (!key) return [];
  return ctx.db.all<Row>(`${V_SELECT} WHERE v.plate_key LIKE ? ORDER BY v.updated_at DESC LIMIT 10`, `%${key}%`).map(vehicleDto);
}
