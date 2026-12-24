import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { COLOSSEUM_SPEED_STORAGE_KEY, ColosseumSpeedService } from './colosseum-speed.service';

const speeds = () => TestBed.inject(ColosseumSpeedService);
const stored = () => localStorage.getItem(COLOSSEUM_SPEED_STORAGE_KEY);

describe('ColosseumSpeedService', () => {
    afterEach(() => vi.restoreAllMocks());

    it('is 1x for a player who never picked, storing nothing (owner 2026-12-22)', () => {
        expect(speeds().choice()).toBe(1);
        expect(stored()).toBeNull();
    });

    it('stores a pick, and a later session starts at it', () => {
        speeds().setChoice(2);
        expect(speeds().choice()).toBe(2);
        expect(stored()).toBe('2');

        TestBed.resetTestingModule();
        expect(speeds().choice()).toBe(2);
    });

    it('reads anything that is not a speed as 1x', () => {
        for (const bad of ['0', '4', '1.5', '03', ' 3', 'fast', '', 'null', '[3]']) {
            localStorage.setItem(COLOSSEUM_SPEED_STORAGE_KEY, bad);
            TestBed.resetTestingModule();
            expect(speeds().choice(), JSON.stringify(bad)).toBe(1);
        }
    });

    it('clearing the pick is a device that never made one', () => {
        speeds().setChoice(3);
        speeds().clearChoice();
        expect(speeds().choice()).toBe(1);
        expect(stored()).toBeNull();
    });

    it('with storage blocked, starts at 1x and keeps a pick for the session', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        expect(speeds().choice()).toBe(1);
        speeds().setChoice(3);
        expect(speeds().choice()).toBe(3);
    });
});
