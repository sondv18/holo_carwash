// SPDX-License-Identifier: GPL-3.0-or-later
// Màn hình TV treo ở tiệm: biển số xe đang chờ, đang rửa, mời khách nhận xe (BR-15). Chữ to, tự cập nhật, chỉ xem.
// Có xe vừa được gọi thì kêu một tiếng chuông ngắn và làm nổi biển số đó.
import { useEffect, useRef, useState } from 'react';
import { Car, Maximize, Volume2, WifiOff } from 'lucide-react';
import type { TicketDto } from '@carwash/shared';
import { t } from '../lib/i18n.ts';
import { loc } from '../lib/format.ts';
import { useLive } from '../lib/live.ts';
import { useQueue, hhmm } from '../lib/carwash.ts';
import { cx } from '../components/ui.tsx';

function chime() {
  try {
    const ctx = new AudioContext();
    [880, 660].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(ctx.destination);
      const t0 = ctx.currentTime + i * 0.35;
      g.gain.setValueAtTime(0.25, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.3);
      o.start(t0);
      o.stop(t0 + 0.32);
    });
  } catch {
    /* trình duyệt chặn âm thanh khi chưa bấm vào trang */
  }
}

export default function Board() {
  const online = useLive();
  const q = useQueue();
  const [now, setNow] = useState(Date.now());
  const [sound, setSound] = useState(false);
  const lastCall = useRef<number | null>(null);
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(i);
  }, []);
  const r = q.data;
  const ready = r?.ready ?? [];
  const latest = ready.reduce((m, x) => Math.max(m, x.calledAt ?? 0), 0);
  useEffect(() => {
    if (!r) return;
    if (lastCall.current !== null && latest > lastCall.current && sound) chime();
    lastCall.current = latest;
  }, [latest, r, sound]);
  const working = [...(r?.washing ?? []), ...(r?.checking ?? [])];
  return (
    <div className="flex h-full flex-col bg-slate-950 p-6 text-white sm:p-8">
      <header className="mb-6 flex items-center gap-4">
        <Car size={36} className="text-brand-400" />
        <h1 className="flex-1 truncate text-3xl font-bold sm:text-4xl">{r?.shopName ?? 'HOLO Carwash'}</h1>
        {!online && (
          <span className="flex items-center gap-2 rounded-lg bg-amber-500/20 px-3 py-1 text-amber-300">
            <WifiOff size={18} /> {t('Mất kết nối, đang thử lại')}
          </span>
        )}
        <span className="text-3xl font-semibold tabular-nums text-white/80">{new Date(now).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
        <button
          className={cx('rounded-lg p-2 hover:bg-white/10', sound ? 'text-brand-300' : 'text-white/40')}
          onClick={() => {
            setSound(!sound);
            if (!sound) chime();
          }}
          title={sound ? t('Tắt chuông gọi khách') : t('Bật chuông gọi khách')}
        >
          <Volume2 size={22} />
        </button>
        <button className="rounded-lg p-2 text-white/40 hover:bg-white/10 hover:text-white" onClick={() => void document.documentElement.requestFullscreen?.()} title={t('Toàn màn hình')}>
          <Maximize size={22} />
        </button>
      </header>
      {r && (
        <div className="grid min-h-0 flex-1 gap-6 lg:grid-cols-3">
          <section className="flex min-h-0 flex-col rounded-3xl bg-emerald-600 p-6">
            <h2 className="text-2xl font-semibold text-white/90">{t('Mời nhận xe')}</h2>
            <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
              {ready.length === 0 && <p className="text-xl text-white/70">{t('Chưa có xe xong')}</p>}
              {[...ready]
                .sort((a, b) => (b.calledAt ?? 0) - (a.calledAt ?? 0))
                .map((x) => (
                  <div key={x.id} className={cx('rounded-2xl px-5 py-3', x.calledAt && x.calledAt === latest ? 'animate-pulse bg-white text-emerald-800' : 'bg-white/15')}>
                    <div className="font-mono text-5xl font-bold tracking-wide">{x.plate}</div>
                  </div>
                ))}
            </div>
          </section>
          <Lane title={t('Đang rửa, kiểm tra')} list={working} showBay />
          <Lane title={t('Đang chờ')} list={r.waiting} showEta />
        </div>
      )}
    </div>
  );
}

function Lane({ title, list, showBay, showEta }: { title: string; list: TicketDto[]; showBay?: boolean; showEta?: boolean }) {
  return (
    <section className="flex min-h-0 flex-col rounded-3xl bg-white/5 p-6">
      <h2 className="text-2xl font-semibold text-white/80">
        {title} <span className="text-white/40">· {list.length}</span>
      </h2>
      <ol className="mt-4 flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
        {list.map((x) => (
          <li key={x.id} className="flex items-center gap-4 rounded-2xl bg-white/10 px-5 py-3">
            <span className="flex-1 truncate font-mono text-3xl font-bold">{x.plate}</span>
            {showBay && x.bayName && <span className="text-xl text-brand-300">{x.bayName}</span>}
            {showEta && x.expectedAt && <span className="text-xl text-white/60">~{hhmm(x.expectedAt)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}
