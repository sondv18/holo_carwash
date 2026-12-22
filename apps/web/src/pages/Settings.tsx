// SPDX-License-Identifier: GPL-3.0-or-later
// Cài đặt: 4 tab gọn. Màn rộng dàn các khối thành nhiều cột; màn hẹp xếp dọc.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { VN_BANKS, type Policy, type ShopDto } from '@carwash/shared';
import { Download, FileSpreadsheet } from 'lucide-react';
import { api, errMsg, download } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { toast, useApp } from '../lib/store.ts';
import { Appearance } from '../components/Appearance.tsx';
import { OnboardingSettingsCard } from '../onboarding/index.ts';
import { LegalSummary } from '../components/Terms.tsx';
import { ServicesTab } from './Catalog.tsx';
import { Button, Card, Field, Input, Loading, PageHeader, Select, Switch, Tabs } from '../components/ui.tsx';

type Tab = 'shop' | 'backup' | 'services' | 'appearance' | 'account';
// Địa chỉ cũ (?tab=rotation, ?tab=about) vẫn mở đúng chỗ
const ALIAS: Record<string, Tab> = { rotation: 'shop', about: 'account' };

export default function Settings() {
  const can = useApp((s) => s.can);
  // Giữ tab trên địa chỉ (?tab=): đổi ngôn ngữ vẽ lại cả ứng dụng nhưng vẫn ở đúng tab
  const [sp, setSp] = useSearchParams();
  const items: { id: Tab; label: string }[] = [
    ...(can('settings.manage') ? [{ id: 'shop' as Tab, label: t('Tiệm') }, { id: 'backup' as Tab, label: t('Sao lưu') }] : []),
    ...(can('catalog.manage') ? [{ id: 'services' as Tab, label: t('Gói dịch vụ, khoang rửa') }] : []),
    { id: 'appearance', label: t('Giao diện & ngôn ngữ') },
    { id: 'account', label: t('Tài khoản & điều khoản') },
  ];
  const want = sp.get('tab') ?? '';
  const tab: Tab = items.find((i) => i.id === (ALIAS[want] ?? want))?.id ?? items[0]!.id;
  const setTab = (v: Tab) => setSp({ tab: v }, { replace: true });
  return (
    <div>
      <PageHeader title={t('Cài đặt')} />
      <div data-tour="settings-tabs">
        <Tabs value={tab} onChange={setTab} items={items} />
      </div>
      {tab === 'shop' && <Shop />}
      {tab === 'backup' && (
        <div className="max-w-3xl">
          <OrdersExcelCard />
        </div>
      )}
      {tab === 'services' && <ServicesTab />}
      {tab === 'appearance' && (
        <div className="space-y-4">
          <Appearance />
          <OnboardingSettingsCard />
        </div>
      )}
      {tab === 'account' && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <Account />
          <Card title={t('Điều khoản sử dụng và miễn trừ trách nhiệm')}>
            <LegalSummary />
          </Card>
        </div>
      )}
    </div>
  );
}

// ---------- tiệm: thông tin, chuyển khoản, in phiếu, quy tắc hàng chờ; một nút Lưu cho cả tab
function Shop() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const pq = useQuery({ queryKey: ['policy'], queryFn: () => api.get<Policy>('/policy') });
  const [f, setF] = useState<ShopDto | null>(null);
  const [pol, setPol] = useState<Policy | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setF(q.data);
  }, [q.data]);
  useEffect(() => {
    if (pq.data) setPol(pq.data);
  }, [pq.data]);
  if (!f || !pol) return <Loading />;
  const dirty = JSON.stringify(f) !== JSON.stringify(q.data) || JSON.stringify(pol) !== JSON.stringify(pq.data);
  const save = async () => {
    setBusy(true);
    try {
      await Promise.all([api.put('/shop', f), api.put('/policy', pol)]);
      await Promise.all(['shop', 'policy', 'rotation', 'queue'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      toast(t('Đã lưu'));
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const rule = (k: keyof Policy, label: string, hint: string) => (
    <label className="flex cursor-pointer gap-3 rounded-lg border border-slate-200 p-3 hover:border-brand-300">
      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={pol[k]} onChange={(e) => setPol({ ...pol, [k]: e.target.checked })} />
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-sm text-slate-500">{hint}</span>
      </span>
    </label>
  );
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">{t('Hiện trên giao diện, màn hình TV và phiếu in.')}</p>
        <Button data-tour="settings-save" onClick={save} loading={busy} disabled={!dirty}>
          {dirty ? t('Lưu thay đổi') : t('Đã lưu')}
        </Button>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div data-tour="settings-shop">
        <Card title={t('Thông tin tiệm')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Tên tiệm')} className="sm:col-span-2">
              <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            </Field>
            <Field label={t('Địa chỉ')}>
              <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
            </Field>
            <Field label={t('Số điện thoại')}>
              <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
            </Field>
            <Field label={t('Múi giờ')} hint={t('Dùng để tính ngày của phiếu. Để trống: theo giờ của máy chạy phần mềm.')} className="sm:col-span-2">
              <Input value={f.timezone} placeholder="Asia/Ho_Chi_Minh" onChange={(e) => setF({ ...f, timezone: e.target.value })} />
            </Field>
          </div>
        </Card>
        </div>
        <div data-tour="settings-rules">
        <Card title={t('Quy tắc hàng chờ')}>
          <div className="space-y-2">
            {rule('rotateOnStart', t('Giao xe thì thợ xuống cuối'), t('Bật: bắt đầu rửa xe nào thì cả nhóm thợ của xe đó xuống cuối danh sách thợ trong ca (xoay tua). Tắt: quản lý tự phân công, thứ tự giữ nguyên.'))}
            {rule('requireCheck', t('Kiểm tra trước khi giao'), t('Bật: rửa xong chuyển sang Kiểm tra, người có quyền bấm Đạt mới chuyển Chờ giao. Tắt: rửa xong là Chờ giao.'))}
            {rule('cancelRefund', t('Hủy phiếu thì hoàn lượt'), t('Thợ trở lại đúng chỗ trước phiếu đó, nếu từ lúc đó thợ chưa có lượt nào khác.'))}
            {rule('dayReset', t('Mỗi ngày xếp lại từ đầu'), t('Bật: ai vào ca trước trong ngày đứng trước. Tắt: giữ thứ tự của hôm trước.'))}
          </div>
        </Card>
        </div>
        <Card title={t('Tài khoản nhận chuyển khoản')}>
          <p className="mb-3 text-sm text-slate-500">{t('Khi khách chuyển khoản, phiếu hiện mã VietQR đúng số tiền. Mã tạo ngay trên máy, không cần mạng.')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Ngân hàng')}>
              <Select value={f.bankBin} onChange={(e) => setF({ ...f, bankBin: e.target.value })}>
                <option value="">{t('Chưa chọn')}</option>
                {VN_BANKS.map((b) => (
                  <option key={b.bin} value={b.bin}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Số tài khoản')}>
              <Input value={f.bankAccountNo} onChange={(e) => setF({ ...f, bankAccountNo: e.target.value.trim() })} />
            </Field>
            <Field label={t('Tên chủ tài khoản')} className="sm:col-span-2">
              <Input value={f.bankAccountName} onChange={(e) => setF({ ...f, bankAccountName: e.target.value.toUpperCase() })} />
            </Field>
          </div>
        </Card>
        <Card title={t('In phiếu')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Khổ giấy máy in nhiệt')}>
              <Select value={f.paperWidth} onChange={(e) => setF({ ...f, paperWidth: e.target.value as '80' | '58' })}>
                <option value="80">80 mm (K80)</option>
                <option value="58">58 mm (K58)</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" checked={f.autoPrint} onChange={(e) => setF({ ...f, autoPrint: e.target.checked })} /> {t('Tự in phiếu sau khi lưu')}
            </label>
            <Field label={t('Lời chào cuối phiếu')} className="sm:col-span-2">
              <Input value={f.receiptFooter} onChange={(e) => setF({ ...f, receiptFooter: e.target.value })} />
            </Field>
          </div>
        </Card>
      </div>
    </div>
  );
}

// ---------- tài khoản
function Account() {
  const me = useApp((s) => s.me)!;
  const [f, setF] = useState({ current: '', next: '', next2: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (f.next !== f.next2) return toast(t('Hai mật khẩu không khớp'), 'error');
    setBusy(true);
    try {
      await api.post('/auth/password', { current: f.current, next: f.next });
      setF({ current: '', next: '', next2: '' });
      toast(t('Đã đổi mật khẩu'));
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('Đổi mật khẩu · {name}', { name: `${me.fullName} (@${me.username})` })}>
      <div className="space-y-3">
        <Field label={t('Mật khẩu hiện tại')}>
          <Input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" />
        </Field>
        <Field label={t('Mật khẩu mới')}>
          <Input type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} autoComplete="new-password" />
        </Field>
        <Field label={t('Nhập lại mật khẩu mới')}>
          <Input type="password" value={f.next2} onChange={(e) => setF({ ...f, next2: e.target.value })} autoComplete="new-password" />
        </Field>
        <Button onClick={save} loading={busy} disabled={!f.current || f.next.length < 8}>
          {t('Đổi mật khẩu')}
        </Button>
      </div>
    </Card>
  );
}

const fileSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`);

interface OrdersExcelDto {
  enabled: boolean;
  keep: number;
  items: { name: string; size: number; createdAt: number }[];
}

/** Excel đơn hàng hằng ngày: bật/tắt và tải các file đã lưu cạnh bản sao lưu. */
function OrdersExcelCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['orders-excel'], queryFn: () => api.get<OrdersExcelDto>('/admin/orders-excel') });
  const [busy, setBusy] = useState(false);
  const d = q.data;
  const toggle = async (on: boolean) => {
    setBusy(true);
    try {
      qc.setQueryData(['orders-excel'], await api.put<OrdersExcelDto>('/admin/orders-excel', { enabled: on }));
      toast(on ? t('Đã bật xuất Excel đơn hàng hằng ngày') : t('Đã tắt xuất Excel đơn hàng hằng ngày'));
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-tour="settings-orders-excel">
      <Card title={t('Excel đơn hàng hằng ngày')}>
        {!d ? (
          <Loading />
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex items-start gap-3">
              <Switch checked={d.enabled} disabled={busy} onChange={(v) => void toggle(v)} label={t('Xuất Excel danh sách đơn hàng mỗi ngày')} />
              <div>
                <div className="font-medium">{t('Xuất Excel danh sách đơn hàng mỗi ngày')}</div>
                <p className="text-slate-500">{t('Sau mỗi ngày làm việc, tự lưu file Excel các phiếu rửa xe, dịch vụ, thẻ rửa bán ra và tiền hoàn của ngày đó cạnh bản sao lưu. Giữ {n} bản gần nhất. Mở được bằng Excel hoặc Google Sheets mà không cần phần mềm.', { n: d.keep })}</p>
              </div>
            </div>
            {d.items.length > 0 ? (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {d.items.map((f) => (
                  <li key={f.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span className="flex items-center gap-2 font-mono text-xs">
                      <FileSpreadsheet size={14} className="text-emerald-600" /> {f.name}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-slate-500">{fileSize(f.size)}</span>
                      <Button size="sm" variant="outline" onClick={() => void download(`/admin/orders-excel/${encodeURIComponent(f.name)}/download`, f.name).catch((e) => toast(errMsg(e), 'error'))}>
                        <Download size={14} /> {t('Tải về')}
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-slate-500">{t('Chưa có file nào. File của một ngày được tạo sau khi ngày đó kết thúc (ngày không có đơn thì không tạo file).')}</div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
