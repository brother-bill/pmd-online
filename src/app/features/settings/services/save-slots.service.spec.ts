import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { DatabaseService } from '../../../core/services/database/database.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SyncService, type SlotResetOutcome } from '../../../core/services/sync/sync.service';
import { LAST_SYNCED_KEY, readLastSynced, writeLastSynced } from '../../../core/services/sync/last-synced';
import { SAVE_OWNER_KEY, readGuestOffered, readSaveOwner, writeGuestOffered, writeParkedSave, readParkedSave, writeSaveOwner } from '../../../core/services/sync/save-owner';
import { SAVE_REVISION_NOTICE_KEY } from '../../../core/services/sync/save-revision';
import { rememberParty, recallParty } from '../../../shared/lib/net/remembered-party';
import {
    SAVE_SLOT_POINTER_KEY,
    activeSaveSlot,
    readSaveSlotPointer,
    unfreezeSaveSlotForTests,
} from '../../../core/services/save-slots/save-slot-pointer';
import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { rememberWorld, recallWorld } from '../../../shared/lib/net/remembered-world';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import {
    SAVE_FILE_FAILED_NOTICE,
    SAVE_FILE_LOADED_NOTICE,
    SAVE_RESET_NOTICE,
    SaveSlotsService,
} from './save-slots.service';

describe('SaveSlotsService', () => {
    let inRun: ReturnType<typeof signal<boolean>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let push: ReturnType<typeof vi.fn>;
    let settled: ReturnType<typeof vi.fn>;
    let recreate: ReturnType<typeof vi.fn>;
    let clearLastRunLog: ReturnType<typeof vi.fn>;
    let reload: ReturnType<typeof vi.fn>;
    /** `SyncService.resetSlot`: by default api-time resets the slot and the clear runs. */
    let resetSlot: ReturnType<typeof vi.fn<(clear: () => Promise<boolean>) => Promise<SlotResetOutcome>>>;
    /** `SyncService.importSaveFile`: by default the file imports. */
    let importSaveFile: ReturnType<typeof vi.fn<(blob: PmdSaveBlob) => Promise<void>>>;
    let reportRejection: ReturnType<typeof vi.fn>;
    /** The other slot's roster: the account's copy of it, and the one on this device. */
    let storedRosterIds: ReturnType<typeof vi.fn<(slot: number) => Promise<ReadonlySet<string> | null>>>;
    let rosterIdsInSlot: ReturnType<typeof vi.fn<(slot: number) => Promise<ReadonlySet<string> | null>>>;
    let listRunStates: ReturnType<typeof vi.fn<() => Promise<{ dungeonId: string; status: string }[]>>>;

    function make(): SaveSlotsService {
        TestBed.configureTestingModule({
            providers: [
                { provide: PAGE_RELOAD, useValue: reload },
                { provide: SyncService, useValue: { pushSnapshot: push, resetSlot, importSaveFile, storedRosterIds } },
                { provide: CrashReportService, useValue: { reportRejection } },
                { provide: DatabaseService, useValue: { saveSettled: settled, recreate, rosterIdsInSlot, listRunStates } },
                { provide: DungeonRunService, useValue: { isActive: inRun, clearLastRunLog } },
                { provide: PmdAuthService, useValue: { isSignedIn: signedIn, user: () => (signedIn() ? { id: 7 } : null) } },
            ],
        });
        return TestBed.inject(SaveSlotsService);
    }

    beforeEach(() => {
        inRun = signal(false);
        signedIn = signal(false);
        push = vi.fn(() => Promise.resolve(true));
        settled = vi.fn(() => Promise.resolve());
        recreate = vi.fn(() => Promise.resolve(true));
        clearLastRunLog = vi.fn();
        reload = vi.fn();
        importSaveFile = vi.fn((_blob: PmdSaveBlob) => Promise.resolve());
        reportRejection = vi.fn(() => () => undefined);
        storedRosterIds = vi.fn((_slot: number) => Promise.resolve(null));
        rosterIdsInSlot = vi.fn((_slot: number) => Promise.resolve(null));
        listRunStates = vi.fn(() => Promise.resolve([]));
        resetSlot = vi.fn(async (clear: () => Promise<boolean>): Promise<SlotResetOutcome> => {
            await clear();
            return 'reset';
        });
    });

    afterEach(() => {
        unfreezeSaveSlotForTests();
        TestBed.resetTestingModule();
    });

    it('opens slot 2 to a brand new player, with no story finished, and calls it empty', async () => {
        const slots = make();
        expect(slots.started(2)).toBe(false);
        expect(slots.switchBlock()).toBeNull();
        expect(await slots.switchTo(2)).toBe(true);
        expect(readSaveSlotPointer()).toEqual({ active: 2, started: [1, 2] });
    });

    it('keeps the active slot of a pointer stored while slot 2 was locked, and drops its old unlock fields', async () => {
        localStorage.setItem(
            SAVE_SLOT_POINTER_KEY,
            JSON.stringify({ active: 2, unlocked: false, devUnlocked: true, started: [1, 2] }),
        );
        const slots = make();
        expect(slots.active).toBe(2);
        expect(readSaveSlotPointer()).toEqual({ active: 2, started: [1, 2] });
        expect(await slots.switchTo(1)).toBe(true);
        expect(JSON.parse(localStorage.getItem(SAVE_SLOT_POINTER_KEY)!)).toEqual({ active: 1, started: [1, 2] });
    });

    it('switches by backing up, letting writes land, recording the slot, forgetting the party and reloading', async () => {
        rememberParty('ABCD');
        const slots = make();

        expect(await slots.switchTo(2)).toBe(true);

        expect(push).toHaveBeenCalledTimes(1);
        expect(settled).toHaveBeenCalledTimes(1);
        expect(reload).toHaveBeenCalledTimes(1);
        expect(readSaveSlotPointer()).toMatchObject({ active: 2, started: [1, 2] });
        expect(recallParty()).toBeNull();
        // The rest of this page still belongs to slot 1 until the reload lands.
        expect(activeSaveSlot()).toBe(1);
    });

    it('refuses a switch in the story browser, during a dungeon run, to the slot in use, and changes nothing', async () => {
        const slots = make();
        inRun.set(true);
        expect(slots.switchBlock()).toBe('inRun');
        expect(await slots.switchTo(2)).toBe(false);
        inRun.set(false);
        expect(await slots.switchTo(1)).toBe(false);
        // Entering the dev slot is parking the real save.
        TestBed.inject(StoryDevStateService).writeBackup({ parked: true });
        expect(slots.switchBlock()).toBe('storyDev');
        expect(await slots.switchTo(2)).toBe(false);
        expect(push).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        expect(readSaveSlotPointer().active).toBe(1);
    });

    it('does not wait on a push that never answers', async () => {
        vi.useFakeTimers();
        try {
            push.mockReturnValue(new Promise(() => undefined));
            const slots = make();
            const switched = slots.switchTo(2);
            await vi.advanceTimersByTimeAsync(10_000);
            expect(await switched).toBe(true);
            expect(reload).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    describe('Reset this save', () => {
        it('lets queued writes land, forgets the slot\'s notes, throws its database away and reloads into it', async () => {
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 1, started: [1, 2] }));
            writeLastSynced({ savedAt: '2026-12-01T00:00:00.000Z', contentHash: 'h', userId: 7 });
            writeSaveOwner(7);
            rememberParty('ABCD');
            const order: string[] = [];
            settled.mockImplementation(() => {
                order.push('settled');
                return Promise.resolve();
            });
            recreate.mockImplementation(() => {
                order.push('recreate');
                return Promise.resolve(true);
            });
            const slots = make();
            expect(slots.resetBlock()).toBeNull();
            expect(slots.hasAccountBackup()).toBe(true);

            expect(await slots.resetActive()).toBe('reset');

            expect(order).toEqual(['settled', 'recreate']);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(readLastSynced()).toBeNull();
            expect(readSaveOwner()).toBeNull();
            expect(clearLastRunLog).toHaveBeenCalledTimes(1);
            expect(recallParty()).toBeNull();
            expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBe(SAVE_RESET_NOTICE);
            // Nothing was pushed, and the pointer still names this slot and the other one.
            expect(push).not.toHaveBeenCalled();
            expect(readSaveSlotPointer()).toEqual({ active: 1, started: [1, 2] });
        });

        it('signed out, resets the guest’s save only: kept account saves stay, and a new guest save is offered afresh', async () => {
            writeParkedSave({ userId: 7, parkedAt: '', blob: { profile: { teamName: 'Team A' } }, stamp: null, revision: null });
            writeGuestOffered();
            const slots = make();
            expect(slots.hasAccountBackup(), 'the guest’s save is no account’s').toBe(false);

            expect(await slots.resetActive()).toBe('reset');

            expect(resetSlot).not.toHaveBeenCalled();
            expect(readSaveOwner()).toBeNull();
            expect(readGuestOffered()).toBe(false);
            expect(readParkedSave(7)?.userId, 'the account’s kept save is not this save').toBe(7);
        });

        it('reaches only the slot in use: slot 2\'s reset leaves slot 1\'s notes alone', async () => {
            writeLastSynced({ savedAt: '2026-12-01T00:00:00.000Z', contentHash: 'h', userId: 7 });
            const slotOne = localStorage.getItem(LAST_SYNCED_KEY);
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 2, started: [1, 2] }));
            writeLastSynced({ savedAt: '2026-12-02T00:00:00.000Z', contentHash: 'k', userId: 7 });
            const slots = make();
            expect(await slots.resetActive()).toBe('reset');
            expect(readLastSynced()).toBeNull();
            expect(localStorage.getItem(LAST_SYNCED_KEY)).toBe(slotOne);
        });

        it('says nothing after the reload when the empty save failed to open, and still reloads to retry it', async () => {
            recreate.mockResolvedValue(false);
            const slots = make();
            expect(await slots.resetActive()).toBe('reset');
            expect(reload).toHaveBeenCalledTimes(1);
            expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBeNull();
        });

        it('is refused wherever a switch is, changing nothing', async () => {
            writeSaveOwner(7);
            const slots = make();
            inRun.set(true);
            expect(slots.resetBlock()).toBe('inRun');
            expect(await slots.resetActive()).toBe('refused');
            expect(settled).not.toHaveBeenCalled();
            expect(resetSlot).not.toHaveBeenCalled();
            expect(recreate).not.toHaveBeenCalled();
            expect(reload).not.toHaveBeenCalled();
            expect(readSaveOwner()).toBe(7);
        });

        describe('signed in (owner 2026-12-02: "signed in users should be able to reset")', () => {
            it('resets the slot on the account first, then throws the local copy away and reloads', async () => {
                localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 2, started: [1, 2] }));
                writeLastSynced({ savedAt: '2026-12-01T00:00:00.000Z', contentHash: 'h', userId: 7 });
                writeSaveOwner(7);
                rememberParty('ABCD');
                const order: string[] = [];
                settled.mockImplementation(() => {
                    order.push('settled');
                    return Promise.resolve();
                });
                resetSlot.mockImplementation(async clear => {
                    order.push('server');
                    await clear();
                    return 'reset';
                });
                recreate.mockImplementation(() => {
                    order.push('recreate');
                    return Promise.resolve(true);
                });
                signedIn.set(true);
                const slots = make();
                expect(slots.resetBlock()).toBeNull();
                expect(slots.resetsAccountCopy()).toBe(true);

                expect(await slots.resetActive()).toBe('reset');

                expect(order).toEqual(['settled', 'server', 'recreate']);
                expect(readLastSynced()).toBeNull();
                // The empty save is the account's new game, never a guest's
                // (saves follow the account, account-management §7).
                expect(readSaveOwner()).toBe(7);
                expect(clearLastRunLog).toHaveBeenCalledTimes(1);
                expect(recallParty()).toBeNull();
                expect(reload).toHaveBeenCalledTimes(1);
                expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBe(SAVE_RESET_NOTICE);
                expect(readSaveSlotPointer()).toEqual({ active: 2, started: [1, 2] });
            });

            for (const outcome of ['failed', 'superseded'] as const) {
                it(`erases nothing on this device when the server's answer is ${outcome}`, async () => {
                    writeLastSynced({ savedAt: '2026-12-01T00:00:00.000Z', contentHash: 'h', userId: 7 });
                    writeSaveOwner(7);
                    resetSlot.mockResolvedValue(outcome);
                    signedIn.set(true);
                    const slots = make();

                    expect(await slots.resetActive()).toBe(outcome);

                    expect(recreate).not.toHaveBeenCalled();
                    expect(reload).not.toHaveBeenCalled();
                    expect(clearLastRunLog).not.toHaveBeenCalled();
                    expect(readLastSynced()).not.toBeNull();
                    expect(readSaveOwner()).toBe(7);
                    expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBeNull();
                    // Still offered: the player can try again.
                    expect(slots.resetBlock()).toBeNull();
                    expect(slots.switchBlock()).toBeNull();
                });
            }

            it('keeps the button refused, with the Discord line, once api-time says it has no reset route', async () => {
                resetSlot.mockResolvedValue('unavailable');
                signedIn.set(true);
                const slots = make();
                expect(slots.resetBlock()).toBeNull();

                expect(await slots.resetActive()).toBe('unavailable');

                expect(recreate).not.toHaveBeenCalled();
                expect(reload).not.toHaveBeenCalled();
                expect(slots.resetBlock()).toBe('signedIn');
                expect(await slots.resetActive()).toBe('refused');
                expect(resetSlot).toHaveBeenCalledTimes(1);
                // A guest on the same page has nothing on a server to reach.
                signedIn.set(false);
                expect(slots.resetBlock()).toBeNull();
            });

            it('takes the account path when a sign-in lands while the queued writes settle', async () => {
                let release!: () => void;
                settled.mockReturnValue(new Promise<void>(resolve => (release = resolve)));
                resetSlot.mockResolvedValue('failed');
                const slots = make();
                const reset = slots.resetActive();
                expect(slots.switchBlock()).toBe('resetting');
                signedIn.set(true);
                release();
                expect(await reset).toBe('failed');
                expect(resetSlot).toHaveBeenCalledTimes(1);
                expect(recreate).not.toHaveBeenCalled();
                expect(reload).not.toHaveBeenCalled();
                expect(slots.switchBlock()).toBeNull();
            });
        });

        it('refuses a switch while a reset is under way', async () => {
            settled.mockReturnValue(new Promise<void>(() => undefined));
            const slots = make();
            void slots.resetActive();
            expect(await slots.switchTo(2)).toBe(false);
            expect(await slots.resetActive()).toBe('refused');
        });
    });

    describe('Load save file', () => {
        const file = { profile: { teamName: 'Team Ember' } } as unknown as PmdSaveBlob;

        it('counts the registered Pokémon a file stamped by another account would leave there, signed in only', () => {
            const sealed = (stampedBy?: number) =>
                ({
                    roster: [{ registered: true }, { registered: true }, {}],
                    ...(stampedBy === undefined ? {} : { verifiedBase: { accountId: stampedBy } }),
                }) as unknown as PmdSaveBlob;
            const slots = make();
            expect(slots.registeredLeftBehind(sealed(9)), 'a guest moves nothing onto an account').toBe(0);
            signedIn.set(true);
            expect(slots.registeredLeftBehind(sealed(9)), 'another account’s file').toBe(2);
            expect(slots.registeredLeftBehind(sealed(7)), 'this account’s own file').toBe(0);
            expect(slots.registeredLeftBehind(sealed()), 'an unstamped file may be this account’s own').toBe(0);
        });

        describe('the Pokémon the other slot already has', () => {
            const blob = { roster: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] } as unknown as PmdSaveBlob;
            const held = async () => [...(await make().heldByOtherSlot(blob))];

            it('are the account\'s copy of that slot\'s, signed in, whatever this device has of it', async () => {
                signedIn.set(true);
                storedRosterIds.mockResolvedValue(new Set(['a', 'c', 'x']));
                rosterIdsInSlot.mockResolvedValue(new Set(['b']));
                expect(await held()).toEqual(['a', 'c']);
                expect(storedRosterIds.mock.calls).toEqual([[2]]);
            });

            it('are read on this device for a guest, and when the server does not answer', async () => {
                rosterIdsInSlot.mockResolvedValue(new Set(['b']));
                expect(await held()).toEqual(['b']);
                TestBed.resetTestingModule();
                signedIn.set(true);
                expect(await held()).toEqual(['b']);
                expect(rosterIdsInSlot).toHaveBeenCalledWith(2);
            });

            it('are not another account\'s, whose save is in the other slot of this device', async () => {
                signedIn.set(true);
                localStorage.setItem(`${SAVE_OWNER_KEY}@slot2`, JSON.stringify({ userId: 9 }));
                rosterIdsInSlot.mockResolvedValue(new Set(['b']));
                expect(await held()).toEqual([]);
            });

            it('are none when the other slot was never played', async () => {
                expect(await held()).toEqual([]);
            });
        });

        it('backs up, lets writes land, imports the file, forgets the old save\'s notes and reloads', async () => {
            rememberParty('ABCD');
            const order: string[] = [];
            push.mockImplementation(() => {
                order.push('push');
                return Promise.resolve(true);
            });
            settled.mockImplementation(() => {
                order.push('settled');
                return Promise.resolve();
            });
            importSaveFile.mockImplementation(() => {
                order.push('import');
                return Promise.resolve();
            });
            reload.mockImplementation(() => order.push('reload'));
            const slots = make();
            const loading = slots.loadFile(file);
            expect(slots.switchBlock()).toBe('loading');
            expect(slots.resetBlock()).toBe('loading');
            expect(await loading).toBe('loaded');

            expect(order).toEqual(['push', 'settled', 'import', 'reload']);
            expect(importSaveFile).toHaveBeenCalledWith(file);
            expect(clearLastRunLog).toHaveBeenCalledTimes(1);
            expect(recallParty()).toBeNull();
            expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBe(SAVE_FILE_LOADED_NOTICE);
            // The slot is the same slot: nothing about the pointer moves.
            expect(readSaveSlotPointer().active).toBe(1);
            expect(slots.switchBlock()).toBeNull();
        });

        it('forgets the world rejoin note too', async () => {
            rememberWorld('zosma');
            await make().loadFile(file);
            expect(recallWorld()).toBeNull();
        });

        it('refuses during a dungeon run, in the story browser and while a switch or reset is under way, and changes nothing', async () => {
            const slots = make();
            inRun.set(true);
            expect(await slots.loadFile(file)).toBe('refused');
            inRun.set(false);
            TestBed.inject(StoryDevStateService).writeBackup({ parked: true });
            expect(await slots.loadFile(file)).toBe('refused');
            expect(importSaveFile).not.toHaveBeenCalled();
            expect(push).not.toHaveBeenCalled();
            expect(reload).not.toHaveBeenCalled();
        });

        it('refuses when a run begins while the queued writes settle', async () => {
            let release!: () => void;
            settled.mockReturnValue(new Promise<void>(resolve => (release = resolve)));
            const slots = make();
            const loading = slots.loadFile(file);
            await Promise.resolve();
            inRun.set(true);
            release();
            expect(await loading).toBe('refused');
            expect(importSaveFile).not.toHaveBeenCalled();
            expect(reload).not.toHaveBeenCalled();
        });

        it('refuses a switch and a second load while one is under way', async () => {
            settled.mockReturnValue(new Promise<void>(() => undefined));
            const slots = make();
            void slots.loadFile(file);
            expect(await slots.switchTo(2)).toBe(false);
            expect(await slots.loadFile(file)).toBe('refused');
            expect(await slots.resetActive()).toBe('refused');
        });

        it('reports an import that threw part way, and still reloads onto what the save holds, saying so', async () => {
            const failure = new Error('quota');
            importSaveFile.mockRejectedValue(failure);
            const report = vi.fn();
            reportRejection.mockReturnValue(report);
            const slots = make();
            expect(await slots.loadFile(file)).toBe('failed');
            expect(reportRejection).toHaveBeenCalledWith('save-slots/load-file');
            expect(report).toHaveBeenCalledWith(failure);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBe(SAVE_FILE_FAILED_NOTICE);
        });
    });

    it('names the dungeons of the runs that sent an SOS, and none when they cannot be read', async () => {
        listRunStates.mockResolvedValueOnce([
            { dungeonId: 'tiny-woods', status: 'awaiting-rescue' },
            { dungeonId: 'sky-tower', status: 'active' },
        ]);
        const slots = make();
        expect(await slots.sosRunDungeons()).toEqual(['tiny-woods']);
        listRunStates.mockRejectedValueOnce(new Error('closed'));
        expect(await slots.sosRunDungeons()).toEqual([]);
    });
});
