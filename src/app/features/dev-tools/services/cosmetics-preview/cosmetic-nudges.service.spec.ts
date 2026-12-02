import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { COSMETIC_NUDGES_KEY, CosmeticNudgesService } from './cosmetic-nudges.service';

/**
 * The owner's nudges: this browser's notes for the placement audit, kept
 * out of the save. (`localStorage` is wiped per test by
 * `worker-state.setup.ts`.)
 */

function store(): CosmeticNudgesService {
    return TestBed.inject(CosmeticNudgesService);
}

afterEach(() => vi.restoreAllMocks());

describe('CosmeticNudgesService', () => {
    it('a nudge persists under its key and survives a new page; Reset and Clear drop it', () => {
        store().nudge('0393', 'face', 'right', { dx: 0, dy: 1 }, 'sunglasses');
        store().nudge('0393', 'face', 'right', { dx: 0, dy: 1 }, 'sunglasses');
        expect(store().facings('0393', 'face')?.right).toEqual({ dx: 0, dy: 2, seenWith: 'sunglasses' });
        expect(JSON.parse(localStorage.getItem(COSMETIC_NUDGES_KEY)!)).toEqual(store().nudges());

        TestBed.resetTestingModule();
        expect(store().count()).toBe(1);
        store().nudge('0393', 'hat', 'left', { dx: -1, dy: 0 });
        store().reset('0393', 'face', 'right');
        expect(store().count()).toBe(1);
        store().clearAll();
        expect(store().count()).toBe(0);
        expect(localStorage.getItem(COSMETIC_NUDGES_KEY)).toBeNull();
    });

    it('a store that does not read starts empty, and blocked storage keeps the nudges for the page', () => {
        localStorage.setItem(COSMETIC_NUDGES_KEY, '{not json');
        expect(store().count()).toBe(0);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        store().nudge('0025', 'hat', 'down', { dx: 1, dy: 0 });
        expect(store().count()).toBe(1);
    });

    it('exports every nudge with the species name', () => {
        store().nudge('0393', 'hat', 'right', { dx: 2, dy: 0 }, 'top-hat');
        const data = store().exportData(id => (id === '0393' ? 'Piplup' : null), new Date('2026-12-02T00:00:00Z'));
        expect(data.rows).toEqual([expect.objectContaining({ species: '0393', name: 'Piplup', slot: 'hat', facing: 'right', dx: 2, dy: 0, piece: 'top-hat' })]);
    });
});
