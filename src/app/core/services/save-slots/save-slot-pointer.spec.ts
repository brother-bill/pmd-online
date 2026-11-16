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
import { LAST_RUN_LOG_KEY, readLastRunLog, writeLastRunLog, type LastRunLog } from '../../../features/dungeon/services/dungeon-run.service';

function inSlot(slot: 1 | 2): void {
    localStorage.setItem(
        SAVE_SLOT_POINTER_KEY,
        JSON.stringify({ active: slot, unlocked: true, devUnlocked: false, started: [1, 2] }),
    );
}

describe('save slot pointer', () => {
    afterEach(() => unfreezeSaveSlotForTests());

    it('is slot 1, locked, on a device that has never seen slots, in the database every save already uses', () => {
        expect(readSaveSlotPointer()).toEqual({ active: 1, unlocked: false, devUnlocked: false, started: [1] });
        expect(activeSaveSlot()).toBe(1);
        expect(saveDatabaseName(1)).toBe('pmd_online_db');
        expect(saveDatabaseName(2)).toBe('pmd_online_db_slot2');
    });

    it('reads anything malformed as slot 1, field by field', () => {
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, '{not json');
        expect(readSaveSlotPointer().active).toBe(1);
        localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 7, unlocked: 'yes', started: [2, 9] }));
        expect(readSaveSlotPointer()).toEqual({ active: 1, unlocked: false, devUnlocked: false, started: [1, 2] });
    });

    it('round-trips a pointer and reports a write that does not read back', () => {
        const pointer = { active: 2 as const, unlocked: true, devUnlocked: true, started: [1, 2] as (1 | 2)[] };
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

    it('scopes the sync stamp, the gift accept ledger and the last run log per slot', () => {
        writeLastSynced({ savedAt: 'one', contentHash: null, userId: 1 });
        recordAccept('gift-one', 1);
        const log: LastRunLog = { dungeonName: 'Tiny Woods', outcome: 'clear', floor: 3, lines: [], truncated: false };
        writeLastRunLog(localStorage, log);
        const slotOneRun = localStorage.getItem(LAST_RUN_LOG_KEY);

        inSlot(2);
        // Slot 2 sees none of slot 1's notes, and writes its own beside them.
        expect(readLastSynced()).toBeNull();
        expect(readAcceptLedger()).toEqual([]);
        expect(readLastRunLog(localStorage)).toBeNull();
        writeLastSynced({ savedAt: 'two', contentHash: null, userId: 1 });
        recordAccept('gift-two', 1);
        expect(localStorage.getItem(`${LAST_SYNCED_KEY}@slot2`)).toContain('two');
        expect(localStorage.getItem(`${GIFT_ACCEPT_LEDGER_KEY}@slot2`)).toContain('gift-two');

        inSlot(1);
        expect(readLastSynced()?.savedAt).toBe('one');
        expect(readAcceptLedger().map(entry => entry.giftId)).toEqual(['gift-one']);
        expect(localStorage.getItem(LAST_RUN_LOG_KEY)).toBe(slotOneRun);
    });
});
