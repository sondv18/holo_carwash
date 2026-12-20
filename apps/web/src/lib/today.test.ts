// SPDX-License-Identifier: GPL-3.0-or-later
// Ngày "hôm nay" và kỳ tháng phải theo giờ máy: toISOString() là giờ UTC, trước 7:00 sáng giờ VN sẽ lệch về hôm qua / tháng trước.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { todayIso } from './format.ts';

describe('ngày theo giờ máy', () => {
  afterEach(() => vi.useRealTimers());
  it('todayIso lấy ngày giờ máy, kể cả lúc rạng sáng mùng 1', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 1, 0, 30));
    expect(todayIso()).toBe('2026-12-01');
    expect(todayIso().slice(0, 7)).toBe('2026-12');
  });
  it('giao diện không lấy hôm nay bằng new Date().toISOString()', () => {
    const walk = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) && !e.name.includes('.test.') ? [join(d, e.name)] : [],
      );
    const src = fileURLToPath(new URL('..', import.meta.url));
    const hits = walk(src).filter((f) => /new Date\(\)\.toISOString\(\)\.slice\(0, ?(7|10)\)/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
