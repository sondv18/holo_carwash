// SPDX-License-Identifier: GPL-3.0-or-later
// Các file đi kèm bản phát hành không còn sót tên của khuôn dựng (HOLO Salon).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const files = ['THIRD_PARTY_LICENSES.txt', 'launcher/app.manifest', 'deploy/.env.example', 'docs/04-cai-dat-vps.md'].filter((f) => fs.existsSync(path.join(root, f)));

describe('file phát hành', () => {
  it.each(files)('%s không còn tên của khuôn (Salon)', (f) => {
    expect(read(f)).not.toMatch(/salon/i);
  });
  it('manifest của launcher mang tên CarwashHoloAI', () => {
    expect(read('launcher/app.manifest')).toContain('name="CarwashHoloAI.Launcher"');
  });
  // Số phiên bản cũ sót từ khuôn (0.2.1 của Salon): manifest theo package.json lúc build, ví dụ ghim phiên bản không vượt bản hiện tại
  const ver = (JSON.parse(read('package.json')) as { version: string }).version;
  const num = (v: string) => v.split('.').map(Number).reduce((a, n, i) => a + n * 1000 ** (2 - i), 0);
  it('manifest của launcher không mang số phiên bản lạ; build.ps1 ghi số theo package.json', () => {
    const m = /<assemblyIdentity version="([\d.]+)" name="CarwashHoloAI\.Launcher"/.exec(read('launcher/app.manifest'));
    expect(num(m![1]!.split('.').slice(0, 3).join('.'))).toBeLessThanOrEqual(num(ver));
    expect(read('launcher/build.ps1')).toMatch(/assemblyIdentity version=.*\$ver\.0/);
  });
  it('ví dụ ghim phiên bản ảnh Docker trong .env.example không vượt bản hiện tại', () => {
    const ex = [...read('deploy/.env.example').matchAll(/\b(\d+\.\d+(?:\.\d+)?)\b/g)].map((x) => x[1]!);
    for (const v of ex) expect(num(v.split('.').length === 2 ? `${v}.0` : v)).toBeLessThanOrEqual(num(ver));
  });
  it('file giấy phép bên thứ ba ghi tên HOLO Carwash', () => {
    expect(read('THIRD_PARTY_LICENSES.txt').split(/\r?\n/)[0]).toMatch(/^HOLO Carwash /);
  });
});
