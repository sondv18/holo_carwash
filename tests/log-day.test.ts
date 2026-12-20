// SPDX-License-Identifier: GPL-3.0-or-later
// Tên file nhật ký máy chủ theo ngày giờ máy (giờ Việt Nam), không theo UTC: trước 7:00 sáng không ghi vào file hôm qua.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { localDay } from '../apps/server/src/core/backup.ts';

describe('ngày của file nhật ký', () => {
  it('dùng ngày theo giờ máy', () => {
    expect(localDay(new Date(2026, 11, 20, 6, 30))).toBe('20261220');
    expect(localDay(new Date(2026, 0, 1, 0, 15))).toBe('20260101');
  });
  it('main.ts đặt tên file nhật ký bằng localDay, không dùng toISOString (giờ UTC)', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../apps/server/src/main.ts'), 'utf8');
    const line = src.split('\n').find((l) => l.includes('server-') && l.includes('.log'));
    expect(line).toContain('localDay()');
    expect(line).not.toContain('toISOString');
  });
});
