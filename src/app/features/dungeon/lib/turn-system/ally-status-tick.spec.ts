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
import { hasStatus } from './status-engine';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Allies tick their status conditions (doc 30 §1.1, ticket "Allies never tick
 * status conditions").
 *
 * Until 2026-09-21 `processSharedWorldPhase` ticked the leader and the
 * enemies and NOTHING ticked the party: an ally's poison never hurt it, an
 * enemy's Leech Seed on your partner drained nothing, and a timed status on
 * an ally never ran out. Sleep/paralysis/confusion only looked right because
 * those gate the ACTION, which the ally phase already asked about.
 *
 * Two rules this file exists to hold:
 *  1. The party ticks on the OWNER'S PERSONAL clock, never the floor's
 *     shared one (doc 10 §3) — an ally ages when its owner acts.
 *  2. The tick is owner-authoritative: a remote-peer mirror is never ticked
 *     here, so the same poison is never rolled on two clients.
 *
 * Numbers come from BALANCE, never from literals, so retuning a knob can't
 * quietly make a rule stop being tested.
 */

const POISON = BALANCE.statusDot.poison;

/**
 * The ticks of 1..`ticks` a poison beat lands on (`statusDot`: the first on
 * `firstTurn`, then every `everyTurns`), written out from the rule rather
 * than asked of the engine.
 */
function beatTicks(rule: { everyTurns: number; firstTurn: number }, ticks: number): number[] {
    const beats: number[] = [];
    for (let t = rule.firstTurn; t <= ticks; t += rule.everyTurns) beats.push(t);
    return beats;
}

function makeEngine(opts: { inventory?: { itemKey: string; count: number }[] } = {}) {
    const messages: string[] = [];
    // Mutable so a test can put a sky over the floor mid-run; the ally tick
    // hands the engine itself to StatusEngine as the tick env, so anything
    // the env can ask (the weather, for Hydration) has to be reachable here.
    let weather: string | null = null;
    const store = {
        belly: () => 100,
        depleteBelly: () => undefined,
        tickWeather: () => null,
        floorNumber: () => 1,
        turnNumber: () => 1,
        currentWeather: () => weather,
        inventory: () => opts.inventory ?? [],
        removeFromInventory: vi.fn(),
        allyTacticFor: () => 'normal' as const,
        dungeonActive: () => true,
        addMessage: pushLog(messages),
        showFloorBanner: () => undefined,
        syncEntities: () => undefined,
        setPhase: () => undefined,
        setEndReason: () => undefined,
        endDungeon: () => undefined,
        addDamageTrace: () => undefined,
    };
    const grid = new EntityGrid();
    const playerStats = createEntityStats('Pikachu', 20);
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

    const internals = engine as never as {
        processWorldPhase(scope?: WorldPhaseScope): Promise<void>;
    };
    return {
        engine,
        grid,
        store,
        messages,
        playerAdapter,
        /** The owner's own upkeep — belly, the party's statuses, regen. */
        personalPhase: () => internals.processWorldPhase('personal'),
        /** The floor's clock — enemies, weather, reinforcements. */
        sharedPhase: () => internals.processWorldPhase('shared'),
        setWeather: (sky: string | null) => void (weather = sky),
    };
}

function makeAlly(
    overrides: Partial<DungeonEntity> & { id?: string; x?: number } = {},
): DungeonEntity {
    const { x = 2, id = 'ally-1', ...rest } = overrides;
    return {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x, y: 1 },
        direction: 'down',
        stats: createEntityStats('Bulbasaur', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...rest,
    } as DungeonEntity;
}

function makeEnemy(id = 'enemy-1', x = 3): DungeonEntity {
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x, y: 1 },
        direction: 'left',
        stats: createEntityStats('Rattata', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as DungeonEntity;
}

/** Run the personal phase until the ally's DoT beat lands. */
async function tickTo(beat: number, personalPhase: () => Promise<void>): Promise<void> {
    for (let i = 0; i < beat; i++) await personalPhase();
}

describe('ally status ticks — damage over time', () => {
    it('hurts a poisoned ally on its DoT beat, on the personal clock', async () => {
        const { grid, personalPhase, messages } = makeEngine();
        const ally = makeAlly();
        grid.add(ally);
        ally.statuses = [{ type: 'poison', turnsLeft: -1 }];
        const start = ally.stats.hp;

        // Nothing before the first beat; the table's cadence is the ally's too.
        await tickTo(POISON.firstTurn - 1, personalPhase);
        expect(ally.stats.hp).toBe(start);

        await personalPhase();
        expect(ally.stats.hp).toBe(start - POISON.damage);
        expect(messages.some(m => m.includes('poison hurt Bulbasaur'))).toBe(true);

        // Quiet for a whole period after it...
        await tickTo(POISON.everyTurns - 1, personalPhase);
        expect(ally.stats.hp).toBe(start - POISON.damage);

        // ...and then it keeps going, exactly like the leader's.
        await personalPhase();
        expect(ally.stats.hp).toBe(start - POISON.damage * 2);
    });

    for (const type of ['poison', 'badPoison'] as const) {
        it(`${type} over 20 personal ticks costs an ally what BALANCE says`, async () => {
            const rule = BALANCE.statusDot[type];
            const { grid, personalPhase, sharedPhase } = makeEngine();
            const ally = makeAlly();
            grid.add(ally);
            ally.stats.hp = ally.stats.maxHp = 500;
            ally.statuses = [{ type, turnsLeft: -1 }];

            // The floor's clock never moves it: the party ages on its owner's.
            for (let i = 0; i < 20; i++) await sharedPhase();
            expect(ally.stats.hp).toBe(500);

            const hits: number[] = [];
            for (let t = 1; t <= 20; t++) {
                const before = ally.stats.hp;
                await personalPhase();
                if (ally.stats.hp < before) hits.push(t);
            }
            const beats = beatTicks(rule, 20);
            expect(hits).toEqual(beats);
            expect(ally.stats.hp).toBe(500 - beats.length * rule.damage);
        });
    }

    it('burns an ally too, and leaves the leader on its own schedule', async () => {
        const { grid, personalPhase, playerAdapter } = makeEngine();
        const ally = makeAlly();
        grid.add(ally);
        ally.statuses = [{ type: 'burn', turnsLeft: -1 }];
        const allyStart = ally.stats.hp;
        const leaderStart = playerAdapter.stats.hp;

        // EoS's first burn beat is at the end of the next turn (`firstTurn: 1`).
        await tickTo(BALANCE.statusDot.burn.firstTurn, personalPhase);
        expect(ally.stats.hp).toBe(allyStart - BALANCE.statusDot.burn.damage);
        expect(playerAdapter.stats.hp).toBe(leaderStart); // unstatused, untouched
    });

    it('expires a timed status on an ally, and says so', async () => {
        const { grid, personalPhase, messages } = makeEngine();
        const ally = makeAlly();
        grid.add(ally);
        ally.statuses = [{ type: 'sleep', turnsLeft: 2 }];

        await personalPhase();
        expect(ally.statuses[0].turnsLeft).toBe(1);
        await personalPhase();

        expect(hasStatus(ally, 'sleep')).toBe(false);
        expect(messages.some(m => m.includes('Bulbasaur') && m.includes('woke up'))).toBe(true);
    });
});

describe('ally status ticks — the sourced states', () => {
    it('drains a Leech-Seeded ally into the seeder standing next to it', async () => {
        const { engine, grid, personalPhase } = makeEngine();
        const ally = makeAlly();
        const seeder = makeEnemy('seeder', 3);
        grid.add(ally);
        grid.add(seeder);
        engine.addEnemy(seeder);
        seeder.stats.hp = seeder.stats.maxHp - BALANCE.leechSeedDamage;

        ally.statuses = [
            { type: 'leechSeed', turnsLeft: -1, data: { sourceId: 'seeder' } },
        ];
        const allyStart = ally.stats.hp;
        const seederStart = seeder.stats.hp;

        await tickTo(BALANCE.leechSeedEveryTurns, personalPhase);

        expect(ally.stats.hp).toBe(allyStart - BALANCE.leechSeedDamage);
        // Conservation: what left the ally arrived on the seeder.
        expect(seeder.stats.hp).toBe(seederStart + BALANCE.leechSeedDamage);
    });

    it('frees a bound ally the moment its binder walks away', async () => {
        const { engine, grid, personalPhase } = makeEngine();
        const ally = makeAlly();
        const binder = makeEnemy('binder', 3);
        grid.add(ally);
        grid.add(binder);
        engine.addEnemy(binder);

        ally.statuses = [
            { type: 'immobilized', turnsLeft: 10, data: { sourceId: 'binder' } },
        ];
        // A big body, so the squeeze is the share of max HP, not the floor.
        ally.stats.hp = ally.stats.maxHp = 480;
        const squeeze = Math.floor(480 * BALANCE.bindMaxHpFraction);
        expect(squeeze).toBeGreaterThan(BALANCE.bindMinDamage);

        await tickTo(BALANCE.bindEveryTurns, personalPhase);
        expect(ally.stats.hp).toBe(480 - squeeze);

        binder.position = { x: 9, y: 9 };
        await personalPhase();
        expect(hasStatus(ally, 'immobilized')).toBe(false);
    });
});

describe('ally status ticks — a faint routes through the ally-defeat path', () => {
    it('asks for the Reviver Seed, and a yes puts the partner back on its feet', async () => {
        const { engine, grid, store, personalPhase, messages } = makeEngine({
            inventory: [{ itemKey: 'reviver_seed', count: 1 }],
        });
        const ally = makeAlly();
        grid.add(ally);
        ally.statuses = [{ type: 'poison', turnsLeft: -1 }];
        ally.stats.hp = POISON.damage; // this beat is lethal

        const asked: string[] = [];
        engine.onConfirmAllyRevive = async fallen => {
            asked.push(fallen.id);
            return true;
        };

        await tickTo(POISON.everyTurns, personalPhase);

        expect(asked).toEqual(['ally-1']);
        expect(store.removeFromInventory).toHaveBeenCalledWith('reviver_seed', 1, { used: true });
        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        // Revived, so it stays on the board — and the seed cleared the poison.
        expect(grid.getById('ally-1')).toBe(ally);
        expect(hasStatus(ally, 'poison')).toBe(false);
        expect(messages.some(m => m.includes('fainted!'))).toBe(true);
    });

    it('leaves the field when there is no seed — one death path, not a new one', async () => {
        const { grid, personalPhase, messages } = makeEngine();
        const ally = makeAlly();
        let fainted = 0;
        ally.playFaint = () => {
            fainted++;
            return Promise.resolve();
        };
        grid.add(ally);
        ally.statuses = [{ type: 'poison', turnsLeft: -1 }];
        ally.stats.hp = POISON.damage;

        await tickTo(POISON.everyTurns, personalPhase);

        expect(ally.stats.hp).toBe(0);
        expect(fainted).toBe(1);
        expect(grid.getById('ally-1')).toBeUndefined();
        expect(messages.some(m => m === 'Bulbasaur fainted!')).toBe(true);

        // A fallen ally is not ticked again on the next beat.
        await tickTo(POISON.everyTurns, personalPhase);
        expect(messages.filter(m => m === 'Bulbasaur fainted!')).toHaveLength(1);
    });
});

describe('ally status ticks — the two clocks and MP authority', () => {
    it('does not tick the party on the floor’s shared clock', async () => {
        const { engine, grid, sharedPhase } = makeEngine();
        const ally = makeAlly();
        const enemy = makeEnemy('poisoned-foe', 5);
        grid.add(ally);
        grid.add(enemy);
        engine.addEnemy(enemy);

        ally.statuses = [{ type: 'poison', turnsLeft: -1 }];
        enemy.statuses = [{ type: 'poison', turnsLeft: -1 }];
        const allyStart = ally.stats.hp;
        const enemyStart = enemy.stats.hp;

        for (let i = 0; i < POISON.everyTurns * 2; i++) await sharedPhase();

        // The floor's clock is the enemies' clock; the party belongs to its
        // owner's personal one (doc 10 §3).
        expect(enemy.stats.hp).toBe(enemyStart - POISON.damage * 2);
        expect(ally.stats.hp).toBe(allyStart);
    });

    it('never ticks a remote peer’s mirror — its owner rolls that poison', async () => {
        const { grid, personalPhase } = makeEngine();
        const mine = makeAlly({ id: 'mine' });
        const mirror = makeAlly({ id: 'peer-abc', x: 4, isRemotePeer: true });
        grid.add(mine);
        grid.add(mirror);
        mine.statuses = [{ type: 'poison', turnsLeft: -1 }];
        mirror.statuses = [{ type: 'poison', turnsLeft: -1 }];
        const mineStart = mine.stats.hp;
        const mirrorStart = mirror.stats.hp;

        await tickTo(POISON.everyTurns, personalPhase);

        expect(mine.stats.hp).toBe(mineStart - POISON.damage);
        expect(mirror.stats.hp).toBe(mirrorStart);
        // ...and the mirror's status was not even advanced, so the owner's
        // authoritative expiry is the only one that can fire.
        expect(mirror.statuses?.[0].data?.tickCounter).toBeUndefined();
    });
});

describe('BALANCE.allyStatusTickScale', () => {
    const knob = BALANCE as { allyStatusTickScale: number };

    it('is PMD parity by default', () => {
        expect(BALANCE.allyStatusTickScale).toBe(1);
    });

    it('scales the ally’s bleed and the seeder’s gain by the same number', async () => {
        const { engine, grid, personalPhase } = makeEngine();
        const ally = makeAlly();
        const seeder = makeEnemy('seeder', 3);
        grid.add(ally);
        grid.add(seeder);
        engine.addEnemy(seeder);
        seeder.stats.hp = seeder.stats.maxHp - 10;

        ally.statuses = [
            { type: 'leechSeed', turnsLeft: -1, data: { sourceId: 'seeder' } },
        ];
        const allyStart = ally.stats.hp;
        const seederStart = seeder.stats.hp;

        knob.allyStatusTickScale = 3;
        try {
            await tickTo(BALANCE.leechSeedEveryTurns, personalPhase);
        } finally {
            knob.allyStatusTickScale = 1;
        }

        const scaled = BALANCE.leechSeedDamage * 3;
        expect(allyStart - ally.stats.hp).toBe(scaled);
        expect(seeder.stats.hp - seederStart).toBe(scaled);
    });

    it('at 0 stops the damage but never the clock — statuses still expire', async () => {
        const { grid, personalPhase, messages } = makeEngine();
        const ally = makeAlly();
        grid.add(ally);
        ally.statuses = [{ type: 'poison', turnsLeft: 2 }];
        const start = ally.stats.hp;

        knob.allyStatusTickScale = 0;
        try {
            await tickTo(2, personalPhase);
        } finally {
            knob.allyStatusTickScale = 1;
        }

        expect(ally.stats.hp).toBe(start);
        // Silent, not a "(−0 HP)" line.
        expect(messages.some(m => m.includes('HP)'))).toBe(false);
        expect(hasStatus(ally, 'poison')).toBe(false);
    });

    it('leaves the leader and the enemies at parity', async () => {
        const { engine, grid, sharedPhase, playerAdapter, personalPhase } = makeEngine();
        const enemy = makeEnemy('foe', 5);
        grid.add(enemy);
        engine.addEnemy(enemy);
        enemy.statuses = [{ type: 'poison', turnsLeft: -1 }];
        playerAdapter.statuses = [{ type: 'poison', turnsLeft: -1 }];
        const enemyStart = enemy.stats.hp;
        const leaderStart = playerAdapter.stats.hp;

        knob.allyStatusTickScale = 0;
        try {
            for (let i = 0; i < POISON.everyTurns; i++) {
                await personalPhase();
                await sharedPhase();
            }
        } finally {
            knob.allyStatusTickScale = 1;
        }

        expect(enemy.stats.hp).toBe(enemyStart - POISON.damage);
        expect(leaderStart - playerAdapter.stats.hp).toBe(POISON.damage);
    });
});

/**
 * The ally tick is a REAL tick, not a poison-only special case.
 *
 * This is the seam where two 2026-09-21 branches meet: allies started
 * ticking here, and the abilities batch gave `StatusTickEnv` a
 * `getWeather()` so Hydration could wash a status off. The tick hands
 * `TurnEngine` itself in as the env, so an ally gets everything the leader
 * does — but "by construction" is exactly the kind of claim that quietly
 * stops being true, hence the test.
 */
describe('ally status ticks — an ally gets the whole engine, not a subset', () => {
    it('lets an ally’s Hydration wash its status off in the rain', async () => {
        const { grid, personalPhase, setWeather } = makeEngine();
        const ally = makeAlly();
        ally.stats.ability = 'Hydration';
        grid.add(ally);
        ally.statuses = [{ type: 'paralysis', turnsLeft: 5 }];

        // Dry: the status is the ally's problem for as long as its timer says.
        await personalPhase();
        expect(hasStatus(ally, 'paralysis')).toBe(true);

        setWeather('rain');
        await personalPhase();
        expect(hasStatus(ally, 'paralysis')).toBe(false);
    });

    it('does not wash anything off a partner without the ability', async () => {
        const { grid, personalPhase, setWeather } = makeEngine();
        const ally = makeAlly();
        grid.add(ally);
        ally.statuses = [{ type: 'paralysis', turnsLeft: 5 }];

        setWeather('rain');
        await personalPhase();
        expect(hasStatus(ally, 'paralysis')).toBe(true);
    });
});
