// SPDX-License-Identifier: GPL-3.0-or-later
// Hóa chất, vật tư (docs/02-dac-ta.md BR-60) và khiếu nại (BR-65).
import type { z } from 'zod';
import { normalizePlate, type ComplaintDto, type ComplaintInput, type SupplyDto, type SupplyInput, type SupplyMoveDto, type SupplyMoveInput } from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { shopDay } from './shop.ts';

const supplyDto = (r: Row): SupplyDto => ({
  id: r.id,
  name: r.name,
  unit: r.unit,
  stock: r.stock,
  minStock: r.min_stock,
  lastCost: r.last_cost,
  active: !!r.active,
  low: !!r.active && (r.stock as number) <= (r.min_stock as number) && (r.min_stock as number) > 0,
});

export function listSupplies(ctx: AppContext, actor: Actor): SupplyDto[] {
  requirePerm(actor, 'supply.use');
  return ctx.db.all<Row>('SELECT * FROM supplies ORDER BY active DESC, name COLLATE NOCASE').map(supplyDto);
}

export function saveSupply(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof SupplyInput>): SupplyDto {
  requirePerm(actor, 'supply.manage');
  const now = ctx.now();
  const sid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      const r = ctx.db.run('UPDATE supplies SET name=?, unit=?, min_stock=?, active=?, updated_at=? WHERE id=?', i.name, i.unit, i.minStock, i.active ? 1 : 0, now, id);
      if (!r.changes) throw notFound('Vật tư');
    } else {
      ctx.db.run('INSERT INTO supplies(id, name, unit, min_stock, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', sid, i.name, i.unit, i.minStock, i.active ? 1 : 0, now, now);
    }
    ctx.audit(actor, id ? 'supply.update' : 'supply.create', 'supply', sid, i);
  });
  return supplyDto(ctx.db.get<Row>('SELECT * FROM supplies WHERE id = ?', sid)!);
}

/** BR-60: nhập kho (tùy chọn ghi phiếu chi), xuất dùng, kiểm kê (bắt buộc ghi chú). Tồn không âm. */
export function moveSupply(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof SupplyMoveInput>): SupplyDto {
  requirePerm(actor, i.kind === 'out' ? 'supply.use' : 'supply.manage');
  ctx.db.tx(() => {
    const s = ctx.db.get<Row>('SELECT * FROM supplies WHERE id = ?', id);
    if (!s) throw notFound('Vật tư');
    if (!s.active) throw badRequest(`${s.name} đã ngừng dùng`);
    if (i.kind !== 'adjust' && i.qty <= 0) throw badRequest('Nhập số lượng');
    if (i.kind === 'adjust' && !i.note.trim()) throw badRequest('Nhập lý do kiểm kê');
    if (i.ticketId && !ctx.db.get('SELECT 1 FROM tickets WHERE id = ?', i.ticketId)) throw notFound('Phiếu xe');
    const stock = s.stock as number;
    const delta = i.kind === 'in' ? i.qty : i.kind === 'out' ? -i.qty : i.qty - stock;
    if (stock + delta < 0) throw conflict('STOCK_LOW', `${s.name} chỉ còn ${stock} ${s.unit}`);
    const day = shopDay(ctx);
    ctx.db.run(
      'INSERT INTO supply_moves(id, supply_id, kind, qty, unit_cost, note, ticket_id, day, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      uuidv7(),
      id,
      i.kind,
      delta,
      i.kind === 'in' ? i.unitCost : 0,
      i.note,
      i.ticketId,
      day,
      actor.userId,
      ctx.now(),
    );
    ctx.db.run('UPDATE supplies SET stock = stock + ?, last_cost = CASE WHEN ? > 0 THEN ? ELSE last_cost END, updated_at = ? WHERE id = ?', delta, i.unitCost, i.unitCost, ctx.now(), id);
    if (i.kind === 'in' && i.recordExpense && i.unitCost > 0) {
      ctx.db.run(
        'INSERT INTO cash_entries(id, day, kind, category, amount, method, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        uuidv7(),
        day,
        'out',
        'Vật tư',
        i.unitCost * i.qty,
        'cash',
        `${s.name} ${i.qty} ${s.unit}${i.note ? ' · ' + i.note : ''}`,
        actor.userId,
        ctx.now(),
      );
    }
    ctx.audit(actor, `supply.${i.kind}`, 'supply', id, { delta, note: i.note });
  });
  return supplyDto(ctx.db.get<Row>('SELECT * FROM supplies WHERE id = ?', id)!);
}

export function listMoves(ctx: AppContext, actor: Actor, supplyId: string | null): SupplyMoveDto[] {
  requirePerm(actor, 'supply.use');
  return ctx.db
    .all<Row>(
      `SELECT m.*, s.name AS supply_name, t.code AS ticket_code, u.full_name AS user_name FROM supply_moves m JOIN supplies s ON s.id = m.supply_id
       LEFT JOIN tickets t ON t.id = m.ticket_id LEFT JOIN users u ON u.id = m.created_by ${supplyId ? 'WHERE m.supply_id = ?' : ''} ORDER BY m.created_at DESC LIMIT 300`,
      ...(supplyId ? [supplyId] : []),
    )
    .map((m) => ({
      id: m.id,
      supplyId: m.supply_id,
      supplyName: m.supply_name,
      kind: m.kind,
      qty: m.qty,
      unitCost: m.unit_cost,
      note: m.note,
      ticketCode: m.ticket_code ?? null,
      day: m.day,
      userName: m.user_name ?? null,
      createdAt: m.created_at,
    }));
}

// ---------- khiếu nại (BR-65)
const complaintDto = (c: Row): ComplaintDto => ({
  id: c.id,
  ticketId: c.ticket_id,
  ticketCode: c.ticket_code ?? null,
  plate: c.plate,
  content: c.content,
  status: c.status,
  resolution: c.resolution,
  createdBy: c.by_name ?? null,
  createdAt: c.created_at,
  resolvedBy: c.resolved_name ?? null,
  resolvedAt: c.resolved_at,
});
const C_SELECT = `SELECT c.*, t.code AS ticket_code, u.full_name AS by_name, v.full_name AS resolved_name FROM complaints c
  LEFT JOIN tickets t ON t.id = c.ticket_id LEFT JOIN users u ON u.id = c.created_by LEFT JOIN users v ON v.id = c.resolved_by`;

export function listComplaints(ctx: AppContext, actor: Actor, status: 'open' | 'resolved' | 'all'): ComplaintDto[] {
  requirePerm(actor, 'complaint.manage');
  return ctx.db.all<Row>(`${C_SELECT} ${status === 'all' ? '' : 'WHERE c.status = ?'} ORDER BY c.created_at DESC LIMIT 300`, ...(status === 'all' ? [] : [status])).map(complaintDto);
}

export function addComplaint(ctx: AppContext, actor: Actor, i: z.infer<typeof ComplaintInput>): ComplaintDto {
  requirePerm(actor, 'complaint.manage');
  let plate = i.plate.trim().toUpperCase();
  if (i.ticketId) {
    const t = ctx.db.get<Row>('SELECT plate FROM tickets WHERE id = ?', i.ticketId);
    if (!t) throw notFound('Phiếu xe');
    plate = t.plate;
  }
  if (!plate && !i.ticketId) throw badRequest('Nhập biển số hoặc chọn phiếu');
  if (plate && !normalizePlate(plate)) throw badRequest('Biển số không hợp lệ');
  const id = uuidv7();
  ctx.db.tx(() => {
    ctx.db.run('INSERT INTO complaints(id, ticket_id, plate, content, day, created_by, created_at) VALUES (?,?,?,?,?,?,?)', id, i.ticketId, plate, i.content, shopDay(ctx), actor.userId, ctx.now());
    ctx.audit(actor, 'complaint.create', 'complaint', id, i);
  });
  ctx.notify('tickets');
  return complaintDto(ctx.db.get<Row>(`${C_SELECT} WHERE c.id = ?`, id)!);
}

export function resolveComplaint(ctx: AppContext, actor: Actor, id: string, resolution: string): ComplaintDto {
  requirePerm(actor, 'complaint.manage');
  ctx.db.tx(() => {
    const r = ctx.db.run("UPDATE complaints SET status = 'resolved', resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'open'", resolution, actor.userId, ctx.now(), id);
    if (!r.changes) throw notFound('Khiếu nại đang mở');
    ctx.audit(actor, 'complaint.resolve', 'complaint', id, { resolution });
  });
  ctx.notify('tickets');
  return complaintDto(ctx.db.get<Row>(`${C_SELECT} WHERE c.id = ?`, id)!);
}
