import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { BossFloor } from './boss-floor';
import { DungeonRunService } from '../services/dungeon-run.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../story/lib/campaigns';
import type { DueStoryBeat } from '../../story/lib/story-director';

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

function makeScene(run: DungeonRunService, ownDue: string | null) {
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
        storyState: { markBeat: vi.fn(async () => undefined) },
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
