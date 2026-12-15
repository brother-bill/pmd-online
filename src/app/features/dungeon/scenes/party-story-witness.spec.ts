import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { BossFloor } from './boss-floor';
import { DungeonRunService } from '../services/dungeon-run.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../story/lib/campaigns';
import type { DueStoryBeat } from '../../story/lib/story-director';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID } from '../../story/config/story-runs.config';

/**
 * Story in a party (doc 68 §3.8), on the boss floor: the starter's save
 * decides the scene, a guest who sees a key scene to its end WITNESSES it on
 * their own save, and a guest whose own save had the beat due earns it only
 * at `BALANCE.storyGuestCreditShare` (75%) of the run's floors.
 *
 * The run is the REAL `DungeonRunService` (the starter's word and the floor
 * tally live there); the director is a fake of its three calls, as in
 * `dungeon-story-moments.spec.ts`. Driven through `BossFloor`'s private
 * `recordBossStoryBeat`, which is what the guardian's fall (or Wish Cave's
 * pass) runs once the scene has played to its end.
 */

const FOGGY = getDungeonById('foggy-forest')!;
const BOSS_FLOOR = 4;

function beatDue(id: string): DueStoryBeat {
    const campaign = BUILT_IN_STORY_CAMPAIGNS.find(entry => entry.beats.some(beat => beat.id === id))!;
    return {
        campaignId: campaign.id,
        beat: campaign.beats.find(beat => beat.id === id)!,
        delivery: 'home',
        waited: 0,
        deferrals: 0,
        summonsKey: null,
        dismissible: true,
    };
}

function makeScene(run: DungeonRunService, ownDue: string | null, beats: readonly string[] = []) {
    const director = {
        moment: vi.fn(async () => ({ due: ownDue ? beatDue(ownDue) : null, nudgeKeys: [] })),
        played: vi.fn(async (_due: DueStoryBeat) => undefined),
        playedBeat: vi.fn(async () => undefined),
        witnessed: vi.fn(async () => undefined),
    };
    const scene = Object.assign(Object.create(DungeonScene.prototype), {
        run,
        dungeonTurnStore: { floorNumber: () => BOSS_FLOOR },
        storyDirector: director,
        storyState: {
            markBeat: vi.fn(async () => undefined),
            hasBeat: vi.fn(async (id: string) => beats.includes(id)),
        },
    }) as DungeonScene;
    return { scene, director };
}

const bossFloorOf = (scene: DungeonScene) => (scene as unknown as { bossFloor: BossFloor }).bossFloor;
const callBoss = (scene: DungeonScene, method: string) =>
    (BossFloor.prototype as unknown as Record<string, () => unknown>)[method].apply(bossFloorOf(scene));

async function clearBoss(scene: DungeonScene): Promise<void> {
    bossFloorOf(scene).askStoryBeat();
    await callBoss(scene, 'recordBossStoryBeat');
}

describe('a guest in a party: witnessing and the 75% story credit (doc 68 §3.8)', () => {
    let run: DungeonRunService;

    beforeEach(async () => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        // A follower obeying the starter's run start: same run id, the
        // starter's word that Uxie's scene plays on the boss floor.
        run.startRun(FOGGY, 77);
        run.setRunInstanceId('shared-run');
        await run.setPartyStory({ beat: 'act2.uxie', starter: false });
    });

    afterEach(() => TestBed.resetTestingModule());

    function walk(floors: number[]): void {
        for (const floor of floors) run.notePresentOnFloor(floor);
    }

    it('a guest behind the host witnesses the key scene and is not handed the beat', async () => {
        walk([1, 2, 3, 4]);
        const { scene, director } = makeScene(run, null);

        await clearBoss(scene);

        expect(director.witnessed).toHaveBeenCalledWith('act2.uxie');
        expect(director.played).not.toHaveBeenCalled();
    });

    it('a guest at the same point who did 75% of the run gets the mission credit', async () => {
        walk([2, 3, 4]); // floors 2–4 of 1–4: 3 of 4
        const { scene, director } = makeScene(run, 'act2.uxie');

        await clearBoss(scene);

        expect(director.played.mock.calls.map(([due]) => due.beat.id)).toEqual(['act2.uxie']);
        expect(director.witnessed).not.toHaveBeenCalled();
    });

    it('below 75% the guest only witnesses: the beat stays theirs to play', async () => {
        walk([3, 4]); // 2 of 4
        const { scene, director } = makeScene(run, 'act2.uxie');

        await clearBoss(scene);

        expect(director.played).not.toHaveBeenCalled();
        expect(director.witnessed).toHaveBeenCalledWith('act2.uxie');
    });

    it('a drop and rejoin of the same run keeps the floors already done', async () => {
        walk([1, 2]);
        // The rejoin obeys the whereabouts answer: a fresh run start, the
        // same shared run id, landing on the party's floor.
        run.startRun(FOGGY, 77);
        run.setRunInstanceId('shared-run');
        await run.setPartyStory({ beat: 'act2.uxie', starter: false });
        run.setJoiningInProgress();
        walk([4]);
        const { scene, director } = makeScene(run, 'act2.uxie');

        await clearBoss(scene);

        expect(run.storyTally(BOSS_FLOOR)).toEqual({ done: 3, total: 4 });
        expect(director.played).toHaveBeenCalledTimes(1);
    });

    it('the host decides: a guest whose own beat is due plays nothing when the starter’s save has none', async () => {
        await run.setPartyStory({ beat: null, starter: false });
        walk([1, 2, 3, 4]);
        const { scene, director } = makeScene(run, 'act2.uxie');

        await clearBoss(scene);

        expect(director.played).not.toHaveBeenCalled();
        expect(director.witnessed).not.toHaveBeenCalled();
    });

    it('the starter plays its own beat whatever its tally', async () => {
        await run.setPartyStory({ beat: 'act2.uxie', starter: true });
        const { scene, director } = makeScene(run, 'act2.uxie');

        await clearBoss(scene);

        expect(director.played).toHaveBeenCalledTimes(1);
        expect(director.witnessed).not.toHaveBeenCalled();
    });

    it('a follower of a starter too old to say keeps its own save’s beat', async () => {
        await run.setPartyStory(null);
        const { scene, director } = makeScene(run, 'act2.uxie');

        await clearBoss(scene);

        expect(director.played).toHaveBeenCalledTimes(1);
    });

    it('carries the starter’s word to a rejoiner', async () => {
        expect(run.describeForParty(3)?.storyBeat).toBe('act2.uxie');
        await run.setPartyStory({ beat: null, starter: true });
        expect(run.describeForParty(3)?.storyBeat).toBe('');
        await run.setPartyStory(null);
        expect(run.describeForParty(3)?.storyBeat).toBeUndefined();
    });
});

/**
 * The Silent Chasm's finale in a party (doc 71 §16.1, #6488): a member whose
 * own save is before `act4.festival` meets the wild Pecharunt, and its save
 * keeps nothing of the finale: no witness, no beat, no `alsoPlays`.
 */
describe('Pecharunt in a party: a member before the festival (doc 71 §16.1)', () => {
    const CHASM = getDungeonById('silent-chasm')!;
    const CHASM_BOSS = 40;
    const FESTIVAL = ['act4.festival'];
    let run: DungeonRunService;

    beforeEach(async () => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        run.startRun(CHASM, 91);
        run.setRunInstanceId('chasm-run');
        await run.setPartyStory({ beat: 'act4.pecharunt', starter: false });
        for (let floor = 1; floor <= CHASM_BOSS; floor++) run.notePresentOnFloor(floor);
    });

    afterEach(() => TestBed.resetTestingModule());

    function chasmScene(ownDue: string | null, beats: readonly string[]) {
        const made = makeScene(run, ownDue, beats);
        (made.scene as unknown as { dungeonTurnStore: { floorNumber: () => number } }).dungeonTurnStore = { floorNumber: () => CHASM_BOSS };
        return made;
    }

    const sceneBeatOf = async (scene: DungeonScene) => callBoss(scene, 'sceneStoryBeat') as Promise<string | null>;
    const outcomeOf = async (scene: DungeonScene) => callBoss(scene, 'guestOutcome') as Promise<string | null>;

    it('a follower before the festival plays no story scene and writes nothing', async () => {
        const { scene, director } = chasmScene(null, []);
        bossFloorOf(scene).askStoryBeat();

        // No beat for the scene: the row's wild pair plays (`bossSceneSource`).
        expect(await sceneBeatOf(scene)).toBeNull();
        expect(await outcomeOf(scene)).toBe('none');
        await callBoss(scene, 'recordBossStoryBeat');

        expect(director.witnessed).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
        expect(director.playedBeat).not.toHaveBeenCalled();
    });

    it('a follower whose save cannot be read is treated as before the festival, and the failure is reported', async () => {
        const { scene, director } = chasmScene(null, FESTIVAL);
        const report = vi.fn();
        Object.assign(scene, {
            storyState: { markBeat: vi.fn(async () => undefined), hasBeat: vi.fn(async () => { throw new Error('closed'); }) },
            crashReports: { reportRejection: vi.fn(() => report) },
        });
        bossFloorOf(scene).askStoryBeat();

        expect(await sceneBeatOf(scene)).toBeNull();
        await callBoss(scene, 'recordBossStoryBeat');
        expect(report).toHaveBeenCalledTimes(1);
        expect(director.witnessed).not.toHaveBeenCalled();
    });

    it('a follower past the festival is unchanged: it witnesses the finale', async () => {
        const { scene, director } = chasmScene(null, FESTIVAL);
        bossFloorOf(scene).askStoryBeat();

        expect(await sceneBeatOf(scene)).toBe('act4.pecharunt');
        await callBoss(scene, 'recordBossStoryBeat');

        expect(director.witnessed).toHaveBeenCalledWith('act4.pecharunt');
        expect(director.played).not.toHaveBeenCalled();
        expect(director.playedBeat).not.toHaveBeenCalled();
    });

    it('a follower with the finale due plays it, the unbinding and the farewell, as before', async () => {
        const { scene, director } = chasmScene('act4.pecharunt', [...FESTIVAL, 'act4.walk']);
        await clearBoss(scene);

        expect(director.played.mock.calls.map(([due]) => due.beat.id)).toEqual(['act4.pecharunt']);
        expect(director.playedBeat.mock.calls).toEqual([['act4.unbinding'], ['act4.farewell']]);
        expect(director.witnessed).not.toHaveBeenCalled();
    });

    it('the starter is never asked: its own beat plays', async () => {
        await run.setPartyStory({ beat: 'act4.pecharunt', starter: true });
        const { scene, director } = chasmScene('act4.pecharunt', []);
        bossFloorOf(scene).askStoryBeat();

        expect(await sceneBeatOf(scene)).toBe('act4.pecharunt');
        await callBoss(scene, 'recordBossStoryBeat');

        expect(director.played).toHaveBeenCalledTimes(1);
        expect(director.playedBeat).toHaveBeenCalledTimes(2);
        expect(director.witnessed).not.toHaveBeenCalled();
    });
});

/**
 * The skip for a witnessed scene (doc 68 §3.8, #6488): the boss floor offers
 * it (`BossEncounterContext.witnessedSkip`, asked by the Keeper runner,
 * `keeper-scene-skip.spec.ts`) only when the beat this floor plays is due on
 * this save, witnessed and not played, and the run is solo.
 */
describe('the boss floor offers the skip for a witnessed scene (doc 68 §3.8)', () => {
    let run: DungeonRunService;

    beforeEach(async () => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        run.startRun(FOGGY, 77);
        run.setRunInstanceId('solo-run');
        await run.setPartyStory(null);
    });

    afterEach(() => TestBed.resetTestingModule());

    function skipScene(opts: { due: string | null; witnessed: readonly string[]; party?: boolean; played?: readonly string[] }) {
        const made = makeScene(run, opts.due, opts.played ?? []);
        const report = vi.fn();
        Object.assign(made.scene, {
            session: { isActive: () => opts.party ?? false },
            crashReports: { reportRejection: vi.fn(() => report) },
        });
        Object.assign((made.scene as unknown as { storyState: object }).storyState, {
            hasWitnessed: vi.fn(async (id: string) => opts.witnessed.includes(id)),
        });
        bossFloorOf(made.scene).askStoryBeat();
        return { ...made, report };
    }
    const offerOf = (scene: DungeonScene) => callBoss(scene, 'readWitnessedSkip') as Promise<{ skipped: boolean | null } | null>;

    it('solo, the beat due and witnessed as a guest: offered, unanswered', async () => {
        const { scene } = skipScene({ due: 'act2.uxie', witnessed: ['act2.uxie'] });
        expect(await offerOf(scene)).toEqual({ skipped: null });
    });

    it('not offered for a scene never witnessed, with no beat due, or for a beat already played', async () => {
        expect(await offerOf(skipScene({ due: 'act2.uxie', witnessed: [] }).scene)).toBeNull();
        expect(await offerOf(skipScene({ due: null, witnessed: ['act2.uxie'] }).scene)).toBeNull();
        expect(await offerOf(skipScene({ due: 'act2.uxie', witnessed: ['act2.uxie'], played: ['act2.uxie'] }).scene)).toBeNull();
    });

    it('never in a party: the scene plays in full on every client, so the votes stay in step', async () => {
        expect(await offerOf(skipScene({ due: 'act2.uxie', witnessed: ['act2.uxie'], party: true }).scene)).toBeNull();
        await run.setPartyStory({ beat: 'act2.uxie', starter: true });
        expect(await offerOf(skipScene({ due: 'act2.uxie', witnessed: ['act2.uxie'] }).scene)).toBeNull();
    });

    it('a save that cannot be read offers nothing, and says so', async () => {
        const { scene, report } = skipScene({ due: 'act2.uxie', witnessed: ['act2.uxie'] });
        Object.assign((scene as unknown as { storyState: object }).storyState, {
            hasWitnessed: vi.fn(async () => {
                throw new Error('closed');
            }),
        });
        expect(await offerOf(scene)).toBeNull();
        expect(report).toHaveBeenCalledTimes(1);
    });

    it('the beat writes are unchanged by the offer: a skipped scene still plays its beat', async () => {
        const { scene, director } = skipScene({ due: 'act2.uxie', witnessed: ['act2.uxie'] });
        await callBoss(scene, 'recordBossStoryBeat');
        expect(director.played.mock.calls.map(([due]) => due.beat.id)).toEqual(['act2.uxie']);
        expect(director.witnessed).not.toHaveBeenCalled();
    });
});

/**
 * A story run in a party (doc 68 §3.2 item 5b): the scene is the run's own,
 * so a FOLLOWER is judged against the run's beat, with its own save's answer
 * (the director's `dueBeat`) and its share of the run's floors. The starter,
 * and a solo player, play the beat as today.
 */
describe('a story run’s follower: witnessing and the 75% credit (doc 68 §3.2 item 5b)', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        run.notePartyPresence(true);
    });

    afterEach(() => TestBed.resetTestingModule());

    /** Follow (or start) `id` with the party, walk `floors`, stand on its boss floor. */
    function storyRunScene(id: string, opts: { follower: boolean; ownDue: boolean; floors: number[] }) {
        run.startStoryRun(id, 77);
        run.setRunInstanceId('shared-story-run');
        if (opts.follower) run.markFollowingParty();
        for (const floor of opts.floors) run.notePresentOnFloor(floor);
        const bossFloor = run.totalFloors() + 1;
        const made = makeScene(run, null);
        const director = Object.assign(made.director, {
            dueBeat: vi.fn(async (beat: string) => (opts.ownDue ? beatDue(beat) : null)),
        });
        (made.scene as unknown as { dungeonTurnStore: { floorNumber: () => number } }).dungeonTurnStore = { floorNumber: () => bossFloor };
        return { scene: made.scene, director };
    }

    it('a follower behind the starter witnesses act3.chime and is not credited', async () => {
        // Skyreach Steps: one floor, then the bell (floor 2). The whole run walked.
        const { scene, director } = storyRunScene(SKYREACH_BELL_ID, { follower: true, ownDue: false, floors: [1, 2] });

        await clearBoss(scene);

        expect(director.dueBeat).toHaveBeenCalledWith('act3.chime');
        expect(director.witnessed).toHaveBeenCalledWith('act3.chime');
        expect(director.playedBeat).not.toHaveBeenCalled();
        expect(director.played).not.toHaveBeenCalled();
    });

    it('a follower at 75% of the run with the beat due plays it', async () => {
        // The Back Lanes: floors 1–3 and the gang on 4; floors 2–4 are 3 of 4.
        const { scene, director } = storyRunScene(RASCAL_CHASE_ID, { follower: true, ownDue: true, floors: [2, 3, 4] });

        await clearBoss(scene);

        expect(director.playedBeat).toHaveBeenCalledExactlyOnceWith('act2.rascal-chase');
        expect(director.witnessed).not.toHaveBeenCalled();
    });

    it('below 75% the follower is not credited, and the chase (not a key scene) leaves nothing', async () => {
        const { scene, director } = storyRunScene(RASCAL_CHASE_ID, { follower: true, ownDue: true, floors: [3, 4] });

        await clearBoss(scene);

        expect(director.playedBeat).not.toHaveBeenCalled();
        // The director records a witness only for a key scene; the chase is not one.
        expect(director.witnessed.mock.calls).toEqual([['act2.rascal-chase']]);
    });

    it('the starter plays the run’s beat whatever its tally, and nobody asks its save', async () => {
        const { scene, director } = storyRunScene(SKYREACH_BELL_ID, { follower: false, ownDue: false, floors: [] });

        await clearBoss(scene);

        expect(director.playedBeat).toHaveBeenCalledExactlyOnceWith('act3.chime');
        expect(director.dueBeat).not.toHaveBeenCalled();
        expect(director.witnessed).not.toHaveBeenCalled();
    });

    it('a follower who only witnesses keeps no choice from the scene', async () => {
        const { scene } = storyRunScene(SKYREACH_BELL_ID, { follower: true, ownDue: false, floors: [1, 2] });
        bossFloorOf(scene).askStoryBeat();

        expect(await (callBoss(scene, 'guestOutcome') as Promise<string | null>)).toBe('witnessed');
    });
});
