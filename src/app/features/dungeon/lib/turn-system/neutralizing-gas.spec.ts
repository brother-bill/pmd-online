import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PMD_ABILITY_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { calculatePMDDamage } from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { DungeonStateManager } from '../dungeon-state';
import { activeAbilities, floorEntryTerrain, hasActiveAbility, resolveFloorWeatherSetter } from './ability-engine';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { isGrounded } from './floor-conditions';
import { abilitiesNeutralized } from './held-abilities';
import { strikeDamageContext } from './strike-inputs';
import { TurnEngine } from './turn-engine';

/**
 * Neutralizing Gas (#7033; pmd-ability-effects.ts, "Neutralizing Gas"):
 * while a holder stands anywhere on the floor, every other body's
 * abilities do nothing, on both sides, but for one bound to its species or
 * form. The turn engine owns the floor's cloud and hands it to its bodies.
 */

type Side = 'player' | 'ally' | 'foe';

function body(id: string, species: string, x: number, side: Side, ability: string, second?: string): DungeonEntity {
    const stats = createEntityStats(species, 30);
    stats.ability = ability;
    if (second) stats.secondAbility = second;
    else delete stats.secondAbility;
    stats.maxHp = 500;
    stats.hp = 500;
    return {
        id,
        pokemonId: '0000',
        speciesName: species,
        position: { x, y: 5 },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        heldItem: null,
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** A real TurnEngine over a plain floor, with `others` on the grid beside the leader. */
function makeEngine(leader: DungeonEntity, others: DungeonEntity[] = []) {
    const state = new DungeonStateManager();
    const grid = new EntityGrid();
    grid.add(leader);
    for (const other of others) grid.add(other);
    const logged: LogLine[] = [];
    const store = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        syncEntities: vi.fn(),
    };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, state);
    engine.setEnemies(others.filter(other => !other.isAlly && !other.isPlayer));
    const keys = () => logged.map(line => line.key);
    return { engine, logged, keys };
}

/** `attacker`'s `move` into `target`, through the strike's own damage context. */
function roll(attacker: DungeonEntity, target: DungeonEntity, move: string) {
    const floor = { getEntityAt: () => undefined } as unknown as TurnEngineContext;
    const context = strikeDamageContext(attacker, target, move, {}, floor, false);
    return calculatePMDDamage(attacker.speciesName, target.speciesName, move, {
        ...context,
        attackerLevel: 30,
        defenderLevel: 30,
    });
}

/** The most `attacker`'s `move` can deal `target`. */
function maxHit(attacker: DungeonEntity, target: DungeonEntity, move: string): number {
    return Math.max(...roll(attacker, target, move).damage);
}

let draws = 0;
beforeEach(() => {
    draws = 0;
    setGameplayRng(() => {
        draws++;
        return 0.5;
    });
});
afterEach(() => resetGameplayRng());

describe('the row', () => {
    it('is a working mechanic, so the wiki lists it as built', () => {
        expect(PMD_ABILITY_EFFECTS['Neutralizing Gas'].mechanic).toEqual({ kind: 'suppressOtherAbilities' });
    });
});

describe('a holder on the floor', () => {
    it("turns off a foe's Intimidate and an ally's Levitate: a Ground move lands, a physical hit is no longer cut", () => {
        const leader = body('player', 'Machop', 1, 'player', 'Guts');
        const ally = body('ally-0', 'Bronzong', 2, 'ally', 'Levitate', 'Heatproof');
        const foe = body('enemy-0', 'Gyarados', 4, 'foe', 'Intimidate');
        // Levitate: "It doesn't affect…" (a 0 effectiveness).
        expect(roll(foe, ally, 'Mud-Slap').typeEffectiveness).toBe(0);
        const intimidated = maxHit(leader, foe, 'Karate Chop');
        const holder = body('enemy-1', 'Weezing', 9, 'foe', 'Neutralizing Gas');
        makeEngine(leader, [ally, foe, holder]);
        expect(activeAbilities(foe)).toEqual([]);
        expect(activeAbilities(ally)).toEqual([]);
        expect(activeAbilities(leader)).toEqual([]);
        expect(roll(foe, ally, 'Mud-Slap').typeEffectiveness).toBeGreaterThan(0);
        expect(maxHit(leader, foe, 'Karate Chop')).toBeGreaterThan(intimidated);
        // Levitate's lift off a terrain's ground goes with it.
        expect(isGrounded(ally, [])).toBe(true);
        expect(draws).toBe(0);
    });

    it('leaves its own abilities working, and those of a second holder', () => {
        const leader = body('player', 'Weezing', 1, 'player', 'Neutralizing Gas', 'Levitate');
        const foe = body('enemy-0', 'Weezing-Galar', 4, 'foe', 'Neutralizing Gas', 'Misty Surge');
        const bystander = body('enemy-1', 'Gyarados', 6, 'foe', 'Intimidate');
        makeEngine(leader, [foe, bystander]);
        expect(activeAbilities(leader)).toEqual(['Neutralizing Gas', 'Levitate']);
        expect(activeAbilities(foe)).toEqual(['Neutralizing Gas', 'Misty Surge']);
        expect(activeAbilities(bystander)).toEqual([]);
        expect(abilitiesNeutralized(leader)).toBe(false);
    });

    it('leaves an ability bound to a species or form alone, and only that one', () => {
        const leader = body('player', 'Arceus', 1, 'player', 'Multitype');
        const blade = body('ally-0', 'Aegislash', 2, 'ally', 'Stance Change', 'Intimidate');
        const holder = body('enemy-0', 'Weezing', 5, 'foe', 'Neutralizing Gas');
        makeEngine(leader, [blade, holder]);
        expect(activeAbilities(leader)).toEqual(['Multitype']);
        expect(activeAbilities(blade)).toEqual(['Stance Change']);
        expect(hasActiveAbility(blade, 'Intimidate')).toBe(false);
    });

    it('lets the abilities back at once when it faints, takes Gastro Acid or leaves the floor', () => {
        const leader = body('player', 'Gyarados', 1, 'player', 'Intimidate');
        const holder = body('enemy-0', 'Weezing', 3, 'foe', 'Neutralizing Gas');
        const { engine } = makeEngine(leader, [holder]);
        expect(activeAbilities(leader)).toEqual([]);
        // Gastro Acid on the holder: its gas is off with the rest of it.
        holder.statuses = [{ type: 'gastroAcid', turnsLeft: -1 }];
        expect(activeAbilities(leader)).toEqual(['Intimidate']);
        holder.statuses = [];
        expect(activeAbilities(leader)).toEqual([]);
        // Fainted: back before the body is even taken off the board.
        holder.stats.hp = 0;
        expect(activeAbilities(leader)).toEqual(['Intimidate']);
        engine.removeEntity(holder);
        expect(activeAbilities(leader)).toEqual(['Intimidate']);
        expect(draws).toBe(0);
    });

    it('lets them back when a standing holder leaves the floor', () => {
        const leader = body('player', 'Gyarados', 1, 'player', 'Intimidate');
        const holder = body('enemy-0', 'Weezing', 3, 'foe', 'Neutralizing Gas');
        const { engine } = makeEngine(leader, [holder]);
        expect(activeAbilities(leader)).toEqual([]);
        engine.removeEntity(holder);
        expect(holder.stats.hp).toBe(500);
        expect(activeAbilities(leader)).toEqual(['Intimidate']);
    });

    it('says one line as a holder turns up partway through a floor, and suppresses the arrival beside one', () => {
        const leader = body('player', 'Gyarados', 1, 'player', 'Intimidate');
        const { engine, logged, keys } = makeEngine(leader, []);
        expect(activeAbilities(leader)).toEqual(['Intimidate']);
        const holder = body('enemy-0', 'Weezing', 4, 'foe', 'Neutralizing Gas');
        expect(engine.addEnemy(holder)).toBe(true);
        expect(activeAbilities(leader)).toEqual([]);
        expect(keys().filter(key => key === 'dungeon.log.ability.neutralizing-gas')).toHaveLength(1);
        expect(logged.find(line => line.key === 'dungeon.log.ability.neutralizing-gas')?.params).toMatchObject({
            ability: 'Neutralizing Gas',
        });
        // A late arrival beside it has its own abilities off as it lands.
        const late = body('enemy-1', 'Arcanine', 7, 'foe', 'Intimidate', 'Flash Fire');
        expect(engine.addEnemy(late)).toBe(true);
        expect(activeAbilities(late)).toEqual([]);
        // A second holder brings no second line while the gas is on.
        expect(engine.addEnemy(body('enemy-2', 'Koffing', 9, 'foe', 'Neutralizing Gas'))).toBe(true);
        expect(keys().filter(key => key === 'dungeon.log.ability.neutralizing-gas')).toHaveLength(1);
        expect(draws).toBe(0);
    });

    it('works on a party floor from the bodies the screen sees: a teammate mirror holding it', () => {
        const leader = body('player', 'Gyarados', 1, 'player', 'Intimidate');
        const mirror = body('peer-a', 'Weezing', 2, 'ally', 'Neutralizing Gas');
        mirror.isRemotePeer = true;
        makeEngine(leader, [mirror]);
        expect(activeAbilities(leader)).toEqual([]);
    });
});

describe('the floor-entry weather and terrain', () => {
    it("keeps a suppressed body's Drizzle from setting rain, and its Surge from laying terrain", () => {
        const leader = body('player', 'Politoed', 1, 'player', 'Drizzle');
        const surger = body('ally-0', 'Tapu Koko', 2, 'ally', 'Electric Surge');
        expect(resolveFloorWeatherSetter([leader, surger])).toBe('rain');
        expect(floorEntryTerrain([leader, surger])?.terrain).toBe('electricTerrain');
        const holder = body('enemy-0', 'Weezing', 6, 'foe', 'Neutralizing Gas');
        makeEngine(leader, [surger, holder]);
        expect(resolveFloorWeatherSetter([leader, surger, holder])).toBeUndefined();
        expect(floorEntryTerrain([leader, surger, holder])).toBeUndefined();
        expect(draws).toBe(0);
    });

    it('leaves a holder-free floor as it was: the cloud is empty and nothing is suppressed', () => {
        const leader = body('player', 'Politoed', 1, 'player', 'Drizzle');
        const foe = body('enemy-0', 'Gyarados', 4, 'foe', 'Intimidate');
        const { engine } = makeEngine(leader, [foe]);
        expect(engine.settleNeutralizingGas()).toBeUndefined();
        expect(activeAbilities(leader)).toEqual(['Drizzle']);
        expect(activeAbilities(foe)).toEqual(['Intimidate']);
        expect(resolveFloorWeatherSetter([leader, foe])).toBe('rain');
    });

    it('does not follow its bodies off the floor: a halted engine clears its cloud', () => {
        const leader = Object.assign(body('player', 'Gyarados', 1, 'player', 'Intimidate'), { lockInput: () => undefined });
        const holder = body('enemy-0', 'Weezing', 3, 'foe', 'Neutralizing Gas');
        const { engine } = makeEngine(leader, [holder]);
        expect(activeAbilities(leader)).toEqual([]);
        engine.halt();
        expect(activeAbilities(leader)).toEqual(['Intimidate']);
    });
});
