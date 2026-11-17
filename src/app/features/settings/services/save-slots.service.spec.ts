import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { PAGE_RELOAD } from '../../../shared/lib/page/page-reload';
import { DatabaseService } from '../../../core/services/database/database.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { StoryDevStateService } from '../../../core/services/dev-state/story-dev-state.service';
import { StoryStateService } from '../../story/services/story-state.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { rememberParty, recallParty } from '../../../shared/lib/net/remembered-party';
import {
    SAVE_SLOT_POINTER_KEY,
    activeSaveSlot,
    readSaveSlotPointer,
    unfreezeSaveSlotForTests,
    type SaveSlotPointer,
} from '../../../core/services/save-slots/save-slot-pointer';
import { SaveSlotsService, secondSlotUnlocked } from './save-slots.service';

const LOCKED: SaveSlotPointer = { active: 1, unlocked: false, devUnlocked: false, started: [1] };

describe('secondSlotUnlocked (the unlock rule)', () => {
    it('opens slot 2 on the first campaign, the developer override, or a slot already played', () => {
        expect(secondSlotUnlocked(LOCKED, false)).toBe(false);
        expect(secondSlotUnlocked(LOCKED, true)).toBe(true);
        expect(secondSlotUnlocked({ ...LOCKED, unlocked: true }, false)).toBe(true);
        expect(secondSlotUnlocked({ ...LOCKED, devUnlocked: true }, false)).toBe(true);
        expect(secondSlotUnlocked({ ...LOCKED, started: [1, 2] }, false)).toBe(true);
    });
});

describe('SaveSlotsService', () => {
    let beats: Set<string>;
    let inRun: ReturnType<typeof signal<boolean>>;
    let push: ReturnType<typeof vi.fn>;
    let settled: ReturnType<typeof vi.fn>;
    let reload: ReturnType<typeof vi.fn>;

    function make(): SaveSlotsService {
        TestBed.configureTestingModule({
            providers: [
                { provide: PAGE_RELOAD, useValue: reload },
                { provide: SyncService, useValue: { pushSnapshot: push } },
                { provide: DatabaseService, useValue: { saveSettled: settled } },
                { provide: DungeonRunService, useValue: { isActive: inRun } },
                {
                    provide: StoryStateService,
                    useValue: {
                        hasBeat: (beat: string) => Promise.resolve(beats.has(beat)),
                        campaignsRecord: () => Promise.resolve({ byId: {} }),
                    },
                },
            ],
        });
        return TestBed.inject(SaveSlotsService);
    }

    beforeEach(() => {
        beats = new Set();
        inRun = signal(false);
        push = vi.fn(() => Promise.resolve(true));
        settled = vi.fn(() => Promise.resolve());
        reload = vi.fn();
    });

    afterEach(() => {
        unfreezeSaveSlotForTests();
        TestBed.resetTestingModule();
    });

    it('keeps slot 2 locked until the first campaign is finished, then remembers it', async () => {
        const slots = make();
        await slots.refresh();
        expect(slots.unlocked(2)).toBe(false);
        expect(await slots.switchTo(2)).toBe(false);

        beats.add('act1.complete');
        await slots.refresh();
        expect(slots.unlocked(2)).toBe(true);
        expect(readSaveSlotPointer().unlocked).toBe(true);
    });

    it('does not take a story-browser jump for a finished campaign', async () => {
        beats.add('act1.complete');
        const slots = make();
        // Entering the dev slot is parking the real save.
        TestBed.inject(StoryDevStateService).writeBackup({ parked: true });
        await slots.refresh();
        expect(slots.unlocked(2)).toBe(false);
        expect(slots.switchBlock()).toBe('storyDev');
    });

    it('opens slot 2 from the developer override, and a fresh slot reads as empty', () => {
        const slots = make();
        expect(slots.setDevUnlocked(true)).toBe(true);
        expect(slots.unlocked(2)).toBe(true);
        expect(slots.started(2)).toBe(false);
        expect(readSaveSlotPointer().devUnlocked).toBe(true);
    });

    it('switches by backing up, letting writes land, recording the slot, forgetting the party and reloading', async () => {
        rememberParty('ABCD');
        const slots = make();
        slots.setDevUnlocked(true);

        expect(await slots.switchTo(2)).toBe(true);

        expect(push).toHaveBeenCalledTimes(1);
        expect(settled).toHaveBeenCalledTimes(1);
        expect(reload).toHaveBeenCalledTimes(1);
        expect(readSaveSlotPointer()).toMatchObject({ active: 2, started: [1, 2] });
        expect(recallParty()).toBeNull();
        // The rest of this page still belongs to slot 1 until the reload lands.
        expect(activeSaveSlot()).toBe(1);
    });

    it('switches back without the campaign once slot 2 has been played', async () => {
        localStorage.setItem(
            SAVE_SLOT_POINTER_KEY,
            JSON.stringify({ active: 2, unlocked: false, devUnlocked: false, started: [1, 2] }),
        );
        const slots = make();
        expect(slots.active).toBe(2);
        expect(await slots.switchTo(1)).toBe(true);
        expect(readSaveSlotPointer().active).toBe(1);
        expect(slots.unlocked(2)).toBe(true);
    });

    it('refuses a switch during a dungeon run, to the slot in use, and changes nothing', async () => {
        const slots = make();
        slots.setDevUnlocked(true);
        inRun.set(true);
        expect(slots.switchBlock()).toBe('inRun');
        expect(await slots.switchTo(2)).toBe(false);
        inRun.set(false);
        expect(await slots.switchTo(1)).toBe(false);
        expect(push).not.toHaveBeenCalled();
        expect(reload).not.toHaveBeenCalled();
        expect(readSaveSlotPointer().active).toBe(1);
    });

    it('does not wait on a push that never answers', async () => {
        vi.useFakeTimers();
        try {
            push.mockReturnValue(new Promise(() => undefined));
            const slots = make();
            slots.setDevUnlocked(true);
            const switched = slots.switchTo(2);
            await vi.advanceTimersByTimeAsync(10_000);
            expect(await switched).toBe(true);
            expect(reload).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });
});
