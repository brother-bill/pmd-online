import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../../shared/config/balance.config';
import { TREASURE_BOX, treasureBoxIdFrom } from '../../../../shared/config/treasure-box.config';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import { COLLECTOR_BOXES } from './iq-skills';
import { TurnEngine } from './turn-engine';
import type { DungeonEntity } from './entity-types';

/**
 * A foe our side knocks out may leave a Treasure Box (doc 88 §5, EX-4b).
 * Every case goes through the engine's own `defeatEntity`. The other call
 * site, a knockout the floor host ordered back to us, is
 * `co-op-own-kill-recruit.spec.ts`; which runs have the switch on is
 * `treasure-box-wiring.spec.ts`.
 */

type Drop = EventMap[typeof AppEvents.ITEM_DROPPED];

const CHANCE = BALANCE.exclusiveItems.treasureBoxDropChance;
const FELL_AT = { x: 3, y: 1 };
const LANDED = 'dungeon.log.item.throw-landed';
/** The box the floor's Rattata leaves: it remembers who left it (EX-4d). */
const RATTATA_BOX = treasureBoxIdFrom('rattata');
/** Under any chance above 0. */
const WIN = 0;

function body(overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id'>): DungeonEntity {
    return {
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats('Rattata', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

const stops: (() => void)[] = [];
afterEach(() => {
    while (stops.length > 0) stops.pop()!();
    resetGameplayRng();
});

/**
 * The leader, a partner, a fallen foe and one more foe far off, so that the
 * floor is never cleared. `chance` undefined leaves the engine's default.
 */
function floor(options: { chance?: number; fallen?: Partial<DungeonEntity> } = {}) {
    const leader = body({ id: 'player', speciesName: 'Pikachu', isPlayer: true });
    const partner = body({ id: 'ally-1', speciesName: 'Chikorita', position: { x: 2, y: 1 }, isAlly: true });
    const foe = body({ id: 'enemy-0', position: { ...FELL_AT }, ...options.fallen });
    foe.stats.hp = 0;
    const other = body({ id: 'enemy-1', position: { x: 30, y: 30 } });
    const grid = new EntityGrid();
    for (const entity of [leader, partner, foe, other]) grid.add(entity);

    const store = {
        inventory: () => [],
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        dungeonActive: () => true,
        isMpPuppet: () => false,
        currentWeather: () => null,
        turnNumber: () => 1,
        belly: () => 100,
    };
    const placed: { x: number; y: number; itemKey: string }[] = [];
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        {
            getTileStateAt: (x: number, y: number) =>
                placed.some(item => item.x === x && item.y === y) ? { hasItem: { pickedUp: false } } : undefined,
            setItemAt: (x: number, y: number, itemKey: string) => void placed.push({ x, y, itemKey }),
        } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([foe, other]);
    engine.setXpDisabled(true);
    (engine as unknown as { running: boolean }).running = true;
    if (options.chance !== undefined) engine.setTreasureBoxChance(options.chance);

    const drops: Drop[] = [];
    const onDrop = (drop: Drop) => void drops.push(drop);
    EventBus.on(AppEvents.ITEM_DROPPED, onDrop);
    stops.push(() => EventBus.off(AppEvents.ITEM_DROPPED, onDrop));
    const landed = () => store.addMessage.mock.calls.filter(([key]) => key === LANDED).map(([, params]) => params);
    return { engine, leader, partner, foe, placed, drops, landed };
}

/** Hand out these draws in order, then losing ones, and count them all. */
function draws(...values: number[]): { count: () => number } {
    let taken = 0;
    setGameplayRng(() => values[taken++] ?? 0.999);
    return { count: () => taken };
}

const holdCollector = (entity: DungeonEntity) => {
    entity.stats = { ...entity.stats, iqSkills: ['Collector'] };
};

describe('a foe may leave a Treasure Box: the roll', () => {
    it('a winning one lays the box where the foe fell, says so, and is no bag item', async () => {
        const f = floor({ chance: CHANCE });
        const rolled = draws(WIN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(f.placed).toEqual([{ ...FELL_AT, itemKey: RATTATA_BOX }]);
        expect(f.landed()).toEqual([{ item: TREASURE_BOX.name }]);
        // The party hears of it as any floor drop; no `fromBag`, so no co-op
        // refund ever pays it back (#6482), and `spawned`, so it is nobody's
        // goods and every teammate's game lays it (doc 100 §4.8).
        expect(f.drops).toEqual([{ ...FELL_AT, itemKey: RATTATA_BOX, spawned: true }]);
        expect(rolled.count()).toBe(1);
    });

    it('a losing one lays nothing: the draw has to be under the chance', async () => {
        const f = floor({ chance: CHANCE });
        const rolled = draws(CHANCE);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(f.placed).toEqual([]);
        expect(f.landed()).toEqual([]);
        expect(rolled.count()).toBe(1);
    });

    it.each([
        ['the default', undefined],
        ['0', 0],
        ['a negative chance', -1],
        ['NaN', Number.NaN],
        ['Infinity', Number.POSITIVE_INFINITY],
    ])('%s draws nothing at all', async (_what, chance) => {
        const f = floor({ chance });
        const rolled = draws(WIN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(rolled.count()).toBe(0);
        expect(f.placed).toEqual([]);
    });
});

describe('a foe may leave a Treasure Box: the foe it remembers', () => {
    it.each([
        ['Pikachu', 'pikachu'],
        ['Mr. Mime', 'mrmime'],
        // A forme leaves its species' box, as an item for one helps every forme.
        ['Rattata-Alola', 'rattata'],
        // No item is made for a Pokémon this new: the box still says who left it.
        ['Snivy', 'snivy'],
    ])('%s leaves the box of %s, for the same one draw', async (speciesName, foe) => {
        const f = floor({ chance: CHANCE, fallen: { speciesName } });
        const rolled = draws(WIN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(f.placed).toEqual([{ ...FELL_AT, itemKey: treasureBoxIdFrom(foe) }]);
        expect(f.landed()).toEqual([{ item: TREASURE_BOX.name }]);
        expect(rolled.count()).toBe(1);
    });
});

describe('a foe may leave a Treasure Box: whose knockout', () => {
    it("a partner's counts", async () => {
        const f = floor({ chance: 1 });
        draws(WIN);
        await f.engine.defeatEntity(f.foe, f.partner);
        expect(f.placed).toEqual([{ ...FELL_AT, itemKey: RATTATA_BOX }]);
    });

    it.each<[string, DungeonEntity | undefined]>([
        ['nobody (a trap, a status, the weather)', undefined],
        ["a teammate's mirror, who rolls on their own screen", body({ id: 'peer-a', isAlly: true, isRemotePeer: true })],
        ['another foe', body({ id: 'enemy-9' })],
    ])('%s: no box and no draw', async (_who, killer) => {
        const f = floor({ chance: 1 });
        const rolled = draws(WIN);
        await f.engine.defeatEntity(f.foe, killer);
        expect(rolled.count()).toBe(0);
        expect(f.placed).toEqual([]);
    });

    it.each<[string, Partial<DungeonEntity>]>([
        ['a boss', { isBoss: true }],
        ['a decoy', { isDecoy: true }],
        ["a teammate's mirror", { isRemotePeer: true, isAlly: true }],
        ['one of our own', { isAlly: true }],
    ])('%s that falls leaves none, and draws nothing', async (_what, fallen) => {
        const f = floor({ chance: 1, fallen });
        const rolled = draws(WIN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(rolled.count()).toBe(0);
        expect(f.placed).toEqual([]);
    });

    it('a run that ended with the knockout rolls nothing', async () => {
        const f = floor({ chance: 1 });
        (f.engine as unknown as { running: boolean }).running = false;
        const rolled = draws(WIN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(rolled.count()).toBe(0);
        expect(f.placed).toEqual([]);
    });
});

describe('a foe may leave a Treasure Box: beside Collector', () => {
    it('both can land, on different tiles, the Collector box where the foe fell', async () => {
        const f = floor({ chance: CHANCE });
        holdCollector(f.leader);
        // Collector's chance, its pick, then the Treasure Box's.
        const rolled = draws(WIN, WIN, WIN);
        await f.engine.defeatEntity(f.foe, f.leader);
        expect(rolled.count()).toBe(3);
        expect(f.placed.map(item => item.itemKey)).toEqual([COLLECTOR_BOXES[0], RATTATA_BOX]);
        expect(f.placed[0]).toMatchObject(FELL_AT);
        expect(f.placed[1]).not.toMatchObject(FELL_AT);
        expect(f.landed()).toHaveLength(2);
    });

    it("comes after Collector's roll, whose box is the one it was without it", async () => {
        const pickLast = 0.99;
        const collectorBox = async (chance: number) => {
            const f = floor({ chance });
            holdCollector(f.leader);
            draws(WIN, pickLast);
            await f.engine.defeatEntity(f.foe, f.leader);
            return f.placed;
        };
        const without = await collectorBox(0);
        expect(without.map(item => item.itemKey)).toEqual([COLLECTOR_BOXES[COLLECTOR_BOXES.length - 1]]);
        expect(await collectorBox(CHANCE)).toEqual(without);
    });
});
