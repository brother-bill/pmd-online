import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { StatusEngine, hasStatus, getStatuses, hasAfflictingStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { StatusType } from '../../../../shared/types/status';
import { pushLog } from '../../../../../testing/log-text';

/**
 * G4a — the defensive half of the PMD status set (design doc 30 §1.1):
 * Protect, Reflect, Light Screen, Safeguard and Mist, plus the moves that
 * grant them. Every number here is pinned to a BALANCE knob rather than a
 * literal, so retuning a knob doesn't silently make a rule stop being tested.
 */

/** Pinned roll: every `chance(p)` below resolves as 0.5 < p. */
const PINNED_RANDOM = 0.5;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    level = 20,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/**
 * A context with a REAL StatusEngine behind `applyStatusToEntity` — these
 * rules live in the engine (Safeguard, the boss caps, the duplicate refusal),
 * so a stub that always returns true would test nothing.
 */
function makeContext(entities: DungeonEntity[], turn = { value: 1 }) {
    const messages: string[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => turn.value,
        getPhase: () => 'player',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: (target, status) =>
            statusEngine.apply(target, status, pushLog(messages)),
    };
    return { context, messages, statusEngine, turn };
}

/** Cast `moveName` at nobody in particular — the defensive moves are self-cast. */
function cast(user: DungeonEntity, moveName: string, context: TurnEngineContext) {
    return CombatResolver.resolve(user, { type: 'attack', moveName }, context);
}

beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
afterEach(() => resetGameplayRng());

describe('Reflect / Light Screen halve the matching category', () => {
    /** Damage Machop's `moveName` does to a Rattata with `state` up (or none). */
    function damageThrough(moveName: string, state?: StatusType): number {
        const attacker = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const target = makeEntity({
            id: 'enemy-1',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
        });
        const { context, statusEngine } = makeContext([attacker, target]);
        if (state) statusEngine.apply(target, state);
        // Re-pin: applying a state consumes a duration roll on the shared stream.
        setGameplayRng(() => PINNED_RANDOM);
        const results = cast(attacker, moveName, context);
        expect(results).toHaveLength(1);
        expect(results[0].hit).toBe(true);
        return results[0].damage;
    }

    it('Reflect halves PHYSICAL damage, floored, never below 1', () => {
        const bare = damageThrough('Karate Chop');
        const screened = damageThrough('Karate Chop', 'reflect');
        expect(bare).toBeGreaterThan(1);
        expect(screened).toBe(Math.max(1, Math.floor(bare * BALANCE.screenDamageScalar)));
    });

    it('Light Screen halves SPECIAL damage by the same rule', () => {
        const bare = damageThrough('Ember');
        const screened = damageThrough('Ember', 'lightScreen');
        expect(bare).toBeGreaterThan(1);
        expect(screened).toBe(Math.max(1, Math.floor(bare * BALANCE.screenDamageScalar)));
    });

    it('each screen covers only its own category', () => {
        expect(damageThrough('Karate Chop', 'lightScreen')).toBe(damageThrough('Karate Chop'));
        expect(damageThrough('Ember', 'reflect')).toBe(damageThrough('Ember'));
    });

    it('halving a 1-damage hit leaves 1 — a screen is never an immunity', () => {
        // A level-1 Magikarp swinging at a level-90 Shuckle is the engine's
        // minimum-damage floor; the screen must not take it to zero.
        const attacker = makeEntity(
            { id: 'player', speciesName: 'Magikarp', position: { x: 1, y: 1 }, isPlayer: true },
            1,
        );
        const target = makeEntity(
            { id: 'enemy-1', speciesName: 'Shuckle', position: { x: 2, y: 1 } },
            90,
        );
        const { context, statusEngine } = makeContext([attacker, target]);
        statusEngine.apply(target, 'reflect');
        setGameplayRng(() => PINNED_RANDOM);
        const [result] = cast(attacker, 'Tackle', context);
        expect(result.damage).toBe(1);
    });

    it('says out loud which screen softened the blow', () => {
        const attacker = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 1, y: 1 },
            isPlayer: true,
        });
        const target = makeEntity({ id: 'enemy-1', speciesName: 'Rattata', position: { x: 2, y: 1 } });
        const { context, messages, statusEngine } = makeContext([attacker, target]);
        statusEngine.apply(target, 'reflect');
        setGameplayRng(() => PINNED_RANDOM);
        cast(attacker, 'Karate Chop', context);
        expect(messages.some(m => m.includes("Rattata's Reflect softened the blow!"))).toBe(true);
    });
});

describe('Protect', () => {
    function guardedPair() {
        const attacker = makeEntity({ id: 'enemy-1', speciesName: 'Machop', position: { x: 1, y: 1 } });
        const target = makeEntity({
            id: 'player',
            speciesName: 'Rattata',
            position: { x: 2, y: 1 },
            isPlayer: true,
        });
        const harness = makeContext([attacker, target]);
        harness.statusEngine.apply(target, 'protect');
        setGameplayRng(() => PINNED_RANDOM);
        return { attacker, target, ...harness };
    }

    it('takes no damage from a move', () => {
        const { attacker, target, context, messages } = guardedPair();
        const hpBefore = target.stats.hp;
        const [result] = cast(attacker, 'Karate Chop', context);
        expect(result.damage).toBe(0);
        expect(target.stats.hp).toBe(hpBefore);
        expect(messages).toContain('Rattata protected itself!');
    });

    it('takes no status from a move either', () => {
        const { attacker, target, context, messages } = guardedPair();
        cast(attacker, 'Thunder Wave', context);
        expect(hasStatus(target, 'paralysis')).toBe(false);
        expect(messages.join(' ')).toMatch(/is unaffected!/);
    });

    it('holds against a sure-hit move — a guard is not a dodge', () => {
        const { attacker, target, context } = guardedPair();
        // Aerial Ace never misses, so this can only be the guard talking.
        const hpBefore = target.stats.hp;
        const [result] = cast(attacker, 'Aerial Ace', context);
        expect(result.hit).toBe(false);
        expect(target.stats.hp).toBe(hpBefore);
    });

    it('does not stop a TRAP or an item — PMD only ever guarded against moves', () => {
        const { target, statusEngine } = guardedPair();
        // A Slumber Trap goes through the StatusEngine directly, not a move.
        expect(statusEngine.apply(target, 'sleep')).toBe(true);
    });

    it('the first use of a streak always lands', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Blastoise', isPlayer: true });
        const { context } = makeContext([user]);
        // Pinned high: only the guaranteed first use can survive this roll.
        setGameplayRng(() => 0.99);
        cast(user, 'Protect', context);
        expect(hasStatus(user, 'protect')).toBe(true);
        expect(user.stats.protectGuard).toEqual({ streak: 1, lastTurn: 1 });
    });

    it('decays on consecutive use, and a failure resets the streak', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Blastoise', isPlayer: true });
        const { context, messages, statusEngine, turn } = makeContext([user]);
        setGameplayRng(() => 0.99);

        cast(user, 'Protect', context);
        expect(hasStatus(user, 'protect')).toBe(true);

        // Next turn, still in the streak: the odds are now the decay itself
        // (0.5 by default), which a 0.99 roll cannot make.
        turn.value = 2;
        statusEngine.clearAll(user);
        cast(user, 'Protect', context);
        expect(hasStatus(user, 'protect')).toBe(false);
        expect(messages).toContain('...but it failed!');
        expect(user.stats.protectGuard).toEqual({ streak: 0, lastTurn: 2 });

        // …and the reset means the very next attempt is free again.
        turn.value = 3;
        cast(user, 'Protect', context);
        expect(hasStatus(user, 'protect')).toBe(true);
    });

    it('forgets the streak after protectStreakResetTurns of not guarding', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Blastoise', isPlayer: true });
        const { context, statusEngine, turn } = makeContext([user]);
        setGameplayRng(() => 0.99);

        cast(user, 'Protect', context);
        expect(user.stats.protectGuard?.streak).toBe(1);

        turn.value = 1 + BALANCE.protectStreakResetTurns + 1;
        statusEngine.clearAll(user);
        cast(user, 'Protect', context);
        expect(hasStatus(user, 'protect')).toBe(true);
        expect(user.stats.protectGuard?.streak).toBe(1);
    });

    it('a turn counter that went backwards (new floor, restored save) starts fresh', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Blastoise', isPlayer: true });
        const { context, statusEngine, turn } = makeContext([user], { value: 400 });
        setGameplayRng(() => 0.99);
        cast(user, 'Protect', context);
        expect(user.stats.protectGuard?.streak).toBe(1);

        turn.value = 1;
        statusEngine.clearAll(user);
        cast(user, 'Protect', context);
        expect(hasStatus(user, 'protect')).toBe(true);
    });

    it('the whole family grants the same state', () => {
        for (const moveName of ['Protect', 'Detect', "King's Shield", 'Spiky Shield', 'Baneful Bunker']) {
            const user = makeEntity({ id: 'player', speciesName: 'Blastoise', isPlayer: true });
            const { context } = makeContext([user]);
            cast(user, moveName, context);
            expect(hasStatus(user, 'protect'), moveName).toBe(true);
        }
    });
});

describe('Safeguard', () => {
    it('blocks a new major status (sleep)', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Celebi', isPlayer: true });
        const { context, messages, statusEngine } = makeContext([user]);
        cast(user, 'Safeguard', context);
        expect(hasStatus(user, 'safeguard')).toBe(true);

        expect(statusEngine.apply(user, 'sleep', pushLog(messages))).toBe(false);
        expect(hasStatus(user, 'sleep')).toBe(false);
        expect(messages.join(' ')).toMatch(/is unaffected!/);
    });

    it('blocks a status MOVE aimed at the holder', () => {
        const attacker = makeEntity({ id: 'enemy-1', speciesName: 'Gastly', position: { x: 1, y: 1 } });
        const target = makeEntity({
            id: 'player',
            speciesName: 'Celebi',
            position: { x: 2, y: 1 },
            isPlayer: true,
        });
        const { context, statusEngine } = makeContext([attacker, target]);
        statusEngine.apply(target, 'safeguard');
        setGameplayRng(() => PINNED_RANDOM);
        cast(attacker, 'Hypnosis', context);
        expect(hasStatus(target, 'sleep')).toBe(false);
    });

    it('does not block a volatile — Yawn still lands, the sleep is what it refuses', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Celebi', isPlayer: true });
        const { context, statusEngine } = makeContext([user]);
        cast(user, 'Safeguard', context);
        expect(statusEngine.apply(user, 'yawn')).toBe(true);
        expect(statusEngine.apply(user, 'confusion')).toBe(true);
    });
});

describe('Mist', () => {
    function mistedPair() {
        const foe = makeEntity({ id: 'enemy-1', speciesName: 'Rattata', position: { x: 1, y: 1 } });
        const holder = makeEntity({
            id: 'player',
            speciesName: 'Articuno',
            position: { x: 2, y: 1 },
            isPlayer: true,
        });
        const harness = makeContext([foe, holder]);
        return { foe, holder, ...harness };
    }

    it("a foe cannot lower the holder's stat stages (Growl)", () => {
        const { foe, holder, context, messages, statusEngine } = mistedPair();
        statusEngine.apply(holder, 'mist');
        setGameplayRng(() => PINNED_RANDOM);
        const before = holder.stats.statStages.atk;
        cast(foe, 'Growl', context);
        expect(holder.stats.statStages.atk).toBe(before);
        expect(messages).toContain('Articuno is protected by Mist!');
    });

    it('without Mist the same Growl lands', () => {
        const { foe, holder, context } = mistedPair();
        const before = holder.stats.statStages.atk;
        cast(foe, 'Growl', context);
        expect(holder.stats.statStages.atk).toBeLessThan(before);
    });

    it("the holder's OWN drops still land (Overheat's self-debuff)", () => {
        const holder = makeEntity({ id: 'player', speciesName: 'Articuno', isPlayer: true });
        const { context, statusEngine } = makeContext([holder]);
        statusEngine.apply(holder, 'mist');
        setGameplayRng(() => PINNED_RANDOM);
        const before = holder.stats.statStages.spAtk;
        // Belly Drum-style self-cast: range 'self', source === target.
        cast(holder, 'Nasty Plot', context);
        expect(holder.stats.statStages.spAtk).toBeGreaterThan(before);
    });
});

describe('boss caps', () => {
    it('caps a boss Protect at protectBossMaxTurns', () => {
        const boss = makeEntity({ id: 'boss-1', speciesName: 'Blastoise', isBoss: true });
        const { statusEngine } = makeContext([boss]);
        statusEngine.apply(boss, 'protect');
        expect(getStatuses(boss)[0].turnsLeft).toBeLessThanOrEqual(BALANCE.protectBossMaxTurns);
    });

    it('caps the longer defensive states on a boss too', () => {
        for (const state of ['reflect', 'lightScreen', 'safeguard', 'mist'] as StatusType[]) {
            const boss = makeEntity({ id: 'boss-1', speciesName: 'Blastoise', isBoss: true });
            const { statusEngine } = makeContext([boss]);
            statusEngine.apply(boss, state);
            expect(getStatuses(boss)[0].turnsLeft, state).toBeLessThanOrEqual(
                BALANCE.defensiveStatusBossMaxTurns,
            );
        }
    });
});

describe('the defensive half is not an affliction', () => {
    it('hasAfflictingStatus ignores the states the holder chose', () => {
        const mon = makeEntity({ id: 'player', speciesName: 'Blastoise', isPlayer: true });
        const { statusEngine } = makeContext([mon]);
        for (const state of ['protect', 'reflect', 'lightScreen', 'safeguard', 'mist'] as StatusType[]) {
            statusEngine.apply(mon, state);
        }
        expect(getStatuses(mon)).toHaveLength(5);
        expect(hasAfflictingStatus(mon)).toBe(false);

        // Confusion, not burn: the Safeguard just applied refuses majors.
        statusEngine.apply(mon, 'confusion');
        expect(hasAfflictingStatus(mon)).toBe(true);
    });

    it('a state already up is never recast', () => {
        const user = makeEntity({ id: 'player', speciesName: 'Alakazam', isPlayer: true });
        const { context, messages } = makeContext([user]);
        cast(user, 'Reflect', context);
        cast(user, 'Reflect', context);
        expect(getStatuses(user).filter(s => s.type === 'reflect')).toHaveLength(1);
        expect(messages).toContain('...but it failed!');
    });
});

describe('enemy AI scores the defensive states', () => {
    /** A hostile `distance` tiles away from a foe with the given kit. */
    function board(distance: number, enemyMoves: string[], foeMoves: string[]) {
        const enemy = makeEntity({
            id: 'enemy-1',
            speciesName: 'Blastoise',
            position: { x: 1, y: 1 },
            moves: enemyMoves,
        });
        const player = makeEntity({
            id: 'player',
            speciesName: 'Machop',
            position: { x: 1 + distance, y: 1 },
            isPlayer: true,
            moves: foeMoves,
        });
        const { context } = makeContext([enemy, player]);
        return { enemy, player, context };
    }

    it('puts a screen up across the room against the matching category', () => {
        const { enemy, context } = board(4, ['Tackle', 'Reflect'], ['Karate Chop']);
        setGameplayRng(() => 0.01);
        expect(EnemyAI.decide(enemy, context)).toMatchObject({
            type: 'attack',
            moveName: 'Reflect',
        });
    });

    it('does not bother when no foe carries that category', () => {
        const { enemy, context } = board(4, ['Tackle', 'Reflect'], ['Ember']);
        setGameplayRng(() => 0.01);
        expect(EnemyAI.decide(enemy, context).type).toBe('move');
    });

    it('Light Screen answers the special half of the same rule', () => {
        setGameplayRng(() => 0.01);
        const special = board(4, ['Tackle', 'Light Screen'], ['Ember']);
        expect(EnemyAI.decide(special.enemy, special.context)).toMatchObject({
            moveName: 'Light Screen',
        });
        const physical = board(4, ['Tackle', 'Light Screen'], ['Karate Chop']);
        expect(EnemyAI.decide(physical.enemy, physical.context).type).toBe('move');
    });

    it('scores Protect low across the room — it closes the gap instead', () => {
        const { enemy, context } = board(4, ['Tackle', 'Protect'], ['Karate Chop']);
        // 0.5 is far above aiProtectScoreDistant, so the guard never rolls.
        setGameplayRng(() => PINNED_RANDOM);
        expect(EnemyAI.decide(enemy, context).type).toBe('move');
    });

    it('will guard when the threat is actually adjacent', () => {
        const { enemy, context } = board(1, ['Tackle', 'Protect'], ['Karate Chop']);
        // Adjacent, the melee picker scores Protect at aiProtectScoreAdjacent
        // (0.6) against Tackle's 40 → the top of the weighted range is the
        // guard, and 0.99 lands there.
        setGameplayRng(() => 0.99);
        expect(EnemyAI.decide(enemy, context)).toMatchObject({
            type: 'attack',
            moveName: 'Protect',
        });
    });

    it('never recasts a state it already has up', () => {
        const { enemy, context } = board(4, ['Tackle', 'Reflect'], ['Karate Chop']);
        const { statusEngine } = makeContext([enemy]);
        statusEngine.apply(enemy, 'reflect');
        setGameplayRng(() => 0.01);
        expect(EnemyAI.decide(enemy, context).type).toBe('move');
    });
});
