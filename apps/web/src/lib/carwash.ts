// SPDX-License-Identifier: GPL-3.0-or-later
// Tiện ích giao diện rửa xe: truy vấn hàng chờ, màu trạng thái, nén ảnh tình trạng xe.
import { useQuery } from '@tanstack/react-query';
import type { BayDto, QueueDto, ServiceDto, TicketDto, TicketStatus } from '@carwash/shared';
import { api } from './api.ts';
import { loc } from './format.ts';

export const useQueue = () => useQuery({ queryKey: ['queue'], queryFn: () => api.get<QueueDto>('/queue'), refetchInterval: 30_000 });
export const useServices = () => useQuery({ queryKey: ['services'], queryFn: () => api.get<ServiceDto[]>('/services') });
export const useBays = () => useQuery({ queryKey: ['bays'], queryFn: () => api.get<BayDto[]>('/bays') });
export const useTicket = (id: string | null | undefined) =>
  useQuery({ queryKey: ['ticket', id], queryFn: () => api.get<TicketDto>(`/tickets/${id}`), enabled: !!id, refetchInterval: 30_000 });

export const STATUS_COLOR: Record<TicketStatus, string> = {
  waiting: 'slate',
  washing: 'blue',
  checking: 'violet',
  ready: 'emerald',
  delivered: 'brand',
  cancelled: 'red',
};

export const hhmm = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
/** Số phút từ một mốc tới giờ. */
export const minutesSince = (ms: number | null | undefined, now = Date.now()) => (ms ? Math.max(0, Math.floor((now - ms) / 60_000)) : 0);

/** Nén ảnh chụp ở trình duyệt: cạnh dài tối đa 1280px, JPEG chất lượng 0,72 (BR-05). */
export async function compressImage(file: File, maxSide = 1280, quality = 0.72): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error('Không đọc được ảnh'));
      i.src = url;
    });
    const k = Math.min(1, maxSide / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    let q = quality;
    let out = c.toDataURL('image/jpeg', q);
    while (out.length > 780_000 && q > 0.3) {
      q -= 0.1;
      out = c.toDataURL('image/jpeg', q);
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Chuỗi so khớp không dấu, không phân biệt hoa thường (đ → d). */
export function fold(x: string): string {
  return x.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();
}
