// SPDX-License-Identifier: GPL-3.0-or-later
// Thu chi ngoài phiếu, sổ quỹ tiền mặt theo ngày, kiểm két đối soát cuối ca / ngày (BR-71).
import type { z } from 'zod';
import type { CashBookDto, CashCountInput, CashEntryDto, CashEntryInput } from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requirePerm } from './perm.ts';
import { shopDay } from './shop.ts';

function entryDto(r: Row): CashEntryDto {
  return { id: r.id, day: r.day, kind: r.kind, category: r.category, amount: r.amount, method: r.method, note: r.note, createdBy: r.user_name ?? null, createdAt: r.created_at };
}

export function addEntry(ctx: AppContext, actor: Actor, i: z.infer<typeof CashEntryInput>): CashEntryDto {
  requirePerm(actor, 'cash.manage');
  const id = uuidv7();
  const day = i.day ?? shopDay(ctx);
  ctx.db.tx(() => {
    ctx.db.run('INSERT INTO cash_entries(id, day, kind, category, amount, method, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)', id, day, i.kind, i.category, i.amount, i.method, i.note, actor.userId, ctx.now());
    ctx.audit(actor, 'cash.add', 'cash_entry', id, { ...i, day });
  });
  return entryDto(ctx.db.get<Row>('SELECT e.*, u.full_name AS user_name FROM cash_entries e LEFT JOIN users u ON u.id = e.created_by WHERE e.id = ?', id)!);
}

export function deleteEntry(ctx: AppContext, actor: Actor, id: string): void {
  requirePerm(actor, 'cash.manage');
  const r = ctx.db.get<Row>('SELECT * FROM cash_entries WHERE id = ? AND deleted_at IS NULL', id);
  if (!r) throw notFound('Phiếu thu chi');
  ctx.db.tx(() => {
    ctx.db.run('UPDATE cash_entries SET deleted_at = ?, deleted_by = ? WHERE id = ?', ctx.now(), actor.userId, id);
    ctx.audit(actor, 'cash.delete', 'cash_entry', id, r);
  });
}

function sumCash(ctx: AppContext, day: string) {
  const ticketBy = (m: string) =>
    ctx.db.get<Row>("SELECT COALESCE(SUM(p.amount), 0) AS s FROM payments p JOIN tickets t ON t.id = p.ticket_id WHERE t.status = 'delivered' AND t.paid_day = ? AND p.method = ?", day, m)!.s as number;
  const entries = (kind: string) =>
    ctx.db.get<Row>("SELECT COALESCE(SUM(amount), 0) AS s FROM cash_entries WHERE deleted_at IS NULL AND day = ? AND kind = ? AND method = 'cash'", day, kind)!.s as number;
  const one = (sql: string, ...p: string[]) => ctx.db.get<Row>(sql, ...p)!.s as number;
  const cardCash = one("SELECT COALESCE(SUM(price), 0) AS s FROM wash_cards WHERE sold_day = ? AND method = 'cash'", day);
  const refundCash =
    one("SELECT COALESCE(SUM(amount), 0) AS s FROM ticket_adjustments WHERE day = ? AND method = 'cash'", day) +
    one("SELECT COALESCE(SUM(refund), 0) AS s FROM wash_cards WHERE cancel_day = ? AND refund_method = 'cash'", day);
  return { ticketCash: ticketBy('cash'), ticketTransfer: ticketBy('transfer'), ticketCard: ticketBy('card'), cardCash, refundCash, cashIn: entries('in'), cashOut: entries('out') };
}
const net = (s: ReturnType<typeof sumCash>) => s.ticketCash + s.cardCash - s.refundCash + s.cashIn - s.cashOut;

/** Sổ quỹ một ngày: tồn đầu (lần kiểm két gần nhất trước ngày) + thu tiền mặt − chi tiền mặt = tồn cuối dự kiến. */
export function cashBook(ctx: AppContext, actor: Actor, day: string): CashBookDto {
  requirePerm(actor, 'cash.manage');
  const prev = ctx.db.get<Row>('SELECT day, counted FROM cash_counts WHERE day < ? ORDER BY day DESC LIMIT 1', day);
  // Các ngày giữa lần kiểm trước và hôm nay (chưa kiểm két) vẫn cộng dồn vào tồn đầu
  let opening = (prev?.counted as number) ?? 0;
  const gap = ctx.db.all<Row>(
    `SELECT DISTINCT day FROM (
       SELECT paid_day AS day FROM tickets WHERE status = 'delivered' AND paid_day > ? AND paid_day < ?
       UNION SELECT sold_day FROM wash_cards WHERE sold_day > ? AND sold_day < ?
       UNION SELECT cancel_day FROM wash_cards WHERE cancel_day > ? AND cancel_day < ?
       UNION SELECT day FROM ticket_adjustments WHERE day > ? AND day < ?
       UNION SELECT day FROM cash_entries WHERE deleted_at IS NULL AND day > ? AND day < ?)`,
    ...Array.from({ length: 5 }, () => [prev?.day ?? '', day]).flat(),
  );
  for (const g of gap) {
    const s = sumCash(ctx, g.day);
    opening += net(s);
  }
  const s = sumCash(ctx, day);
  const c = ctx.db.get<Row>('SELECT c.*, u.full_name AS user_name FROM cash_counts c LEFT JOIN users u ON u.id = c.created_by WHERE c.day = ?', day);
  return {
    day,
    opening,
    openingFrom: (prev?.day as string) ?? null,
    ...s,
    expected: opening + net(s),
    count: c ? { counted: c.counted, expected: c.expected, diff: c.counted - c.expected, note: c.note, by: c.user_name ?? null, at: c.created_at } : null,
    entries: ctx.db
      .all<Row>('SELECT e.*, u.full_name AS user_name FROM cash_entries e LEFT JOIN users u ON u.id = e.created_by WHERE e.deleted_at IS NULL AND e.day = ? ORDER BY e.created_at DESC', day)
      .map(entryDto),
  };
}

/** Kiểm két: ghi số tiền mặt đếm được, lưu cả số dự kiến lúc đó để xem chênh lệch. Kiểm lại thì ghi đè. */
export function countCash(ctx: AppContext, actor: Actor, i: z.infer<typeof CashCountInput>): CashBookDto {
  requirePerm(actor, 'cash.manage');
  const book = cashBook(ctx, actor, i.day);
  ctx.db.tx(() => {
    ctx.db.run('INSERT OR REPLACE INTO cash_counts(day, counted, expected, note, created_by, created_at) VALUES (?,?,?,?,?,?)', i.day, i.counted, book.expected, i.note, actor.userId, ctx.now());
    ctx.audit(actor, 'cash.count', 'cash_count', i.day, { ...i, expected: book.expected });
  });
  return cashBook(ctx, actor, i.day);
}
