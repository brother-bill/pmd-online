import { vi } from 'vitest';

// The resolver's EventBus wraps a Phaser emitter; the shared stub, never an inline one.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import {
    EOS_DRAIN_SHARE,
    EOS_RECOIL_MAX_HP_SHARE,
    getMoveMechanics,
    pmdGenerations,
} from '../../../../shared/lib/pokemon-data';
import { PMD_MOVE_DATA } from '../../../../shared/lib/pokemon-data/pmd-move-data.generated';
import { setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Recoil and drain through the real `CombatResolver` (parent #5461, doc 83
 * §3.7 and §4.8). Combat reads each share off the move's mechanics profile
 * (`move-rules/recoil-drain.ts`).
 *
 * - Drain: every EoS drain heals half the damage dealt (`EOS_DRAIN_SHARE`,
 *   the ROM's `DoMoveDamageDrain` / `DoMoveAbsorb` / `DoMoveDreamEater`),
 *   and a drain EoS never had is held to the same half
 *   (`BALANCE.nonEosDrainShareCap`): Draining Kiss heals half, not the
 *   dex's three quarters.
 * - Recoil: combat still charges the dex's share of the damage dealt, for
 *   EoS moves and the rest alike. EoS charges a share of the user's max HP
 *   instead (`EOS_RECOIL_MAX_HP_SHARE`); the profile records it and combat
 *   does not read it yet, so this spec pins today's damage share.
 *
 * Every draw is pinned at 0.5: each move here hits (accuracy 85% or more),
 * no strike is critical (rate 0.12), and no move here has a secondary.
 */

const PINNED = 0.5;
const START_HP = 500;

function body(id: string, species: string, x: number, flags: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats(species, 30);
    // No ability unless a test gives one: Rock Head, Liquid Ooze or a contact
    // reaction would move the HP this spec reads.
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

interface Strike {
    /** HP the target lost. */
    readonly dealt: number;
    /** The user's HP change: negative for recoil, positive for a drain. */
    readonly userDelta: number;
    readonly messages: readonly string[];
}

/** One strike of `moveName` by a Meowth at 500/999 HP on a Snorlax at 500/999 HP. */
function strike(
    moveName: string,
    opts: { attackerAbility?: string; targetAbility?: string; targetHp?: number } = {},
): Strike {
    const attacker = body('attacker', 'Meowth', 1, { isPlayer: true });
    const target = body('target', 'Snorlax', 2);
    if (opts.attackerAbility) attacker.stats.ability = opts.attackerAbility;
    if (opts.targetAbility) target.stats.ability = opts.targetAbility;
    if (opts.targetHp !== undefined) target.stats.hp = opts.targetHp;
    const targetHpBefore = target.stats.hp;
    const entities = [attacker, target];
    const messages: string[] = [];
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
    };
    setGameplayRng(() => PINNED);
    const [result] = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    expect(result?.hit, `${moveName} hits`).toBe(true);
    const dealt = targetHpBefore - Math.max(0, target.stats.hp);
    expect(dealt, `${moveName} deals damage`).toBeGreaterThan(0);
    return { dealt, userDelta: attacker.stats.hp - START_HP, messages };
}

/** `share` of `dealt`, rounded down, at least 1: the resolver's rule for both. */
function shareOf(dealt: number, share: readonly [number, number]): number {
    return Math.max(1, Math.floor((dealt * share[0]) / share[1]));
}

/** Every gen-9 dex move with a recoil or drain share, by id. */
function dexMoves(field: 'recoil' | 'drain'): string[] {
    const ids: string[] = [];
    for (const move of pmdGenerations.get(9).moves) if (move[field]) ids.push(move.id);
    return ids;
}

describe('recoil and drain: the EoS tables', () => {
    it('covers every dex drain move EoS has, and nothing EoS lacks', () => {
        const inEos = dexMoves('drain').filter(id => id in PMD_MOVE_DATA).sort();
        expect(inEos).toEqual(Object.keys(EOS_DRAIN_SHARE).sort());
    });

    it('covers every dex recoil move EoS has, and nothing EoS lacks', () => {
        const inEos = dexMoves('recoil').filter(id => id in PMD_MOVE_DATA).sort();
        expect(inEos).toEqual(Object.keys(EOS_RECOIL_MAX_HP_SHARE).sort());
    });
});

describe('drain through the resolver', () => {
    it("heals an EoS drain (Giga Drain) by EoS's half of the damage", () => {
        expect(getMoveMechanics('gigadrain').sources.drain).toBe('eos');
        const hit = strike('Giga Drain');
        expect(hit.userDelta).toBe(shareOf(hit.dealt, [1, 2]));
    });

    it("heals a drain EoS never had (Draining Kiss) by the cap's half, not the dex's three quarters", () => {
        const mechanics = getMoveMechanics('drainingkiss');
        expect(mechanics.drain).toEqual([1, 2]);
        expect(mechanics.sources.drain).toBe('rule');
        const hit = strike('Draining Kiss');
        expect(hit.dealt).toBeGreaterThan(4); // large enough that half and three quarters differ
        expect(hit.userDelta).toBe(shareOf(hit.dealt, [1, 2]));
        expect(hit.userDelta).toBeLessThan(shareOf(hit.dealt, [3, 4]));
    });

    it('lets a smaller dex share stand under the rule (Horn Leech heals half)', () => {
        expect(getMoveMechanics('hornleech').sources.drain).toBe('dex');
        const hit = strike('Horn Leech');
        expect(hit.userDelta).toBe(shareOf(hit.dealt, [1, 2]));
    });

    it('turns the drain into damage on a Liquid Ooze target, as before', () => {
        const hit = strike('Giga Drain', { targetAbility: 'Liquid Ooze' });
        expect(hit.userDelta).toBe(-shareOf(hit.dealt, [1, 2]));
    });
});

describe('recoil through the resolver', () => {
    it("charges an EoS recoil move (Take Down) the dex's quarter of the damage", () => {
        expect(getMoveMechanics('takedown').recoil).toEqual([1, 4]);
        const hit = strike('Take Down');
        expect(hit.userDelta).toBe(-shareOf(hit.dealt, [1, 4]));
    });

    it("charges a recoil move EoS never had (Wild Charge) the dex's quarter of the damage", () => {
        expect(getMoveMechanics('wildcharge').recoil).toEqual([1, 4]);
        const hit = strike('Wild Charge');
        expect(hit.userDelta).toBe(-shareOf(hit.dealt, [1, 4]));
    });

    it('charges nothing to a Rock Head user, as before', () => {
        const hit = strike('Take Down', { attackerAbility: 'Rock Head' });
        expect(hit.userDelta).toBe(0);
    });
});

/**
 * Discord 2026-12-09 (phearow, owner 2026-12-10): a Brave Bird that rolled
 * far more than the foe had left charged its user 600. Recoil is the move's
 * share of the HP the target actually LOST, so an overkill costs no more
 * than the same move finishing a foe with exactly that much HP. Every dex
 * recoil move the dungeon can cast, on a 10 HP target.
 */
describe('recoil is a share of the HP actually dealt, never the overkill', () => {
    const LAST_HP = 10;
    const recoilMoves = dexMoves('recoil')
        .map(id => pmdGenerations.get(9).moves.get(id)!)
        .filter(move => move.category !== 'Status' && !move.isZ && !move.isMax);

    it('Brave Bird into a 10 HP foe costs a third of 10, not a third of the roll', () => {
        const hit = strike('Brave Bird', { targetHp: LAST_HP });
        expect(hit.dealt).toBe(LAST_HP);
        expect(hit.userDelta).toBe(-shareOf(LAST_HP, getMoveMechanics('bravebird').recoil!));
        expect(-hit.userDelta).toBeLessThanOrEqual(LAST_HP);
    });

    it.each(recoilMoves.map(move => [move.name, move.id] as const))(
        '%s: recoil is its share of the 10 HP the foe had, at most',
        (name, id) => {
            const share = getMoveMechanics(id).recoil;
            expect(share, name).not.toBeNull();
            const attacker = body('attacker', 'Meowth', 1, { isPlayer: true });
            const target = body('target', 'Snorlax', 2);
            target.stats.hp = LAST_HP;
            const entities = [attacker, target];
            const context: TurnEngineContext = {
                getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
                canMoveTo: () => true,
                isWalkable: () => true,
                getTurnNumber: () => 1,
                getPhase: () => 'player',
                getEntitiesById: id2 => entities.find(e => e.id === id2),
                addMessage: () => undefined,
                removeEntity: () => undefined,
                applyStatusToEntity: () => false,
            };
            setGameplayRng(() => PINNED);
            CombatResolver.resolve(attacker, { type: 'attack', moveName: name }, context);
            const dealt = LAST_HP - Math.max(0, target.stats.hp);
            const recoil = START_HP - attacker.stats.hp;
            if (dealt === 0) {
                // A miss, a charge turn or an immunity: nothing dealt, nothing charged.
                expect(recoil, name).toBe(0);
                return;
            }
            expect(recoil, name).toBe(shareOf(dealt, share!));
            expect(recoil, name).toBeLessThanOrEqual(shareOf(LAST_HP, share!));
        },
    );
});
