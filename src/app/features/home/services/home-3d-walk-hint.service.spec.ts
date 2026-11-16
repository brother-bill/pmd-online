import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HOME_3D_WALK_HINT_KEY, Home3dWalkHintService } from './home-3d-walk-hint.service';

describe('Home3dWalkHintService', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        TestBed.resetTestingModule();
    });

    it('marks seen on display and stays dismissed across reentry and recreation', () => {
        const hint = TestBed.inject(Home3dWalkHintService);
        expect(hint.visible()).toBe(false);
        expect(localStorage.getItem(HOME_3D_WALK_HINT_KEY)).toBeNull();
        hint.offer();
        expect(hint.visible()).toBe(true);
        expect(localStorage.getItem(HOME_3D_WALK_HINT_KEY)).toBe('seen');
        hint.dismiss();
        hint.offer();
        expect(hint.visible()).toBe(false);
        TestBed.resetTestingModule();
        const recreated = TestBed.inject(Home3dWalkHintService);
        recreated.offer();
        expect(recreated.visible()).toBe(false);
    });

    it('offers only once in the root session when storage is blocked', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const hint = TestBed.inject(Home3dWalkHintService);
        hint.offer();
        expect(hint.visible()).toBe(true);
        hint.dismiss();
        hint.offer();
        expect(hint.visible()).toBe(false);
    });
});
