import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { setGameplayRng, resetGameplayRng } from '../../../../shared/lib/util/rng';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { createEntityStats } from './entity-stats-factory';

/**
 * A shiny always asks to join (owner, 2026-12-06, #5810): the wild recruit
 * roll is skipped for a shiny, so dying and being rescued on the same seed
 * is no longer how a shiny gets a second chance. The DRAW is still spent,
 * so the gameplay stream after the KO is the one it always was.
 */

interface Candidate {
    species: string;
    level: number;
    moves: string[];
    position: { x: number; y: number };
    shiny?: boolean;
    coat?: { floor: number; draw: number };
}

function makeEngine(room?: boolean) {
    const store = {
        floorNumber: () => 1,
        turnNumber: () => 1,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
    };
    const playerAdapter = {
        id: 'player',
        speciesName: 'Piplup',
        pokemonId: '0393',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Piplup', 5),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: true,
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => ({ type: 1 }) } as never,
        playerAdapter as never,
        { getTileStateAt: () => null, isShopTileAt: () => false, getStairLocations: () => [] } as never,
    );
    const offered: Candidate[] = [];
    const internals = engine as unknown as {
        running: boolean;
        onlyShiniesJoin: boolean;
        plainWildsMayJoin: () => boolean;
        onWildRecruit?: (c: Candidate) => Promise<'party' | 'storage' | null>;
        hasRecruitRoom?: () => Promise<boolean>;
        tryWildRecruit(candidate: Candidate): Promise<void>;
    };
    internals.running = true;
    internals.onWildRecruit = c => {
        offered.push(c);
        return Promise.resolve(null);
    };
    const hasRecruitRoom = vi.fn(async () => room === true);
    if (room !== undefined) internals.hasRecruitRoom = hasRecruitRoom;
    const logged = () => store.addMessage.mock.calls.map(call => (call[0] as { key?: string }).key ?? call[0]);
    return { engine: internals, recruit: (c: Candidate) => internals.tryWildRecruit(c), offered, store, logged, hasRecruitRoom };
}

/** Every draw is just under 1, so no chance below 100% passes; counts the draws. */
function worstStream(): { draws: () => number } {
    let n = 0;
    setGameplayRng(() => {
        n++;
        return 1 - 2 ** -32;
    });
    return { draws: () => n };
}

const ZUBAT: Candidate = { species: 'Zubat', level: 5, moves: ['Tackle'], position: { x: 4, y: 1 } };

describe('wild recruit: a shiny always asks (#5810)', () => {
    afterEach(() => resetGameplayRng());

    it('a plain wild on the worst draw does not ask', async () => {
        const { recruit, offered } = makeEngine();
        const stream = worstStream();
        await recruit(ZUBAT);
        expect(offered).toEqual([]);
        expect(stream.draws()).toBe(1);
    });

    it('a shiny on the same draw asks, with the shiny line, and spends the same one draw', async () => {
        const { recruit, offered, store } = makeEngine();
        const stream = worstStream();
        await recruit({ ...ZUBAT, shiny: true });
        expect(offered.map(c => c.species)).toEqual(['Zubat']);
        expect(offered[0].shiny).toBe(true);
        expect(stream.draws()).toBe(1);
        const keys = store.addMessage.mock.calls.map(call => (call[0] as { key?: string }).key ?? call[0]);
        expect(keys).toContain('dungeon.log.recruit.offer-shiny');
    });

    it('a shiny of a species whose chance is zero still asks', async () => {
        const crobat: Candidate = { species: 'Crobat', level: 40, moves: ['Tackle'], position: { x: 4, y: 1 } };
        // An evolved form starts below zero: a Lv 5 leader with no bonus is
        // refused even on the best draw, so the chance here is 0
        const plain = makeEngine();
        setGameplayRng(() => 0);
        await plain.recruit(crobat);
        expect(plain.offered).toEqual([]);

        const shiny = makeEngine();
        worstStream();
        await shiny.recruit({ ...crobat, shiny: true });
        expect(shiny.offered.map(c => c.species)).toEqual(['Crobat']);
    });
});

/**
 * A full roster (doc 93 §5.3): nobody "wants to join". The scene is still
 * told, because it says what became of the wild, and the draw is spent once
 * and in the same place as with room.
 */
describe('wild recruit at the roster cap', () => {
    afterEach(() => resetGameplayRng());

    /** Every draw passes; counts the draws. */
    function bestStream(): { draws: () => number } {
        let n = 0;
        setGameplayRng(() => {
            n++;
            return 0;
        });
        return { draws: () => n };
    }

    it.each([false, true])('logs no offer line, spends one draw and still tells the scene (shiny: %s)', async shiny => {
        const { recruit, offered, logged } = makeEngine(false);
        const stream = bestStream();
        await recruit({ ...ZUBAT, shiny });
        expect(logged()).toEqual([]);
        expect(stream.draws()).toBe(1);
        expect(offered).toEqual([{ ...ZUBAT, shiny }]);
    });

    it.each([
        [false, 'dungeon.log.recruit.offer'],
        [true, 'dungeon.log.recruit.offer-shiny'],
    ])('with room the line comes as before, for the same one draw (shiny: %s)', async (shiny, line) => {
        const { recruit, offered, logged } = makeEngine(true);
        const stream = bestStream();
        await recruit({ ...ZUBAT, shiny });
        expect(logged()).toEqual([line]);
        expect(stream.draws()).toBe(1);
        expect(offered).toHaveLength(1);
    });

    it('a roll that fails never asks about room', async () => {
        const { recruit, offered, hasRecruitRoom } = makeEngine(false);
        const stream = worstStream();
        await recruit(ZUBAT);
        expect(stream.draws()).toBe(1);
        expect(hasRecruitRoom).not.toHaveBeenCalled();
        expect(offered).toEqual([]);
    });
});

/** The Team page's New recruits switch (owner, 2026-12-30; doc 03 §3). */
describe('wild recruits switched off', () => {
    afterEach(() => resetGameplayRng());

    /** One knockout on a stream that always reads `value`: who asked, what was logged, how many draws. */
    async function knockout(on: boolean, candidate: Candidate, value: number) {
        const { engine, recruit, offered, logged, hasRecruitRoom } = makeEngine(true);
        engine.plainWildsMayJoin = () => on;
        let draws = 0;
        setGameplayRng(() => {
            draws++;
            return value;
        });
        await recruit(candidate);
        return { asked: offered.length, logged: logged(), draws, roomAsked: hasRecruitRoom.mock.calls.length };
    }

    it('a plain wild that would have joined does not ask, in silence, for the same one draw', async () => {
        expect(await knockout(true, ZUBAT, 0)).toMatchObject({ asked: 1, draws: 1 });
        expect(await knockout(false, ZUBAT, 0)).toEqual({ asked: 0, logged: [], draws: 1, roomAsked: 0 });
    });

    it('a plain wild that would not have joined draws the same too', async () => {
        const worst = 1 - 2 ** -32;
        expect(await knockout(false, ZUBAT, worst)).toEqual(await knockout(true, ZUBAT, worst));
    });

    it('a shiny still asks, exactly as with the switch on', async () => {
        const shiny = { ...ZUBAT, shiny: true };
        const off = await knockout(false, shiny, 0);
        expect(off).toEqual(await knockout(true, shiny, 0));
        expect(off).toMatchObject({ asked: 1, logged: ['dungeon.log.recruit.offer-shiny'], draws: 1 });
    });
});

/** The Pit (owner, 2026-12-25; doc 03 §3). */
describe('where only shinies join', () => {
    afterEach(() => resetGameplayRng());

    it('a plain wild never asks, and a shiny the floor rolled always does, with no draw for either', async () => {
        const { engine, recruit, offered, logged } = makeEngine();
        engine.onlyShiniesJoin = true;
        let draws = 0;
        setGameplayRng(() => {
            draws++;
            return 0;
        });
        await recruit(ZUBAT);
        expect(offered).toEqual([]);
        const shiny = { ...ZUBAT, shiny: true, coat: { floor: 12, draw: 3 } };
        await recruit(shiny);
        expect(offered).toEqual([shiny]);
        expect(logged()).toEqual(['dungeon.log.recruit.offer-shiny']);
        expect(draws).toBe(0);
    });

    it('the purple Kecleon, shiny by design and rolled by no floor, does not ask', async () => {
        const { engine, recruit, offered } = makeEngine();
        engine.onlyShiniesJoin = true;
        await recruit({ ...ZUBAT, species: 'Kecleon', shiny: true });
        expect(offered).toEqual([]);
    });
});
