import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import { DungeonRunService } from '../../../dungeon/services/dungeon-run.service';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { RunStartPayload } from '../../../multiplayer/lib/protocol';
import { RASCAL_CHASE_ID, STORY_RUNS } from '../../../story/config/story-runs.config';

/**
 * A story run in a party (doc 68 §3.2 item 5b): a follower builds the
 * starter's story run from its run start, under the run's own id, with the
 * same party word, join floor, salt and run id as an expedition. The SOS and
 * parked-run checks still apply.
 *
 * Driven through `HubWorldScene.prototype.followPartyRun` over a stand-in
 * (a real scene needs a Phaser game), as `own-run-follow.spec.ts` does, with
 * the REAL `DungeonRunService` so the run it builds is the one a dungeon
 * would read.
 */

const CHASE = STORY_RUNS[RASCAL_CHASE_ID];
const SEED = 6488;

const chaseStart = (overrides: Partial<RunStartPayload> = {}): RunStartPayload => ({
    dungeonId: RASCAL_CHASE_ID,
    runSeed: SEED,
    runId: 'chase-run',
    missionPlan: { dungeonId: RASCAL_CHASE_ID, entries: [] },
    partyVoteVersion: 1,
    contentsSalt: 99,
    storyBeat: CHASE.beat,
    storyFloors: [],
    ...overrides,
});

const parkedRun = (overrides: Partial<PmdRunState> = {}): PmdRunState => ({
    id: RASCAL_CHASE_ID,
    dungeonId: RASCAL_CHASE_ID,
    runSeed: SEED,
    floorNumber: 2,
    belly: 61,
    inventory: [{ itemKey: 'apple', count: 2 }],
    status: 'active',
    updatedAt: '2026-12-14T00:00:00.000Z',
    ...overrides,
});

describe('following a teammate into a story run (doc 68 §3.2 item 5b)', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        // The party is present, as it is for any follow.
        run.notePartyPresence(true);
    });

    afterEach(() => TestBed.resetTestingModule());

    function standIn(parked: PmdRunState[] = [], mine: { id: number; status: string; claimedByName?: string }[] = []) {
        const thanked = vi.fn(async () => undefined);
        const said: unknown[] = [];
        const confirm = vi.fn(async () => true);
        const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, {
            bagExtras: { moveOnSetOut: async () => undefined },
            run,
            hubVisitId: 1,
            scene: { isActive: () => true },
            rescue: { listMine: async () => mine },
            rescueThanks: { offer: thanked },
            gatheringLine: { during: (work: Promise<unknown>) => work },
            db: {
                listRunStates: vi.fn(async () => parked),
                clearRunState: vi.fn(async () => undefined),
            },
            dialogService: { confirm, closeAll: vi.fn() },
            runDisplayName: () => 'The Back Lanes',
            storyText: (key: string) => key,
            sayStory: vi.fn(async (lines: unknown) => {
                said.push(lines);
                return {};
            }),
            closeGateUi: vi.fn(),
            bankLootToStorage: vi.fn(async () => undefined),
            changeScene: vi.fn(async () => undefined),
        }) as Record<string, unknown>;
        const follow = (payload: RunStartPayload, inProgress = false): Promise<unknown> =>
            (HubWorldScene.prototype as unknown as Record<string, (p: RunStartPayload, i: boolean) => Promise<unknown>>)[
                'followPartyRun'
            ].call(scene, payload, inProgress);
        return { scene, follow, confirm, said, thanked };
    }

    it('a follower builds the story run from a run start, as the party’s', async () => {
        const h = standIn();

        expect(await h.follow(chaseStart({ floor: 2 }))).toBeNull();

        expect(run.storyRun()).toBe(CHASE);
        expect(run.isStoryRun()).toBe(true);
        expect(run.runSeed()).toBe(SEED);
        expect(run.runInstanceId()).toBe('chase-run');
        expect(run.contentsSalt()).toBe(99);
        expect(run.partyVotesEnabled()).toBe(true);
        expect(run.peekResumeFloor()).toBe(2);
        expect(run.partyRun()).toBe(true);
        expect(run.isFollowingParty()).toBe(true);
        // Still a story run in every other way: no missions, no cap.
        expect(run.missionPlan()).toEqual({ dungeonId: RASCAL_CHASE_ID, entries: [] });
        expect(run.hostFirstClear()).toBe(false);
        expect(run.capRunKind()).toBe('story');
        expect(h.scene['changeScene']).toHaveBeenCalledOnce();
    });

    it('a follower, once in, answers a later rejoiner with the same story run', async () => {
        const h = standIn();

        expect(await h.follow(chaseStart({ floor: 3 }), true)).toBeNull();

        expect(run.describeForParty(3)).toMatchObject({
            dungeonId: RASCAL_CHASE_ID,
            runSeed: SEED,
            runId: 'chase-run',
            contentsSalt: 99,
            floor: 3,
            storyBeat: CHASE.beat,
        });
    });

    it('our own parked copy of the same chase comes back as our place in it, asking nothing', async () => {
        const h = standIn([parkedRun()]);

        expect(await h.follow(chaseStart({ floor: 2 }), true)).toBeNull();

        expect(h.confirm).not.toHaveBeenCalled();
        expect(run.consumeResume()).toMatchObject({ floor: 2, belly: 61, inventory: [{ itemKey: 'apple', count: 2 }] });
    });

    it('another parked chase is asked about first, as any parked run is', async () => {
        const h = standIn([parkedRun({ runSeed: 1 })]);
        h.confirm.mockResolvedValueOnce(false);

        expect(await h.follow(chaseStart())).toBe('stayed');

        expect(run.isActive()).toBe(false);
        expect(h.scene['changeScene']).not.toHaveBeenCalled();
    });

    it('a team down awaiting rescue sits it out', async () => {
        const h = standIn([parkedRun({ id: 'tiny-woods', dungeonId: 'tiny-woods', runSeed: 3, status: 'awaiting-rescue' })]);

        expect(await h.follow(chaseStart())).toBe('sos');

        expect(run.isActive()).toBe(false);
        expect(h.said).toHaveLength(1);
    });

    describe('with a team the board has seen rescued, not resumed yet', () => {
        const rescuedJob = { id: 7, status: 'rescued', claimedByName: 'Bree' };
        const elsewhere = parkedRun({ id: 'tiny-woods', dungeonId: 'tiny-woods', runSeed: 3, status: 'awaiting-rescue', rescueJobId: 7 });

        it('the player goes along, and the rescued run stays as it is', async () => {
            const h = standIn([elsewhere], [rescuedJob]);

            expect(await h.follow(chaseStart())).toBeNull();

            expect(h.said).toEqual([]);
            expect(h.confirm).not.toHaveBeenCalled();
            expect(h.thanked).not.toHaveBeenCalled();
            expect((h.scene['db'] as { clearRunState: unknown }).clearRunState).not.toHaveBeenCalled();
            expect(run.isActive()).toBe(true);
        });

        it('a second team still down keeps the player home', async () => {
            const h = standIn([elsewhere, parkedRun({ id: 'mt-thunder', dungeonId: 'mt-thunder', status: 'awaiting-rescue', rescueJobId: 8 })],
                [rescuedJob, { id: 8, status: 'open' }]);

            expect(await h.follow(chaseStart())).toBe('sos');
            expect(run.isActive()).toBe(false);
        });

        it('back into the rescued run itself: its rescuer is thanked, and the team comes in rested', async () => {
            const h = standIn([parkedRun({ status: 'awaiting-rescue', rescueJobId: 7 })], [rescuedJob]);

            expect(await h.follow(chaseStart({ floor: 2 }), true)).toBeNull();

            expect(h.thanked).toHaveBeenCalledExactlyOnceWith(7, 'Bree', null);
            expect(h.confirm).not.toHaveBeenCalled();
            expect(run.consumeResume()).toMatchObject({ floor: 2, rescued: true, inventory: [{ itemKey: 'apple', count: 2 }] });
        });

        it('a run an all-clear code brought back is rested too, with nobody to thank', async () => {
            const h = standIn([parkedRun({ rescueCode: 'X'.repeat(20), rescueJobId: null })]);

            expect(await h.follow(chaseStart({ floor: 2 }), true)).toBeNull();

            expect(h.thanked).not.toHaveBeenCalled();
            expect(run.consumeResume()).toMatchObject({ floor: 2, rescued: true });
        });

        it('nothing starts when the square was left while the board was asked', async () => {
            const h = standIn([elsewhere], [rescuedJob]);
            h.scene['scene'] = { isActive: () => false };

            expect(await h.follow(chaseStart())).toBe('left-square');
            expect(run.isActive()).toBe(false);
        });
    });

    it('an id this build does not know is an unknown dungeon, as an older build sees a story run', async () => {
        const h = standIn();

        expect(await h.follow(chaseStart({ dungeonId: 'no-such-run' }))).toBe('unknown-dungeon');

        expect(run.isActive()).toBe(false);
    });
});
