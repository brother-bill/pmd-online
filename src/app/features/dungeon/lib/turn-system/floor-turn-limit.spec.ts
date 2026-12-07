import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import type { WorldPhaseScope } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import { pushLogKeys } from '../../../../../testing/log-text';

/**
 * The floor has a clock (doc 30 §1.3 / G6) — EoS's floor turn limit and the
 * wind that enforces it.
 *
 * `turnsOnFloor` existed before this and paced reinforcements only, so a
 * floor could be farmed forever: belly was a nuisance you ate through and an
 * Escape Orb was an item you never needed. The limit is what puts a price on
 * lingering, and it ends the run through the EXISTING collapse path — the
 * same `setEndReason('defeat')` + `stop()` a leader faint takes — so the
 * money/item cut, `settleCollapse` and SOS eligibility are unchanged. The
 * one difference is the cause it carries, `'wind'`: a raid kicked out by it
 * settles as a walk-out, never with the faint penalty (owner, dec7
 * 2026-12-06; `raid-kick-settlement.spec.ts`).
 *
 * Everything here drives the SHARED half of the world phase, because that is
 * the floor's clock: in a party it ticks once per round on every client, so
 * the counter needs no replication and only the eject is ordered.
 *
 * Warnings assert on the i18n KEY: the engine resolves through an installed
 * `translate` hook and with none installed a key resolves to itself, which
 * makes "did it use the key" and "did it say the line" one assertion.
 */

const LIMIT = BALANCE.floorTurnLimit;
const WARNINGS = BALANCE.floorWindWarnings;

function makeEngine(opts: { limit?: number; puppet?: boolean } = {}) {
    const messages: string[] = [];
    const banners: string[] = [];
    const endReasons: string[] = [];
    const endCauses: (string | null)[] = [];
    let active = true;
    const store = {
        belly: () => 100,
        depleteBelly: () => undefined,
        tickWeather: () => null,
        turnNumber: () => 1,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        dungeonActive: () => active,
        addMessage: pushLogKeys(messages),
        showFloorBanner: (key: string) => banners.push(key),
        syncEntities: () => undefined,
        setPhase: () => undefined,
        setEndReason: (r: string, _fatal?: unknown, cause?: string | null) => {
            endReasons.push(r);
            endCauses.push(cause ?? null);
        },
        endDungeon: () => (active = false),
    };
    const grid = new EntityGrid();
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
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    (engine as never as { running: boolean }).running = true;
    if (opts.limit !== undefined) engine.setFloorTurnLimit(opts.limit);
    if (opts.puppet) engine.puppetEnemyPhase = () => true;

    const internals = engine as never as {
        processWorldPhase(scope?: WorldPhaseScope): Promise<void>;
    };
    /** One shared world phase — the floor's clock, once. */
    const tick = () => internals.processWorldPhase('shared');
    /** Wind the clock to `turns` already spent, then take one more step. */
    const stepFrom = async (turns: number) => {
        engine.setTurnsOnFloor(turns);
        await tick();
    };
    return {
        engine,
        playerAdapter,
        messages,
        banners,
        endReasons,
        endCauses,
        isActive: () => active,
        tick,
        stepFrom,
    };
}

describe('floor turn limit — the three warnings (doc 30 §1.3)', () => {
    it('prints each warning exactly on its threshold, in the log AND the banner', async () => {
        for (const warning of WARNINGS) {
            const { messages, banners, stepFrom } = makeEngine();
            // The tick that lands ON limit - turnsLeft is the announcing one
            await stepFrom(LIMIT - warning.turnsLeft - 1);
            expect(messages).toContain(warning.key);
            expect(banners).toEqual([warning.key]);
        }
    });

    it('says nothing on the turns either side of a threshold', async () => {
        const { turnsLeft, key } = WARNINGS[0];
        for (const offset of [-2, 0]) {
            const { banners, stepFrom } = makeEngine();
            await stepFrom(LIMIT - turnsLeft + offset);
            expect(banners).not.toContain(key);
        }
    });

    it('a warning is only a warning — the run is still live after the last one', async () => {
        // Was the middle of `e2e/tests/floor-turn-limit.spec.ts`: 50 turns
        // out, the banner is up and the floor goes on. Nothing is settled.
        const { turnsLeft, key } = WARNINGS[WARNINGS.length - 1];
        const { engine, banners, endReasons, isActive, stepFrom } = makeEngine();
        await stepFrom(LIMIT - turnsLeft - 1);
        expect(banners).toEqual([key]);
        expect(endReasons).toEqual([]);
        expect(isActive()).toBe(true);
        expect((engine as never as { running: boolean }).running).toBe(true);
    });

    it('warns once per floor, not once per turn past the threshold', async () => {
        const { turnsLeft, key } = WARNINGS[2];
        const { banners, stepFrom, tick } = makeEngine();
        await stepFrom(LIMIT - turnsLeft - 1);
        expect(banners).toEqual([key]);
        for (let i = 0; i < 5; i++) await tick();
        expect(banners).toEqual([key]);
    });

    it('walks a seeded floor from fresh to the wind and gets all three in order', async () => {
        // A short limit keeps this a real walk rather than 1000 awaits; the
        // thresholds are the shipped ones, so the ordering is the real one.
        const limit = WARNINGS[0].turnsLeft + 4;
        const { banners, endReasons, tick } = makeEngine({ limit });
        for (let i = 0; i < limit; i++) await tick();
        expect(banners).toEqual([
            ...WARNINGS.map(w => w.key),
            'story.dungeon.wind.blew-out',
        ]);
        expect(endReasons).toEqual(['defeat']);
    });
});

describe('floor turn limit — the eject is the EXISTING collapse', () => {
    it('ends the run as a defeat on the limit turn, and stops the engine', async () => {
        const { engine, messages, endReasons, endCauses, isActive, stepFrom } = makeEngine();
        await stepFrom(LIMIT - 1);
        expect(messages).toContain('story.dungeon.wind.blew-out');
        // 'defeat' IS the collapse: the scene's RETURN_TO_HUB branch reads it
        // as outcome 'collapse' (money/item cut, settleCollapse, SOS offer)
        expect(endReasons).toEqual(['defeat']);
        // …marked as the wind's, which is how a raid tells a kick from a faint
        expect(endCauses).toEqual(['wind']);
        expect(isActive()).toBe(false);
        expect((engine as never as { running: boolean }).running).toBe(false);
    });

    it('does not spawn a reinforcement on the turn the wind takes you', async () => {
        // The limit is a multiple of the reinforcement interval on purpose:
        // both would fire on the same tick if the clock check came second.
        const limit = BALANCE.reinforcementIntervalTurns * 4;
        const spawned: string[] = [];
        const { engine, stepFrom } = makeEngine({ limit });
        engine.onReinforcementSpawned = e => spawned.push(e.id);
        await stepFrom(limit - 1);
        expect(spawned).toEqual([]);
    });

    it('ejects once — a second world phase on a stopped engine is inert', async () => {
        const { engine, endReasons, stepFrom } = makeEngine();
        await stepFrom(LIMIT - 1);
        engine.applyWindEject();
        expect(endReasons).toEqual(['defeat']);
    });

    it('a floor with NO clock never ejects — the boss arena and the dojo mat', async () => {
        const { endReasons, banners, stepFrom, tick } = makeEngine({ limit: 0 });
        await stepFrom(LIMIT + 500);
        for (let i = 0; i < 5; i++) await tick();
        expect(endReasons).toEqual([]);
        expect(banners).toEqual([]);
    });

    it('a resume past a shortened limit is ejected rather than ignored', async () => {
        // `remaining` is <= 0 here, never exactly 0 — the eject must not be
        // pinned to equality the way the warnings are
        const { endReasons, stepFrom } = makeEngine({ limit: 100 });
        await stepFrom(400);
        expect(endReasons).toEqual(['defeat']);
    });
});

describe('floor turn limit — the counter across rebuilds and resumes', () => {
    it('a fresh engine starts the floor at zero (this is the floor-advance reset)', () => {
        const { engine } = makeEngine();
        expect(engine.getTurnsOnFloor()).toBe(0);
    });

    it('a fresh engine runs the shipped clock until a floor says otherwise', () => {
        // The boss arena, the dojo mat and the Pit each call setFloorTurnLimit;
        // a regular dungeon floor gets this default. (The browser smoke in
        // `e2e/tests/dungeon-run.spec.ts` reads it back off a real Tiny Woods
        // floor, which is the half that proves the scene did not zero it.)
        const { engine } = makeEngine();
        expect(engine.getFloorTurnLimit()).toBe(BALANCE.floorTurnLimit);
        expect(engine.getFloorTurnLimit()).toBeGreaterThan(0);
    });

    it('setSpawnerContext still restarts the clock when a floor is built', () => {
        const { engine } = makeEngine();
        engine.setTurnsOnFloor(600);
        (
            engine as never as {
                setSpawnerContext(s: unknown, t: unknown, l: unknown, p: unknown): void;
            }
        ).setSpawnerContext({} as never, [] as never, { loadPokemon: () => Promise.resolve(null) } as never, [] as never);
        expect(engine.getTurnsOnFloor()).toBe(0);
    });

    it('a restored counter keeps counting from where the quicksave left it', async () => {
        const { engine, tick } = makeEngine();
        engine.setTurnsOnFloor(940);
        await tick();
        await tick();
        expect(engine.getTurnsOnFloor()).toBe(942);
    });

    it('a resume onto a floor still reaches the warnings it had not passed yet', async () => {
        const { engine, banners, tick } = makeEngine();
        // Parked past "something's stirring" (250 left) and resumed there
        engine.setTurnsOnFloor(LIMIT - WARNINGS[1].turnsLeft - 1);
        await tick();
        expect(banners).toEqual([WARNINGS[1].key]);
    });

    it('a restore is clamped: a corrupt negative count cannot buy extra turns', () => {
        const { engine } = makeEngine();
        engine.setTurnsOnFloor(-500);
        expect(engine.getTurnsOnFloor()).toBe(0);
    });
});

describe('floor turn limit — multiplayer authority (doc 10 §2)', () => {
    it('the host announces the eject BEFORE settling its own collapse', async () => {
        const order: string[] = [];
        const { engine, stepFrom } = makeEngine();
        engine.onFloorWindEject = () => order.push('announced');
        const store = (engine as never as { store: { setEndReason(r: string): void } }).store;
        const settle = store.setEndReason.bind(store);
        store.setEndReason = (r: string) => {
            order.push('settled');
            settle(r);
        };
        await stepFrom(LIMIT - 1);
        expect(order).toEqual(['announced', 'settled']);
    });

    it('a puppet does NOT eject itself — it waits for the host to order it', async () => {
        const announced: string[] = [];
        const { engine, endReasons, isActive, stepFrom } = makeEngine({ puppet: true });
        engine.onFloorWindEject = () => announced.push('announced');
        await stepFrom(LIMIT - 1);
        expect(announced).toEqual([]);
        expect(endReasons).toEqual([]);
        expect(isActive()).toBe(true);
    });

    it('…and settles the same collapse when the host event arrives', async () => {
        const { engine, messages, endReasons, endCauses, isActive, stepFrom } = makeEngine({
            puppet: true,
        });
        await stepFrom(LIMIT - 1);
        engine.applyWindEject();
        expect(messages).toContain('story.dungeon.wind.blew-out');
        // Every member of a party raid is kicked, never fainted, by it.
        expect(endCauses).toEqual(['wind']);
        expect(endReasons).toEqual(['defeat']);
        expect(isActive()).toBe(false);
    });

    it('a puppet still SEES the warnings — they are local flavour, not state', async () => {
        const { banners, stepFrom } = makeEngine({ puppet: true });
        await stepFrom(LIMIT - WARNINGS[2].turnsLeft - 1);
        expect(banners).toEqual([WARNINGS[2].key]);
    });
});

describe('floor turn limit — the dojo is untouched', () => {
    /**
     * A bout is already bounded by `dojoTurnLimitRounds` through the floor
     * host's `checkTurnLimit`, which produces a MATCH RESULT. Layering the
     * wind on top would be a second, different way to lose the same fight —
     * and it would settle a dungeon collapse on a mat that must never write
     * run state at all (`dojo-writes-nothing.spec.ts`).
     */
    it('a mat set to no-clock never warns and never ejects, however long the bout', async () => {
        const { endReasons, banners, messages, stepFrom, tick } = makeEngine({ limit: 0 });
        // Well past every threshold and the limit itself
        await stepFrom(LIMIT * 2);
        for (let i = 0; i < 10; i++) await tick();
        expect(banners).toEqual([]);
        expect(endReasons).toEqual([]);
        expect(messages.filter(m => m.startsWith('story.dungeon.wind'))).toEqual([]);
    });

    it('the dojo shares its no-clock value with the boss arena: 0, not a big number', () => {
        // A "very large limit" would still eject an endless mode eventually.
        // 0 is the off switch, and setFloorTurnLimit(0) is what both pass.
        const { engine } = makeEngine({ limit: 0 });
        expect(engine.getFloorTurnLimit()).toBe(0);
    });
});

describe('the shipped numbers (EoS)', () => {
    it('a regular floor is EoS 1000, and the Pit runs its own shorter clock', () => {
        expect(BALANCE.floorTurnLimit).toBe(1000);
        expect(BALANCE.pitFloorTurnLimit).toBeLessThan(BALANCE.floorTurnLimit);
    });

    it('the warnings are 250/150/50 turns out, in descending order', () => {
        expect(WARNINGS.map(w => w.turnsLeft)).toEqual([250, 150, 50]);
    });

    it('every warning carries its own key, and all of them are story.* keys', () => {
        const keys = WARNINGS.map(w => w.key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const key of keys) expect(key).toMatch(/^story\.dungeon\.wind\./);
    });
});
