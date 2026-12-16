// SPDX-License-Identifier: GPL-3.0-or-later
// Thợ trong ca và thứ tự gợi ý giao việc theo xoay tua (docs/02-dac-ta.md BR-12).
// Mỗi thợ có turn_seq chỉ tăng, không trùng, không dùng lại. Danh sách = thợ đang trong ca, sắp theo turn_seq tăng dần.
// "Xuống cuối" = MAX + 1. Hoàn lượt = trả lại số cũ (luôn đúng chỗ cũ vì số cũ không ai dùng lại).
import type { z } from 'zod';
import {
  PolicySchema,
  roleCan,
  type ReorderInput,
  type RotationDto,
  type RotationLogDto,
  type RotationLogKind,
  type Policy,
  type RotationStaffDto,
  type ShiftActionInput,
} from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, forbidden, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { getShop, shopDay } from './shop.ts';

const POLICY_KEY = 'policy';

export function getPolicy(ctx: AppContext): Policy {
  return PolicySchema.parse(ctx.getSetting(POLICY_KEY, {}));
}

export function savePolicy(ctx: AppContext, actor: Actor, p: Policy): Policy {
  requirePerm(actor, 'settings.manage');
  ctx.db.tx(() => {
    ctx.setSetting(POLICY_KEY, p);
    ctx.audit(actor, 'policy.update', 'settings', POLICY_KEY, p);
  });
  ctx.notify('rotation', 'tickets');
  return getPolicy(ctx);
}

function maxSeq(ctx: AppContext): number {
  return ctx.db.get<Row>('SELECT COALESCE(MAX(turn_seq), 0) AS m FROM staff_rotation')!.m as number;
}

function rotationRow(ctx: AppContext, staffId: string): Row {
  const r = ctx.db.get<Row>('SELECT r.*, s.name, s.active, s.user_id FROM staff_rotation r JOIN staff s ON s.id = r.staff_id WHERE r.staff_id = ?', staffId);
  if (!r) throw notFound('Thợ');
  return r;
}

function writeLog(
  ctx: AppContext,
  actor: Actor | null,
  e: { staffId: string; kind: RotationLogKind; before: number | null; after: number | null; ticketId?: string | null; reason?: string | null },
): void {
  ctx.db.run(
    'INSERT INTO rotation_logs(id, staff_id, kind, seq_before, seq_after, ticket_id, user_id, reason, day, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    uuidv7(),
    e.staffId,
    e.kind,
    e.before,
    e.after,
    e.ticketId ?? null,
    actor?.userId ?? null,
    e.reason ?? null,
    shopDay(ctx),
    ctx.now(),
  );
}

/** Đưa thợ xuống cuối (gọi trong transaction). Trả số trước/sau. */
function moveToEnd(ctx: AppContext, staffId: string): { before: number; after: number } {
  const before = rotationRow(ctx, staffId).turn_seq as number;
  const after = maxSeq(ctx) + 1;
  ctx.db.run('UPDATE staff_rotation SET turn_seq = ?, changed_at = ? WHERE staff_id = ?', after, ctx.now(), staffId);
  return { before, after };
}

/** BR-12: giao việc thì thợ xuống cuối danh sách gợi ý (gọi trong transaction của phiếu). */
export function countTurn(ctx: AppContext, actor: Actor, staffId: string, ticketId: string): void {
  const m = moveToEnd(ctx, staffId);
  writeLog(ctx, actor, { staffId, kind: 'turn', before: m.before, after: m.after, ticketId });
}

/**
 * BR-12: hoàn lượt của một phiếu (gọi trong transaction). Chỉ hoàn khi từ lúc phiếu đó đến giờ thợ chưa đổi lượt
 * lần nào khác (số hiện tại vẫn là số phiếu đã gán); ngược lại giữ nguyên để quản lý chỉnh tay.
 */
export function undoTurn(ctx: AppContext, actor: Actor, ticketId: string, staffId: string): boolean {
  const lg = ctx.db.get<Row>("SELECT * FROM rotation_logs WHERE ticket_id = ? AND staff_id = ? AND kind = 'turn' ORDER BY created_at DESC, id DESC LIMIT 1", ticketId, staffId);
  if (!lg) return false;
  const cur = rotationRow(ctx, staffId).turn_seq as number;
  if (cur !== lg.seq_after) return false;
  ctx.db.run('UPDATE staff_rotation SET turn_seq = ?, changed_at = ? WHERE staff_id = ?', lg.seq_before, ctx.now(), staffId);
  writeLog(ctx, actor, { staffId, kind: 'turn_undo', before: cur, after: lg.seq_before, ticketId });
  return true;
}

/** Vào ca, nghỉ tạm, quay lại, ra ca . Thợ tự làm cho mình; người khác cần quyền rotation.shift. */
export function shiftAction(ctx: AppContext, actor: Actor, staffId: string, i: z.infer<typeof ShiftActionInput>): void {
  const r = rotationRow(ctx, staffId);
  if (r.user_id !== actor.userId && !roleCan(actor.role, 'rotation.shift')) throw forbidden();
  if (!r.active) throw badRequest('Thợ đã nghỉ việc');
  const now = ctx.now();
  const today = shopDay(ctx, now);
  const state = r.shift_state as string;
  const setState = (s: string) => ctx.db.run('UPDATE staff_rotation SET shift_state = ?, changed_at = ? WHERE staff_id = ?', s, now, staffId);
  ctx.db.tx(() => {
    switch (i.action) {
      case 'check_in': {
        if (state !== 'off') throw conflict('ALREADY_IN', `${r.name} đang trong ca`);
        const last = ctx.db.get<Row>('SELECT day FROM shifts WHERE staff_id = ? ORDER BY check_in_at DESC LIMIT 1', staffId);
        // Chưa từng vào ca, hoặc vào lại trong cùng ngày: xuống cuối .
        // Ca đầu của ngày mới: giữ thứ tự hôm trước, trừ khi bật "xếp lại mỗi ngày" .
        const toEnd = !last || last.day === today || getPolicy(ctx).dayReset;
        let before = r.turn_seq as number;
        let after = before;
        if (toEnd) ({ before, after } = moveToEnd(ctx, staffId));
        setState('on');
        ctx.db.run('INSERT INTO shifts(id, staff_id, day, check_in_at) VALUES (?,?,?,?)', uuidv7(), staffId, today, now);
        writeLog(ctx, actor, { staffId, kind: 'check_in', before, after });
        break;
      }
      case 'break': {
        if (state !== 'on') throw conflict('NOT_ON', `${r.name} không ở trong ca`);
        setState('break');
        ctx.db.run('UPDATE shifts SET break_started_at = ? WHERE staff_id = ? AND check_out_at IS NULL', now, staffId);
        writeLog(ctx, actor, { staffId, kind: 'break', before: r.turn_seq, after: r.turn_seq });
        break;
      }
      case 'resume': {
        if (state !== 'break') throw conflict('NOT_BREAK', `${r.name} không đang nghỉ`);
        setState('on');
        ctx.db.run(
          'UPDATE shifts SET break_ms = break_ms + (? - COALESCE(break_started_at, ?)), break_started_at = NULL WHERE staff_id = ? AND check_out_at IS NULL',
          now,
          now,
          staffId,
        );
        writeLog(ctx, actor, { staffId, kind: 'resume', before: r.turn_seq, after: r.turn_seq });
        break;
      }
      case 'check_out': {
        if (state === 'off') throw conflict('NOT_IN', `${r.name} chưa vào ca`);
        setState('off');
        ctx.db.run(
          'UPDATE shifts SET check_out_at = ?, break_ms = break_ms + (CASE WHEN break_started_at IS NULL THEN 0 ELSE ? - break_started_at END), break_started_at = NULL WHERE staff_id = ? AND check_out_at IS NULL',
          now,
          now,
          staffId,
        );
        writeLog(ctx, actor, { staffId, kind: 'check_out', before: r.turn_seq, after: r.turn_seq });
        break;
      }
    }
  });
  ctx.notify('rotation');
}

/** Quản lý xếp lại thứ tự các thợ đang trong ca. Đánh số mới lớn hơn MAX để không dùng lại số cũ. */
export function reorder(ctx: AppContext, actor: Actor, i: z.infer<typeof ReorderInput>): void {
  requirePerm(actor, 'rotation.reorder');
  ctx.db.tx(() => {
    const onShift = ctx.db.all<Row>("SELECT staff_id, turn_seq FROM staff_rotation WHERE shift_state = 'on' ORDER BY turn_seq");
    const ids = new Set(onShift.map((r) => r.staff_id as string));
    if (i.order.length !== ids.size || new Set(i.order).size !== ids.size || !i.order.every((x) => ids.has(x))) {
      throw conflict('STALE_ORDER', 'Danh sách thợ trong ca vừa thay đổi, hãy tải lại rồi chỉnh lại');
    }
    const before = new Map(onShift.map((r) => [r.staff_id as string, r.turn_seq as number]));
    let next = maxSeq(ctx);
    for (const sid of i.order) {
      next += 1;
      ctx.db.run('UPDATE staff_rotation SET turn_seq = ?, changed_at = ? WHERE staff_id = ?', next, ctx.now(), sid);
      writeLog(ctx, actor, { staffId: sid, kind: 'manual', before: before.get(sid)!, after: next, reason: i.reason });
    }
    ctx.audit(actor, 'rotation.reorder', 'rotation', null, { order: i.order, reason: i.reason });
  });
  ctx.notify('rotation');
}

export function getRotation(ctx: AppContext, actor: Actor): RotationDto {
  requirePerm(actor, 'rotation.view');
  const day = shopDay(ctx);
  const rows = ctx.db.all<Row>(
    `SELECT r.staff_id, r.turn_seq, r.shift_state, s.name, s.user_id,
       (SELECT COUNT(*) FROM ticket_team m JOIN tickets t ON t.id = m.ticket_id WHERE m.staff_id = s.id AND t.day = ? AND t.status <> 'cancelled' AND t.started_at IS NOT NULL) AS cars,
       (SELECT t.plate FROM ticket_team m JOIN tickets t ON t.id = m.ticket_id WHERE m.staff_id = s.id AND t.status = 'washing' ORDER BY t.started_at DESC LIMIT 1) AS busy,
       (SELECT MAX(l.created_at) FROM rotation_logs l WHERE l.staff_id = s.id AND l.kind = 'turn' AND l.day = ?) AS last_at
     FROM staff_rotation r JOIN staff s ON s.id = r.staff_id
     WHERE s.active = 1
     ORDER BY r.turn_seq`,
    day,
    day,
  );
  const dto = (r: Row): RotationStaffDto => ({
    staffId: r.staff_id,
    name: r.name,
    state: r.shift_state,
    seq: r.turn_seq,
    carsToday: r.cars,
    busyPlate: r.busy ?? null,
    lastTurnAt: r.last_at ?? null,
    isMe: !!r.user_id && r.user_id === actor.userId,
  });
  const all = rows.map(dto);
  return {
    day,
    queue: all.filter((x) => x.state === 'on'),
    onBreak: all.filter((x) => x.state === 'break'),
    off: all.filter((x) => x.state === 'off').sort((a, b) => a.name.localeCompare(b.name, 'vi')),
    policy: getPolicy(ctx),
    shopName: getShop(ctx).name,
    serverTime: ctx.now(),
  };
}

/** Lịch sử thợ trong ca theo ngày. */
export function listLogs(ctx: AppContext, actor: Actor, day: string): RotationLogDto[] {
  requirePerm(actor, 'rotation.view');
  return ctx.db
    .all<Row>(
      `SELECT l.*, s.name AS staff_name, u.full_name AS user_name, t.code AS ticket_code
       FROM rotation_logs l
       LEFT JOIN staff s ON s.id = l.staff_id
       LEFT JOIN users u ON u.id = l.user_id
       LEFT JOIN tickets t ON t.id = l.ticket_id
       WHERE l.day = ? ORDER BY l.created_at DESC, l.id DESC LIMIT 500`,
      day,
    )
    .map((r) => ({
      id: r.id,
      staffId: r.staff_id,
      staffName: r.staff_name ?? '',
      kind: r.kind,
      seqBefore: r.seq_before,
      seqAfter: r.seq_after,
      ticketId: r.ticket_id,
      ticketCode: r.ticket_code,
      userName: r.user_name,
      reason: r.reason,
      createdAt: r.created_at,
    }));
}
