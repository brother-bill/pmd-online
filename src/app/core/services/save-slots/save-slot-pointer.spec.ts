import { TestBed } from '@angular/core/testing';
import {
    SAVE_SLOT_POINTER_KEY,
    activeSaveSlot,
    freezeSaveSlot,
    readSaveSlotPointer,
    saveDatabaseName,
    slotScopedKey,
    unfreezeSaveSlotForTests,
    writeSaveSlotPointer,
} from './save-slot-pointer';
import { LAST_SYNCED_KEY, readLastSynced, writeLastSynced } from '../sync/last-synced';
import { GIFT_ACCEPT_LEDGER_KEY, readAcceptLedger, recordAccept } from '../grant/gift-rules';
import { WORLD_MAP_HERE_KEY, WorldMapHereService } from '../../../features/town/services/world-map-here.service';
import { LAST_RUN_LOG_KEY, readLastRunLog, writeLastRunLog, type LastRunLog } from '../../../features/dungeon/services/dungeon-run.service';

function inSlot(slot: 1 | 2): void {
    localStorage.setItem(
        SAVE_SLOT_POINTER_KEY,
        JSON.stringify({ active: slot, started: [1, 2] }),
    );
}

/** The world map's marker as a fresh page reads it (the service reads storage when constructed). */
function bootHere(): WorldMapHereService {
    TestBed.resetTestingModule();
    return TestBed.inject(WorldMapHereService);
}

describe('save slot pointer', () => {
    afterEach(() => unfreezeSaveSlotForTests());

    it('is slot 1 on a device that has never seen slots, in the database every save already uses', () => {
        expect(readSaveSlotPointer()).toEqual({ active: 1, started: [1] });
        expect(activeSaveSlot()).toBe(1);
        expect(saveDatabaseName(1)).toBe('pmd_online_db');
        expect(saveDatabaseName(2)).toBe('pmd_online_db_slot2');
    });

    it('reads anything malformed as slot 1, field by field', () => {
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, '{not json');
        expect(readSaveSlotPointer().active).toBe(1);
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 7, unlocked: 'yes', started: [2, 9] }));
        expect(readSaveSlotPointer()).toEqual({ active: 1, started: [1, 2] });
    });

    it('round-trips a pointer and reports a write that does not read back', () => {
        const pointer = { active: 2 as const, started: [1, 2] as (1 | 2)[] };
        expect(writeSaveSlotPointer(pointer)).toBe(true);
        expect(readSaveSlotPointer()).toEqual(pointer);
        const lying = { setItem: () => undefined, getItem: () => null };
        expect(writeSaveSlotPointer(pointer, lying)).toBe(false);
        expect(writeSaveSlotPointer(pointer, null)).toBe(false);
    });

    it('pins the slot once a switch begins, whatever the pointer says after', () => {
        freezeSaveSlot(1);
        inSlot(2);
        expect(activeSaveSlot()).toBe(1);
        unfreezeSaveSlotForTests();
        expect(activeSaveSlot()).toBe(2);
    });

    it('keeps the bare key for slot 1 and suffixes another slot', () => {
        expect(slotScopedKey('pmd.sync.lastSynced')).toBe('pmd.sync.lastSynced');
        inSlot(2);
        expect(slotScopedKey('pmd.sync.lastSynced')).toBe('pmd.sync.lastSynced@slot2');
        expect(slotScopedKey('pmd.sync.lastSynced', 1)).toBe('pmd.sync.lastSynced');
    });

    it('scopes the sync stamp, the gift accept ledger, the last run log and the map marker per slot', () => {
        writeLastSynced({ savedAt: 'one', contentHash: null, userId: 1 });
        recordAccept('gift-one', 1);
        const log: LastRunLog = { dungeonName: 'Tiny Woods', outcome: 'clear', floor: 3, lines: [], truncated: false };
        writeLastRunLog(localStorage, log);
        bootHere().setOutTo('the-sealed-coast');
        const slotOneRun = localStorage.getItem(LAST_RUN_LOG_KEY);

        inSlot(2);
        // Slot 2 sees none of slot 1's notes, and writes its own beside them.
        expect(readLastSynced()).toBeNull();
        expect(readAcceptLedger()).toEqual([]);
        expect(readLastRunLog(localStorage)).toBeNull();
        const here = bootHere();
        expect(here.region()).toBeNull();
        here.setOutTo('the-hometown-wilds');
        writeLastSynced({ savedAt: 'two', contentHash: null, userId: 1 });
        recordAccept('gift-two', 1);
        expect(localStorage.getItem(`${LAST_SYNCED_KEY}@slot2`)).toContain('two');
        expect(localStorage.getItem(`${GIFT_ACCEPT_LEDGER_KEY}@slot2`)).toContain('gift-two');
        expect(localStorage.getItem(`${WORLD_MAP_HERE_KEY}@slot2`)).toBe('the-hometown-wilds');

        inSlot(1);
        expect(readLastSynced()?.savedAt).toBe('one');
        expect(readAcceptLedger().map(entry => entry.giftId)).toEqual(['gift-one']);
        expect(localStorage.getItem(LAST_RUN_LOG_KEY)).toBe(slotOneRun);
        expect(bootHere().region()).toBe('the-sealed-coast');
    });
});
