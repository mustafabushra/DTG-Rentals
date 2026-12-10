import { describe, it, expect } from 'vitest';
import { suggestSystem, paymentCycleLabel, vatNote, cleanRegistration } from './RegistrationService';

describe('suggestSystem', () => {
  it('Saudi → Ejar', () => expect(suggestSystem('SAR', 'جدة')).toBe('ejar'));
  it('Dubai → Ejari', () => expect(suggestSystem('AED', 'Residences W3 - Dubai')).toBe('ejari'));
  it('Sharjah → municipality', () => expect(suggestSystem('AED', 'ورود 1، الشارقة')).toBe('sharjah'));
  it('Abu Dhabi → Tawtheeq', () => expect(suggestSystem('AED', 'أبوظبي')).toBe('tawtheeq'));
  it('UAE unknown emirate', () => expect(suggestSystem('AED', '')).toBe('uae_other'));
  it('Egypt', () => expect(suggestSystem('EGP', 'القاهرة')).toBe('egypt'));
});

describe('paymentCycleLabel', () => {
  it('matches Ejar names', () => {
    expect(paymentCycleLabel(4)).toBe('ربع سنوي');
    expect(paymentCycleLabel(12)).toBe('شهري');
    expect(paymentCycleLabel(2)).toBe('نصف سنوي');
    expect(paymentCycleLabel(1)).toBe('سنوي');
    expect(paymentCycleLabel(5)).toBe('5 دفعات');
  });
});

describe('vatNote / cleanRegistration', () => {
  it('only commercial gets a note', () => {
    expect(vatNote('residential', 'SAR')).toBeNull();
    expect(vatNote('commercial', 'SAR')).toBeTruthy();
  });
  it('drops empty number and bad date', () =>
    expect(cleanRegistration({ system: 'ejar', number: ' ', date: 'x' })).toEqual({ system: 'ejar' }));
});
