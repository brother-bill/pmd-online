import { writeSaveSlotPointer } from '../save-slots/save-slot-pointer';
import {
    PARKED_SAVE_KEY_PREFIX,
    PARKED_SAVE_MAX_CHARS,
    SAVE_OWNER_KEY,
    readParkedSave,
    readPendingRestore,
    readSaveOwner,
    removeParkedSave,
    writeParkedSave,
    writeRestorePending,
    writeSaveOwner,
    type ParkedSave,
} from './save-owner';

/**
 * The owner record and the parked saves are what keep one account's save
 * out of another's cloud (review of #1388). `sync.account-switch.spec.ts`
 * drives them through the real session; this file pins the storage rules.
 */

const PARKED: ParkedSave = {
    userId: 7,
    parkedAt: '2026-11-11T10:00:00.000Z',
    blob: { profile: { teamName: 'Team A' } },
    stamp: { savedAt: '2026-11-10T10:00:00.000Z', contentHash: 'abc', userId: 7 },
    revision: 3,
};

describe('save-owner', () => {
    beforeEach(() => localStorage.clear());
    afterEach(() => {
        vi.restoreAllMocks();
        localStorage.clear();
    });

    it('records the owner, and reads anything else as no owner', () => {
        expect(readSaveOwner()).toBeNull();
        writeSaveOwner(7);
        expect(readSaveOwner()).toBe(7);
        localStorage.setItem(SAVE_OWNER_KEY, '{"userId":"7"}');
        expect(readSaveOwner()).toBeNull();
        localStorage.setItem(SAVE_OWNER_KEY, 'not json');
        expect(readSaveOwner()).toBeNull();
    });

    it('parks one save per account, and gives it back whole', () => {
        expect(writeParkedSave(PARKED)).toBe(true);
        expect(writeParkedSave({ ...PARKED, userId: 8, blob: { profile: { teamName: 'Team B' } } })).toBe(true);
        expect(readParkedSave(7)).toEqual(PARKED);
        expect((readParkedSave(8)?.blob as { profile: { teamName: string } }).profile.teamName).toBe('Team B');

        removeParkedSave(7);
        expect(readParkedSave(7)).toBeNull();
        expect(readParkedSave(8)).not.toBeNull();
    });

    it('never reads a parked save as another account’s', () => {
        localStorage.setItem(`${PARKED_SAVE_KEY_PREFIX}8`, JSON.stringify(PARKED));
        expect(readParkedSave(8)).toBeNull();
    });

    it('reports a save the browser would not keep, and leaves nothing half-written', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('full', 'QuotaExceededError');
        });
        expect(writeParkedSave(PARKED)).toBe(false);
        vi.restoreAllMocks();
        expect(readParkedSave(7)).toBeNull();
    });

    it('a refused overwrite leaves the copy that was parked before', () => {
        expect(writeParkedSave(PARKED)).toBe(true);
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('full', 'QuotaExceededError');
        });
        expect(writeParkedSave({ ...PARKED, blob: { profile: { teamName: 'Team A later' } } })).toBe(false);
        vi.restoreAllMocks();
        expect(readParkedSave(7)).toEqual(PARKED);
    });

    it('refuses a save past the cap before writing anything', () => {
        expect(writeParkedSave(PARKED)).toBe(true);
        const huge = { ...PARKED, blob: { profile: { teamName: 'x'.repeat(PARKED_SAVE_MAX_CHARS) } } };
        const setItem = vi.spyOn(Storage.prototype, 'setItem');
        expect(writeParkedSave(huge)).toBe(false);
        expect(setItem).not.toHaveBeenCalled();
        expect(readParkedSave(7)).toEqual(PARKED);
    });

    it('marks a restore pending beside the owner from before, and the owner write ends it in one step', () => {
        writeSaveOwner(7);
        expect(readPendingRestore()).toBeNull();
        expect(writeRestorePending(8, 7)).toBe(true);
        expect(readPendingRestore()).toEqual({ userId: 8, from: 7 });
        expect(readSaveOwner(), 'still the owner from before').toBe(7);
        expect(localStorage.getItem(SAVE_OWNER_KEY)).toBe('{"userId":7,"restoringFor":8}');

        writeSaveOwner(8);
        expect(readPendingRestore()).toBeNull();
        expect(readSaveOwner()).toBe(8);

        expect(writeRestorePending(9, null)).toBe(true);
        expect(readPendingRestore()).toEqual({ userId: 9, from: null });
        expect(readSaveOwner()).toBeNull();
    });

    it('reports a pending marker the browser would not keep', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('full', 'QuotaExceededError');
        });
        expect(writeRestorePending(8, 7)).toBe(false);
        vi.restoreAllMocks();
        expect(readPendingRestore()).toBeNull();
    });

    it('is per save slot, like the save it describes', () => {
        writeSaveOwner(7);
        writeParkedSave(PARKED);
        writeSaveSlotPointer({ active: 2, unlocked: true, devUnlocked: false, started: [1, 2] });
        expect(readSaveOwner(), 'slot 2 is its own save').toBeNull();
        expect(readParkedSave(7)).toBeNull();
        writeSaveOwner(8);
        expect(localStorage.getItem(`${SAVE_OWNER_KEY}@slot2`)).toBe('{"userId":8}');
        expect(localStorage.getItem(SAVE_OWNER_KEY)).toBe('{"userId":7}');
    });
});
