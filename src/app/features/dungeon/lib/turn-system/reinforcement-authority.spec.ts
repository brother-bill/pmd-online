import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import type { WorldPhaseScope } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { EnemySpawner } from './enemy-spawner';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pushLogKeys } from '../../../../../testing/log-text';

/**
 * Who spawns reinforcements in a party (doc 10 §2): the floor's authority,
 * and ONLY the authority — a puppet mirrors the host's `enemyReinforced`
 * announcement instead of rolling its own.
 *
 * That used to be decided twice: a `suppressReinforcements` boolean the scene
 * stamped ONCE at floor build (`!isHosting()`), and the live `isPuppet()`.
 * Both had to say "authority". A peer promoted to host mid-floor had
 * `isPuppet()` flip to false but kept the stale boolean, so the new host
 * never spawned again until the next floor — and, since puppets wait on the
 * host, nobody on the floor did. The boolean is gone; this pins the live
 * check in both directions, and solo play (no `puppetEnemyPhase` at all).
 *
 * The spawner itself is spied: what's under test is the gate, not the
 * placement roll, and a real spawn needs a loader and a Phaser scene.
 */

const INTERVAL = BALANCE.reinforcementIntervalTurns;

let spawnSeq = 0;

function fakeEnemy() {
    const id = `enemy-r${spawnSeq++}`;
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
    };
}

/**
 * `hosting` undefined = solo (no `puppetEnemyPhase` installed, exactly as a
 * solo floor leaves it); otherwise the scene's own callback,
 * `() => !floorSync.isHosting()`, over a flag the test can flip mid-floor.
 */
function makeEngine(opts: { hosting?: boolean } = {}) {
    const messages: string[] = [];
    const store = {
        belly: () => 100,
        depleteBelly: () => undefined,
        tickWeather: () => null,
        turnNumber: () => 1,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        dungeonActive: () => true,
        addMessage: pushLogKeys(messages),
        showFloorBanner: () => undefined,
        syncEntities: () => undefined,
        setEndReason: () => undefined,
        endDungeon: () => undefined,
    };
    const playerStats = createEntityStats('Pikachu', 10);
    playerStats.hp = 30;
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: playerStats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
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
    // Floor build: a spawner context, so the only thing left between the
    // interval and a spawn is authority. (No clock: the wind is not the
    // subject here.)
    (
        engine as never as {
            setSpawnerContext(s: unknown, t: unknown, l: unknown, p: unknown): void;
        }
    ).setSpawnerContext(
        {},
        [],
        { loadPokemon: () => Promise.resolve(null) },
        [{ id: '0019', name: 'Rattata' }],
    );
    engine.setFloorTurnLimit(0);

    const role = { hosting: opts.hosting };
    if (opts.hosting !== undefined) engine.puppetEnemyPhase = () => role.hosting !== true;

    const spawned: string[] = [];
    engine.onReinforcementSpawned = e => spawned.push(e.id);

    const internals = engine as never as {
        processWorldPhase(scope?: WorldPhaseScope): Promise<void>;
    };
    /** Wind the floor clock to `turns` spent, then take one more step. */
    const stepFrom = async (turns: number) => {
        engine.setTurnsOnFloor(turns);
        await internals.processWorldPhase('shared');
    };
    /** The step that lands ON the next reinforcement tick from `turns`. */
    const stepOntoInterval = (turns: number) =>
        stepFrom(Math.floor(turns / INTERVAL + 1) * INTERVAL - 1);

    return { engine, role, spawned, messages, stepFrom, stepOntoInterval };
}

describe('reinforcements — only the floor authority spawns, read live (doc 10 §2)', () => {
    let spawnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        spawnSeq = 0;
        spawnSpy = vi
            .spyOn(EnemySpawner, 'spawnSingleEnemy')
            .mockImplementation(() => Promise.resolve(fakeEnemy() as never));
    });

    afterEach(() => {
        spawnSpy.mockRestore();
    });

    it('solo: spawns on the interval, and not on the turns either side of it', async () => {
        const { spawned, messages, stepFrom } = makeEngine();
        await stepFrom(INTERVAL - 2);
        expect(spawned).toEqual([]);
        await stepFrom(INTERVAL - 1);
        expect(spawned).toEqual(['enemy-r0']);
        expect(messages).toContain('dungeon.log.floor.reinforcement');
        await stepFrom(INTERVAL);
        expect(spawned).toHaveLength(1);
    });

    it('the original host spawns on the interval, exactly as solo does', async () => {
        const { spawned, stepFrom } = makeEngine({ hosting: true });
        await stepFrom(INTERVAL - 1);
        expect(spawned).toEqual(['enemy-r0']);
        await stepFrom(2 * INTERVAL - 1);
        expect(spawned).toHaveLength(2);
    });

    it('a puppet never spawns its own — it waits for the host announcement', async () => {
        const { spawned, stepFrom } = makeEngine({ hosting: false });
        for (const k of [1, 2, 3]) await stepFrom(k * INTERVAL - 1);
        expect(spawned).toEqual([]);
        expect(spawnSpy).not.toHaveBeenCalled();
    });

    it('a peer promoted to host mid-floor spawns on the next interval', async () => {
        const { role, spawned, stepFrom, stepOntoInterval } = makeEngine({ hosting: false });
        await stepFrom(INTERVAL - 1);
        expect(spawned).toEqual([]);

        // The host left; floorSync hands authority to us between turns.
        role.hosting = true;
        await stepOntoInterval(INTERVAL + 10);
        expect(spawned).toEqual(['enemy-r0']);
        await stepOntoInterval(2 * INTERVAL + 10);
        expect(spawned).toHaveLength(2);
    });

    it('a host demoted mid-floor stops spawning on the next interval', async () => {
        const { role, spawned, stepFrom, stepOntoInterval } = makeEngine({ hosting: true });
        await stepFrom(INTERVAL - 1);
        expect(spawned).toEqual(['enemy-r0']);

        role.hosting = false;
        await stepOntoInterval(INTERVAL + 10);
        await stepOntoInterval(2 * INTERVAL + 10);
        expect(spawned).toEqual(['enemy-r0']);
        expect(spawnSpy).toHaveBeenCalledTimes(1);
    });

    it('the engine no longer carries a boot-time suppression flag', () => {
        // The stale copy of authority this spec exists to keep dead.
        const { engine } = makeEngine({ hosting: true });
        expect('suppressReinforcements' in engine).toBe(false);
    });
});
