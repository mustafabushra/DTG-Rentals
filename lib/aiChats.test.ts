import { describe, it, expect, vi } from 'vitest';
vi.mock('./firebase', () => ({ auth: null }));
vi.mock('./firestoreService', () => ({ getWhere: vi.fn(), setOne: vi.fn(), deleteOne: vi.fn(), where: vi.fn(), getActiveOrgId: () => '' }));
import { chatWhen } from './aiChats';

describe('chatWhen', () => {
  const now = new Date(2026, 11, 13, 15, 0).getTime();
  it('اليوم بنظام 12 ساعة', () => {
    expect(chatWhen(new Date(2026, 11, 13, 15, 5).getTime(), now)).toBe('اليوم 3:05 م');
    expect(chatWhen(new Date(2026, 11, 13, 0, 30).getTime(), now)).toBe('اليوم 12:30 ص');
  });
  it('أمس وتاريخ', () => {
    expect(chatWhen(new Date(2026, 11, 12, 9, 0).getTime(), now)).toBe('أمس');
    expect(chatWhen(new Date(2026, 10, 2).getTime(), now)).toBe('2 نوفمبر');
    expect(chatWhen(new Date(2025, 0, 2).getTime(), now)).toBe('2 يناير 2025');
  });
});
