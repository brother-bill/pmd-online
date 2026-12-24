import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAVE_SLOT_POINTER_KEY } from '../../../core/services/save-slots/save-slot-pointer';
import { LAST_DUNGEON_KEY, WORLD_MAP_HERE_KEY, WorldMapHereService } from './world-map-here.service';

/** "You are here" survives a reload (doc 41 §9 W4): per device, per save slot. */
describe('WorldMapHereService', () => {
    /** The service as a fresh page builds it: it reads storage once, when constructed. */
    function boot(): WorldMapHereService {
        TestBed.resetTestingModule();
        return TestBed.inject(WorldMapHereService);
    }

    function inSlot(slot: 1 | 2): void {
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: slot, started: [1, 2] }));
    }

    afterEach(() => vi.restoreAllMocks());

    it('is null on a device that has never set out', () => {
        expect(boot().region()).toBeNull();
    });

    it('reads the region back after a reload', () => {
        boot().setOutTo('the-sealed-coast');
        expect(boot().region()).toBe('the-sealed-coast');
    });

    it('keeps the stored region when what was set out to is not one', () => {
        const here = boot();
        here.setOutTo('the-sealed-coast');
        here.setOutTo('not-a-region');
        here.setOutTo(null);
        here.setOutTo(undefined);
        expect(here.region()).toBe('the-sealed-coast');
        expect(boot().region()).toBe('the-sealed-coast');
    });

    it('keeps each save slot its own region', () => {
        boot().setOutTo('the-sealed-coast');

        inSlot(2);
        const second = boot();
        expect(second.region()).toBeNull();
        second.setOutTo('the-hometown-wilds');

        inSlot(1);
        expect(boot().region()).toBe('the-sealed-coast');
        inSlot(2);
        expect(boot().region()).toBe('the-hometown-wilds');
    });

    it('reads a stored value that is not a region as null', () => {
        for (const bad of ['', 'not-a-region', '{"region":"the-sealed-coast"}']) {
            localStorage.setItem(WORLD_MAP_HERE_KEY, bad);
            expect(boot().region()).toBeNull();
        }
    });

    it('keeps the dungeon last entered, with its region, per slot', () => {
        expect(boot().dungeon()).toBeNull();
        boot().enterDungeon('tiny-woods');
        const here = boot();
        expect(here.dungeon()).toBe('tiny-woods');
        expect(here.region()).toBe('the-hometown-wilds');

        // On no region (the Pit, a raid, a story run): both stay.
        for (const none of ['no-such-dungeon', '', null, undefined]) here.enterDungeon(none);
        expect(boot().dungeon()).toBe('tiny-woods');
        // Visiting a region's map moves the marker, not the dungeon.
        here.setOutTo('the-sealed-coast');
        expect(here.dungeon()).toBe('tiny-woods');

        inSlot(2);
        expect(boot().dungeon()).toBeNull();
    });

    it('reads a stored dungeon that is gone as null', () => {
        localStorage.setItem(LAST_DUNGEON_KEY, 'a-dungeon-no-longer-here');
        expect(boot().dungeon()).toBeNull();
    });

    it('lasts for the session, and throws nothing, when storage is blocked', () => {
        localStorage.setItem(WORLD_MAP_HERE_KEY, 'the-hometown-wilds');
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        const here = boot();
        expect(here.region()).toBeNull();
        expect(() => here.setOutTo('the-sealed-coast')).not.toThrow();
        expect(here.region()).toBe('the-sealed-coast');
    });

    it('is null where there is no storage at all', () => {
        vi.stubGlobal('localStorage', undefined);
        try {
            const here = boot();
            expect(here.region()).toBeNull();
            expect(() => here.setOutTo('the-sealed-coast')).not.toThrow();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
