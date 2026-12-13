import { describe, it, expect } from 'vitest';
import { speakable } from './voiceTalk';
describe('speakable', () => {
  it('يشيل الرموز', () => {
    expect(speakable('**فلان** متأخر\n- 3 دفعات https://x.y')).toBe('فلان متأخر 3 دفعات');
  });
});
