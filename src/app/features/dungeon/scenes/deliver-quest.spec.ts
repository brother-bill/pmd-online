import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { generateDailyBoard, type Mission } from '@singularity/pmd-contracts';
import { Tile, TerrainType } from '../../../shared/lib/floor-generator';
import { getStoryQuest, storyQuestToMission, STORY_QUESTS } from '../../story/config/story-quests';
import { getItemDef } from '../../../shared/config/item-registry';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { DeliveryOffer, TileInteractionHandler } from '../lib/turn-system/tile-interaction-handler';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { EventBus } from '../../../shared/events/event-bus';
import { AppEvents } from '../../../shared/events/event-types';
import { carryBagIntoRun } from './carry-bag';
import { deliverPrompt } from './deliver-prompt';
import { deliveryItemsLeftHome } from '../../../shared/lib/mission-ledger/run-missions';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

/**
 * Deliver jobs can actually be delivered (player feedback 2026-09-24: "No
 * way to deliver seed to pokemon for quests").
 *
 * The seed-delivery quest here is the real story quest (`beasts-north-wind`,
 * Arcanine wants a Heal Seed), carried the real way: a home bag and a
 * storage, `carryBagIntoRun` into the real run store, the client placed on
 * the floor the way the scene places it, the step beside them through the
 * real tile handler, and the "Give it?" answered through the real engine.
 */

const QUEST = getStoryQuest('beasts-north-wind')!;
const MISSION = storyQuestToMission(QUEST);
const SEED = QUEST.mission.target!;

/** A 9×3 corridor; the client stands at (5,1), the leader walks along y=1. */
const CLIENT = { x: 5, y: 1 };
const BESIDE = { x: 4, y: 1 };
const AWAY = { x: 1, y: 1 };

function floorTiles(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 9; x++) {
        tiles[x] = [];
        for (let y = 0; y < 3; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type =
                y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = y === 1 ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    return tiles;
}

/** The two save calls the carry makes, plus the storage the scene reads. */
function fakeSave(home: {
    bag?: Record<string, number>;
    sticky?: Record<string, number>;
    storage?: Record<string, number>;
}) {
    const bag = new Map(Object.entries(home.bag ?? {}));
    const storage = new Map(Object.entries(home.storage ?? {}));
    return {
        bag,
        async getBag() {
            return [...bag].map(([itemId, qty]) => ({
                itemId,
                qty,
                stickyQty: home.sticky?.[itemId] ?? 0,
            }));
        },
        async removeFromBag(itemId: string, qty: number) {
            bag.set(itemId, (bag.get(itemId) ?? 0) - qty);
            if ((bag.get(itemId) ?? 0) <= 0) bag.delete(itemId);
            return true;
        },
        async getStorage() {
            return [...storage].map(([itemId, qty]) => ({ itemId, qty, lockedQty: 0 }));
        },
        /** Kangaskhan's counter: storage → bag. */
        withdraw(itemId: string, qty = 1) {
            storage.set(itemId, (storage.get(itemId) ?? 0) - qty);
            bag.set(itemId, (bag.get(itemId) ?? 0) + qty);
        },
    };
}

/**
 * Enter the job's dungeon with this home, the way `initTurnSystem` does:
 * carry the bag in, work out where each delivery's item was left (the home
 * bag the carry left behind, or storage), and place the client with that.
 * The quest's job by default; `mission` for a board job.
 */
async function enterRun(
    save: ReturnType<typeof fakeSave>,
    opts: { mission?: Mission; bagCap?: number } = {},
) {
    const mission = opts.mission ?? MISSION;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(opts.bagCap ?? 16);
    await carryBagIntoRun(save as never, store, true);

    const leftHome = deliveryItemsLeftHome([mission], itemKey => store.looseCount(itemKey), {
        bag: await save.getBag(),
        storage: await save.getStorage(),
    });
    const state = new DungeonStateManager();
    state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
    state.setMissionClient(CLIENT.x, CLIENT.y, {
        missionId: mission.id,
        species: mission.client,
        kind: 'deliver',
        wants: mission.target,
        leftAt: leftHome.find(left => left.mission.id === mission.id)?.at,
    });

    const player = {
        id: 'player',
        speciesName: 'Piplup',
        pokemonId: '0393',
        position: { ...AWAY },
        direction: 'right' as const,
        stats: createEntityStats('Piplup', 10),
        moves: ['Pound'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => ({ type: 2, roomIndex: 0xff }) } as never,
        player as never,
        state as never,
    );
    const handler = (engine as never as { tileHandler: TileInteractionHandler }).tileHandler;

    const reached: { missionId: string; kind: string; satisfied: boolean }[] = [];
    const onReached = (data: { missionId: string; kind: string; satisfied: boolean }) =>
        reached.push(data);
    EventBus.on(AppEvents.MISSION_CLIENT_REACHED, onReached);

    return {
        store,
        state,
        engine,
        leftHome,
        reached,
        /** The run's own combat log, as the HUD would read it. */
        get log() {
            return store.messages().map(({ key, params }) => ({ key, params }));
        },
        /** One step by the leader onto `pos`, through the real handler. */
        step(pos: { x: number; y: number }) {
            return handler.checkTile(player as never, pos, engine);
        },
        /** The engine's own answer path, with the prompt answered `give`. */
        async answer(offer: DeliveryOffer, give: boolean) {
            engine.onDeliveryOffer = async () => give;
            await (
                engine as never as { offerDelivery(o: DeliveryOffer): Promise<void> }
            ).offerDelivery(offer);
        },
        clientStillThere: () => !!state.getTileStateAt(CLIENT.x, CLIENT.y)?.hasMissionClient,
        done: () => EventBus.off(AppEvents.MISSION_CLIENT_REACHED, onReached),
    };
}

describe('the seed-delivery quest', () => {
    it('is a deliver-item job for a seed the registry knows', () => {
        expect(MISSION.type).toBe('deliver-item');
        expect(getItemDef(SEED)?.category).toBe('seed');
    });
});

describe('delivering from the bag', () => {
    it('stepping up OFFERS the seed and takes nothing until you answer', async () => {
        const run = await enterRun(fakeSave({ bag: { [SEED]: 2 } }));
        const result = run.step(BESIDE);
        expect(result.delivery).toEqual({
            missionId: MISSION.id,
            species: 'Arcanine',
            itemKey: SEED,
            at: CLIENT,
        });
        expect(run.store.looseCount(SEED)).toBe(2);
        expect(run.reached).toEqual([]);
        run.done();
    });

    it('"Give" hands over exactly ONE seed and completes the objective', async () => {
        const run = await enterRun(fakeSave({ bag: { [SEED]: 2 } }));
        await run.answer(run.step(BESIDE).delivery!, true);

        expect(run.store.looseCount(SEED), 'one given, one kept').toBe(1);
        expect(run.reached).toEqual([{ missionId: MISSION.id, kind: 'deliver', satisfied: true }]);
        expect(run.clientStillThere()).toBe(false);
        expect(run.log).toContainEqual({
            key: 'dungeon.log.mission.deliver-given',
            params: { name: 'Arcanine', item: 'Heal Seed' },
        });
        run.done();
    });

    it('with the last seed, the bag ends empty and the job still completes', async () => {
        const run = await enterRun(fakeSave({ bag: { [SEED]: 1 } }));
        await run.answer(run.step(BESIDE).delivery!, true);
        expect(run.store.looseCount(SEED)).toBe(0);
        expect(run.reached.at(-1)?.satisfied).toBe(true);
        run.done();
    });

    it('"Not now" costs nothing; the client asks again on the next approach', async () => {
        const run = await enterRun(fakeSave({ bag: { [SEED]: 1 } }));
        await run.answer(run.step(BESIDE).delivery!, false);
        expect(run.store.looseCount(SEED)).toBe(1);
        expect(run.clientStillThere()).toBe(true);
        expect(run.reached).toEqual([]);
        expect(run.log.at(-1)?.key).toBe('dungeon.log.mission.deliver-declined');

        // Shuffling beside them does not re-open the prompt...
        expect(run.step({ x: 6, y: 1 }).delivery).toBeUndefined();
        // ...walking off and back does.
        run.step(AWAY);
        const again = run.step(BESIDE).delivery!;
        expect(again).toBeDefined();
        await run.answer(again, true);
        expect(run.reached.at(-1)?.satisfied).toBe(true);
        run.done();
    });

    it('an unwired prompt still delivers — an inert client is the bug', async () => {
        const run = await enterRun(fakeSave({ bag: { [SEED]: 1 } }));
        const offer = run.step(BESIDE).delivery!;
        await (
            run.engine as never as { offerDelivery(o: DeliveryOffer): Promise<void> }
        ).offerDelivery(offer);
        expect(run.reached.at(-1)?.satisfied).toBe(true);
        run.done();
    });

    it('refuses rather than completing free if the seed went missing before the answer', async () => {
        const run = await enterRun(fakeSave({ bag: { [SEED]: 1 } }));
        const offer = run.step(BESIDE).delivery!;
        run.store.removeFromInventory(SEED, 1);
        await run.answer(offer, true);
        expect(run.reached.some(r => r.satisfied)).toBe(false);
        expect(run.clientStillThere()).toBe(true);
        run.done();
    });

    it('a seed STUCK to the bag cannot be given, and the client says why', async () => {
        // It used to satisfy the check and then remove nothing — a free
        // completion that also kept the seed.
        const run = await enterRun(fakeSave({ bag: { [SEED]: 1 }, sticky: { [SEED]: 1 } }));
        expect(run.step(BESIDE).delivery).toBeUndefined();
        expect(run.store.inventory()).toEqual([{ itemKey: SEED, count: 1, sticky: true }]);
        expect(run.log.at(-1)).toEqual({
            key: 'dungeon.log.mission.deliver-ask-stuck',
            params: { name: 'Arcanine', item: 'Heal Seed' },
        });
        run.done();
    });

    it('the ask names the item, never its key', async () => {
        const run = await enterRun(fakeSave({}));
        run.step(BESIDE);
        expect(run.log.at(-1)).toEqual({
            key: 'dungeon.log.mission.deliver-ask',
            params: { name: 'Arcanine', item: 'Heal Seed' },
        });
        run.done();
    });
});

describe('the seed is in Kangaskhan storage', () => {
    // Storage never comes into a run (only the bag is carried), so the
    // client cannot be handed it there — the player is told to withdraw it.
    it('is flagged on the way in, and the client says to withdraw it', async () => {
        const run = await enterRun(fakeSave({ storage: { [SEED]: 1 } }));
        expect(run.leftHome).toEqual([{ mission: MISSION, at: 'storage' }]);

        expect(run.step(BESIDE).delivery).toBeUndefined();
        expect(run.log.at(-1)).toEqual({
            key: 'dungeon.log.mission.deliver-ask-stored',
            params: { name: 'Arcanine', item: 'Heal Seed' },
        });
        expect(run.reached).toEqual([
            { missionId: MISSION.id, kind: 'deliver', satisfied: false },
        ]);
        expect(run.clientStillThere()).toBe(true);
        run.done();
    });

    it('withdrawn into the bag, it comes along and completes the quest', async () => {
        const save = fakeSave({ storage: { [SEED]: 1 } });
        save.withdraw(SEED);
        const run = await enterRun(save);
        expect(run.leftHome).toEqual([]);

        await run.answer(run.step(BESIDE).delivery!, true);
        expect(run.reached.at(-1)).toEqual({
            missionId: MISSION.id,
            kind: 'deliver',
            satisfied: true,
        });
        expect(run.store.looseCount(SEED)).toBe(0);
        run.done();
    });

    it('is not called out when a copy is already in the bag', () => {
        const left = deliveryItemsLeftHome([MISSION], () => 1, {
            bag: [],
            storage: [{ itemId: SEED, qty: 3, lockedQty: 0 }],
        });
        expect(left).toEqual([]);
    });

    it('counts the locked over-cap bin too — it withdraws into the bag as well', () => {
        const left = deliveryItemsLeftHome([MISSION], () => 0, {
            bag: [],
            storage: [{ itemId: SEED, qty: 0, lockedQty: 1 }],
        });
        expect(left).toEqual([{ mission: MISSION, at: 'storage' }]);
    });
});

/**
 * The owner's report (2026-12-03): a board job, a Budew wanting a Blast
 * Seed, with Blast Seeds in the bag AND in Kangaskhan storage, and the
 * client said "Yours is back in Kangaskhan storage" with no hand-over.
 *
 * The client only ever says that when the RUN bag holds no loose copy, so
 * the copy the player saw in their bag had not come along. Two ways that
 * happened were fixed with the resume (`run-resume-bag.spec.ts`: a resume
 * skipped the carry, and the first run after a page load carried under
 * Normal's 16 slots). The one left is a bag with no room for it: the carry
 * takes what fits and leaves the rest in the home bag, and the client then
 * named storage, because storage also held one.
 */
describe("the owner's report: the job's item in the bag AND in storage", () => {
    /** A real board job for a Blast Seed, as the daily board deals it. */
    const BOARD_JOB = (() => {
        const start = Date.UTC(2026, 0, 1);
        for (let day = 0; day < 366; day++) {
            const date = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
            const job = generateDailyBoard(date).find(
                m => m.type === 'deliver-item' && m.target === 'blast_seed',
            );
            if (job) return job;
        }
        throw new Error('no Blast Seed delivery on a year of boards');
    })();
    const BLAST = 'blast_seed';

    it('with a copy carried in, walking up offers the hand-over, and storage is never named', async () => {
        const run = await enterRun(fakeSave({ bag: { [BLAST]: 3 }, storage: { [BLAST]: 5 } }), {
            mission: BOARD_JOB,
        });
        expect(run.leftHome).toEqual([]);

        const offer = run.step(BESIDE).delivery;
        expect(offer).toEqual({
            missionId: BOARD_JOB.id,
            species: BOARD_JOB.client,
            itemKey: BLAST,
            at: CLIENT,
        });
        expect(run.log.map(line => line.key)).not.toContain('dungeon.log.mission.deliver-ask-stored');
        await run.answer(offer!, true);
        expect(run.reached.at(-1)).toEqual({ missionId: BOARD_JOB.id, kind: 'deliver', satisfied: true });
        expect(run.store.looseCount(BLAST)).toBe(2);
        run.done();
    });

    it('a bag too full to carry it: the client says it stayed in the bag, not that it is in storage', async () => {
        // Two slots, two items ahead of the seeds (the carry walks the bag
        // in its saved order): the seeds have no slot and stay home.
        const save = fakeSave({ bag: { apple_red: 1, big_apple: 1, [BLAST]: 3 }, storage: { [BLAST]: 5 } });
        const run = await enterRun(save, { mission: BOARD_JOB, bagCap: 2 });
        expect(run.store.looseCount(BLAST)).toBe(0);
        expect(save.bag.get(BLAST)).toBe(3);
        expect(run.leftHome).toEqual([{ mission: BOARD_JOB, at: 'bag' }]);

        expect(run.step(BESIDE).delivery).toBeUndefined();
        expect(run.log.at(-1)).toEqual({
            key: 'dungeon.log.mission.deliver-ask-left-in-bag',
            params: { name: BOARD_JOB.client, item: 'Blast Seed' },
        });
        expect(run.log.map(line => line.key)).not.toContain('dungeon.log.mission.deliver-ask-stored');
        run.done();
    });

    it('with none in the bag at all, the storage line is still the one', async () => {
        const run = await enterRun(fakeSave({ storage: { [BLAST]: 5 } }), { mission: BOARD_JOB });
        expect(run.leftHome).toEqual([{ mission: BOARD_JOB, at: 'storage' }]);
        run.step(BESIDE);
        expect(run.log.at(-1)?.key).toBe('dungeon.log.mission.deliver-ask-stored');
        run.done();
    });
});

describe('the Give prompt', () => {
    const t = (key: string, params?: Record<string, unknown>) =>
        `${key}|${params?.['name'] ?? ''}|${params?.['item'] ?? ''}`;

    it('names the item on the button, and opens on the answer that keeps it', () => {
        const prompt = deliverPrompt(
            { missionId: MISSION.id, species: 'Arcanine', itemKey: SEED, at: CLIENT },
            t,
        );
        expect(prompt.confirmLabel).toBe('story.dungeon.deliver.give|Arcanine|Heal Seed');
        expect(prompt.cancelLabel).toBe('story.dungeon.deliver.keep|Arcanine|Heal Seed');
        expect(prompt.defaultTo).toBe('cancel');
    });
});

describe('every delivery objective asks for a real, carriable item', () => {
    // The id the quest names must be the id the bag stores, or no bag can
    // ever satisfy it.
    it('story quests', () => {
        for (const quest of STORY_QUESTS.filter(q => q.mission.type === 'deliver-item')) {
            const def = getItemDef(quest.mission.target ?? '');
            expect(def, quest.id).toBeDefined();
        }
    });

    it('a season of daily boards', () => {
        const start = Date.UTC(2026, 0, 1);
        for (let day = 0; day < 120; day++) {
            const date = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
            for (const mission of generateDailyBoard(date)) {
                if (mission.type !== 'deliver-item') continue;
                expect(getItemDef(mission.target ?? ''), `${date} ${mission.id}`).toBeDefined();
            }
        }
    });
});
