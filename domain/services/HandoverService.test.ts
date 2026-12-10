import { describe, it, expect } from 'vitest';
import { HandoverService, cleanHandover, type Handover } from './HandoverService';

const base: Handover = { receivedDate: '2026-12-01', formSubmitted: false, formDeadline: '2026-12-12' };

describe('HandoverService.state', () => {
  it('none without handover', () => expect(HandoverService.state(null, '2026-12-10').kind).toBe('none'));
  it('submitted wins over deadline', () =>
    expect(HandoverService.state({ ...base, formSubmitted: true }, '2026-12-20').kind).toBe('submitted'));
  it('no deadline', () =>
    expect(HandoverService.state({ ...base, formDeadline: undefined }, '2026-12-10').kind).toBe('no_deadline'));
  it('due two days before (the Ejar SMS case)', () =>
    expect(HandoverService.state(base, '2026-12-10')).toEqual({ kind: 'due', daysLeft: 2 }));
  it('due on the last day', () =>
    expect(HandoverService.state(base, '2026-12-12')).toEqual({ kind: 'due', daysLeft: 0 }));
  it('open when far', () =>
    expect(HandoverService.state(base, '2026-12-02')).toEqual({ kind: 'open', daysLeft: 10 }));
  it('expired after deadline', () =>
    expect(HandoverService.state(base, '2026-12-14')).toEqual({ kind: 'expired', daysAgo: 2 }));
  it('needsAttention only when due', () => {
    expect(HandoverService.needsAttention(base, '2026-12-10')).toBe(true);
    expect(HandoverService.needsAttention(base, '2026-12-02')).toBe(false);
    expect(HandoverService.needsAttention(base, '2026-12-14')).toBe(false);
  });
});

describe('HandoverService.validate', () => {
  it('requires received date', () => expect(HandoverService.validate({})).toBeTruthy());
  it('deadline before receipt rejected', () =>
    expect(HandoverService.validate({ receivedDate: '2026-12-05', formDeadline: '2026-12-01' })).toBeTruthy());
  it('accepts Ejar number', () =>
    expect(HandoverService.validate({ ...base, ejarContractNo: '10993866368' })).toBeNull());
});

describe('cleanHandover', () => {
  it('drops empty fields', () => {
    expect(cleanHandover({ ...base, notes: '', ejarContractNo: ' 109 ' } as any)).toEqual({ ...base, ejarContractNo: '109' });
  });
});
