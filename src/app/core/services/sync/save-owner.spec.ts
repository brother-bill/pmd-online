import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { writeSaveSlotPointer } from '../save-slots/save-slot-pointer';
import {
    GUEST_OFFERED_KEY,
    GUEST_SAVE_KEY,
    PARKED_SAVE_KEY_PREFIX,
    clearGuestOffered,
    clearSaveOwner,
    readGuestOffered,
    readGuestSave,
    removeGuestSave,
    writeGuestOffered,
    writeGuestSave,
    PARKED_SAVE_MAX_CHARS,
    SAVE_OWNER_KEY,
    readParkedSave,
    readPendingRestore,
    readSaveOwner,
    registeredLeftBehind,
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
        writeSaveSlotPointer({ active: 2, started: [1, 2] });
        expect(readSaveOwner(), 'slot 2 is its own save').toBeNull();
        expect(readParkedSave(7)).toBeNull();
        writeSaveOwner(8);
        expect(localStorage.getItem(`${SAVE_OWNER_KEY}@slot2`)).toBe('{"userId":8}');
        expect(localStorage.getItem(SAVE_OWNER_KEY)).toBe('{"userId":7}');
    });

    describe('the guest’s save, kept apart (owner 2026-12-13)', () => {
        it('keeps one guest save a slot, apart from every account’s, and gives it back whole', () => {
            writeParkedSave(PARKED);
            expect(writeGuestSave({ keptAt: '2026-12-13T10:00:00.000Z', blob: { profile: { teamName: 'Team Guest' } } })).toBe(true);
            expect(readGuestSave()).toEqual({ keptAt: '2026-12-13T10:00:00.000Z', blob: { profile: { teamName: 'Team Guest' } } });
            expect(readParkedSave(7)?.blob, 'an account’s kept save is untouched').toEqual(PARKED.blob);
            // Its key cannot be an account's: parked keys are `pmd.sync.parked.<number>`.
            expect(readParkedSave(Number.NaN)).toBeNull();
            removeGuestSave();
            expect(readGuestSave()).toBeNull();
            expect(readParkedSave(7)).not.toBeNull();
        });

        it('reports a guest save the browser would not keep, and keeps the copy from before', () => {
            writeGuestSave({ keptAt: 'before', blob: { profile: { teamName: 'Team Guest' } } });
            vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
                throw new DOMException('full', 'QuotaExceededError');
            });
            expect(writeGuestSave({ keptAt: 'after', blob: { profile: { teamName: 'Team Other' } } })).toBe(false);
            vi.restoreAllMocks();
            expect(readGuestSave()?.keptAt).toBe('before');
        });

        it('reads a guest save that is not one as none', () => {
            localStorage.setItem(GUEST_SAVE_KEY, '{"keptAt":"x"}');
            expect(readGuestSave()).toBeNull();
            localStorage.setItem(GUEST_SAVE_KEY, 'not json');
            expect(readGuestSave()).toBeNull();
        });

        it('records that the guest save was offered, per slot, until it is cleared', () => {
            expect(readGuestOffered()).toBe(false);
            writeGuestOffered();
            expect(readGuestOffered()).toBe(true);
            writeSaveSlotPointer({ active: 2, started: [1, 2] });
            expect(readGuestOffered(), 'slot 2 has its own guest save').toBe(false);
            writeSaveSlotPointer({ active: 1, started: [1, 2] });
            clearGuestOffered();
            expect(readGuestOffered()).toBe(false);
            expect(localStorage.getItem(GUEST_OFFERED_KEY)).toBeNull();
        });

        it('marks a restore of the guest’s save pending, and clearing the owner ends it as nobody’s', () => {
            writeSaveOwner(7);
            expect(writeRestorePending(null, 7)).toBe(true);
            expect(readPendingRestore()).toEqual({ userId: null, from: 7 });
            clearSaveOwner();
            expect(readPendingRestore()).toBeNull();
            expect(readSaveOwner()).toBeNull();
        });
    });

    describe('registeredLeftBehind: the seals a moved save leaves on the account that registered them (player report 2026-12-12)', () => {
        /** A save with `sealed` registered rows and `plain` others, stamped by `stampedBy` when given. */
        function save(sealed: number, plain: number, stampedBy?: number): PmdSaveBlob {
            const roster = [
                ...Array.from({ length: sealed }, (_, i) => ({ id: `s${i}`, registered: true })),
                ...Array.from({ length: plain }, (_, i) => ({ id: `p${i}`, ...(i % 2 ? { registered: false } : {}) })),
            ];
            return {
                roster,
                ...(stampedBy === undefined ? {} : { verifiedBase: { accountId: stampedBy } }),
            } as unknown as PmdSaveBlob;
        }

        it('counts every registered row, and only those, in a save that is not this account’s', () => {
            expect(registeredLeftBehind(save(40, 3), 8)).toBe(40);
            expect(registeredLeftBehind(save(2, 0, 7), 8)).toBe(2);
        });

        it('counts nothing in a save with no registered Pokémon', () => {
            expect(registeredLeftBehind(save(0, 5), 8)).toBe(0);
            expect(registeredLeftBehind(save(0, 0, 7), 8)).toBe(0);
        });

        it('counts nothing when the save’s own stamp names this account: its seals are already here', () => {
            expect(registeredLeftBehind(save(4, 1, 8), 8)).toBe(0);
            expect(registeredLeftBehind(save(4, 1, 8), 8, true)).toBe(0);
        });

        it('stampedOnly counts an unstamped save as nobody else’s, and a stamp naming another account as theirs', () => {
            expect(registeredLeftBehind(save(4, 1), 8, true)).toBe(0);
            expect(registeredLeftBehind(save(4, 1, 7), 8, true)).toBe(4);
        });
    });
});
