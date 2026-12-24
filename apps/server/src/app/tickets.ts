// SPDX-License-Identifier: GPL-3.0-or-later
// Phiếu xe: nhận xe theo biển số → hàng chờ → khoang + nhóm thợ → kiểm tra → chờ giao → giao xe, thu tiền
// (docs/02-dac-ta.md BR-01 đến BR-33). Tiền là số nguyên đồng, thời gian mili-giây UTC.
import type { z } from 'zod';
import {
  OPEN_STATUSES,
  PAY_METHODS,
  displayPlate,
  estimateWait,
  lineCommission,
  normalizePlate,
  roleCan,
  splitByWeights,
  splitDiscount,
  teamShares,
  ticketCodePrefix,
  type AddLineInput,
  type AdjustInput,
  type DeliverInput,
  type PayMethod,
  type PhotoInput,
  type QueueDto,
  type ReceiveInput,
  type StartInput,
  type TeamInput,
  type TicketDto,
  type TicketInfoInput,
  type TicketListDto,
  type TicketStatus,
  type VehicleType,
  MAX_PHOTOS,
} from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, forbidden, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { countTurn, getPolicy, undoTurn } from './rotation.ts';
import { getShop, shopDay } from './shop.ts';
import { assertOpen } from './payroll.ts';
import { listBays } from './catalog.ts';

// ---------- tiện ích
function row(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM tickets WHERE id = ?', id);
  if (!r) throw notFound('Phiếu xe');
  return r;
}

function event(ctx: AppContext, actor: Actor | null, ticketId: string, kind: string, from: string | null, to: string | null, note?: string | null, meta?: unknown): void {
  ctx.db.run(
    'INSERT INTO ticket_events(id, ticket_id, kind, from_status, to_status, note, meta_json, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    uuidv7(),
    ticketId,
    kind,
    from,
    to,
    note ?? null,
    meta === undefined ? null : JSON.stringify(meta),
    actor?.userId ?? null,
    ctx.now(),
  );
}

function setStatus(ctx: AppContext, actor: Actor, cur: Row, to: TicketStatus, extra: Record<string, unknown> = {}, note?: string | null): void {
  const sets = ['status = ?', 'updated_by = ?', 'updated_at = ?', ...Object.keys(extra).map((k) => `${k} = ?`)];
  ctx.db.run(`UPDATE tickets SET ${sets.join(', ')} WHERE id = ?`, to, actor.userId, ctx.now(), ...(Object.values(extra) as (string | number | null)[]), cur.id);
  event(ctx, actor, cur.id, 'status', cur.status, to, note);
}

function expectStatus(cur: Row, ...allowed: TicketStatus[]): void {
  if (!allowed.includes(cur.status)) {
    throw conflict('BAD_STATUS', `Phiếu ${cur.code} đang ở trạng thái khác, hãy tải lại`, { status: cur.status });
  }
}

/** Giá một gói cho loại xe (BR-03): gói không có giá cho loại xe này thì không nhận. */
function servicePrice(ctx: AppContext, serviceId: string, type: VehicleType, allowInactive = false): Row & { unitPrice: number } {
  const sv = ctx.db.get<Row>('SELECT * FROM services WHERE id = ?', serviceId);
  if (!sv) throw notFound('Gói dịch vụ');
  if (!sv.active && !allowInactive) throw badRequest(`Gói ${sv.name} đã ngừng`);
  const p = sv[`price_${type}`] as number | null;
  if (p === null || p === undefined) throw badRequest(`Gói ${sv.name} không áp dụng cho loại xe này`);
  return { ...sv, unitPrice: p };
}

function insertLine(ctx: AppContext, actor: Actor, ticketId: string, type: VehicleType, l: { serviceId: string; qty: number; price?: number | undefined }, extra: Partial<Row> = {}): string {
  const sv = servicePrice(ctx, l.serviceId, type);
  const price = l.price ?? sv.unitPrice;
  if (price !== sv.unitPrice && !roleCan(actor.role, 'ticket.price')) throw forbidden('Bạn không có quyền sửa giá');
  const id = uuidv7();
  const sort = ctx.db.get<Row>('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM ticket_lines WHERE ticket_id = ?', ticketId)!.n as number;
  ctx.db.run(
    `INSERT INTO ticket_lines(id, ticket_id, service_id, name, price, qty, amount, minutes, commission_kind, commission_value, extra, consent_way, consent_note, consent_by, consent_at, sort, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    ticketId,
    sv.id,
    sv.name,
    price,
    l.qty,
    price * l.qty,
    sv.minutes * l.qty,
    sv.commission_kind,
    sv.commission_value,
    extra.extra ? 1 : 0,
    extra.consent_way ?? null,
    extra.consent_note ?? '',
    extra.consent_by ?? null,
    extra.consent_at ?? null,
    sort,
    ctx.now(),
  );
  return id;
}

function recompute(ctx: AppContext, ticketId: string): void {
  const s = ctx.db.get<Row>('SELECT COALESCE(SUM(amount), 0) AS s FROM ticket_lines WHERE ticket_id = ? AND removed_at IS NULL', ticketId)!.s as number;
  ctx.db.run('UPDATE tickets SET subtotal = ?, total = ? - discount WHERE id = ?', s, s, ticketId);
}

function nextCode(ctx: AppContext, day: string): string {
  const prefix = ticketCodePrefix(day);
  const last = ctx.db.get<Row>('SELECT code FROM tickets WHERE code LIKE ? ORDER BY code DESC LIMIT 1', prefix + '%');
  const n = last ? Number(String(last.code).slice(prefix.length)) + 1 : 1;
  return prefix + String(n).padStart(3, '0');
}

/** BR-02: một biển số chỉ có một phiếu đang mở. */
function assertNoOpen(ctx: AppContext, plateKey: string, exceptId: string | null): void {
  const o = ctx.db.get<Row>(
    `SELECT code FROM tickets WHERE plate_key = ? AND status IN ('waiting','washing','checking','ready') AND id <> ? LIMIT 1`,
    plateKey,
    exceptId ?? '',
  );
  if (o) throw conflict('PLATE_OPEN', `Xe này đang có phiếu ${o.code} chưa giao`, { code: o.code });
}

/** BR-07: lưu xe theo biển số để lần sau nhận ra khách quen. */
/** Biển số để hiện: gõ liền không dấu (51h67890) mà xe đã có trong sổ thì dùng dạng đã lưu (51H-678.90). */
export function platePretty(ctx: AppContext, plateKey: string, typed: string): string {
  const shown = displayPlate(typed);
  if (/[-. ]/.test(shown)) return shown;
  const cur = ctx.db.get<Row>('SELECT plate FROM vehicles WHERE plate_key = ?', plateKey);
  return (cur?.plate as string | undefined) ?? shown;
}

export function upsertVehicle(ctx: AppContext, plateKey: string, plate: string, type: VehicleType, note: string, customerId: string | null): void {
  const now = ctx.now();
  const cur = ctx.db.get<Row>('SELECT * FROM vehicles WHERE plate_key = ?', plateKey);
  if (cur) {
    ctx.db.run(
      'UPDATE vehicles SET plate = ?, vehicle_type = ?, note = ?, customer_id = COALESCE(?, customer_id), updated_at = ? WHERE plate_key = ?',
      plate,
      type,
      note || cur.note,
      customerId,
      now,
      plateKey,
    );
  } else {
    ctx.db.run('INSERT INTO vehicles(plate_key, plate, vehicle_type, note, customer_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', plateKey, plate, type, note, customerId, now, now);
  }
}

/** Khách theo id, hoặc tìm / tạo theo số điện thoại. */
function resolveCustomer(ctx: AppContext, customerId: string | null, name: string, phoneRaw: string): string | null {
  if (customerId) {
    if (!ctx.db.get('SELECT 1 FROM customers WHERE id = ?', customerId)) throw notFound('Khách hàng');
    return customerId;
  }
  const phone = phoneRaw.replace(/[^\d+]/g, '');
  if (!phone && !name.trim()) return null;
  if (phone) {
    const c = ctx.db.get<Row>('SELECT id, name FROM customers WHERE phone = ?', phone);
    if (c) {
      if (!c.name && name.trim()) ctx.db.run('UPDATE customers SET name = ?, updated_at = ? WHERE id = ?', name.trim(), ctx.now(), c.id);
      return c.id;
    }
  }
  const id = uuidv7();
  ctx.db.run('INSERT INTO customers(id, name, phone, note, created_at, updated_at) VALUES (?,?,?,?,?,?)', id, name.trim(), phone, '', ctx.now(), ctx.now());
  return id;
}

// ---------- đọc
function toDtos(ctx: AppContext, rows: Row[], detail = false): TicketDto[] {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id as string);
  const ph = ids.map(() => '?').join(',');
  const staffNames = new Map(ctx.db.all<Row>('SELECT id, name FROM staff').map((s) => [s.id as string, s.name as string]));
  const users = new Map(ctx.db.all<Row>('SELECT id, full_name FROM users').map((u) => [u.id as string, u.full_name as string]));
  const bays = new Map(ctx.db.all<Row>('SELECT id, name FROM bays').map((b) => [b.id as string, b.name as string]));
  const lines = ctx.db.all<Row>(
    `SELECT l.*, c.code AS card_code FROM ticket_lines l LEFT JOIN wash_cards c ON c.id = l.card_id WHERE l.ticket_id IN (${ph}) AND l.removed_at IS NULL ORDER BY l.sort`,
    ...ids,
  );
  const team = ctx.db.all<Row>(`SELECT * FROM ticket_team WHERE ticket_id IN (${ph}) ORDER BY sort`, ...ids);
  const pays = ctx.db.all<Row>(`SELECT * FROM payments WHERE ticket_id IN (${ph})`, ...ids);
  const tips = ctx.db.all<Row>(`SELECT * FROM ticket_tips WHERE ticket_id IN (${ph})`, ...ids);
  const photos = ctx.db.all<Row>(`SELECT id, ticket_id, kind, created_at FROM ticket_photos WHERE ticket_id IN (${ph}) ORDER BY created_at`, ...ids);
  const cids = [...new Set(rows.map((r) => r.customer_id).filter(Boolean))] as string[];
  const custs = new Map(cids.length ? ctx.db.all<Row>(`SELECT id, name, phone FROM customers WHERE id IN (${cids.map(() => '?').join(',')})`, ...cids).map((c) => [c.id as string, c]) : []);
  return rows.map((r) => {
    const dto: TicketDto = {
      id: r.id,
      code: r.code,
      day: r.day,
      paidDay: r.paid_day,
      plate: r.plate,
      plateKey: r.plate_key,
      vehicleType: r.vehicle_type,
      vehicleNote: r.vehicle_note,
      conditionNote: r.condition_note,
      status: r.status,
      bayId: r.bay_id,
      bayName: r.bay_id ? (bays.get(r.bay_id) ?? null) : null,
      queueSeq: r.queue_seq,
      priority: !!r.priority,
      lines: lines
        .filter((l) => l.ticket_id === r.id)
        .map((l) => ({
          id: l.id,
          serviceId: l.service_id,
          name: l.name,
          price: l.price,
          qty: l.qty,
          amount: l.amount,
          minutes: l.minutes,
          extra: !!l.extra,
          consentWay: l.consent_way,
          consentNote: l.consent_note,
          consentBy: l.consent_by ? (users.get(l.consent_by) ?? null) : null,
          consentAt: l.consent_at,
          cardId: l.card_id,
          cardCode: l.card_code ?? null,
          discountShare: l.discount_share,
          commission: l.commission,
        })),
      team: team.filter((m) => m.ticket_id === r.id).map((m) => ({ staffId: m.staff_id, name: staffNames.get(m.staff_id) ?? '', share: m.share, commission: m.commission })),
      subtotal: r.subtotal,
      discount: r.discount,
      total: r.total,
      cardAmount: r.card_amount,
      tipTotal: r.tip_total,
      refunded: r.refunded,
      payments: pays.filter((p) => p.ticket_id === r.id).map((p) => ({ method: p.method as PayMethod, amount: p.amount })),
      tips: tips.filter((x) => x.ticket_id === r.id).map((x) => ({ staffId: x.staff_id, staffName: staffNames.get(x.staff_id) ?? '', amount: x.amount })),
      customerId: r.customer_id,
      customerName: r.customer_id ? (custs.get(r.customer_id)?.name ?? null) : null,
      customerPhone: r.customer_id ? (custs.get(r.customer_id)?.phone ?? null) : null,
      expectedAt: r.expected_at,
      receivedAt: r.received_at,
      startedAt: r.started_at,
      readyAt: r.ready_at,
      calledAt: r.called_at,
      callCount: r.call_count,
      deliveredAt: r.delivered_at,
      reworkCount: r.rework_count,
      note: r.note,
      createdBy: r.created_by ? (users.get(r.created_by) ?? null) : null,
      cancelReason: r.cancel_reason,
      photos: photos.filter((p) => p.ticket_id === r.id).map((p) => ({ id: p.id, kind: p.kind, createdAt: p.created_at })),
    };
    if (detail) {
      dto.events = ctx.db
        .all<Row>('SELECT e.*, u.full_name AS user_name FROM ticket_events e LEFT JOIN users u ON u.id = e.user_id WHERE e.ticket_id = ? ORDER BY e.created_at, e.id', r.id)
        .map((e) => ({ id: e.id, kind: e.kind, fromStatus: e.from_status, toStatus: e.to_status, note: e.note, userName: e.user_name ?? null, createdAt: e.created_at }));
      dto.adjustments = ctx.db
        .all<Row>('SELECT a.*, u.full_name AS user_name FROM ticket_adjustments a LEFT JOIN users u ON u.id = a.created_by WHERE a.ticket_id = ? ORDER BY a.created_at', r.id)
        .map((a) => ({ id: a.id, amount: a.amount, method: a.method, reason: a.reason, day: a.day, userName: a.user_name ?? null, createdAt: a.created_at }));
      dto.complaints = ctx.db
        .all<Row>(
          'SELECT c.*, u.full_name AS by_name, v.full_name AS resolved_name FROM complaints c LEFT JOIN users u ON u.id = c.created_by LEFT JOIN users v ON v.id = c.resolved_by WHERE c.ticket_id = ? ORDER BY c.created_at',
          r.id,
        )
        .map((c) => ({
          id: c.id,
          ticketId: c.ticket_id,
          ticketCode: r.code,
          plate: c.plate,
          content: c.content,
          status: c.status,
          resolution: c.resolution,
          createdBy: c.by_name ?? null,
          createdAt: c.created_at,
          resolvedBy: c.resolved_name ?? null,
          resolvedAt: c.resolved_at,
        }));
    }
    return dto;
  });
}

export function getTicket(ctx: AppContext, actor: Actor, id: string): TicketDto {
  requirePerm(actor, 'rotation.view');
  return toDtos(ctx, [row(ctx, id)], true)[0]!;
}

export function ticketsByIds(ctx: AppContext, ids: string[]): TicketDto[] {
  if (!ids.length) return [];
  const rows = ctx.db.all<Row>(`SELECT * FROM tickets WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  const byId = new Map(toDtos(ctx, rows).map((t) => [t.id, t]));
  return ids.map((i) => byId.get(i)!).filter(Boolean);
}

/** BR-04: phút chờ ước tính cho một xe vào hàng bây giờ. */
export function waitMinutes(ctx: AppContext, beforeSeq?: number): number {
  const now = ctx.now();
  const bays = ctx.db.get<Row>('SELECT COUNT(*) AS n FROM bays WHERE active = 1')!.n as number;
  const ahead = ctx.db.all<Row>(
    `SELECT t.status, t.started_at, (SELECT COALESCE(SUM(l.minutes), 0) FROM ticket_lines l WHERE l.ticket_id = t.id AND l.removed_at IS NULL) AS m
     FROM tickets t WHERE t.status IN ('waiting','washing') ${beforeSeq !== undefined ? 'AND (t.status = ? OR t.queue_seq < ?)' : ''}`,
    ...(beforeSeq !== undefined ? ['washing', beforeSeq] : []),
  );
  return estimateWait(
    ahead.map((a) => (a.status === 'washing' ? Math.max(0, (a.m as number) - Math.floor((now - (a.started_at as number)) / 60_000)) : (a.m as number))),
    bays,
  );
}

export function queue(ctx: AppContext, actor: Actor): QueueDto {
  requirePerm(actor, 'rotation.view');
  const day = shopDay(ctx);
  const open = toDtos(ctx, ctx.db.all<Row>("SELECT * FROM tickets WHERE status IN ('waiting','washing','checking','ready') ORDER BY queue_seq"));
  const delivered = toDtos(ctx, ctx.db.all<Row>("SELECT * FROM tickets WHERE status = 'delivered' AND paid_day = ? ORDER BY delivered_at DESC LIMIT 200", day));
  const busy = new Map(open.filter((t) => t.status === 'washing' || t.status === 'checking').map((t) => [t.bayId, t]));
  return {
    day,
    waiting: open.filter((t) => t.status === 'waiting'),
    washing: open.filter((t) => t.status === 'washing'),
    checking: open.filter((t) => t.status === 'checking'),
    ready: open.filter((t) => t.status === 'ready').sort((a, b) => (a.readyAt ?? 0) - (b.readyAt ?? 0)),
    deliveredToday: delivered,
    bays: listBays(ctx)
      .filter((b) => b.active)
      .map((b) => ({ ...b, ticketId: busy.get(b.id)?.id ?? null, plate: busy.get(b.id)?.plate ?? null })),
    waitMinutes: waitMinutes(ctx),
    policy: getPolicy(ctx),
    shopName: getShop(ctx).name,
    serverTime: ctx.now(),
  };
}

/** Danh sách phiếu: lọc theo ngày nhận, trạng thái, tìm theo biển số / mã / tên / SĐT. */
export function listTickets(ctx: AppContext, actor: Actor, f: { from: string; to: string; status?: string | undefined; q?: string | undefined }): TicketListDto {
  requirePerm(actor, 'ticket.create');
  const where = ['t.day >= ?', 't.day <= ?'];
  const params: (string | number)[] = [f.from, f.to];
  if (f.status) {
    where.push('t.status = ?');
    params.push(f.status);
  }
  const q = (f.q ?? '').trim();
  if (q) {
    const pk = normalizePlate(q);
    where.push("(t.plate_key LIKE ? OR t.code LIKE ? OR c.phone LIKE ? OR c.name LIKE ? COLLATE NOCASE)");
    params.push(`%${pk || q}%`, `%${q.toUpperCase()}%`, `%${q.replace(/[^\d]/g, '') || q}%`, `%${q}%`);
  }
  const rows = ctx.db.all<Row>(`SELECT t.* FROM tickets t LEFT JOIN customers c ON c.id = t.customer_id WHERE ${where.join(' AND ')} ORDER BY t.received_at DESC LIMIT 1000`, ...params);
  const tickets = toDtos(ctx, rows);
  const done = tickets.filter((t) => t.status === 'delivered');
  return { tickets, count: done.length, revenue: done.reduce((a, t) => a + t.total, 0) };
}

// ---------- nhận xe (BR-01 đến BR-07)
export function receive(ctx: AppContext, actor: Actor, i: z.infer<typeof ReceiveInput>): TicketDto {
  requirePerm(actor, 'ticket.create');
  const dup = ctx.db.get<Row>('SELECT * FROM tickets WHERE client_key = ?', i.clientKey);
  if (dup) return toDtos(ctx, [dup], true)[0]!; // BR-06
  const plateKey = normalizePlate(i.plate);
  const plate = platePretty(ctx, plateKey, i.plate);
  const id = uuidv7();
  const now = ctx.now();
  ctx.db.tx(() => {
    assertNoOpen(ctx, plateKey, null);
    const customerId = resolveCustomer(ctx, i.customerId, i.customerName, i.customerPhone);
    const day = shopDay(ctx, now);
    const seq = (ctx.db.get<Row>('SELECT COALESCE(MAX(queue_seq), 0) AS m FROM tickets')!.m as number) + 1;
    const wait = waitMinutes(ctx);
    ctx.db.run(
      `INSERT INTO tickets(id, code, day, plate, plate_key, vehicle_type, vehicle_note, condition_note, status, queue_seq, customer_id, received_at, note, client_key, created_by, updated_by, updated_at)
       VALUES (?,?,?,?,?,?,?,?,'waiting',?,?,?,?,?,?,?,?)`,
      id,
      nextCode(ctx, day),
      day,
      plate,
      plateKey,
      i.vehicleType,
      i.vehicleNote,
      i.conditionNote,
      seq,
      customerId,
      now,
      i.note,
      i.clientKey,
      actor.userId,
      actor.userId,
      now,
    );
    for (const l of i.lines) insertLine(ctx, actor, id, i.vehicleType, l);
    recompute(ctx, id);
    const own = ctx.db.get<Row>('SELECT COALESCE(SUM(minutes), 0) AS m FROM ticket_lines WHERE ticket_id = ?', id)!.m as number;
    ctx.db.run('UPDATE tickets SET expected_at = ? WHERE id = ?', i.expectedAt ?? now + (wait + own) * 60_000, id);
    upsertVehicle(ctx, plateKey, plate, i.vehicleType, i.vehicleNote, customerId);
    event(ctx, actor, id, 'receive', null, 'waiting');
    ctx.audit(actor, 'ticket.receive', 'ticket', id, { plate, type: i.vehicleType });
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

/** Sửa thông tin xe trước khi giao. Đổi loại xe chỉ khi còn chờ (giá tính lại theo bảng giá). */
export function updateInfo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof TicketInfoInput>): TicketDto {
  requirePerm(actor, 'ticket.create');
  const cur = row(ctx, id);
  expectStatus(cur, ...OPEN_STATUSES);
  if (cur.status !== 'waiting') {
    requirePerm(actor, 'ticket.edit');
    if (!i.reason.trim()) throw badRequest('Nhập lý do sửa');
  }
  const plateKey = normalizePlate(i.plate);
  const plate = platePretty(ctx, plateKey, i.plate);
  ctx.db.tx(() => {
    if (plateKey !== cur.plate_key) assertNoOpen(ctx, plateKey, id);
    if (i.vehicleType !== cur.vehicle_type) {
      if (cur.status !== 'waiting') throw conflict('TYPE_LOCKED', 'Xe đã vào làm, không đổi loại xe được');
      for (const l of ctx.db.all<Row>('SELECT * FROM ticket_lines WHERE ticket_id = ? AND removed_at IS NULL', id)) {
        const sv = servicePrice(ctx, l.service_id, i.vehicleType, true);
        ctx.db.run('UPDATE ticket_lines SET price = ?, amount = ? WHERE id = ?', sv.unitPrice, sv.unitPrice * l.qty, l.id);
      }
    }
    if (i.customerId && !ctx.db.get('SELECT 1 FROM customers WHERE id = ?', i.customerId)) throw notFound('Khách hàng');
    ctx.db.run(
      'UPDATE tickets SET plate=?, plate_key=?, vehicle_type=?, vehicle_note=?, condition_note=?, customer_id=?, expected_at=COALESCE(?, expected_at), note=?, updated_by=?, updated_at=? WHERE id=?',
      plate,
      plateKey,
      i.vehicleType,
      i.vehicleNote,
      i.conditionNote,
      i.customerId,
      i.expectedAt ?? null,
      i.note,
      actor.userId,
      ctx.now(),
      id,
    );
    recompute(ctx, id);
    upsertVehicle(ctx, plateKey, plate, i.vehicleType, i.vehicleNote, i.customerId);
    event(ctx, actor, id, 'edit', null, null, i.reason || null, { plate: cur.plate, type: cur.vehicle_type });
    ctx.audit(actor, 'ticket.update', 'ticket', id, { reason: i.reason, before: { plate: cur.plate, type: cur.vehicle_type, note: cur.note } });
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

/** BR-10: đưa xe đang chờ lên đầu hàng, bắt buộc lý do. */
export function prioritize(ctx: AppContext, actor: Actor, id: string, reason: string): TicketDto {
  requirePerm(actor, 'rotation.reorder');
  const cur = row(ctx, id);
  expectStatus(cur, 'waiting');
  ctx.db.tx(() => {
    const min = ctx.db.get<Row>('SELECT COALESCE(MIN(queue_seq), 1) AS m FROM tickets')!.m as number;
    ctx.db.run('UPDATE tickets SET queue_seq = ?, priority = 1, updated_by = ?, updated_at = ? WHERE id = ?', min - 1, actor.userId, ctx.now(), id);
    event(ctx, actor, id, 'priority', null, null, reason, { before: cur.queue_seq });
    ctx.audit(actor, 'ticket.priority', 'ticket', id, { reason });
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

/** BR-11, BR-51: kiểm tra khoang trống và nhóm thợ; trả tỷ lệ chia. */
function checkBayTeam(ctx: AppContext, ticketId: string, bayId: string | null, team: z.infer<typeof StartInput>['team']): number[] {
  if (bayId) {
    const b = ctx.db.get<Row>('SELECT * FROM bays WHERE id = ?', bayId);
    if (!b) throw notFound('Khoang');
    if (!b.active) throw badRequest(`Khoang ${b.name} đang tắt`);
    const other = ctx.db.get<Row>("SELECT plate FROM tickets WHERE bay_id = ? AND status IN ('washing','checking') AND id <> ?", bayId, ticketId);
    if (other) throw conflict('BAY_BUSY', `Khoang ${b.name} đang có xe ${other.plate}`);
  }
  if (!team.length) throw badRequest('Chọn ít nhất một thợ');
  if (new Set(team.map((m) => m.staffId)).size !== team.length) throw badRequest('Một thợ chỉ chọn một lần');
  for (const m of team) {
    const s = ctx.db.get<Row>('SELECT name, active, is_washer FROM staff WHERE id = ?', m.staffId);
    if (!s) throw notFound('Thợ');
    if (!s.active || !s.is_washer) throw badRequest(`${s.name} không phải thợ đang làm`);
  }
  const shares = teamShares(team);
  if (!shares) throw badRequest('Tỷ lệ chia tiền công của nhóm phải cộng đủ 100');
  return shares;
}

function writeTeam(ctx: AppContext, ticketId: string, team: { staffId: string }[], shares: number[]): void {
  ctx.db.run('DELETE FROM ticket_team WHERE ticket_id = ?', ticketId);
  team.forEach((m, k) => ctx.db.run('INSERT INTO ticket_team(ticket_id, staff_id, share, sort) VALUES (?,?,?,?)', ticketId, m.staffId, shares[k]!, k));
}

/** BR-11, BR-12: bắt đầu làm: xếp khoang, giao nhóm thợ. BR-80: thợ rửa tự bắt đầu xe mình làm (có tên mình trong nhóm). */
export function start(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof StartInput>): TicketDto {
  if (!roleCan(actor.role, 'ticket.create')) {
    requirePerm(actor, 'ticket.progress');
    const me = ctx.db.get<Row>('SELECT id FROM staff WHERE user_id = ?', actor.userId);
    if (!me || !i.team.some((m) => m.staffId === me.id)) throw forbidden('Thợ chỉ bắt đầu xe mình làm: chọn cả chính mình trong nhóm thợ');
  }
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, 'waiting');
    const shares = checkBayTeam(ctx, id, i.bayId, i.team);
    writeTeam(ctx, id, i.team, shares);
    setStatus(ctx, actor, cur, 'washing', { bay_id: i.bayId, started_at: ctx.now() });
    if (getPolicy(ctx).rotateOnStart) for (const m of i.team) countTurn(ctx, actor, m.staffId, id);
  });
  ctx.notify('tickets', 'rotation');
  return getTicket(ctx, actor, id);
}

/** BR-17: đổi khoang / nhóm thợ khi chưa giao; tiền công theo nhóm lúc giao xe. */
export function setTeam(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof TeamInput>): TicketDto {
  requirePerm(actor, 'ticket.create');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, 'washing', 'checking', 'ready');
    const bayId = i.bayId ?? cur.bay_id;
    const shares = checkBayTeam(ctx, id, cur.status === 'ready' ? null : bayId, i.team);
    const before = ctx.db.all<Row>('SELECT staff_id, share FROM ticket_team WHERE ticket_id = ?', id);
    writeTeam(ctx, id, i.team, shares);
    ctx.db.run('UPDATE tickets SET bay_id = ?, updated_by = ?, updated_at = ? WHERE id = ?', bayId, actor.userId, ctx.now(), id);
    event(ctx, actor, id, 'team', null, null, i.reason || null, { before, bayBefore: cur.bay_id });
    ctx.audit(actor, 'ticket.team', 'ticket', id, { before, after: i.team, bay: bayId });
  });
  ctx.notify('tickets', 'rotation');
  return getTicket(ctx, actor, id);
}

/** Xong rửa: đang làm → kiểm tra (hoặc thẳng chờ giao nếu tắt bước kiểm tra, BR-13). */
export function finish(ctx: AppContext, actor: Actor, id: string): TicketDto {
  requirePerm(actor, 'ticket.progress');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, 'washing');
    if (getPolicy(ctx).requireCheck) setStatus(ctx, actor, cur, 'checking');
    else setStatus(ctx, actor, cur, 'ready', { ready_at: ctx.now() });
  });
  ctx.notify('tickets', 'rotation');
  return getTicket(ctx, actor, id);
}

/** BR-15: kiểm tra đạt → chờ giao, khoang được giải phóng. */
export function pass(ctx: AppContext, actor: Actor, id: string, note: string): TicketDto {
  requirePerm(actor, 'ticket.check');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, 'checking');
    setStatus(ctx, actor, cur, 'ready', { ready_at: ctx.now() }, note || null);
  });
  ctx.notify('tickets', 'rotation');
  return getTicket(ctx, actor, id);
}

/** BR-14: chưa đạt → làm lại (không tính thêm tiền), bắt buộc lý do, đếm số lần. */
export function rework(ctx: AppContext, actor: Actor, id: string, reason: string): TicketDto {
  requirePerm(actor, 'ticket.check');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, 'checking', 'ready');
    if (cur.status === 'ready' && cur.bay_id) {
      const other = ctx.db.get<Row>("SELECT plate FROM tickets WHERE bay_id = ? AND status IN ('washing','checking') AND id <> ?", cur.bay_id, id);
      if (other) throw conflict('BAY_BUSY', `Khoang đang có xe ${other.plate}, chọn khoang khác bằng Đổi khoang, thợ`);
    }
    setStatus(ctx, actor, cur, 'washing', { rework_count: (cur.rework_count as number) + 1, ready_at: null, called_at: null }, reason);
    ctx.audit(actor, 'ticket.rework', 'ticket', id, { reason });
  });
  ctx.notify('tickets', 'rotation');
  return getTicket(ctx, actor, id);
}

/** BR-16: gọi khách lấy xe (màn TV hiện biển số, phát âm báo). */
export function callCustomer(ctx: AppContext, actor: Actor, id: string): TicketDto {
  requirePerm(actor, 'ticket.create');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, 'ready');
    ctx.db.run('UPDATE tickets SET called_at = ?, call_count = call_count + 1 WHERE id = ?', ctx.now(), id);
    event(ctx, actor, id, 'call', null, null);
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

// ---------- phát sinh, sửa dòng (BR-20, BR-21)
export function addLine(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof AddLineInput>): TicketDto {
  requirePerm(actor, 'ticket.create');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, ...OPEN_STATUSES);
    const extra = cur.status !== 'waiting';
    if (extra && (!i.consent || !i.consentWay)) throw badRequest('Xe đã vào làm: ghi khách đồng ý và cách xác nhận trước khi thêm phát sinh');
    const lineId = insertLine(
      ctx,
      actor,
      id,
      cur.vehicle_type,
      i,
      extra ? { extra: 1, consent_way: i.consentWay, consent_note: i.consentNote, consent_by: actor.userId, consent_at: ctx.now() } : {},
    );
    recompute(ctx, id);
    event(ctx, actor, id, extra ? 'extra' : 'line_add', null, null, extra ? i.consentNote || null : null, { lineId, serviceId: i.serviceId, qty: i.qty, consentWay: i.consentWay ?? null });
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

export function removeLine(ctx: AppContext, actor: Actor, id: string, lineId: string, reason: string): TicketDto {
  requirePerm(actor, 'ticket.create');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, ...OPEN_STATUSES);
    if (cur.status !== 'waiting') {
      requirePerm(actor, 'ticket.edit');
      if (!reason.trim()) throw badRequest('Nhập lý do bớt dịch vụ');
    }
    const l = ctx.db.get<Row>('SELECT * FROM ticket_lines WHERE id = ? AND ticket_id = ? AND removed_at IS NULL', lineId, id);
    if (!l) throw notFound('Dòng dịch vụ');
    const n = ctx.db.get<Row>('SELECT COUNT(*) AS n FROM ticket_lines WHERE ticket_id = ? AND removed_at IS NULL', id)!.n as number;
    if (n <= 1) throw badRequest('Phiếu phải còn ít nhất một gói; muốn bỏ hẳn thì hủy phiếu');
    ctx.db.run('UPDATE ticket_lines SET removed_at = ?, removed_by = ?, remove_reason = ? WHERE id = ?', ctx.now(), actor.userId, reason || null, lineId);
    recompute(ctx, id);
    event(ctx, actor, id, 'line_remove', null, null, reason || null, { name: l.name, amount: l.amount });
    ctx.audit(actor, 'ticket.line_remove', 'ticket', id, { line: l.name, amount: l.amount, reason });
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

export function setLinePrice(ctx: AppContext, actor: Actor, id: string, lineId: string, price: number, reason: string): TicketDto {
  requirePerm(actor, 'ticket.price');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, ...OPEN_STATUSES);
    if (cur.status !== 'waiting' && !reason.trim()) throw badRequest('Nhập lý do sửa giá');
    const l = ctx.db.get<Row>('SELECT * FROM ticket_lines WHERE id = ? AND ticket_id = ? AND removed_at IS NULL', lineId, id);
    if (!l) throw notFound('Dòng dịch vụ');
    ctx.db.run('UPDATE ticket_lines SET price = ?, amount = ? WHERE id = ?', price, price * l.qty, lineId);
    recompute(ctx, id);
    event(ctx, actor, id, 'line_price', null, null, reason || null, { name: l.name, before: l.price, after: price });
    ctx.audit(actor, 'ticket.line_price', 'ticket', id, { line: l.name, before: l.price, after: price, reason });
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

// ---------- giao xe, thu tiền (BR-30 đến BR-33, BR-42, BR-43, BR-50 đến BR-53)
export function deliver(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof DeliverInput>): TicketDto {
  requirePerm(actor, 'ticket.deliver');
  const dup = ctx.db.get<Row>('SELECT * FROM tickets WHERE deliver_key = ?', i.clientKey);
  if (dup) return getTicket(ctx, actor, dup.id); // BR-06: gửi lại không thu thêm, không trừ thẻ thêm
  const now = ctx.now();
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, 'ready');
    const day = shopDay(ctx, now);
    assertOpen(ctx, day);
    if (i.discount > 0 && !roleCan(actor.role, 'ticket.price')) throw forbidden('Bạn không có quyền giảm giá');
    const lines = ctx.db.all<Row>('SELECT * FROM ticket_lines WHERE ticket_id = ? AND removed_at IS NULL ORDER BY sort', id);
    const subtotal = lines.reduce((a, l) => a + (l.amount as number), 0);
    if (i.discount > subtotal) throw badRequest('Giảm giá lớn hơn tiền dịch vụ');
    const shares = splitDiscount(
      lines.map((l) => l.amount as number),
      i.discount,
    );
    // Thẻ rửa (BR-42, BR-43)
    const cardOf = new Map<string, Row>();
    const usedCards = new Set<string>();
    for (const u of i.cardUses) {
      const l = lines.find((x) => x.id === u.lineId);
      if (!l) throw notFound('Dòng dịch vụ');
      if (cardOf.has(u.lineId)) throw badRequest('Một dòng chỉ trả bằng một thẻ');
      if (usedCards.has(u.cardId)) throw conflict('CARD_TWICE', 'Một thẻ chỉ trừ một lần cho mỗi phiếu');
      const c = ctx.db.get<Row>('SELECT * FROM wash_cards WHERE id = ?', u.cardId);
      if (!c) throw notFound('Thẻ rửa');
      if (c.status !== 'active') throw conflict('CARD_INACTIVE', `Thẻ ${c.code} đã hủy`);
      if (c.plate_key !== cur.plate_key) throw conflict('CARD_PLATE', `Thẻ ${c.code} không phải của xe ${cur.plate}`);
      if (c.service_id !== l.service_id) throw conflict('CARD_SERVICE', `Thẻ ${c.code} không áp dụng cho gói ${l.name}`);
      if (day < c.valid_from || day > c.valid_to) throw conflict('CARD_EXPIRED', `Thẻ ${c.code} ngoài thời hạn (${c.valid_from} đến ${c.valid_to})`);
      if (ctx.db.get('SELECT 1 FROM card_uses WHERE card_id = ? AND ticket_id = ?', c.id, id)) throw conflict('CARD_TWICE', 'Một thẻ chỉ trừ một lần cho mỗi phiếu');
      if (c.kind === 'visits') {
        if ((c.visits_left as number) < (l.qty as number)) throw conflict('CARD_EMPTY', `Thẻ ${c.code} chỉ còn ${c.visits_left} lượt`);
      } else {
        if ((l.qty as number) !== 1) throw badRequest('Thẻ tháng trừ một lượt mỗi lần');
        if (ctx.db.get('SELECT 1 FROM card_uses WHERE card_id = ? AND day = ?', c.id, day)) throw conflict('CARD_TODAY', `Thẻ tháng ${c.code} đã dùng hôm nay`);
      }
      cardOf.set(u.lineId, c);
      usedCards.add(u.cardId);
    }
    const cardAmount = lines.reduce((a, l, k) => a + (cardOf.has(l.id) ? (l.amount as number) - shares[k]! : 0), 0);
    const total = subtotal - i.discount;
    // Tip (BR-53)
    const tipMap = new Map<string, number>();
    for (const tp of i.tips.filter((x) => x.amount > 0)) {
      if (!ctx.db.get('SELECT 1 FROM staff WHERE id = ?', tp.staffId)) throw notFound('Thợ');
      tipMap.set(tp.staffId, (tipMap.get(tp.staffId) ?? 0) + tp.amount);
    }
    const tipTotal = [...tipMap.values()].reduce((a, b) => a + b, 0);
    const due = total - cardAmount + tipTotal;
    const pays = i.payments.filter((p) => p.amount > 0);
    const paid = pays.reduce((a, p) => a + p.amount, 0);
    if (paid !== due) throw badRequest(`Tiền thanh toán phải bằng ${due.toLocaleString('vi-VN')} đồng`);
    // Tiền công nhóm thợ (BR-50, BR-51, BR-52)
    const team = ctx.db.all<Row>('SELECT * FROM ticket_team WHERE ticket_id = ? ORDER BY sort', id);
    if (!team.length) throw badRequest('Phiếu chưa có thợ làm');
    const weights = team.map((m) => m.share as number);
    const memberCom = team.map(() => 0);
    const memberRev = team.map(() => 0);
    lines.forEach((l, k) => {
      const net = (l.amount as number) - shares[k]!;
      const com = lineCommission(l.commission_kind, l.commission_value, net, l.qty);
      ctx.db.run('UPDATE ticket_lines SET discount_share = ?, commission = ?, card_id = ? WHERE id = ?', shares[k]!, com, cardOf.get(l.id)?.id ?? null, l.id);
      splitByWeights(weights, com).forEach((v, j) => (memberCom[j] = memberCom[j]! + v));
      splitByWeights(weights, net).forEach((v, j) => (memberRev[j] = memberRev[j]! + v));
    });
    team.forEach((m, j) => ctx.db.run('UPDATE ticket_team SET commission = ?, revenue = ? WHERE ticket_id = ? AND staff_id = ?', memberCom[j]!, memberRev[j]!, id, m.staff_id));
    for (const p of pays) ctx.db.run('INSERT INTO payments(id, ticket_id, method, amount) VALUES (?,?,?,?)', uuidv7(), id, p.method, p.amount);
    for (const [staffId, amount] of tipMap) ctx.db.run('INSERT INTO ticket_tips(id, ticket_id, staff_id, amount) VALUES (?,?,?,?)', uuidv7(), id, staffId, amount);
    for (const [lineId, c] of cardOf) {
      const l = lines.find((x) => x.id === lineId)!;
      ctx.db.run('INSERT INTO card_uses(id, card_id, ticket_id, line_id, qty, day, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', uuidv7(), c.id, id, lineId, l.qty, day, actor.userId, now);
      if (c.kind === 'visits') ctx.db.run('UPDATE wash_cards SET visits_left = visits_left - ? WHERE id = ?', l.qty, c.id);
    }
    ctx.db.run(
      `UPDATE tickets SET subtotal = ?, discount = ?, total = ?, card_amount = ?, tip_total = ?, paid_day = ?, delivered_at = ?, delivered_by = ?, deliver_key = ?,
       note = CASE WHEN ? <> '' THEN ? ELSE note END WHERE id = ?`,
      subtotal,
      i.discount,
      total,
      cardAmount,
      tipTotal,
      day,
      now,
      actor.userId,
      i.clientKey,
      i.note,
      i.note,
      id,
    );
    setStatus(ctx, actor, cur, 'delivered');
    ctx.audit(actor, 'ticket.deliver', 'ticket', id, { total, cardAmount, tipTotal, discount: i.discount });
  });
  ctx.notify('tickets', 'rotation');
  return getTicket(ctx, actor, id);
}

/** BR-22: hủy phiếu chưa giao, bắt buộc lý do; hoàn lượt thợ nếu được (BR-12). */
export function cancel(ctx: AppContext, actor: Actor, id: string, reason: string): TicketDto {
  requirePerm(actor, 'ticket.edit');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    if (cur.status === 'delivered') throw conflict('DELIVERED', 'Phiếu đã giao xe, chỉ lập phiếu điều chỉnh được');
    expectStatus(cur, ...OPEN_STATUSES);
    const refunded: Record<string, boolean> = {};
    if (getPolicy(ctx).cancelRefund) {
      for (const m of ctx.db.all<Row>('SELECT staff_id FROM ticket_team WHERE ticket_id = ?', id)) refunded[m.staff_id as string] = undoTurn(ctx, actor, id, m.staff_id);
    }
    const now = ctx.now();
    setStatus(ctx, actor, cur, 'cancelled', { cancelled_by: actor.userId, cancelled_at: now, cancel_reason: reason }, reason);
    ctx.audit(actor, 'ticket.cancel', 'ticket', id, { reason, refunded });
  });
  ctx.notify('tickets', 'rotation');
  return getTicket(ctx, actor, id);
}

/** BR-23: phiếu đã giao điều chỉnh bằng chứng từ liên kết (hoàn tiền), không sửa phiếu gốc. */
export function adjust(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof AdjustInput>): TicketDto {
  requirePerm(actor, 'ticket.edit');
  if (ctx.db.get('SELECT 1 FROM ticket_adjustments WHERE client_key = ?', i.clientKey)) return getTicket(ctx, actor, id);
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    expectStatus(cur, 'delivered');
    const day = shopDay(ctx);
    assertOpen(ctx, day);
    const collected = (cur.total as number) - (cur.card_amount as number);
    if (i.amount > collected - (cur.refunded as number)) throw badRequest(`Tổng hoàn không vượt số đã thu (${collected - (cur.refunded as number)} đồng)`);
    const aid = uuidv7();
    ctx.db.run(
      'INSERT INTO ticket_adjustments(id, ticket_id, day, amount, method, reason, client_key, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      aid,
      id,
      day,
      i.amount,
      i.method,
      i.reason,
      i.clientKey,
      actor.userId,
      ctx.now(),
    );
    ctx.db.run('UPDATE tickets SET refunded = refunded + ? WHERE id = ?', i.amount, id);
    event(ctx, actor, id, 'adjust', null, null, i.reason, { amount: i.amount, method: i.method });
    ctx.audit(actor, 'ticket.adjust', 'ticket', id, { amount: i.amount, method: i.method, reason: i.reason });
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

// ---------- ảnh tình trạng (BR-05, BR-33)
export function addPhoto(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof PhotoInput>): TicketDto {
  requirePerm(actor, 'ticket.create');
  ctx.db.tx(() => {
    const cur = row(ctx, id);
    if (cur.status === 'cancelled') throw conflict('CANCELLED', 'Phiếu đã hủy');
    const n = ctx.db.get<Row>('SELECT COUNT(*) AS n FROM ticket_photos WHERE ticket_id = ? AND kind = ?', id, i.kind)!.n as number;
    if (n >= MAX_PHOTOS) throw badRequest(`Tối đa ${MAX_PHOTOS} ảnh`);
    ctx.db.run('INSERT INTO ticket_photos(id, ticket_id, kind, data, created_by, created_at) VALUES (?,?,?,?,?,?)', uuidv7(), id, i.kind, i.data, actor.userId, ctx.now());
    event(ctx, actor, id, 'photo', null, null, null, { kind: i.kind });
  });
  ctx.notify('tickets');
  return getTicket(ctx, actor, id);
}

export function getPhoto(ctx: AppContext, actor: Actor, photoId: string): { mime: string; data: Buffer } {
  requirePerm(actor, 'rotation.view');
  const p = ctx.db.get<Row>('SELECT data FROM ticket_photos WHERE id = ?', photoId);
  if (!p) throw notFound('Ảnh');
  const m = /^data:(image\/[a-z]+);base64,(.*)$/.exec(p.data as string);
  if (!m) throw notFound('Ảnh');
  return { mime: m[1]!, data: Buffer.from(m[2]!, 'base64') };
}

export function deletePhoto(ctx: AppContext, actor: Actor, id: string, photoId: string): TicketDto {
  requirePerm(actor, 'ticket.edit');
  ctx.db.tx(() => {
    const r = ctx.db.run('DELETE FROM ticket_photos WHERE id = ? AND ticket_id = ?', photoId, id);
    if (!r.changes) throw notFound('Ảnh');
    event(ctx, actor, id, 'photo_delete', null, null);
  });
  return getTicket(ctx, actor, id);
}

/** Tổng hợp tiền theo cách trả của phiếu đã giao trong ngày (sổ quỹ). */
export function paidByMethod(ctx: AppContext, day: string): Record<PayMethod, number> {
  const out = Object.fromEntries(PAY_METHODS.map((m) => [m, 0])) as Record<PayMethod, number>;
  for (const r of ctx.db.all<Row>("SELECT p.method, SUM(p.amount) AS s FROM payments p JOIN tickets t ON t.id = p.ticket_id WHERE t.status = 'delivered' AND t.paid_day = ? GROUP BY p.method", day))
    out[r.method as PayMethod] = r.s as number;
  return out;
}
