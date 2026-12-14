import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { DEFEAT_SOURCE, type DamageSource } from './defeat-report';
import { pushLog } from '../../../../../testing/log-text';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Crash damage through the real `CombatResolver` (doc 83 §3.7, #6485).
 * A Jump Kick or High Jump Kick that MISSES hurts its user by half the
 * damage the strike would have dealt, at least 1 (EoS's `DoMoveJumpKick`
 * and `DoMoveHiJumpKick`).
 *
 * "Would have dealt" is the strike with no crit and the middle damage roll.
 * A draw pinned at 0.5 lands exactly that strike (the accuracy roll hits,
 * 0.5 is no crit, and `randInt(16)` of 0.5 is roll 8, the middle), so the
 * spec compares a miss (every draw 0.999) with that hit.
 */

const HIT = 0.5;
const MISS = 0.999;
const START_HP = 500;

function body(id: string, species: string, x: number, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 30);
    // No ability unless a test gives one.
    stats.ability = undefined;
    stats.maxHp = 999;
    stats.hp = START_HP;
    return {
        id,
        speciesName: species,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: 'right',
        stats,
        statuses: [],
        moves: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...flags,
    };
}

interface Use {
    readonly hit: boolean;
    /** HP the target lost. */
    readonly dealt: number;
    /** HP the user lost. */
    readonly userLost: number;
    readonly messages: readonly string[];
    readonly fatal: readonly DamageSource[];
    /** Gameplay draws the use took. */
    readonly draws: number;
}

/** One use of `moveName` by a Hitmonlee on a Snorlax, every draw pinned at `draw`. */
function use(
    moveName: string,
    draw: number,
    opts: { attackerAbility?: string; attackerHp?: number; targetHp?: number } = {},
): Use {
    const attacker = body('attacker', 'Hitmonlee', 1, { isPlayer: true });
    const target = body('target', 'Snorlax', 2);
    if (opts.attackerAbility) attacker.stats.ability = opts.attackerAbility;
    if (opts.attackerHp !== undefined) attacker.stats.hp = opts.attackerHp;
    if (opts.targetHp !== undefined) target.stats.hp = opts.targetHp;
    const userHpBefore = attacker.stats.hp;
    const targetHpBefore = target.stats.hp;
    const entities = [attacker, target];
    const messages: string[] = [];
    const fatal: DamageSource[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getEntitiesById: id => entities.find(e => e.id === id),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        applyStatusToEntity: () => false,
        recordFatalDamage: (who, hit) => {
            if (who === attacker) fatal.push(hit);
        },
    };
    let draws = 0;
    setGameplayRng(() => {
        draws++;
        return draw;
    });
    const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    return {
        hit: result?.hit === true,
        dealt: targetHpBefore - Math.max(0, target.stats.hp),
        userLost: userHpBefore - attacker.stats.hp,
        messages,
        fatal,
        draws,
    };
}

function half(n: number): number {
    return Math.max(1, Math.floor(n / 2));
}

describe('crash damage on a miss', () => {
    it.each(['Jump Kick', 'High Jump Kick', 'Axe Kick', 'Supercell Slam'])(
        '%s: a miss costs the user half the damage the strike would have dealt',
        moveName => {
            expect(getMoveMechanics(moveName).crash).toEqual([1, 2]);
            const hit = use(moveName, HIT);
            expect(hit.hit, `${moveName} hits at ${HIT}`).toBe(true);
            expect(hit.dealt).toBeGreaterThan(2); // large enough that half is not the floor of 1
            const miss = use(moveName, MISS);
            expect(miss.hit, `${moveName} misses at ${MISS}`).toBe(false);
            expect(miss.dealt).toBe(0);
            expect(miss.userLost).toBe(half(hit.dealt));
            expect(miss.messages.some(line => line.includes('crashed'))).toBe(true);
        },
    );

    it('costs nothing when the move lands', () => {
        const hit = use('High Jump Kick', HIT);
        expect(hit.userLost).toBe(0);
    });

    it('costs nothing for a move without crash damage', () => {
        expect(getMoveMechanics('Mega Kick').crash).toBeNull();
        const miss = use('Mega Kick', MISS);
        expect(miss.hit).toBe(false);
        expect(miss.userLost).toBe(0);
    });

    it('is half of what the target had left when the kick would have overkilled it', () => {
        const miss = use('High Jump Kick', MISS, { targetHp: 10 });
        expect(miss.userLost).toBe(5);
    });

    it('is at least 1', () => {
        const miss = use('Jump Kick', MISS, { targetHp: 1 });
        expect(miss.userLost).toBe(1);
    });

    it('draws nothing beyond the miss itself', () => {
        const crashed = use('Jump Kick', MISS);
        const guarded = use('Jump Kick', MISS, { attackerAbility: 'Magic Guard' });
        expect(crashed.userLost).toBeGreaterThan(0);
        expect(guarded.userLost).toBe(0);
        expect(crashed.draws).toBe(guarded.draws);
    });

    it('is held off by Magic Guard but not by Rock Head', () => {
        expect(use('High Jump Kick', MISS, { attackerAbility: 'Magic Guard' }).userLost).toBe(0);
        const rockHead = use('High Jump Kick', MISS, { attackerAbility: 'Rock Head' });
        expect(rockHead.userLost).toBe(use('High Jump Kick', MISS).userLost);
        expect(rockHead.userLost).toBeGreaterThan(0);
    });

    it('can faint the user, and names the crash as the cause', () => {
        const miss = use('High Jump Kick', MISS, { attackerHp: 3 });
        expect(miss.userLost).toBe(3);
        expect(miss.fatal).toEqual([
            expect.objectContaining({ source: DEFEAT_SOURCE.crash, move: 'High Jump Kick' }),
        ]);
    });
});
