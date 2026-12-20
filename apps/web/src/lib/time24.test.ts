// SPDX-License-Identifier: GPL-3.0-or-later
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOUR_OPTIONS, joinHHMM, minuteOptions, splitHHMM } from './time24.ts';

/** Bỏ chú thích (chú thích được phép nhắc tới type="time"). */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('Ô chọn giờ 24h', () => {
  it('đủ 24 giờ 00..23, không có SA / CH', () => {
    expect(HOUR_OPTIONS).toHaveLength(24);
    expect(HOUR_OPTIONS[0]).toBe('00');
    expect(HOUR_OPTIONS[23]).toBe('23');
  });
  it('tách và ghép "HH:MM" (cùng dạng gửi lên máy chủ như ô type=time cũ)', () => {
    expect(splitHHMM('18:30')).toEqual({ h: 18, m: 30 });
    expect(splitHHMM('9:05')).toEqual({ h: 9, m: 5 });
    expect(splitHHMM('')).toBeNull();
    expect(joinHHMM(7, 5)).toBe('07:05');
  });
  it('phút theo bước, giữ phút đang chọn lệch bước (vd. 23:59)', () => {
    expect(minuteOptions(5)).toHaveLength(12);
    expect(minuteOptions(15)).toEqual(['00', '15', '30', '45']);
    expect(minuteOptions(15, 59)).toEqual(['00', '15', '30', '45', '59']);
    expect(minuteOptions(15, 30)).toEqual(['00', '15', '30', '45']);
  });
  it('giao diện không còn ô type="time" hay datetime-local (có máy hiện kiểu 12 giờ)', () => {
    const root = path.resolve(__dirname, '..');
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = path.join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(n) && !n.endsWith('.test.ts') && /type=["'{]*(time|datetime-local)\b|['"]datetime-local['"]/.test(stripComments(readFileSync(p, 'utf8')))) hits.push(path.relative(root, p));
      }
    };
    walk(root);
    expect(hits).toEqual([]);
  });
});
