// SPDX-License-Identifier: GPL-3.0-or-later
// TC-06: đổi lương cứng từ một ngày trước kỳ đã chốt sẽ làm mức mới lan vào kỳ đó, nên phải bị chặn.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, makeApp, setupOwner, type TestApp } from './helpers.ts';

let t: TestApp;
let owner: Client;
beforeEach(async () => {
  t = await makeApp();
  owner = await setupOwner(t.app);
});
afterEach(async () => {
  await t.app.close();
});

describe('lương cứng và kỳ đã chốt', () => {
  it('đổi lương từ ngày trước kỳ đã chốt bị chặn; sau kỳ thì đổi được', async () => {
    const s = (await owner.ok('POST', '/staff', { name: 'NV thử lương' })) as { id: string };
    await owner.ok('PUT', `/staff/${s.id}/salary`, { amount: 3_000_000, from: '2026-11-01' });
    await owner.ok('POST', '/payroll/periods', { from: '2026-12-01', to: '2026-12-10' });
    const r = await owner.req('PUT', `/staff/${s.id}/salary`, { amount: 3_100_000, from: '2026-11-20' });
    expect(r.statusCode).toBe(409);
    await owner.ok('PUT', `/staff/${s.id}/salary`, { amount: 3_100_000, from: '2026-12-12' });
    // mức từ 12/12 chặn phía sau nên khai lùi về 11/12 (sau kỳ chốt) vẫn được
    await owner.ok('PUT', `/staff/${s.id}/salary`, { amount: 3_000_000, from: '2026-12-11' });
  });
});
