// SPDX-License-Identifier: GPL-3.0-or-later
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { z } from 'zod';
import {
  AddLineInput,
  AdjustInput,
  BayInput,
  CardCancelInput,
  CardSellInput,
  ComplaintInput,
  DeliverInput,
  LinePriceInput,
  NoteInput,
  PhotoInput,
  PolicySchema,
  PriorityInput,
  ReasonInput,
  ReceiveInput,
  RemoveLineInput,
  ResolveInput,
  StartInput,
  SupplyInput,
  SupplyMoveInput,
  TeamInput,
  TicketInfoInput,
  CashCountInput,
  CashEntryInput,
  CustomerInput,
  PayrollItemInput,
  PeriodInput,
  ReopenInput,
  StaffSalaryInput,
  buildVietQr,
  ChangePasswordInput,
  LoginInput,
  permissionsOf,
  ReorderInput,
  ServiceInput,
  SetupInput,
  ShiftActionInput,
  ShopInput,
  StaffInput,
  UserInput,
  type MeDto,
} from '@carwash/shared';
import type { Actor, AppContext } from '../core/context.ts';
import { forbidden, unauthorized } from '../core/errors.ts';
import * as auth from '../app/auth.ts';
import { resetTopPassword, topAccounts } from '../app/recovery.ts';
import * as users from '../app/users.ts';
import * as shop from '../app/shop.ts';
import * as catalog from '../app/catalog.ts';
import * as rotation from '../app/rotation.ts';
import * as tickets from '../app/tickets.ts';
import * as customers from '../app/customers.ts';
import * as cash from '../app/cash.ts';
import * as payroll from '../app/payroll.ts';
import * as reports from '../app/reports.ts';
import * as ordersExcel from '../app/ordersExcel.ts';
import * as cards from '../app/cards.ts';
import * as supplies from '../app/supplies.ts';
import { checkForUpdate } from '../app/updateCheck.ts';
import { EXIT_INSTALL_UPDATE, prepareInstall, startUpdate, updateState } from '../app/selfUpdate.ts';
import { reqLang, SESSION_COOKIE } from './app.ts';
import { backupOptions, createBackup } from '../core/backup.ts';

const actorOf = (req: FastifyRequest): Actor => {
  if (!req.actor) throw unauthorized();
  return req.actor;
};
const Id = z.object({ id: z.string().min(1).max(64) });
const Day = z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

export async function registerRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  /** Đóng máy chủ sau khi trả lời xong; launcher đọc mã thoát để biết việc tiếp theo. */
  const exitSoon = (code: number) => {
    if (ctx.opts.exit) return ctx.opts.exit(code);
    setTimeout(() => {
      app.close().finally(() => {
        ctx.db.close();
        process.exit(code);
      });
    }, 100);
  };
  /** Máy khác trong mạng LAN không được đóng phần mềm và mở bộ cài trên máy này. */
  const onThisPc = (req: FastifyRequest) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip);
  const ownerHere = (req: FastifyRequest) => {
    if (actorOf(req).role !== 'owner') throw forbidden();
    if (!onThisPc(req)) throw forbidden('Chỉ cập nhật được trên chính máy cài phần mềm');
  };
  const P = '/api/v1';
  const xlsx = (reply: FastifyReply, name: string, buf: Buffer) =>
    reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
      .send(buf);

  // ---------- hệ thống / xác thực
  app.get(`${P}/health`, async () => ({ ok: true, version: ctx.opts.version }));

  // ---------- launcher bản Windows (xác thực bằng token trong file cục bộ, xem app.ts)
  app.post(`${P}/launcher/backup`, async () => {
    if (!auth.isSetupDone(ctx)) return { ok: false };
    return { ok: true, file: path.basename(createBackup(ctx.db, backupOptions(ctx.opts.dataDir), 'thu-cong')) };
  });
  // Đặt lại mật khẩu khi chủ quên (biểu tượng cạnh đồng hồ). Danh sách dạng văn bản: mỗi dòng tên đăng nhập<TAB>họ tên.
  app.get(`${P}/launcher/accounts`, async (_req, reply) => {
    const list = auth.isSetupDone(ctx) ? topAccounts(ctx) : [];
    return reply.type('text/plain; charset=utf-8').send(list.map((a) => `${a.username}\t${a.fullName.replace(/\s+/g, ' ')}\n`).join(''));
  });
  app.post(`${P}/launcher/reset-password`, async (req) => {
    const b = (req.body ?? {}) as { username?: unknown; password?: unknown };
    resetTopPassword(ctx, String(b.username ?? ''), String(b.password ?? ''), 'launcher');
    return { ok: true };
  });
  app.post(`${P}/launcher/shutdown`, async (_req, reply) => {
    if (auth.isSetupDone(ctx)) {
      try {
        createBackup(ctx.db, backupOptions(ctx.opts.dataDir), 'thoat');
      } catch (e) {
        app.log.error(e);
      }
    }
    reply.send({ ok: true });
    exitSoon(0);
    return reply;
  });
  // Mở trang hiện tại trong trình duyệt mặc định (Chrome, Edge…) của máy đang chạy máy chủ.
  // Chỉ bản chạy trên máy, và chỉ khi yêu cầu đến từ chính máy đó (không cho máy khác trong LAN mở trình duyệt ở đây).
  // Có bản phát hành mới hơn không (chỉ báo, không tự tải).
  // Cập nhật ngay (bản cài Windows): tải, sao lưu, rồi thoát để launcher mở bộ cài
  app.post(`${P}/system/update/start`, async (req) => {
    ownerHere(req);
    return startUpdate(ctx);
  });
  app.get(`${P}/system/update/status`, async (req) => {
    ownerHere(req);
    return updateState(ctx);
  });
  app.post(`${P}/system/update/install`, async (req, reply) => {
    ownerHere(req);
    const r = await prepareInstall(ctx, actorOf(req));
    reply.send({ ok: true, ...r });
    exitSoon(EXIT_INSTALL_UPDATE);
    return reply;
  });
  app.get(`${P}/system/update-check`, async (req) => {
    actorOf(req);
    const u = await checkForUpdate(ctx);
    return onThisPc(req) ? u : { ...u, canInstall: false };
  });
  app.post(`${P}/system/open-browser`, async (req) => {
    if (ctx.isServer) throw forbidden('Chức năng này chỉ dùng khi chạy trên một máy');
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip)) throw forbidden('Chỉ mở được trình duyệt trên chính máy chạy HOLO Carwash');
    const b = z.object({ path: z.string().max(500).regex(/^\/[\w\-/?=&.%]*$/) }).parse(req.body);
    // Host đã được kiểm tra ở app.ts (chỉ localhost khi chạy trên máy)
    const url = `http://${req.headers.host ?? '127.0.0.1'}${b.path}`;
    if (process.env.CW_NO_OPEN !== '1') {
      // Không đi qua cmd: dấu & trong địa chỉ sẽ bị cmd hiểu thành tách lệnh
      if (process.platform === 'win32') spawn('rundll32', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true, url };
  });
  app.get(`${P}/setup/status`, async () => ({
    setup: auth.isSetupDone(ctx),
    mode: ctx.isServer ? 'server' : 'desktop',
    needsToken: !!ctx.opts.server?.setupToken,
    version: ctx.opts.version,
  }));
  app.post(`${P}/setup`, async (req) => {
    auth.setup(ctx, SetupInput.parse(req.body));
    return { ok: true };
  });
  app.post(`${P}/auth/login`, async (req, reply) => {
    const r = auth.login(ctx, LoginInput.parse(req.body), req.ip, String(req.headers['user-agent'] ?? ''));
    reply.setCookie(SESSION_COOKIE, r.token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: !!ctx.opts.server?.secureCookie,
      maxAge: 30 * 24 * 3600,
    });
    return r.me;
  });
  app.post(`${P}/auth/logout`, async (req, reply) => {
    auth.logout(ctx, actorOf(req));
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
  app.get(`${P}/auth/me`, async (req) => {
    const a = actorOf(req);
    const me: MeDto = { id: a.userId, username: a.username, fullName: a.fullName, role: a.role, permissions: permissionsOf(a.role), csrfToken: req.csrf ?? '' };
    return me;
  });
  app.post(`${P}/auth/password`, async (req) => {
    auth.changePassword(ctx, actorOf(req), ChangePasswordInput.parse(req.body));
    return { ok: true };
  });

  // ---------- thông tin tiệm (tên hiện trên giao diện và phiếu in)
  app.get(`${P}/shop`, async (req) => {
    actorOf(req);
    return shop.getShop(ctx);
  });
  app.put(`${P}/shop`, async (req) => shop.saveShop(ctx, actorOf(req), ShopInput.parse(req.body)));

  // ---------- tài khoản
  app.get(`${P}/users`, async (req) => users.listUsers(ctx, actorOf(req)));
  app.post(`${P}/users`, async (req) => users.saveUser(ctx, actorOf(req), null, UserInput.parse(req.body)));
  app.put(`${P}/users/:id`, async (req) => users.saveUser(ctx, actorOf(req), Id.parse(req.params).id, UserInput.parse(req.body)));

  // ---------- gói dịch vụ, khoang, thợ
  app.get(`${P}/services`, async (req) => {
    actorOf(req);
    return catalog.listServices(ctx);
  });
  app.get(`${P}/services/popular`, async (req) => {
    actorOf(req);
    return catalog.popularServiceIds(ctx);
  });
  app.post(`${P}/services`, async (req) => catalog.saveService(ctx, actorOf(req), null, ServiceInput.parse(req.body)));
  app.put(`${P}/services/:id`, async (req) => catalog.saveService(ctx, actorOf(req), Id.parse(req.params).id, ServiceInput.parse(req.body)));
  app.get(`${P}/bays`, async (req) => {
    actorOf(req);
    return catalog.listBays(ctx);
  });
  app.post(`${P}/bays`, async (req) => catalog.saveBay(ctx, actorOf(req), null, BayInput.parse(req.body)));
  app.put(`${P}/bays/:id`, async (req) => catalog.saveBay(ctx, actorOf(req), Id.parse(req.params).id, BayInput.parse(req.body)));
  app.get(`${P}/staff`, async (req) => {
    actorOf(req);
    return catalog.listStaff(ctx);
  });
  app.post(`${P}/staff`, async (req) => catalog.saveStaff(ctx, actorOf(req), null, StaffInput.parse(req.body)));
  app.put(`${P}/staff/:id`, async (req) => catalog.saveStaff(ctx, actorOf(req), Id.parse(req.params).id, StaffInput.parse(req.body)));

  // ---------- thợ trong ca (gợi ý xoay tua)
  app.get(`${P}/rotation`, async (req) => rotation.getRotation(ctx, actorOf(req)));
  app.post(`${P}/rotation/:id/shift`, async (req) => {
    rotation.shiftAction(ctx, actorOf(req), Id.parse(req.params).id, ShiftActionInput.parse(req.body));
    return rotation.getRotation(ctx, actorOf(req));
  });
  app.post(`${P}/rotation/reorder`, async (req) => {
    rotation.reorder(ctx, actorOf(req), ReorderInput.parse(req.body));
    return rotation.getRotation(ctx, actorOf(req));
  });
  app.get(`${P}/rotation/logs`, async (req) => rotation.listLogs(ctx, actorOf(req), Day.parse(req.query).day ?? shop.shopDay(ctx)));
  app.get(`${P}/policy`, async (req) => {
    actorOf(req);
    return rotation.getPolicy(ctx);
  });
  app.put(`${P}/policy`, async (req) => rotation.savePolicy(ctx, actorOf(req), PolicySchema.parse(req.body)));

  // ---------- xe, hàng chờ, phiếu xe
  const Line = z.object({ id: z.string().min(1).max(64), lineId: z.string().min(1).max(64) });
  const Photo = z.object({ id: z.string().min(1).max(64), photoId: z.string().min(1).max(64) });
  const ListQ = z.object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    status: z.enum(['waiting', 'washing', 'checking', 'ready', 'delivered', 'cancelled']).optional(),
    q: z.string().max(80).optional(),
  });
  app.get(`${P}/vehicles/lookup`, async (req) => customers.lookupVehicle(ctx, actorOf(req), z.object({ plate: z.string().max(20) }).parse(req.query).plate));
  app.get(`${P}/vehicles`, async (req) => customers.searchVehicles(ctx, actorOf(req), z.object({ q: z.string().max(20).default('') }).parse(req.query).q));
  app.get(`${P}/queue`, async (req) => tickets.queue(ctx, actorOf(req)));
  app.get(`${P}/tickets`, async (req) => tickets.listTickets(ctx, actorOf(req), ListQ.parse(req.query)));
  app.get(`${P}/tickets/export`, async (req, reply) => xlsx(reply, 'phieu-xe.xlsx', await reports.ticketsXlsx(ctx, actorOf(req), ListQ.parse(req.query), reqLang(req))));
  app.post(`${P}/tickets`, async (req) => tickets.receive(ctx, actorOf(req), ReceiveInput.parse(req.body)));
  app.get(`${P}/tickets/:id`, async (req) => tickets.getTicket(ctx, actorOf(req), Id.parse(req.params).id));
  app.put(`${P}/tickets/:id`, async (req) => tickets.updateInfo(ctx, actorOf(req), Id.parse(req.params).id, TicketInfoInput.parse(req.body)));
  app.post(`${P}/tickets/:id/priority`, async (req) => tickets.prioritize(ctx, actorOf(req), Id.parse(req.params).id, PriorityInput.parse(req.body).reason));
  app.post(`${P}/tickets/:id/start`, async (req) => tickets.start(ctx, actorOf(req), Id.parse(req.params).id, StartInput.parse(req.body)));
  app.post(`${P}/tickets/:id/team`, async (req) => tickets.setTeam(ctx, actorOf(req), Id.parse(req.params).id, TeamInput.parse(req.body)));
  app.post(`${P}/tickets/:id/finish`, async (req) => tickets.finish(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/tickets/:id/pass`, async (req) => tickets.pass(ctx, actorOf(req), Id.parse(req.params).id, NoteInput.parse(req.body ?? {}).note));
  app.post(`${P}/tickets/:id/rework`, async (req) => tickets.rework(ctx, actorOf(req), Id.parse(req.params).id, ReasonInput.parse(req.body).reason));
  app.post(`${P}/tickets/:id/call`, async (req) => tickets.callCustomer(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/tickets/:id/lines`, async (req) => tickets.addLine(ctx, actorOf(req), Id.parse(req.params).id, AddLineInput.parse(req.body)));
  app.post(`${P}/tickets/:id/lines/:lineId/remove`, async (req) => {
    const p = Line.parse(req.params);
    return tickets.removeLine(ctx, actorOf(req), p.id, p.lineId, RemoveLineInput.parse(req.body ?? {}).reason);
  });
  app.post(`${P}/tickets/:id/lines/:lineId/price`, async (req) => {
    const p = Line.parse(req.params);
    const b = LinePriceInput.parse(req.body);
    return tickets.setLinePrice(ctx, actorOf(req), p.id, p.lineId, b.price, b.reason);
  });
  app.post(`${P}/tickets/:id/deliver`, async (req) => tickets.deliver(ctx, actorOf(req), Id.parse(req.params).id, DeliverInput.parse(req.body)));
  app.post(`${P}/tickets/:id/cancel`, async (req) => tickets.cancel(ctx, actorOf(req), Id.parse(req.params).id, ReasonInput.parse(req.body).reason));
  app.post(`${P}/tickets/:id/adjust`, async (req) => tickets.adjust(ctx, actorOf(req), Id.parse(req.params).id, AdjustInput.parse(req.body)));
  app.post(`${P}/tickets/:id/photos`, { bodyLimit: 2 * 1024 * 1024 }, async (req) => tickets.addPhoto(ctx, actorOf(req), Id.parse(req.params).id, PhotoInput.parse(req.body)));
  app.delete(`${P}/tickets/:id/photos/:photoId`, async (req) => {
    const p = Photo.parse(req.params);
    return tickets.deletePhoto(ctx, actorOf(req), p.id, p.photoId);
  });
  app.get(`${P}/photos/:id`, async (req, reply) => {
    const ph = tickets.getPhoto(ctx, actorOf(req), Id.parse(req.params).id);
    return reply.header('Content-Type', ph.mime).header('Cache-Control', 'private, max-age=86400').send(ph.data);
  });

  // ---------- thẻ rửa trả trước
  app.get(`${P}/cards`, async (req) => {
    const qq = z.object({ q: z.string().max(40).default(''), filter: z.enum(['all', 'active', 'expiring', 'expired']).default('all') }).parse(req.query);
    return cards.listCards(ctx, actorOf(req), qq.q, qq.filter);
  });
  app.get(`${P}/cards/:id`, async (req) => cards.getCard(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/cards`, async (req) => cards.sellCard(ctx, actorOf(req), CardSellInput.parse(req.body)));
  app.post(`${P}/cards/:id/cancel`, async (req) => cards.cancelCard(ctx, actorOf(req), Id.parse(req.params).id, CardCancelInput.parse(req.body)));

  // ---------- hóa chất, vật tư; khiếu nại
  app.get(`${P}/supplies`, async (req) => supplies.listSupplies(ctx, actorOf(req)));
  app.post(`${P}/supplies`, async (req) => supplies.saveSupply(ctx, actorOf(req), null, SupplyInput.parse(req.body)));
  app.put(`${P}/supplies/:id`, async (req) => supplies.saveSupply(ctx, actorOf(req), Id.parse(req.params).id, SupplyInput.parse(req.body)));
  app.post(`${P}/supplies/:id/moves`, async (req) => supplies.moveSupply(ctx, actorOf(req), Id.parse(req.params).id, SupplyMoveInput.parse(req.body)));
  app.get(`${P}/supply-moves`, async (req) => supplies.listMoves(ctx, actorOf(req), z.object({ supplyId: z.string().max(64).optional() }).parse(req.query).supplyId ?? null));
  app.get(`${P}/complaints`, async (req) => supplies.listComplaints(ctx, actorOf(req), z.object({ status: z.enum(['open', 'resolved', 'all']).default('open') }).parse(req.query).status));
  app.post(`${P}/complaints`, async (req) => supplies.addComplaint(ctx, actorOf(req), ComplaintInput.parse(req.body)));
  app.post(`${P}/complaints/:id/resolve`, async (req) => supplies.resolveComplaint(ctx, actorOf(req), Id.parse(req.params).id, ResolveInput.parse(req.body).resolution));

  // Mã VietQR cho khách chuyển khoản đúng số tiền (tạo ngay trên máy, không cần mạng)
  app.get(`${P}/vietqr`, async (req) => {
    actorOf(req);
    const q = z.object({ amount: z.coerce.number().int().min(0).max(1_000_000_000) }).parse(req.query);
    const s = shop.getShop(ctx);
    if (!s.bankBin || !s.bankAccountNo) return { payload: null };
    return { payload: buildVietQr({ bankBin: s.bankBin, accountNo: s.bankAccountNo, amountMinor: q.amount, content: 'Thanh toan rua xe' }), accountNo: s.bankAccountNo, accountName: s.bankAccountName };
  });

  // ---------- khách hàng
  app.get(`${P}/customers`, async (req) => customers.listCustomers(ctx, actorOf(req), z.object({ q: z.string().max(80).default('') }).parse(req.query).q));
  app.get(`${P}/customers/:id`, async (req) => customers.getCustomer(ctx, actorOf(req), Id.parse(req.params).id));
  app.post(`${P}/customers`, async (req) => customers.saveCustomer(ctx, actorOf(req), null, CustomerInput.parse(req.body)));
  app.put(`${P}/customers/:id`, async (req) => customers.saveCustomer(ctx, actorOf(req), Id.parse(req.params).id, CustomerInput.parse(req.body)));

  // ---------- thu chi, sổ quỹ, kiểm két
  app.get(`${P}/cash`, async (req) => cash.cashBook(ctx, actorOf(req), Day.parse(req.query).day ?? shop.shopDay(ctx)));
  app.post(`${P}/cash/entries`, async (req) => cash.addEntry(ctx, actorOf(req), CashEntryInput.parse(req.body)));
  app.delete(`${P}/cash/entries/:id`, async (req) => {
    cash.deleteEntry(ctx, actorOf(req), Id.parse(req.params).id);
    return { ok: true };
  });
  app.post(`${P}/cash/count`, async (req) => cash.countCash(ctx, actorOf(req), CashCountInput.parse(req.body)));

  // ---------- tiền công
  const Range = (q: unknown) => PeriodInput.parse(q);
  app.get(`${P}/payroll`, async (req) => {
    const r = Range(req.query);
    return payroll.payroll(ctx, actorOf(req), r.from, r.to);
  });
  app.post(`${P}/payroll/items`, async (req) => payroll.addItem(ctx, actorOf(req), PayrollItemInput.parse(req.body)));
  app.delete(`${P}/payroll/items/:id`, async (req) => {
    payroll.deleteItem(ctx, actorOf(req), Id.parse(req.params).id);
    return { ok: true };
  });
  app.get(`${P}/payroll/periods`, async (req) => payroll.listPeriods(ctx, actorOf(req)));
  app.post(`${P}/payroll/periods`, async (req) => {
    const r = Range(req.body);
    return payroll.closePeriod(ctx, actorOf(req), r.from, r.to);
  });
  app.post(`${P}/payroll/periods/:id/reopen`, async (req) => payroll.reopenPeriod(ctx, actorOf(req), Id.parse(req.params).id, ReopenInput.parse(req.body)));
  app.get(`${P}/staff-salaries`, async (req) => payroll.currentSalaries(ctx, actorOf(req)));
  app.get(`${P}/staff/:id/salary`, async (req) => payroll.getSalary(ctx, actorOf(req), Id.parse(req.params).id));
  app.put(`${P}/staff/:id/salary`, async (req) => payroll.saveSalary(ctx, actorOf(req), Id.parse(req.params).id, StaffSalaryInput.parse(req.body)));

  // ---------- báo cáo, xuất Excel
  app.get(`${P}/reports`, async (req) => {
    const r = Range(req.query);
    return reports.report(ctx, actorOf(req), r.from, r.to);
  });
  app.get(`${P}/reports/export`, async (req, reply) => {
    const r = Range(req.query);
    return xlsx(reply, `bao-cao_${r.from}_${r.to}.xlsx`, await reports.reportXlsx(ctx, actorOf(req), r.from, r.to, reqLang(req)));
  });
  app.get(`${P}/payroll/export`, async (req, reply) => {
    const r = Range(req.query);
    return xlsx(reply, `tien-cong_${r.from}_${r.to}.xlsx`, await reports.payrollXlsx(ctx, actorOf(req), r.from, r.to, reqLang(req)));
  });

  // ---------- sao lưu: Excel đơn hàng hằng ngày (cùng quyền cài đặt)
  app.get(`${P}/admin/orders-excel`, async (req) => ordersExcel.listOrdersExcel(ctx, actorOf(req)));
  app.put(`${P}/admin/orders-excel`, async (req) => {
    const a = actorOf(req);
    ordersExcel.setOrdersExcelEnabled(ctx, a, z.object({ enabled: z.boolean() }).parse(req.body).enabled);
    return ordersExcel.listOrdersExcel(ctx, a);
  });
  app.get(`${P}/admin/orders-excel/:name/download`, async (req, reply) => {
    const name = z.object({ name: z.string().max(100) }).parse(req.params).name;
    const buf = ordersExcel.readOrdersExcel(ctx, actorOf(req), name);
    reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
      .header('Cache-Control', 'no-store');
    return buf;
  });

  // ---------- cập nhật tức thời cho các màn hình đang mở (danh sách thợ trong ca, TV, danh sách phiếu)
  const streams = new Set<() => void>();
  app.addHook('onClose', async () => {
    for (const end of [...streams]) end();
  });
  app.get(`${P}/events`, async (req, reply) => {
    actorOf(req);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('event: hello\ndata: {}\n\n');
    const onChange = (kind: string) => res.write(`event: change\ndata: ${JSON.stringify({ kind })}\n\n`);
    ctx.events.on('change', onChange);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    const stop = () => {
      clearInterval(ping);
      ctx.events.off('change', onChange);
      streams.delete(end);
    };
    const end = () => {
      stop();
      res.end();
    };
    streams.add(end);
    req.raw.on('close', stop);
  });
}
