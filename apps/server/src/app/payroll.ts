// SPDX-License-Identifier: GPL-3.0-or-later
// Tiền công thợ (docs/02-dac-ta.md BR-50 đến BR-55): tiền công nhóm thợ chia và lưu cố định lúc giao xe,
// tip, khoản điều chỉnh, bảng tiền công theo kỳ, chốt kỳ.
import type { z } from 'zod';
import {
  payrollNet,
  roleCan,
  type PayrollDto,
  type PayrollItemDto,
  type PayrollItemInput,
  type PayrollPeriodDto,
  type PayrollRowDto,
  type ReopenInput,
  type StaffSalaryDto,
  type StaffSalaryInput,
} from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { conflict, forbidden, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { shopDay } from './shop.ts';

// ---------- chốt kỳ
function closedPeriodOf(ctx: AppContext, day: string): Row | undefined {
  return ctx.db.get<Row>("SELECT * FROM payroll_periods WHERE status = 'closed' AND from_day <= ? AND to_day >= ? LIMIT 1", day, day);
}

/** BR-55: ngày nằm trong kỳ lương đã chốt thì không giao xe, không điều chỉnh, không thêm/xóa khoản tiền công. */
export function assertOpen(ctx: AppContext, day: string): void {
  const p = closedPeriodOf(ctx, day);
  if (p) throw conflict('PERIOD_CLOSED', `Kỳ lương ${p.from_day} đến ${p.to_day} đã chốt, chủ tiệm mở chốt mới sửa được`);
}

function periodDto(ctx: AppContext, r: Row): PayrollPeriodDto {
  const name = (id: string | null) => (id ? ((ctx.db.get<Row>('SELECT full_name FROM users WHERE id = ?', id)?.full_name as string) ?? null) : null);
  return {
    id: r.id,
    from: r.from_day,
    to: r.to_day,
    status: r.status,
    closedBy: name(r.closed_by),
    closedAt: r.closed_at,
    reopenedBy: name(r.reopened_by),
    reopenedAt: r.reopened_at,
    reopenReason: r.reopen_reason,
  };
}

export function listPeriods(ctx: AppContext, actor: Actor): PayrollPeriodDto[] {
  requirePerm(actor, 'payroll.view_all');
  return ctx.db.all<Row>('SELECT * FROM payroll_periods ORDER BY from_day DESC, closed_at DESC LIMIT 200').map((r) => periodDto(ctx, r));
}

export function closePeriod(ctx: AppContext, actor: Actor, from: string, to: string): PayrollPeriodDto {
  requirePerm(actor, 'payroll.close');
  const id = uuidv7();
  ctx.db.tx(() => {
    const overlap = ctx.db.get<Row>("SELECT * FROM payroll_periods WHERE status = 'closed' AND from_day <= ? AND to_day >= ?", to, from);
    if (overlap) throw conflict('PERIOD_OVERLAP', `Đã có kỳ chốt ${overlap.from_day} đến ${overlap.to_day} trùng khoảng này`);
    ctx.db.run('INSERT INTO payroll_periods(id, from_day, to_day, status, closed_by, closed_at) VALUES (?,?,?,?,?,?)', id, from, to, 'closed', actor.userId, ctx.now());
    ctx.audit(actor, 'payroll.close', 'payroll_period', id, { from, to });
  });
  ctx.notify('tickets');
  return periodDto(ctx, ctx.db.get<Row>('SELECT * FROM payroll_periods WHERE id = ?', id)!);
}

export function reopenPeriod(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof ReopenInput>): PayrollPeriodDto {
  requirePerm(actor, 'payroll.close');
  ctx.db.tx(() => {
    const r = ctx.db.run(
      "UPDATE payroll_periods SET status = 'reopened', reopened_by = ?, reopened_at = ?, reopen_reason = ? WHERE id = ? AND status = 'closed'",
      actor.userId,
      ctx.now(),
      i.reason,
      id,
    );
    if (!r.changes) throw notFound('Kỳ lương đang chốt');
    ctx.audit(actor, 'payroll.reopen', 'payroll_period', id, { reason: i.reason });
  });
  ctx.notify('tickets');
  return periodDto(ctx, ctx.db.get<Row>('SELECT * FROM payroll_periods WHERE id = ?', id)!);
}

// ---------- lương cứng (khai trong hồ sơ nhân viên)
export function getSalary(ctx: AppContext, actor: Actor, staffId: string): StaffSalaryDto {
  requirePerm(actor, 'payroll.manage');
  const rows = ctx.db.all<Row>(
    'SELECT x.from_day, x.amount, u.full_name AS by_name FROM staff_salaries x LEFT JOIN users u ON u.id = x.created_by WHERE x.staff_id = ? ORDER BY x.from_day DESC',
    staffId,
  );
  const today = shopDay(ctx);
  return { amount: (rows.find((r) => r.from_day <= today)?.amount as number) ?? 0, history: rows.map((r) => ({ from: r.from_day, amount: r.amount, by: r.by_name ?? null })) };
}

/** Lương cứng đang áp dụng hôm nay của mọi nhân viên: staffId → số tiền (chỉ người có mức > 0). */
export function currentSalaries(ctx: AppContext, actor: Actor): Record<string, number> {
  requirePerm(actor, 'payroll.manage');
  const today = shopDay(ctx);
  const out: Record<string, number> = {};
  for (const r of ctx.db.all<Row>(
    'SELECT x.staff_id, x.amount FROM staff_salaries x WHERE x.from_day = (SELECT MAX(y.from_day) FROM staff_salaries y WHERE y.staff_id = x.staff_id AND y.from_day <= ?)',
    today,
  ))
    if (r.amount) out[r.staff_id as string] = r.amount as number;
  return out;
}

export function saveSalary(ctx: AppContext, actor: Actor, staffId: string, i: z.infer<typeof StaffSalaryInput>): StaffSalaryDto {
  requirePerm(actor, 'payroll.manage');
  if (!ctx.db.get('SELECT 1 FROM staff WHERE id = ?', staffId)) throw notFound('Thợ');
  ctx.db.tx(() => {
    assertOpen(ctx, i.from);
    // TC-06: mức mới áp dụng từ ngày `from` tới mức kế tiếp, nên không được chạm vào kỳ đã chốt nằm sau `from`
    const next = ctx.db.get<Row>('SELECT MIN(from_day) AS d FROM staff_salaries WHERE staff_id = ? AND from_day > ?', staffId, i.from)?.d as string | null;
    const hit = ctx.db.get<Row>("SELECT from_day, to_day FROM payroll_periods WHERE status = 'closed' AND to_day >= ? AND (? IS NULL OR from_day < ?) ORDER BY from_day LIMIT 1", i.from, next, next);
    if (hit) throw conflict('PERIOD_CLOSED', `Mức lương mới áp dụng vào kỳ đã chốt ${hit.from_day} đến ${hit.to_day}; chọn ngày áp dụng sau kỳ đó hoặc chủ tiệm mở chốt trước`);
    setSalary(ctx, actor, staffId, i.from, i.amount);
  });
  return getSalary(ctx, actor, staffId);
}

/** Ghi mức lương từ ngày `from` (ghi đè nếu cùng ngày). Không đổi thì bỏ qua. */
export function setSalary(ctx: AppContext, actor: Actor, staffId: string, from: string, amount: number): void {
  const cur = ctx.db.get<Row>('SELECT amount FROM staff_salaries WHERE staff_id = ? AND from_day <= ? ORDER BY from_day DESC LIMIT 1', staffId, from);
  const same = ctx.db.get<Row>('SELECT amount FROM staff_salaries WHERE staff_id = ? AND from_day = ?', staffId, from);
  if (!same && ((cur?.amount as number) ?? 0) === amount) return;
  ctx.db.run(
    'INSERT INTO staff_salaries(staff_id, from_day, amount, created_by, created_at) VALUES (?,?,?,?,?) ON CONFLICT(staff_id, from_day) DO UPDATE SET amount = excluded.amount, created_by = excluded.created_by, created_at = excluded.created_at',
    staffId,
    from,
    amount,
    actor.userId,
    ctx.now(),
  );
  ctx.audit(actor, 'staff.salary', 'staff', staffId, { from, amount });
}

/** Lương cứng của từng thợ trong kỳ: mỗi ngày được (lương tháng đang áp dụng ngày đó ÷ số ngày của tháng), làm tròn đến đồng. Trọn tháng thì đúng bằng lương tháng. */
function salaryInPeriod(ctx: AppContext, from: string, to: string): Map<string, number> {
  const out = new Map<string, number>();
  const all = ctx.db.all<Row>('SELECT staff_id, from_day, amount FROM staff_salaries WHERE from_day <= ? ORDER BY staff_id, from_day', to);
  const by = new Map<string, Row[]>();
  for (const r of all) by.set(r.staff_id, [...(by.get(r.staff_id) ?? []), r]);
  for (const [sid, list] of by) {
    let sum = 0;
    for (let d = new Date(`${from}T00:00:00Z`), end = new Date(`${to}T00:00:00Z`); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      const day = d.toISOString().slice(0, 10);
      let amt = 0;
      for (const r of list) if (r.from_day <= day) amt = r.amount as number;
      if (amt) sum += amt / new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    }
    if (sum) out.set(sid, Math.round(sum));
  }
  return out;
}

// ---------- khoản điều chỉnh (TC-04)
function itemDto(r: Row): PayrollItemDto {
  return { id: r.id, staffId: r.staff_id, staffName: r.staff_name ?? '', day: r.day, kind: r.kind, amount: r.amount, note: r.note, createdBy: r.user_name ?? null, createdAt: r.created_at };
}

export function addItem(ctx: AppContext, actor: Actor, i: z.infer<typeof PayrollItemInput>): PayrollItemDto {
  requirePerm(actor, 'payroll.manage');
  if (!ctx.db.get('SELECT 1 FROM staff WHERE id = ?', i.staffId)) throw notFound('Thợ');
  const id = uuidv7();
  ctx.db.tx(() => {
    assertOpen(ctx, i.day);
    ctx.db.run(
      'INSERT INTO payroll_items(id, staff_id, day, kind, amount, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)',
      id,
      i.staffId,
      i.day,
      i.kind,
      i.amount,
      i.note,
      actor.userId,
      ctx.now(),
    );
    ctx.audit(actor, 'payroll.item.add', 'payroll_item', id, i);
  });
  return itemDto(
    ctx.db.get<Row>('SELECT p.*, s.name AS staff_name, u.full_name AS user_name FROM payroll_items p JOIN staff s ON s.id = p.staff_id LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?', id)!,
  );
}

export function deleteItem(ctx: AppContext, actor: Actor, id: string): void {
  requirePerm(actor, 'payroll.manage');
  const r = ctx.db.get<Row>('SELECT * FROM payroll_items WHERE id = ? AND deleted_at IS NULL', id);
  if (!r) throw notFound('Khoản tiền công');
  ctx.db.tx(() => {
    assertOpen(ctx, r.day);
    ctx.db.run('UPDATE payroll_items SET deleted_at = ? WHERE id = ?', ctx.now(), id);
    ctx.audit(actor, 'payroll.item.delete', 'payroll_item', id, r);
  });
}

// ---------- bảng tiền công (BR-54)
/** Thợ xem được của mình; người có quyền payroll.view_all xem mọi thợ. */
export function payroll(ctx: AppContext, actor: Actor, from: string, to: string): PayrollDto {
  const all = roleCan(actor.role, 'payroll.view_all');
  let staffFilter: string | null = null;
  if (!all) {
    const me = ctx.db.get<Row>('SELECT id FROM staff WHERE user_id = ?', actor.userId);
    if (!me) throw forbidden('Tài khoản chưa gắn với thợ nào nên chưa có tiền công');
    staffFilter = me.id as string;
  }
  const staff = ctx.db.all<Row>('SELECT id, name, active FROM staff ORDER BY active DESC, sort, name COLLATE NOCASE');
  const rows = new Map<string, PayrollRowDto>();
  const row = (id: string) => rows.get(id)!;
  for (const s of staff) rows.set(s.id, { staffId: s.id, name: s.name, cars: 0, revenue: 0, commission: 0, tips: 0, bonus: 0, penalty: 0, advance: 0, salary: 0, net: 0 });

  const done = "t.status = 'delivered' AND t.paid_day >= ? AND t.paid_day <= ?";
  for (const r of ctx.db.all<Row>(
    `SELECT m.staff_id AS sid, COUNT(*) AS cars, SUM(m.revenue) AS revenue, SUM(m.commission) AS commission FROM ticket_team m JOIN tickets t ON t.id = m.ticket_id WHERE ${done} GROUP BY m.staff_id`,
    from,
    to,
  )) {
    if (!rows.has(r.sid)) continue;
    row(r.sid).cars = r.cars;
    row(r.sid).revenue = r.revenue;
    row(r.sid).commission = r.commission;
  }
  for (const r of ctx.db.all<Row>(`SELECT x.staff_id AS sid, SUM(x.amount) AS tips FROM ticket_tips x JOIN tickets t ON t.id = x.ticket_id WHERE ${done} GROUP BY x.staff_id`, from, to)) {
    if (rows.has(r.sid)) row(r.sid).tips = r.tips;
  }
  const items = ctx.db
    .all<Row>(
      `SELECT p.*, s.name AS staff_name, u.full_name AS user_name FROM payroll_items p JOIN staff s ON s.id = p.staff_id LEFT JOIN users u ON u.id = p.created_by
       WHERE p.deleted_at IS NULL AND p.day >= ? AND p.day <= ? ${staffFilter ? 'AND p.staff_id = ?' : ''} ORDER BY p.day DESC, p.created_at DESC`,
      from,
      to,
      ...(staffFilter ? [staffFilter] : []),
    )
    .map(itemDto);
  for (const it of items) if (rows.has(it.staffId)) row(it.staffId)[it.kind] += it.amount;
  for (const [sid, amt] of salaryInPeriod(ctx, from, to)) if (rows.has(sid)) row(sid).salary += amt;

  const out = [...rows.values()]
    .filter((r) => (staffFilter ? r.staffId === staffFilter : true))
    .map((r) => ({ ...r, net: payrollNet(r) }))
    // Thợ đã nghỉ việc chỉ hiện khi có số liệu trong kỳ
    .filter((r) => staff.find((s) => s.id === r.staffId)!.active || r.cars || r.revenue || r.tips || r.bonus || r.penalty || r.advance || r.salary);
  const sum = (k: keyof Omit<PayrollRowDto, 'staffId' | 'name'>) => out.reduce((a, r) => a + r[k], 0);
  return {
    from,
    to,
    rows: out,
    total: {
      cars: sum('cars'),
      revenue: sum('revenue'),
      commission: sum('commission'),
      tips: sum('tips'),
      bonus: sum('bonus'),
      penalty: sum('penalty'),
      advance: sum('advance'),
      salary: sum('salary'),
      net: sum('net'),
    },
    items,
    closed: ctx.db.all<Row>("SELECT * FROM payroll_periods WHERE status = 'closed' AND from_day <= ? AND to_day >= ?", to, from).map((r) => periodDto(ctx, r)),
  };
}
