// SPDX-License-Identifier: GPL-3.0-or-later
// Nhân viên: một danh sách chung cho thợ (có trên danh sách thợ trong ca) và tài khoản đăng nhập (quản lý, thu ngân, thợ).
// Một người có thể là thợ, có tài khoản, hoặc cả hai (thợ tự vào ca, xem tiền công của mình).
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLE_LABELS, type StaffDto, type StaffSalaryDto, type UserDto } from '@carwash/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtAgo, fmtVnd, todayIso } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui.tsx';

type Person = { staff: StaffDto | null; user: UserDto | null };
type Role = 'manager' | 'cashier' | 'washer';

export default function Staff() {
  const staff = useQuery({ queryKey: ['staff'], queryFn: () => api.get<StaffDto[]>('/staff') });
  const users = useQuery({ queryKey: ['users'], queryFn: () => api.get<UserDto[]>('/users') });
  const canPay = useApp((x) => x.can)('payroll.manage');
  const salaries = useQuery({ queryKey: ['staff-salary', 'all'], queryFn: () => api.get<Record<string, number>>('/staff-salaries'), enabled: canPay });
  const [edit, setEdit] = useState<Person | 'new' | null>(null);
  if (!staff.data || !users.data) return <Loading />;

  const byId = new Map(users.data.map((u) => [u.id, u]));
  const linked = new Set(staff.data.map((s) => s.userId).filter(Boolean));
  const people: Person[] = [
    ...staff.data.map((s) => ({ staff: s, user: s.userId ? (byId.get(s.userId) ?? null) : null })),
    ...users.data.filter((u) => !linked.has(u.id)).map((u) => ({ staff: null, user: u })),
  ];
  // Người đang làm lên trước
  const working = (p: Person) => (p.staff ? p.staff.active : !!p.user?.active);
  people.sort((a, b) => Number(working(b)) - Number(working(a)));

  return (
    <div>
      <PageHeader title={t('Nhân viên')} actions={<Button data-tour="staff-add" onClick={() => setEdit('new')}>{t('+ Thêm nhân viên')}</Button>} />
      <div data-tour="staff-list">
      <Card>
        <p className="mb-3 text-sm text-slate-500">
          {t(
            'Thợ có tên trên danh sách thợ trong ca. Quản lý, thu ngân và nhân viên khác cũng khai ở đây để lưu số điện thoại, lương cứng. Tài khoản đăng nhập không bắt buộc: chỉ tạo khi người đó cần dùng phần mềm. Người nghỉ việc thì bỏ chọn Đang làm, lịch sử vẫn giữ.',
          )}
        </p>
        <div className="divide-y divide-slate-100">
          <div className="hidden items-center gap-3 pb-1.5 text-xs font-medium text-slate-400 sm:flex">
            <span className="flex-1">{t('Tên')}</span>
            <span className="w-32">{t('Số điện thoại')}</span>
            {canPay && <span className="w-32 text-right">{t('Lương cứng/tháng')}</span>}
            <span className="w-44" />
            <span className="w-28" />
          </div>
          {people.map((p) => {
            const name = p.staff?.name ?? p.user!.fullName;
            return (
              <button key={p.staff?.id ?? p.user!.id} className="flex w-full flex-wrap items-center gap-3 py-2 text-left hover:bg-slate-50" onClick={() => setEdit(p)}>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">
                    {name} {!working(p) && <Badge>{t('Nghỉ việc')}</Badge>}
                  </div>
                  <div className="text-xs text-slate-500">{p.user ? `@${p.user.username}` : t('Không có tài khoản đăng nhập')}</div>
                </div>
                <span className="w-32 text-sm text-slate-600 tabular">{p.staff?.phone || <span className="text-slate-300">—</span>}</span>
                {canPay && (
                  <span className="w-32 text-right text-sm tabular" title={t('Lương cứng mỗi tháng')}>
                    {p.staff && salaries.data?.[p.staff.id] ? <b className="font-semibold">{fmtVnd(salaries.data[p.staff.id]!)}</b> : <span className="text-slate-300">—</span>}
                  </span>
                )}
                <span className="flex w-44 flex-wrap justify-end gap-1">
                  {p.staff?.isWasher && <Badge color="slate">{t('Thợ')}</Badge>}
                  {p.user && p.user.role !== 'washer' && <Badge color="brand">{t(ROLE_LABELS[p.user.role])}</Badge>}
                  {p.user && p.user.role !== 'owner' && !p.user.active && working(p) && <Badge>{t('Đã khóa đăng nhập')}</Badge>}
                </span>
                <span className="w-28 text-right text-xs text-slate-500">{p.user ? (p.user.lastLoginAt ? fmtAgo(p.user.lastLoginAt) : t('chưa đăng nhập')) : ''}</span>
              </button>
            );
          })}
          {people.length === 0 && <p className="py-2 text-sm text-slate-500">{t('Chưa có nhân viên nào.')}</p>}
        </div>
      </Card>
      </div>
      {edit && <PersonDialog p={edit === 'new' ? { staff: null, user: null } : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function PersonDialog({ p, onClose }: { p: Person; onClose: () => void }) {
  const qc = useQueryClient();
  const { staff: s, user: u } = p;
  const owner = u?.role === 'owner';
  const [name, setName] = useState(s?.name ?? u?.fullName ?? '');
  const [phone, setPhone] = useState(s?.phone ?? '');
  const [isWasher, setIsWasher] = useState(s ? s.isWasher : !u);
  const [working, setWorking] = useState(s?.active ?? true);
  const [hasLogin, setHasLogin] = useState(!!u);
  const [username, setUsername] = useState(u?.username ?? '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>(u && u.role !== 'owner' ? u.role : 'washer');
  const [canLogin, setCanLogin] = useState(u?.active ?? true);
  const [busy, setBusy] = useState(false);
  // Lương cứng mỗi tháng (thợ, quản lý, thu ngân): chỉ người quản lý tiền công xem và sửa; đổi mức thì chọn ngày áp dụng
  const canPay = useApp((x) => x.can)('payroll.manage') && !owner;
  const salary = useQuery({ queryKey: ['staff-salary', s?.id], queryFn: () => api.get<StaffSalaryDto>(`/staff/${s!.id}/salary`), enabled: !!s && canPay });
  const [pay, setPay] = useState<number | null>(s ? null : 0);
  const [payFrom, setPayFrom] = useState(todayIso());
  useEffect(() => {
    if (salary.data) setPay(salary.data.amount);
  }, [salary.data]);
  const payChanged = pay !== null && pay !== (salary.data?.amount ?? 0);

  const save = async () => {
    setBusy(true);
    try {
      // Tài khoản trước (dễ lỗi nhất: trùng tên đăng nhập, mật khẩu ngắn), rồi mới tới thợ gắn với tài khoản đó
      let userId = u?.id ?? null;
      if (hasLogin) {
        const body = { username, fullName: name, role, password: password || undefined, active: working ? canLogin : false };
        const r = u ? await api.put<UserDto>(`/users/${u.id}`, body) : await api.post<UserDto>('/users', body);
        userId = r.id;
      }
      // Mọi nhân viên đều có hồ sơ (SĐT, lương cứng, tiền công); chỉ thợ mới lên danh sách thợ trong ca
      if (!owner || isWasher || s) {
        const body = { name, phone, userId, sort: s?.sort ?? 0, active: working, isWasher };
        const r = s ? await api.put<StaffDto>(`/staff/${s.id}`, body) : await api.post<StaffDto>('/staff', body);
        if (canPay && working && payChanged) await api.put(`/staff/${r.id}/salary`, { amount: pay, from: payFrom });
      }
      for (const k of ['staff', 'users', 'staff-salary', 'payroll', 'rotation']) void qc.invalidateQueries({ queryKey: [k] });
      toast(t('Đã lưu'));
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
      // Có thể tài khoản đã tạo xong mà thợ lỗi: tải lại để danh sách đúng
      void qc.invalidateQueries({ queryKey: ['users'] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={s || u ? t('Sửa nhân viên') : t('Thêm nhân viên')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Hủy')}
          </Button>
          <Button onClick={save} loading={busy}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div>
        <div className="space-y-3">
          <Field label={t('Tên')} hint={isWasher ? t('Tên ngắn, dễ đọc trên màn hàng chờ') : undefined}>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
          {(!owner || isWasher || s) && (
            <Field label={t('Số điện thoại')}>
              <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          )}
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={isWasher} onChange={(e) => setIsWasher(e.target.checked)} /> {t('Là thợ (có trên danh sách thợ trong ca)')}
            </label>
            {!owner && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={working} onChange={(e) => setWorking(e.target.checked)} /> {t('Đang làm ở tiệm')}
              </label>
            )}
          </div>

          {canPay && working && pay !== null && (
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-end gap-3">
                <Field label={t('Lương cứng mỗi tháng (đồng)')} className="min-w-40 flex-1">
                  <Input type="number" min={0} step={100000} value={pay || ''} placeholder={t('Không có')} onChange={(e) => setPay(Math.max(0, Number(e.target.value) || 0))} />
                </Field>
                {payChanged && (
                  <Field label={t('Áp dụng từ ngày')}>
                    <Input type="date" value={payFrom} onChange={(e) => setPayFrom(e.target.value)} className="w-40!" />
                  </Field>
                )}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {t('Bảng tiền công chia theo ngày: trọn tháng nhận đủ, kỳ ngắn hơn nhận theo số ngày. Đổi mức chỉ tính từ ngày áp dụng, kỳ trước giữ nguyên.')}
              </p>
              {salary.data && salary.data.history.length > 0 && (
                <details className="mt-1.5 text-xs text-slate-500">
                  <summary className="cursor-pointer">{t('Lịch sử lương cứng')}</summary>
                  <ul className="mt-1 space-y-0.5">
                    {salary.data.history.map((h) => (
                      <li key={h.from}>
                        {t('Từ {day}: {amount}', { day: h.from, amount: h.amount ? fmtVnd(h.amount) : t('không có') })}
                        {h.by && <span className="text-slate-400"> · {h.by}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={hasLogin} disabled={!!u} onChange={(e) => setHasLogin(e.target.checked)} /> {t('Có tài khoản đăng nhập')}
            </label>
            {hasLogin && (
              <div className="mt-3 space-y-3">
                <Field label={t('Tên đăng nhập')}>
                  <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
                </Field>
                <Field label={u ? t('Mật khẩu mới (để trống nếu không đổi)') : t('Mật khẩu (tối thiểu 8 ký tự)')}>
                  <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                </Field>
                {!owner && (
                  <>
                    <Field label={t('Vai trò')}>
                      <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                        <option value="manager">{t('Quản lý (điều hành ca, xếp thứ tự thợ, sửa hủy phiếu, thu chi, báo cáo)')}</option>
                        <option value="cashier">{t('Thu ngân (nhận xe, giao xe thu tiền, bán thẻ rửa, khách hàng)')}</option>
                        <option value="washer">{t('Thợ rửa (xem hàng chờ xe, báo rửa xong, tiền công của mình)')}</option>
                      </Select>
                    </Field>
                    {working && (
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={canLogin} onChange={(e) => setCanLogin(e.target.checked)} /> {t('Cho phép đăng nhập')}
                      </label>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
