import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DungeonFloorEntryService } from './dungeon-floor-entry.service';
import { CONNECTION_HEALTH } from './connection-health';
import { BALANCE } from '../../../shared/config/balance.config';

/** The card's floor, off the curtain's title. */
const floorOf = (entry: DungeonFloorEntryService) => {
    const detail = entry.card()?.title?.detail;
    return detail && 'key' in detail ? detail.params?.['floor'] : undefined;
};

describe('DungeonFloorEntryService', () => {
    let entry: DungeonFloorEntryService;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        TestBed.configureTestingModule({
            providers: [{ provide: CONNECTION_HEALTH, useValue: signal('good') }],
        });
        entry = TestBed.inject(DungeonFloorEntryService);
    });

    afterEach(() => {
        entry.clear();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('retains a black title through slow loading, then reveals without another hold', async () => {
        entry.begin('Beach Cave', 3);
        await vi.advanceTimersByTimeAsync(BALANCE.floorCardHoldMs * 3);
        expect(entry.card()).toMatchObject({
            title: { place: { text: 'Beach Cave' }, detail: { key: 'story.dungeon.floorCard.floor' } },
            revealing: false,
        });
        expect(floorOf(entry)).toBe(3);

        const showFloor = vi.fn();
        const revealed = entry.reveal(showFloor);
        expect(showFloor).toHaveBeenCalledOnce();
        expect(entry.card()?.revealing).toBe(true);
        await vi.advanceTimersByTimeAsync(BALANCE.floorEntryFadeInMs);
        expect(await revealed).toBe(true);
        expect(entry.card()).toBeNull();
    });

    it('only holds for the remaining minimum on a fast load, then awaits the fade', async () => {
        entry.begin('Beach Cave', 1);
        await vi.advanceTimersByTimeAsync(200);
        const showFloor = vi.fn();
        const revealed = entry.reveal(showFloor);
        await vi.advanceTimersByTimeAsync(BALANCE.floorCardHoldMs - 201);
        expect(showFloor).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(showFloor).toHaveBeenCalledOnce();
        expect(entry.card()?.revealing).toBe(true);
        await vi.advanceTimersByTimeAsync(BALANCE.floorEntryFadeInMs - 1);
        expect(entry.card()).not.toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        expect(await revealed).toBe(true);
        expect(entry.card()).toBeNull();
    });

    it('shortens the fade without removing the reading hold under reduced motion', async () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        entry.begin('Beach Cave', 1);
        const showFloor = vi.fn();
        const revealed = entry.reveal(showFloor);
        await vi.advanceTimersByTimeAsync(BALANCE.floorCardHoldMs - 1);
        expect(showFloor).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(entry.card()?.fadeMs).toBe(BALANCE.floorEntryReducedFadeMs);
        expect(BALANCE.floorEntryReducedFadeMs).toBeGreaterThan(0);
        await vi.advanceTimersByTimeAsync(BALANCE.floorEntryReducedFadeMs);
        expect(await revealed).toBe(true);
        expect(entry.card()).toBeNull();
    });

    it('cancels a pending reveal on shutdown without exposing the abandoned floor', async () => {
        entry.begin('Beach Cave', 1);
        const showFloor = vi.fn();
        const revealed = entry.reveal(showFloor);
        entry.clear();
        expect(await revealed).toBe(false);
        expect(showFloor).not.toHaveBeenCalled();
        expect(entry.card()).toBeNull();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('does not let the previous fade remove the next floor title', async () => {
        entry.begin('Beach Cave', 1);
        await vi.advanceTimersByTimeAsync(BALANCE.floorCardHoldMs);
        const revealed = entry.reveal(vi.fn());
        entry.begin('Beach Cave', 2);
        expect(await revealed).toBe(false);
        await vi.advanceTimersByTimeAsync(BALANCE.floorEntryFadeInMs);
        expect(entry.card()).toMatchObject({ revealing: false });
        expect(floorOf(entry)).toBe(2);
    });
});
