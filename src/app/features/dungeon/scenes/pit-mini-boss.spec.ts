import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { entityRef } from '../../../shared/lib/log-line/log-line';
import { pitDungeonLevel, pitEnemyLevel } from '../../../shared/config/pit-config';
import type { SharedEnemyRoster } from '../../multiplayer/lib/enemy-roster';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { TurnEngine } from '../lib/turn-system/turn-engine';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { pitMiniBossId, pitMiniBossItem, pitMiniBossSpecies } from '../lib/pit-mini-boss';
import { PitMiniBoss, type PitMiniBossHost } from './pit-mini-boss';

/**
 * The Pit's mini boss on its floor (`pit-mini-boss.ts`, doc 103 §2 and §6):
 * the stairs, the item, a reload and a party, over a board that only holds
 * bodies. The engine's half of shut stairs is `stairs-offer.spec.ts`.
 */

const POOL = ['Dwebble', 'Litleo', 'Deerling', 'Rattata'];
const SEED = 7;
const FLOOR = 10;
const ID = pitMiniBossId(FLOOR);
const SPECIES = pitMiniBossSpecies(SEED, FLOOR, POOL)!;
const ITEM = pitMiniBossItem({ runSeed: SEED, coatSalt: 3 }, FLOOR, pitDungeonLevel(FLOOR));

class Board {
    bodies: DungeonEntity[] = [];
    stairsGuard?: TurnEngine['stairsGuard'];
    findEnemyBody(id: string) {
        return this.bodies.find(body => body.id === id);
    }
    addEnemy(body: DungeonEntity) {
        this.bodies.push(body);
        return true;
    }
    /** As `defeatEntity`: 0 HP first, off the board once it fainted. */
    fell() {
        const body = this.findEnemyBody(ID)!;
        body.stats.hp = 0;
        return () => void (this.bodies = []);
    }
}

function floor(over: Partial<PitMiniBossHost> = {}) {
    const state = { board: new Board() as Board | undefined, down: false, room: true, roster: null as SharedEnemyRoster | null, crowd: 0, running: true };
    const calls: string[] = [];
    const said: unknown[][] = [];
    const host: PitMiniBossHost = {
        stage: {} as never,
        pokemonLoader: { loadPokemon: async () => ({}) as never },
        board: () => state.board as never,
        floor: () => FLOOR,
        dungeonLevel: () => pitDungeonLevel(FLOOR),
        runSeed: () => SEED,
        coatSalt: () => 3,
        crowd: () => state.crowd,
        partyRoster: () => state.roster,
        pickTile: () => ({ x: 4, y: 5 }),
        running: () => state.running,
        alreadyDown: async () => state.down,
        markDown: () => {
            state.down = true;
            calls.push('mark');
        },
        keepItem: (itemId, qty) => {
            if (state.room) calls.push(`bag:${itemId}x${qty}`);
            return state.room;
        },
        oweItem: (id, itemId, qty) => void calls.push(`owe:${id}:${itemId}x${qty}`),
        park: () => void calls.push('park'),
        say: (...line) => void said.push(line),
        ...over,
    };
    const boss = new PitMiniBoss(host);
    return { state, calls, said, boss, host, guard: () => state.board?.stairsGuard?.() ?? null };
}

const roster = (standing: boolean, defeated: string[] = []): SharedEnemyRoster =>
    ({ hosting: false, enemies: standing ? { [ID]: {} } : {}, defeated }) as unknown as SharedEnemyRoster;

beforeEach(() => {
    const sprite = () => ({ x: 0, y: 0, destroy: vi.fn(), setPosition: vi.fn(), setDepth: vi.fn() });
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(() => ({ sprite: sprite(), shadow: sprite() }) as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('standing it up', () => {
    it('is one of the floor\'s own, three levels up, with half again the HP, by the stairs, and says so', async () => {
        const f = floor();
        await f.boss.arm(POOL);
        const [body] = f.state.board!.bodies;
        const level = pitEnemyLevel(FLOOR) + 3;
        expect(body).toMatchObject({ id: ID, speciesName: SPECIES, position: { x: 4, y: 5 }, isBoss: true, holdsPost: true });
        expect(body.stats.level).toBe(level);
        expect(body.stats.maxHp).toBe(Math.round(createEntityStats(SPECIES, level).maxHp * 1.5));
        expect(body.stats.hp).toBe(body.stats.maxHp);
        expect(f.said).toEqual([['dungeon.log.floor.mini-boss', { name: entityRef('foe', SPECIES) }]]);
        expect(f.boss.foe()).toEqual({ species: SPECIES, level });
        expect(f.guard()).toEqual(entityRef('foe', SPECIES));
    });

    it('counts the crowd once, and builds a copy the roster names with the same HP', async () => {
        const f = floor();
        f.state.crowd = 2;
        await f.boss.arm(POOL);
        const [body] = f.state.board!.bodies;
        expect(f.boss.statsFor(ID, SPECIES, body.stats.level)).toMatchObject({ maxHp: body.stats.maxHp, hp: body.stats.maxHp });
        expect(f.boss.statsFor('enemy-3', SPECIES, 13)).toBeNull();
    });

    it('wears the Substitute rather than leave the stairs open when its art will not load', async () => {
        const f = floor({ stage: { sys: { isActive: () => true }, scene: {} } as never, pokemonLoader: { loadPokemon: async () => undefined } });
        vi.spyOn(performance, 'now').mockReturnValue(0);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const armed = f.boss.arm(POOL);
            await vi.runAllTimersAsync();
            await armed;
        } finally {
            vi.useRealTimers();
        }
        expect(f.state.board!.bodies).toHaveLength(1);
        expect(f.boss.stands()).toBe(true);
    });

    it('stands nobody up, and shuts nothing, on a board that went while its sprite loaded', async () => {
        const f = floor({ pokemonLoader: { loadPokemon: async () => {
            f.state.board = new Board();
            return {} as never;
        } } });
        const left = f.state.board!;
        await f.boss.arm(POOL);
        expect([left.bodies, f.state.board!.bodies]).toEqual([[], []]);
        expect(f.said).toEqual([]);
        expect(f.guard()).toBeNull();
    });
});

describe('its fall, alone', () => {
    it('opens the stairs, and pays once: the mark, the item and then the one save', async () => {
        const f = floor();
        await f.boss.arm(POOL);
        f.boss.poll();
        const removed = f.state.board!.fell();
        // Still fainting: the stairs stay shut a moment longer
        f.boss.poll();
        expect(f.calls).toEqual([]);
        expect(f.guard()).not.toBeNull();
        removed();
        expect(f.guard()).toBeNull();
        f.boss.poll();
        f.boss.poll();
        expect(f.calls).toEqual(['mark', `bag:${ITEM.itemId}x${ITEM.qty}`, 'park']);
        expect(f.said.at(-1)![0]).toBe('story.gift.items.toBag');
    });

    it('with a full bag, the item waits in town under a name of its own', async () => {
        const f = floor();
        f.state.room = false;
        await f.boss.arm(POOL);
        f.state.board!.fell()();
        f.boss.poll();
        expect(f.calls).toEqual(['mark', 'park', `owe:pit-mini:${SEED}:3:${FLOOR}:${ITEM.itemId}x${ITEM.qty}`]);
        expect(f.said.at(-1)![0]).toBe('story.gift.items.owed');
    });

    it('pays nothing into a run the same blow ended, and never saves one', async () => {
        const f = floor();
        await f.boss.arm(POOL);
        f.state.board!.fell()();
        f.state.running = false;
        f.boss.poll();
        expect(f.calls).toEqual([]);
    });

    it('after a reload nobody stands there, the stairs are open and nothing is paid again', async () => {
        const f = floor();
        f.state.down = true;
        await f.boss.arm(POOL);
        f.boss.poll();
        expect(f.state.board!.bodies).toEqual([]);
        expect(f.guard()).toBeNull();
        expect([f.calls, f.said]).toEqual([[], []]);
    });

    it('a rebuild of the floor keeps the body it carried, or the empty tile, and says nothing twice', async () => {
        const f = floor();
        await f.boss.arm(POOL);
        const [carried] = f.state.board!.bodies;
        carried.stats.hp = 5;
        carried.isBoss = false;
        f.state.board = new Board();
        f.state.board.bodies.push(carried);
        await f.boss.arm(POOL, true);
        expect(f.state.board.bodies).toEqual([carried]);
        expect(carried).toMatchObject({ isBoss: true, holdsPost: true });
        expect(carried.stats.hp).toBe(5);
        expect(f.said).toHaveLength(1);
        expect(f.guard()).not.toBeNull();

        f.state.board.fell()();
        f.boss.poll();
        f.state.board = new Board();
        await f.boss.arm(POOL, true);
        expect(f.state.board.bodies).toEqual([]);
        f.boss.poll();
        expect(f.calls.filter(call => call === 'park')).toHaveLength(1);
    });
});

describe('in a party the floor host\'s roster is the word', () => {
    it('pays each player on the floor, whoever landed the last hit', async () => {
        const f = floor();
        await f.boss.arm(POOL);
        f.state.roster = roster(true);
        // Our copy went down first: it is up until the host says so
        f.state.board!.fell()();
        f.boss.poll();
        expect(f.guard()).not.toBeNull();
        expect(f.calls).toEqual([]);
        f.state.roster = roster(false, [ID]);
        f.boss.poll();
        expect(f.calls).toContain('park');
        expect(f.guard()).toBeNull();
    });

    it('somebody who arrives after it fell finds the stairs open and is paid nothing, then or on a resync', async () => {
        const f = floor();
        await f.boss.arm(POOL);
        f.state.roster = roster(false, [ID]);
        f.boss.arrivedLate([ID]);
        f.boss.poll();
        expect(f.guard()).toBeNull();
        // Marked, so a run resumed from their save has it down too
        expect(f.calls).toEqual(['mark', 'park']);
    });

    it('somebody who arrives during the fight is paid when it falls', async () => {
        const f = floor();
        await f.boss.arm(POOL);
        f.boss.arrivedLate(['enemy-1']);
        f.state.roster = roster(false, [ID]);
        f.boss.poll();
        expect(f.calls).toContain('park');
        expect(f.calls.some(call => call.startsWith('bag:'))).toBe(true);
    });

    it('on a floor the host has without one, the stairs are open and nobody is paid', async () => {
        const f = floor();
        await f.boss.arm(POOL);
        f.state.roster = roster(false);
        f.state.board!.fell()();
        f.boss.poll();
        expect(f.guard()).toBeNull();
        expect(f.calls).toEqual([]);
    });
});
