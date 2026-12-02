import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { DatabaseService } from '../../../core/services/database/database.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { LAST_SYNCED_KEY, readLastSynced, writeLastSynced } from '../../../core/services/sync/last-synced';
import { readSaveOwner, writeSaveOwner } from '../../../core/services/sync/save-owner';
import { SAVE_REVISION_NOTICE_KEY } from '../../../core/services/sync/save-revision';
import { rememberParty, recallParty } from '../../../shared/lib/net/remembered-party';
import {
    SAVE_SLOT_POINTER_KEY,
    activeSaveSlot,
    readSaveSlotPointer,
    unfreezeSaveSlotForTests,
} from '../../../core/services/save-slots/save-slot-pointer';
import { SAVE_RESET_NOTICE, SaveSlotsService } from './save-slots.service';

describe('SaveSlotsService', () => {
    let inRun: ReturnType<typeof signal<boolean>>;
    let signedIn: ReturnType<typeof signal<boolean>>;
    let push: ReturnType<typeof vi.fn>;
    let settled: ReturnType<typeof vi.fn>;
    let recreate: ReturnType<typeof vi.fn>;
    let clearLastRunLog: ReturnType<typeof vi.fn>;
    let reload: ReturnType<typeof vi.fn>;

    function make(): SaveSlotsService {
        TestBed.configureTestingModule({
            providers: [
                { provide: PAGE_RELOAD, useValue: reload },
                { provide: SyncService, useValue: { pushSnapshot: push } },
                { provide: DatabaseService, useValue: { saveSettled: settled, recreate } },
                { provide: DungeonRunService, useValue: { isActive: inRun, clearLastRunLog } },
                { provide: PmdAuthService, useValue: { isSignedIn: signedIn } },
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

            expect(await slots.resetActive()).toBe(true);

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

        it('reaches only the slot in use: slot 2\'s reset leaves slot 1\'s notes alone', async () => {
            writeLastSynced({ savedAt: '2026-12-01T00:00:00.000Z', contentHash: 'h', userId: 7 });
            const slotOne = localStorage.getItem(LAST_SYNCED_KEY);
            localStorage.setItem(SAVE_SLOT_POINTER_KEY, JSON.stringify({ active: 2, started: [1, 2] }));
            writeLastSynced({ savedAt: '2026-12-02T00:00:00.000Z', contentHash: 'k', userId: 7 });
            const slots = make();
            expect(await slots.resetActive()).toBe(true);
            expect(readLastSynced()).toBeNull();
            expect(localStorage.getItem(LAST_SYNCED_KEY)).toBe(slotOne);
        });

        it('says nothing after the reload when the empty save failed to open, and still reloads to retry it', async () => {
            recreate.mockResolvedValue(false);
            const slots = make();
            expect(await slots.resetActive()).toBe(true);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(localStorage.getItem(SAVE_REVISION_NOTICE_KEY)).toBeNull();
        });

        it('is refused for a signed-in player, and wherever a switch is, changing nothing', async () => {
            writeSaveOwner(7);
            const slots = make();
            signedIn.set(true);
            expect(slots.resetBlock()).toBe('signedIn');
            expect(await slots.resetActive()).toBe(false);
            signedIn.set(false);
            inRun.set(true);
            expect(slots.resetBlock()).toBe('inRun');
            expect(await slots.resetActive()).toBe(false);
            expect(settled).not.toHaveBeenCalled();
            expect(recreate).not.toHaveBeenCalled();
            expect(reload).not.toHaveBeenCalled();
            expect(readSaveOwner()).toBe(7);
        });

        it('stops when a sign-in lands while the queued writes settle', async () => {
            let release!: () => void;
            settled.mockReturnValue(new Promise<void>(resolve => (release = resolve)));
            const slots = make();
            const reset = slots.resetActive();
            expect(slots.switchBlock()).toBe('resetting');
            signedIn.set(true);
            release();
            expect(await reset).toBe(false);
            expect(recreate).not.toHaveBeenCalled();
            expect(reload).not.toHaveBeenCalled();
            expect(slots.switchBlock()).toBeNull();
        });

        it('refuses a switch while a reset is under way', async () => {
            settled.mockReturnValue(new Promise<void>(() => undefined));
            const slots = make();
            void slots.resetActive();
            expect(await slots.switchTo(2)).toBe(false);
            expect(await slots.resetActive()).toBe(false);
        });
    });
});
