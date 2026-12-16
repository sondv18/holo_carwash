// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { countWords, normalizeSearch, permissionsOf, roleCan, translate } from './index.ts';

describe('shared', () => {
  it('chuẩn hóa tìm kiếm và đếm chữ tiếng Việt', () => {
    expect(normalizeSearch('  Đường  Phố Hà Nội ')).toBe('duong pho ha noi');
    expect(countWords('Rửa xe, hút bụi nội thất')).toBe(6);
  });

  it('BR-80 quyền theo vai trò', () => {
    expect(roleCan('owner', 'settings.manage')).toBe(true);
    expect(roleCan('manager', 'ticket.edit')).toBe(true);
    expect(roleCan('manager', 'settings.manage')).toBe(false);
    expect(roleCan('cashier', 'ticket.create')).toBe(true);
    expect(roleCan('cashier', 'ticket.edit')).toBe(false);
    expect(roleCan('cashier', 'rotation.reorder')).toBe(false);
    expect(permissionsOf('washer')).toEqual(['rotation.view', 'ticket.progress']);
    expect(roleCan('cashier', 'ticket.deliver')).toBe(true);
    expect(roleCan('washer', 'ticket.deliver')).toBe(false);
  });

  it('dịch câu có tham số', () => {
    expect(translate('vi', 'Xin chào {name}', { name: 'An' })).toBe('Xin chào An');
  });
});
