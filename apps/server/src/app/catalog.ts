// SPDX-License-Identifier: GPL-3.0-or-later
// Gói dịch vụ (giá theo loại xe), khoang rửa và danh sách thợ.
import type { z } from 'zod';
import { VEHICLE_TYPES, type BayDto, type BayInput, type ServiceDto, type ServiceInput, type StaffDto, type StaffInput } from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { shopDay } from './shop.ts';
import { setSalary } from './payroll.ts';

export function serviceDto(r: Row): ServiceDto {
  return {
    id: r.id,
    name: r.name,
    groupName: r.group_name,
    prices: { moto: r.price_moto ?? null, car4: r.price_car4 ?? null, car7: r.price_car7 ?? null, large: r.price_large ?? null },
    minutes: r.minutes,
    commissionKind: r.commission_kind,
    commissionValue: r.commission_value,
    sort: r.sort,
    active: !!r.active,
  };
}

export function staffDto(r: Row): StaffDto {
  return { id: r.id, name: r.name, phone: r.phone, userId: r.user_id, sort: r.sort, active: !!r.active, isWasher: !!r.is_washer };
}

/** Ai đăng nhập cũng xem được (để nhận xe, xem bảng); chỉ người có quyền mới sửa. */
export function listServices(ctx: AppContext): ServiceDto[] {
  return ctx.db.all<Row>('SELECT * FROM services ORDER BY active DESC, sort, name COLLATE NOCASE').map(serviceDto);
}

/** Id các gói làm nhiều nhất trong 30 ngày. Dùng cho nhóm Hay dùng ở màn nhận xe. */
export function popularServiceIds(ctx: AppContext, limit = 8): string[] {
  const from = shopDay(ctx, ctx.now() - 30 * 86_400_000);
  return ctx.db
    .all<Row>(
      `SELECT l.service_id AS id FROM ticket_lines l JOIN tickets t ON t.id = l.ticket_id JOIN services s ON s.id = l.service_id
       WHERE t.status <> 'cancelled' AND l.removed_at IS NULL AND t.day >= ? AND s.active = 1 GROUP BY l.service_id ORDER BY SUM(l.qty) DESC, MAX(t.received_at) DESC LIMIT ?`,
      from,
      limit,
    )
    .map((r) => r.id as string);
}

export function saveService(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof ServiceInput>): ServiceDto {
  requirePerm(actor, 'catalog.manage');
  if (i.commissionKind === 'percent' && i.commissionValue > 100) throw badRequest('Hoa hồng phần trăm tối đa 100');
  if (VEHICLE_TYPES.every((v) => i.prices[v] === null)) throw badRequest('Nhập giá cho ít nhất một loại xe');
  const now = ctx.now();
  const sid = id ?? uuidv7();
  const p = i.prices;
  ctx.db.tx(() => {
    if (id) {
      const r = ctx.db.run(
        'UPDATE services SET name=?, group_name=?, price_moto=?, price_car4=?, price_car7=?, price_large=?, minutes=?, commission_kind=?, commission_value=?, sort=?, active=?, updated_at=? WHERE id=?',
        i.name,
        i.groupName,
        p.moto,
        p.car4,
        p.car7,
        p.large,
        i.minutes,
        i.commissionKind,
        i.commissionValue,
        i.sort,
        i.active ? 1 : 0,
        now,
        id,
      );
      if (!r.changes) throw notFound('Gói dịch vụ');
    } else {
      ctx.db.run(
        'INSERT INTO services(id, name, group_name, price_moto, price_car4, price_car7, price_large, minutes, commission_kind, commission_value, sort, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        sid,
        i.name,
        i.groupName,
        p.moto,
        p.car4,
        p.car7,
        p.large,
        i.minutes,
        i.commissionKind,
        i.commissionValue,
        i.sort,
        i.active ? 1 : 0,
        now,
        now,
      );
    }
    ctx.audit(actor, id ? 'service.update' : 'service.create', 'service', sid, i);
  });
  ctx.notify('catalog');
  return serviceDto(ctx.db.get<Row>('SELECT * FROM services WHERE id = ?', sid)!);
}

// ---------- khoang / cầu rửa
export function bayDto(r: Row): BayDto {
  return { id: r.id, name: r.name, sort: r.sort, active: !!r.active };
}
export function listBays(ctx: AppContext): BayDto[] {
  return ctx.db.all<Row>('SELECT * FROM bays ORDER BY active DESC, sort, name COLLATE NOCASE').map(bayDto);
}
export function saveBay(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof BayInput>): BayDto {
  requirePerm(actor, 'catalog.manage');
  const now = ctx.now();
  const bid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      if (!i.active && ctx.db.get("SELECT 1 FROM tickets WHERE bay_id = ? AND status IN ('washing','checking')", id)) throw conflict('BAY_BUSY', 'Khoang đang có xe, chưa tắt được');
      const r = ctx.db.run('UPDATE bays SET name=?, sort=?, active=?, updated_at=? WHERE id=?', i.name, i.sort, i.active ? 1 : 0, now, id);
      if (!r.changes) throw notFound('Khoang');
    } else {
      ctx.db.run('INSERT INTO bays(id, name, sort, active, created_at, updated_at) VALUES (?,?,?,?,?,?)', bid, i.name, i.sort, i.active ? 1 : 0, now, now);
    }
    ctx.audit(actor, id ? 'bay.update' : 'bay.create', 'bay', bid, i);
  });
  ctx.notify('catalog', 'tickets');
  return bayDto(ctx.db.get<Row>('SELECT * FROM bays WHERE id = ?', bid)!);
}

export function listStaff(ctx: AppContext): StaffDto[] {
  return ctx.db.all<Row>('SELECT * FROM staff ORDER BY active DESC, sort, name COLLATE NOCASE').map(staffDto);
}

/** Thợ mới: có chỗ trong vòng xoay ở cuối, chưa vào ca (BR-12). */
function addToRotation(ctx: AppContext, staffId: string, now: number): void {
  const max = ctx.db.get<Row>('SELECT COALESCE(MAX(turn_seq), 0) AS m FROM staff_rotation')!.m as number;
  ctx.db.run("INSERT INTO staff_rotation(staff_id, turn_seq, shift_state, changed_at) VALUES (?,?,'off',?)", staffId, max + 1, now);
}

export function saveStaff(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof StaffInput>): StaffDto {
  requirePerm(actor, 'catalog.manage');
  if (i.userId) {
    if (!ctx.db.get('SELECT 1 FROM users WHERE id = ?', i.userId)) throw badRequest('Tài khoản không tồn tại');
    if (ctx.db.get('SELECT 1 FROM staff WHERE user_id = ? AND id <> ?', i.userId, id ?? '')) throw badRequest('Tài khoản này đã gắn với thợ khác');
  }
  const now = ctx.now();
  const sid = id ?? uuidv7();
  ctx.db.tx(() => {
    if (id) {
      const cur = ctx.db.get<Row>('SELECT * FROM staff WHERE id = ?', id);
      if (!cur) throw notFound('Thợ');
      ctx.db.run(
        'UPDATE staff SET name=?, phone=?, user_id=?, sort=?, active=?, is_washer=?, updated_at=? WHERE id=?',
        i.name,
        i.phone,
        i.userId,
        i.sort,
        i.active ? 1 : 0,
        i.isWasher ? 1 : 0,
        now,
        id,
      );
      // Cho nghỉ việc: ra khỏi danh sách thợ trong ca, thôi tính lương cứng từ hôm nay
      if (!i.active && cur.active) setSalary(ctx, actor, id, shopDay(ctx), 0);
      const rot = ctx.db.get<Row>('SELECT * FROM staff_rotation WHERE staff_id = ?', id);
      if ((!i.active || !i.isWasher) && rot && rot.shift_state !== 'off') {
        ctx.db.run("UPDATE staff_rotation SET shift_state='off', changed_at=? WHERE staff_id=?", now, id);
        ctx.db.run('UPDATE shifts SET check_out_at = ? WHERE staff_id = ? AND check_out_at IS NULL', now, id);
      }
      // Thôi làm thợ: rời danh sách gợi ý; thành thợ: vào cuối vòng xoay, chưa vào ca
      if (!i.isWasher && rot) ctx.db.run('DELETE FROM staff_rotation WHERE staff_id = ?', id);
      if (i.isWasher && !rot) addToRotation(ctx, id, now);
    } else {
      ctx.db.run(
        'INSERT INTO staff(id, name, phone, user_id, sort, active, is_washer, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        sid,
        i.name,
        i.phone,
        i.userId,
        i.sort,
        i.active ? 1 : 0,
        i.isWasher ? 1 : 0,
        now,
        now,
      );
      if (i.isWasher) addToRotation(ctx, sid, now);
    }
    ctx.audit(actor, id ? 'staff.update' : 'staff.create', 'staff', sid, i);
  });
  ctx.notify('catalog', 'rotation');
  return staffDto(ctx.db.get<Row>('SELECT * FROM staff WHERE id = ?', sid)!);
}
