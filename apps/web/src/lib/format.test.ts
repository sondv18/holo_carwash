// SPDX-License-Identifier: GPL-3.0-or-later
// Tiền / số lượng bằng 0 không được hiện dấu âm ("-0 ₫", "-0"), kể cả khi là -0 hoặc số âm nhỏ làm tròn về 0.
import { describe, expect, it } from 'vitest';
import { fmtNum, fmtVnd } from './format.ts';

const plain = (s: string) => s.replace(/\s/g, ' ');

describe('định dạng số không có "-0"', () => {
  it('fmtVnd: -0 và số âm làm tròn về 0 hiện 0 ₫', () => {
    for (const n of [-0, -0.4, 0 * -1, -(0 as number)]) expect(plain(fmtVnd(n))).toBe('0 ₫');
    expect(fmtVnd(-0)).not.toMatch(/-|−/);
  });
  it('fmtVnd: số âm thật vẫn giữ dấu âm, số dương không đổi', () => {
    expect(plain(fmtVnd(-50000))).toMatch(/^-50\.000 ₫$/);
    expect(plain(fmtVnd(70000))).toBe('70.000 ₫');
    expect(plain(fmtVnd(-0.6))).toMatch(/^-1 ₫$/);
  });
  it('fmtNum: -0 và -0,0001 hiện 0', () => {
    expect(fmtNum(-0)).toBe('0');
    expect(fmtNum(-0.0001)).toBe('0');
    expect(fmtNum(-3)).toBe('-3');
  });
});
