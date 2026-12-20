// SPDX-License-Identifier: GPL-3.0-or-later
// Mọi câu t('...') trong giao diện phải có bản tiếng Anh.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EN } from '../packages/shared/src/i18n/en.ts';

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? files(p) : /\.tsx?$/.test(d.name) ? [p] : [];
  });
}

const unescape = (s: string) => s.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));

describe('i18n', () => {
  it('has an English translation for every t() string in the web app', () => {
    const missing = new Set<string>();
    for (const f of files(path.resolve(__dirname, '../apps/web/src'))) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const key = unescape(m[1]!);
        if (!(key in EN)) missing.add(key);
      }
    }
    expect([...missing]).toEqual([]);
  });

  // Câu tiếng Anh không còn chỗ dùng (sót từ khuôn Salon: nhập phiếu, tính lượt, thợ làm chính...) thì bỏ khỏi en.ts.
  // Câu có tham số {x} khớp cả mẫu thông báo máy chủ `${x}`.
  it('has no unused English strings left over from the template', () => {
    let src = '';
    for (const d of ['../apps/web/src', '../apps/server/src', '../packages/shared/src'])
      for (const f of files(path.resolve(__dirname, d)))
        if (!/i18n[\\/]en\.ts$/.test(f) && !f.endsWith('.test.ts')) src += fs.readFileSync(f, 'utf8').replace(/\\'/g, "'") + '\n';
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const used = (k: string) =>
      src.includes(k) || (/\{\w+\}/.test(k) && new RegExp(k.split(/\{\w+\}/).map(esc).join("(?:\\$\\{[^}]+\\}|\\{\\w+\\}|[^'`\\n]*?)")).test(src));
    expect(Object.keys(EN).filter((k) => !used(k))).toEqual([]);
  });

  // Chữ của ngành khác sót từ khuôn (tiệm tóc: nhập phiếu, tính lượt, thợ làm chính, cắt tóc) không được hiện trên giao diện.
  it('has no wording from other industries in the UI', () => {
    const bad = /cắt tóc|salon|nhập phiếu|tính lượt|chỉnh lượt|thợ làm chính|thợ phụ|haircut|barber/i;
    const hits: string[] = [];
    for (const f of files(path.resolve(__dirname, '../apps/web/src')))
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) if (bad.test(m[1]!)) hits.push(m[1]!);
    for (const [k, v] of Object.entries(EN)) if (bad.test(k) || bad.test(v)) hits.push(k);
    expect(hits).toEqual([]);
  });
});
