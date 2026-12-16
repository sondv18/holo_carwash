// SPDX-License-Identifier: GPL-3.0-or-later
// Thẻ rửa trả trước theo biển số (docs/02-dac-ta.md BR-40 đến BR-45). Trừ lượt nằm ở tickets.deliver.
import type { z } from 'zod';
import { addDays, isValidPlate, normalizePlate, type CardCancelInput, type CardSellInput, type WashCardDto } from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { shopDay } from './shop.ts';
import { platePretty, upsertVehicle } from './tickets.ts';

const SELECT = `SELECT c.*, s.name AS service_name, k.name AS customer_name, u.full_name AS sold_name
  FROM wash_cards c JOIN services s ON s.id = c.service_id LEFT JOIN customers k ON k.id = c.customer_id LEFT JOIN users u ON u.id = c.sold_by`;

function dto(ctx: AppContext, r: Row, withUses = false): WashCardDto {
  const today = shopDay(ctx);
  const d: WashCardDto = {
    id: r.id,
    code: r.code,
    plate: r.plate,
    plateKey: r.plate_key,
    vehicleType: r.vehicle_type,
    serviceId: r.service_id,
    serviceName: r.service_name,
    kind: r.kind,
    visitsTotal: r.visits_total,
    visitsLeft: r.visits_left,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    price: r.price,
    method: r.method,
    status: r.status,
    customerId: r.customer_id,
    customerName: r.customer_name ?? null,
    note: r.note,
    soldBy: r.sold_name ?? null,
    soldAt: r.sold_at,
    soldDay: r.sold_day,
    cancelReason: r.cancel_reason,
    refund: r.refund,
    usedToday: !!ctx.db.get('SELECT 1 FROM card_uses WHERE card_id = ? AND day = ?', r.id, today),
  };
  if (withUses)
    d.uses = ctx.db
      .all<Row>('SELECT u.*, t.code FROM card_uses u JOIN tickets t ON t.id = u.ticket_id WHERE u.card_id = ? ORDER BY u.created_at DESC', r.id)
      .map((u) => ({ ticketId: u.ticket_id, ticketCode: u.code, day: u.day, qty: u.qty, createdAt: u.created_at }));
  return d;
}

/** Thẻ còn dùng được của một biển số (hiện ở màn nhận xe và giao xe). */
export function activeCardsForPlate(ctx: AppContext, plateKey: string): WashCardDto[] {
  const today = shopDay(ctx);
  return ctx.db
    .all<Row>(`${SELECT} WHERE c.plate_key = ? AND c.status = 'active' AND c.valid_to >= ? AND c.valid_from <= ? AND (c.kind = 'monthly' OR c.visits_left > 0) ORDER BY c.valid_to`, plateKey, today, today)
    .map((r) => dto(ctx, r));
}

/** Danh sách thẻ: tìm theo biển số / mã thẻ; lọc còn hiệu lực, sắp hết hạn (7 ngày) hoặc sắp hết lượt (≤ 2), hết hạn (BR-45). */
export function listCards(ctx: AppContext, actor: Actor, q: string, filter: 'all' | 'active' | 'expiring' | 'expired'): WashCardDto[] {
  requirePerm(actor, 'card.sell');
  const today = shopDay(ctx);
  const where: string[] = [];
  const params: string[] = [];
  if (q.trim()) {
    where.push('(c.plate_key LIKE ? OR c.code LIKE ?)');
    params.push(`%${normalizePlate(q)}%`, `%${q.trim().toUpperCase()}%`);
  }
  if (filter === 'active') {
    where.push("c.status = 'active' AND c.valid_to >= ? AND (c.kind = 'monthly' OR c.visits_left > 0)");
    params.push(today);
  } else if (filter === 'expiring') {
    where.push("c.status = 'active' AND c.valid_to >= ? AND (c.valid_to <= ? OR (c.kind = 'visits' AND c.visits_left BETWEEN 1 AND 2))");
    params.push(today, addDays(today, 7));
  } else if (filter === 'expired') {
    where.push("(c.status = 'cancelled' OR c.valid_to < ? OR (c.kind = 'visits' AND c.visits_left = 0))");
    params.push(today);
  }
  return ctx.db
    .all<Row>(`${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.sold_at DESC LIMIT 500`, ...params)
    .map((r) => dto(ctx, r));
}

export function getCard(ctx: AppContext, actor: Actor, id: string): WashCardDto {
  requirePerm(actor, 'card.sell');
  const r = ctx.db.get<Row>(`${SELECT} WHERE c.id = ?`, id);
  if (!r) throw notFound('Thẻ rửa');
  return dto(ctx, r, true);
}

function nextCode(ctx: AppContext): string {
  const last = ctx.db.get<Row>("SELECT code FROM wash_cards WHERE code LIKE 'TR-%' ORDER BY code DESC LIMIT 1");
  const n = last ? Number(String(last.code).slice(3)) + 1 : 1;
  return 'TR-' + String(n).padStart(5, '0');
}

/** BR-40, BR-41: bán thẻ, thu tiền ngay, chống gửi trùng. */
export function sellCard(ctx: AppContext, actor: Actor, i: z.infer<typeof CardSellInput>): WashCardDto {
  requirePerm(actor, 'card.sell');
  const dup = ctx.db.get<Row>('SELECT id FROM wash_cards WHERE client_key = ?', i.clientKey);
  if (dup) return getCard(ctx, actor, dup.id);
  if (!isValidPlate(i.plate)) throw badRequest('Biển số không hợp lệ');
  if (i.validFrom > i.validTo) throw badRequest('Ngày bắt đầu phải trước ngày hết hạn');
  const sv = ctx.db.get<Row>('SELECT * FROM services WHERE id = ?', i.serviceId);
  if (!sv) throw notFound('Gói dịch vụ');
  if (sv[`price_${i.vehicleType}`] === null) throw badRequest(`Gói ${sv.name} không áp dụng cho loại xe này`);
  if (i.customerId && !ctx.db.get('SELECT 1 FROM customers WHERE id = ?', i.customerId)) throw notFound('Khách hàng');
  const id = uuidv7();
  const now = ctx.now();
  const plateKey = normalizePlate(i.plate);
  const visits = i.kind === 'visits' ? i.visits : 0;
  ctx.db.tx(() => {
    ctx.db.run(
      `INSERT INTO wash_cards(id, code, plate, plate_key, vehicle_type, service_id, kind, visits_total, visits_left, valid_from, valid_to, price, method, customer_id, note, client_key, sold_by, sold_at, sold_day)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      nextCode(ctx),
      platePretty(ctx, plateKey, i.plate),
      plateKey,
      i.vehicleType,
      i.serviceId,
      i.kind,
      visits,
      visits,
      i.validFrom,
      i.validTo,
      i.price,
      i.method,
      i.customerId,
      i.note,
      i.clientKey,
      actor.userId,
      now,
      shopDay(ctx, now),
    );
    upsertVehicle(ctx, plateKey, platePretty(ctx, plateKey, i.plate), i.vehicleType, '', i.customerId);
    ctx.audit(actor, 'card.sell', 'wash_card', id, { plate: i.plate, kind: i.kind, price: i.price });
  });
  ctx.notify('tickets');
  return getCard(ctx, actor, id);
}

/** Hủy thẻ có lý do, hoàn tiền tùy chọn (không vượt giá bán); ghi vào sổ quỹ ngày hủy. */
export function cancelCard(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof CardCancelInput>): WashCardDto {
  requirePerm(actor, 'card.manage');
  ctx.db.tx(() => {
    const c = ctx.db.get<Row>('SELECT * FROM wash_cards WHERE id = ?', id);
    if (!c) throw notFound('Thẻ rửa');
    if (c.status !== 'active') throw conflict('CARD_INACTIVE', 'Thẻ đã hủy');
    if (i.refund > (c.price as number)) throw badRequest('Tiền hoàn lớn hơn giá bán thẻ');
    ctx.db.run(
      "UPDATE wash_cards SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, cancel_day = ?, cancel_reason = ?, refund = ?, refund_method = ? WHERE id = ?",
      actor.userId,
      ctx.now(),
      shopDay(ctx),
      i.reason,
      i.refund,
      i.method,
      id,
    );
    ctx.audit(actor, 'card.cancel', 'wash_card', id, i);
  });
  ctx.notify('tickets');
  return getCard(ctx, actor, id);
}
