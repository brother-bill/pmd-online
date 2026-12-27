import { describe, expect, it } from 'vitest';
import type { SeededRunMode } from '@singularity/pmd-contracts';

import { DungeonScene } from './dungeon.scene';
import type { EggWalk } from '../lib/egg-walk/egg-walk';
import { EGG_ITEM_ID } from '../../../shared/config/item-registry';
import type { PmdEgg } from '../../../shared/lib/records/egg-records';
import type { CarriedEgg } from '../../../core/services/town-ledger/carried-egg';

/**
 * The Egg walks in the Daily Descent's attempt and in the rewarded Weekly
 * Trial attempt (doc 87 §10.2, §10.6): a seeded run leaves the bag in town,
 * so its steps are for the Egg waiting there.
 *
 * `newEggWalk` is driven through `DungeonScene.prototype` over a stand-in: a
 * real scene needs a Phaser game.
 */

const newEggWalk = (DungeonScene.prototype as unknown as { newEggWalk(this: unknown): EggWalk }).newEggWalk;

const RUN_BAG: { itemKey: string; count: number }[] = [{ itemKey: 'apple', count: 1 }];

/** The town's Egg, told only where it waits; `asked` records which bag was looked in. */
function townEgg(place: PmdEgg['place'] | 'none') {
    let steps = 0;
    const asked: string[] = [];
    const carried: Pick<CarriedEgg, 'walking' | 'addSteps'> = {
        walking: async bag => {
            asked.push(bag);
            return place === 'bag' ? { id: 'e', steps, goal: 250 } : null;
        },
        addSteps: async (_id, more) => (steps = Math.min(250, steps + more)),
    };
    return { carried, asked, steps: () => steps };
}

/** Walk `count` steps of a run on this scene, then write them. */
async function walk(
    run: { seeded: SeededRunMode | null; rewarded?: boolean; bag?: typeof RUN_BAG },
    egg: ReturnType<typeof townEgg>,
    count: number,
): Promise<string[]> {
    const said: string[] = [];
    const eggWalk = newEggWalk.call({
        carriedEgg: egg.carried,
        run: {
            seededRun: () => (run.seeded ? { mode: run.seeded } : null),
            seededRewarded: () => run.rewarded === true,
        },
        dungeonTurnStore: { inventory: () => run.bag ?? RUN_BAG, addMessage: (key: string) => void said.push(key) },
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
    });
    for (let i = 0; i < count; i++) eggWalk.step();
    await eggWalk.flush();
    return said;
}

describe('the Egg on a seeded run', () => {
    it('a daily walks the Egg in the town bag, a guest\'s unrecorded attempt too', async () => {
        const egg = townEgg('bag');
        await walk({ seeded: 'daily' }, egg, 12);
        expect(egg.asked).toEqual(['town']);
        expect(egg.steps()).toBe(12);
    });

    it('a rewarded weekly walks it, up to the steps an Egg needs, and says it moved', async () => {
        const egg = townEgg('bag');
        expect(await walk({ seeded: 'weekly', rewarded: true }, egg, 300)).toEqual(['dungeon.log.egg.moved']);
        expect(egg.asked).toEqual(['town']);
        expect(egg.steps()).toBe(250);
    });

    it('a practice weekly walks nothing', async () => {
        const egg = townEgg('bag');
        await walk({ seeded: 'weekly' }, egg, 12);
        expect(egg.asked).toEqual([]);
        expect(egg.steps()).toBe(0);
    });

    it('an Egg in the Eggs tab gains no steps', async () => {
        const egg = townEgg('storage');
        await walk({ seeded: 'daily' }, egg, 12);
        await walk({ seeded: 'weekly', rewarded: true }, egg, 12);
        expect(egg.steps()).toBe(0);
    });

    it('any other dungeon still walks the Egg in the run\'s own bag, and only that', async () => {
        const carried = townEgg('bag');
        await walk({ seeded: null, bag: [{ itemKey: EGG_ITEM_ID, count: 1 }] }, carried, 5);
        expect(carried.asked).toEqual(['run']);
        expect(carried.steps()).toBe(5);
        const left = townEgg('bag');
        await walk({ seeded: null }, left, 5);
        expect(left.asked).toEqual([]);
    });
});
