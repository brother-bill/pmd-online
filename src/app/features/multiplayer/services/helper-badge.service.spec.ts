import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { HELPER_BADGE_STORAGE_KEY, HelperBadgeService } from './helper-badge.service';

/** The opt-in Helper badge's one store (#5812): off until chosen, kept per device. */
describe('HelperBadgeService', () => {
    it('is off on a fresh install', () => {
        expect(TestBed.inject(HelperBadgeService).on()).toBe(false);
    });

    it('reads a stored choice, and only "1" as on', () => {
        localStorage.setItem(HELPER_BADGE_STORAGE_KEY, '1');
        expect(new HelperBadgeService().on()).toBe(true);
        localStorage.setItem(HELPER_BADGE_STORAGE_KEY, 'true');
        expect(new HelperBadgeService().on()).toBe(false);
    });

    it('writes on and clears off', () => {
        const badge = TestBed.inject(HelperBadgeService);
        badge.set(true);
        expect(localStorage.getItem(HELPER_BADGE_STORAGE_KEY)).toBe('1');
        badge.set(false);
        expect(badge.on()).toBe(false);
        expect(localStorage.getItem(HELPER_BADGE_STORAGE_KEY)).toBeNull();
    });

    it('keeps the choice for the session when storage throws', () => {
        const badge = TestBed.inject(HelperBadgeService);
        const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('QuotaExceededError');
        });
        try {
            badge.set(true);
            expect(badge.on()).toBe(true);
        } finally {
            setItem.mockRestore();
        }
    });
});
