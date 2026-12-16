import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { EnemySpawner } from './enemy-spawner';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pushLogKeys } from '../../../../../testing/log-text';

/**
 * A sprung Monster House holds the leader's next turn until its wave has
 * landed (Discord 2026-12-11, "Where are the Monster Houses"). The wave
 * loads a sprite per member, about 1.8s on a warm CDN, and the loop used to
 * hand the leader the next prompt straight away, so a player could walk out
 * of the room before anything dropped in. The spawner is stubbed with a
 * promise the test settles: what is under test is the hold, not the
 * placement roll.
 */

let spawnSeq = 0;

function fakeEnemy() {
    const id = `enemy-mh${spawnSeq++}`;
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x: 3 + spawnSeq, y: 3 },
        direction: 'down' as const,
        stats: createEntityStats('Rattata', 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        destroy: () => undefined,
        // Its turns in the run loop: it waits, which is all the loop needs.
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
    };
}

function makeEngine(opts: { hosting?: boolean } = {}) {
    const store = {
        belly: () => 100,
        turnNumber: () => 1,
        dungeonActive: () => true,
        addMessage: pushLogKeys([]),
        syncEntities: () => undefined,
    };
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        lockInput: () => undefined,
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    (engine as never as { running: boolean }).running = true;
    (
        engine as never as {
            setSpawnerContext(s: unknown, t: unknown, l: unknown, p: unknown): void;
        }
    ).setSpawnerContext({}, [], { loadPokemon: () => Promise.resolve(null) }, [{ id: '0019', name: 'Rattata' }]);
    if (opts.hosting !== undefined) engine.puppetEnemyPhase = () => opts.hosting !== true;
    const spawned: string[] = [];
    engine.onReinforcementSpawned = enemy => spawned.push(enemy.id);
    const waitForHouseWave = () =>
        (engine as never as { waitForHouseWave(): Promise<void> }).waitForHouseWave();
    return { engine, spawned, waitForHouseWave };
}

/** A promise the test resolves or rejects by hand. */
function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

/** Whether `promise` has settled once every pending callback has run. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
    let done = false;
    void promise.then(
        () => (done = true),
        () => (done = true),
    );
    await vi.advanceTimersByTimeAsync(0);
    return done;
}

const HOUSE = [{ x: 4, y: 4 }, { x: 5, y: 4 }];

describe('a sprung Monster House holds the next turn until its wave lands', () => {
    let load: ReturnType<typeof deferred<ReturnType<typeof fakeEnemy>[]>>;
    let spawnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        vi.useFakeTimers();
        spawnSeq = 0;
        load = deferred();
        spawnSpy = vi
            .spyOn(EnemySpawner, 'spawnMonsterHouseWave')
            .mockImplementation(() => load.promise as never);
    });

    afterEach(() => {
        spawnSpy.mockRestore();
        vi.useRealTimers();
    });

    it('holds while the sprites load, and lets go the moment the wave is on the floor', async () => {
        const { engine, spawned, waitForHouseWave } = makeEngine();
        const spring = engine.springMonsterHouseWave(HOUSE);
        // The spawner is called at the trigger, not after a wait, so its
        // draws come off the stream where they always did.
        expect(spawnSpy).toHaveBeenCalledTimes(1);
        expect(engine.houseWaveLoading()).toBe(true);

        const hold = waitForHouseWave();
        expect(await settled(hold)).toBe(false);

        load.resolve([fakeEnemy(), fakeEnemy()]);
        await spring;
        expect(await settled(hold)).toBe(true);
        // Registered before the hold lets go: the leader's next turn sees them.
        expect(spawned).toEqual(['enemy-mh0', 'enemy-mh1']);
        expect(engine.getAllEnemies().map(enemy => enemy.id)).toEqual(['enemy-mh0', 'enemy-mh1']);
        expect(engine.houseWaveLoading()).toBe(false);
    });

    it('a stalled load costs at most the bound, never the run', async () => {
        const { engine, waitForHouseWave } = makeEngine();
        void engine.springMonsterHouseWave(HOUSE);
        const hold = waitForHouseWave();
        await vi.advanceTimersByTimeAsync(BALANCE.monsterHouseWaveHoldMs - 1);
        expect(await settled(hold)).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(await settled(hold)).toBe(true);
    });

    it('a failed load holds nothing and leaves no hold behind', async () => {
        const { engine, waitForHouseWave } = makeEngine();
        const spring = engine.springMonsterHouseWave(HOUSE);
        const hold = waitForHouseWave();
        load.reject(new Error('sprite load failed'));
        await expect(spring).rejects.toThrow('sprite load failed');
        expect(await settled(hold)).toBe(true);
        expect(engine.houseWaveLoading()).toBe(false);
    });

    it('a party puppet pours nothing and so holds nothing: its wave comes from the host', async () => {
        const { engine } = makeEngine({ hosting: false });
        await engine.springMonsterHouseWave(HOUSE);
        expect(spawnSpy).not.toHaveBeenCalled();
        expect(engine.houseWaveLoading()).toBe(false);
    });

    it('the host holds its own turn exactly as solo does', async () => {
        const { engine, waitForHouseWave } = makeEngine({ hosting: true });
        const spring = engine.springMonsterHouseWave(HOUSE);
        expect(engine.houseWaveLoading()).toBe(true);
        const hold = waitForHouseWave();
        expect(await settled(hold)).toBe(false);
        load.resolve([fakeEnemy()]);
        await spring;
        expect(await settled(hold)).toBe(true);
    });
});

/**
 * The same hold in the real run loop (the `player-phase-hook.spec.ts`
 * fixture: only input, animation and rendering are fake). The leader's turn
 * 0 springs the house; turn 1's prompt must wait for the wave.
 */
describe('the run loop: the next prompt waits for the wave', () => {
    let load: ReturnType<typeof deferred<ReturnType<typeof fakeEnemy>[]>>;
    let spawnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        vi.useFakeTimers();
        spawnSeq = 0;
        load = deferred();
        spawnSpy = vi
            .spyOn(EnemySpawner, 'spawnMonsterHouseWave')
            .mockImplementation(() => load.promise as never);
    });

    afterEach(() => {
        spawnSpy.mockRestore();
        vi.useRealTimers();
    });

    function loopFixture(rounds: number) {
        let turns = 0;
        const prompts: number[] = [];
        const store = {
            dungeonActive: () => turns < rounds,
            turnNumber: () => turns,
            advanceTurn: () => {
                turns++;
            },
            belly: () => 100,
            depleteBelly: () => undefined,
            currentWeather: () => null,
            tickWeather: vi.fn(() => null),
            inventory: () => [],
            setMaxBelly: vi.fn(),
            markExplored: vi.fn(),
            setMinimapPois: vi.fn(),
            syncEntities: vi.fn(),
            setPhase: vi.fn(),
            addMessage: pushLogKeys([]),
        };
        const player = {
            id: 'player',
            speciesName: 'Charmander',
            pokemonId: '0004',
            position: { x: 1, y: 1 },
            direction: 'down' as const,
            stats: createEntityStats('Charmander', 5),
            moves: ['Scratch'],
            isPlayer: true,
            isAlly: false,
            statuses: [] as { type: string; turnsLeft: number }[],
            setConfusionRedirect: vi.fn(),
            waitForAction: () => {
                prompts.push(turns);
                // Turn 0's step lands in the house: the scene's handler
                // springs it, exactly as `springMonsterHouse` does.
                if (turns === 0) void engine.springMonsterHouseWave(HOUSE);
                return Promise.resolve({ type: 'wait' as const });
            },
            executeAction: () => Promise.resolve(),
            tickIdleWait: () => false,
            lockInput: vi.fn(),
        };
        const engine = new TurnEngine(
            store as never,
            new EntityGrid(),
            { getTileAt: () => null } as never,
            player as never,
            {
                getStairLocations: () => [],
                getItemLocations: () => [],
                getTrapLocations: () => [],
                getBuriedItemLocations: () => [],
            } as never,
        );
        (
            engine as never as {
                setSpawnerContext(s: unknown, t: unknown, l: unknown, p: unknown): void;
            }
        ).setSpawnerContext({}, [], { loadPokemon: () => Promise.resolve(null) }, [{ id: '0019', name: 'Rattata' }]);
        vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
        vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
        return { engine, prompts };
    }

    it('turn 1 is not prompted until the wave has landed, and then the wave is on the board', async () => {
        const { engine, prompts } = loopFixture(2);
        const run = engine.run();
        await vi.advanceTimersByTimeAsync(0);
        expect(prompts).toEqual([0]);
        await vi.advanceTimersByTimeAsync(BALANCE.monsterHouseWaveHoldMs - 1);
        expect(prompts).toEqual([0]);

        load.resolve([fakeEnemy()]);
        await vi.advanceTimersByTimeAsync(0);
        expect(prompts).toEqual([0, 1]);
        expect(engine.getAllEnemies().map(enemy => enemy.id)).toEqual(['enemy-mh0']);
        await run;
    });

    it('a load that never lands lets turn 1 go at the bound', async () => {
        const { engine, prompts } = loopFixture(2);
        const run = engine.run();
        await vi.advanceTimersByTimeAsync(BALANCE.monsterHouseWaveHoldMs - 1);
        expect(prompts).toEqual([0]);
        await vi.advanceTimersByTimeAsync(1);
        expect(prompts).toEqual([0, 1]);
        await run;
    });
});
