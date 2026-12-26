import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { landedDamage } from './landed-damage';
import { isMoveImplemented } from './move-support';
import { strikeDamageContext } from './strike-inputs';
import { eggMovesFor, relearnableMoves } from '../progression/move-learn';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import {
    calculatePMDDamage,
    getMoveMechanics,
    getPMDMove,
    moveBaseCritRate,
    pmdGenerations,
    strikeDamageFactor,
} from '../../../../shared/lib/pokemon-data';
import type { MoveHitCount } from '../../../../shared/lib/pokemon-data/move-rules/move-rule';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * One scale for every move that strikes more than once (owner 2026-12-25,
 * w330, "as long as it makes sense and is fair/similar to mainline"; doc 83
 * §3.1):
 *
 *  1. An average use, misses included, deals `LOW` to `HIGH` times a plain
 *     hit of the same PP, or up to `HIGH_CONFUSED` if it confuses its user.
 *  2. No more than one use in twenty deals over `BURST` of a same-level
 *     target's HP.
 *
 * Both are worked out exactly, from the damage calc's own sixteen rolls, the
 * move's accuracy, its critical rate and its strike odds, so nothing here is
 * sampled. The bodies are doc 83's: a Lv 30 Sandshrew on a Lv 30 Meowth
 * with no types or abilities and one Attack and one Defense for both damage
 * classes, so moves are compared and not their users.
 */
const LOW = 0.5;
const HIGH = 1.3;
const HIGH_CONFUSED = 1.7;
const BURST = 1.5;
const BURST_ODDS = 0.05;

/**
 * Over the rule on purpose: the owner's condition was that a move stays close
 * to the main games, and both of these already match them. Each names its
 * main-series numbers, and the most it may reach here.
 */
const LIKE_MAINLINE: Readonly<Record<string, { powers: readonly number[]; most: number }>> = {
    // 25 power, 2 to 5 times: an average use is about a Slash. It is over
    // only because plain moves with 20 PP are weak.
    'Scale Shot': { powers: [25, 25], most: 1.45 },
    // 20, then 40, then 60 power: about one and a half Slashes when all land.
    'Triple Axel': { powers: [20, 40, 60], most: 1.55 },
};

const LEVEL = 30;
/** The PP ranges a plain hit is read in. */
const PP_BANDS: readonly (readonly [number, number])[] = [[1, 7], [8, 11], [12, 15], [16, 99]];
const bandOf = (pp: number) => PP_BANDS.findIndex(([low, high]) => pp >= low && pp <= high);

function body(id: string, speciesName: string, x: number): DungeonEntity {
    const stats = createEntityStats(speciesName, LEVEL);
    stats.spAtk = stats.atk;
    stats.spDef = stats.def;
    stats.types = [];
    stats.typeShift = {} as never;
    stats.ability = undefined;
    stats.secondAbility = undefined;
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: id === 'user' ? 'right' : 'left',
        stats,
        moves: ['Tackle'],
        isPlayer: id === 'user',
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function board() {
    const user = body('user', 'Sandshrew', 1);
    const foe = body('foe', 'Meowth', 2);
    const foeHp = foe.stats.maxHp;
    // Deep enough that no use ends early.
    foe.stats.hp = foe.stats.maxHp = 100_000;
    const context: TurnEngineContext = {
        getEntityAt: pos => [user, foe].find(b => b.position.x === pos.x && b.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        addDamageTrace: () => undefined,
        applyStatusToEntity: () => false,
    };
    return { user, foe, foeHp, context };
}

/** Damage → odds. */
type Odds = Map<number, number>;

const add = (odds: Odds, damage: number, p: number) => odds.set(damage, (odds.get(damage) ?? 0) + p);
const mean = (odds: Odds) => [...odds].reduce((sum, [damage, p]) => sum + damage * p, 0);
const oddsOver = (odds: Odds, damage: number) =>
    [...odds].reduce((sum, [d, p]) => sum + (d > damage ? p : 0), 0);

/** What a strike lands for each of the calc's sixteen rolls. */
function strikeRolls(moveName: string, isCritical: boolean, factor: number): number[] {
    const { user, foe, context } = board();
    return calculatePMDDamage(
        user.speciesName, foe.speciesName, moveName,
        strikeDamageContext(user, foe, moveName, {}, context, isCritical),
    ).damageRolls.map(roll => landedDamage(roll, {
        flat: false, burnWeakened: false, enemyTuning: null, screenScalar: 1, floorScalar: factor, wideOpenScalar: 1,
    }).landed);
}

/** One strike, its miss included. */
function strikeOdds(moveName: string, factor: number): Odds {
    const { accuracy } = getPMDMove(moveName);
    const hit = accuracy === 0 ? 1 : Math.min(1, accuracy / 100); // 0 is a sure hit
    const crit = moveBaseCritRate(moveName);
    const odds: Odds = new Map([[0, 1 - hit]]);
    for (const [isCritical, p] of [[false, 1 - crit], [true, crit]] as const) {
        const rolls = strikeRolls(moveName, isCritical, factor);
        for (const landed of rolls) add(odds, landed, (hit * p) / rolls.length);
    }
    return odds;
}

/** The odds of each strike count (`rollHitCount`'s). */
function countOdds(hits: MoveHitCount): [count: number, p: number][] {
    if (hits.min === hits.max) return [[hits.min, 1]];
    expect([hits.min, hits.max]).toEqual([2, 5]);
    let below = 0;
    return BALANCE.multihitDistribution.map(entry => {
        const p = entry.cumulativeChance - below;
        below = entry.cumulativeChance;
        return [entry.hits, p];
    });
}

/** A use that is over at its first miss (Rollout, Ice Ball: `untilMiss`). */
function untilMissOdds(moveName: string, hits: MoveHitCount): Odds {
    const total: Odds = new Map();
    let rolling: Odds = new Map([[0, 1]]);
    for (let strike = 0; strike < hits.max; strike++) {
        const next: Odds = new Map();
        const one = strikeOdds(moveName, strikeDamageFactor(hits, strike));
        for (const [a, p] of rolling) for (const [b, q] of one) add(b === 0 ? total : next, a + b, p * q);
        rolling = next;
    }
    for (const [damage, p] of rolling) add(total, damage, p);
    return total;
}

/** One whole use: every strike rolls for itself, and a miss ends nothing but an `untilMiss` use. */
function useOdds(moveName: string): Odds {
    const { hits } = getMoveMechanics(moveName);
    if (!hits) return strikeOdds(moveName, 1);
    if (hits.untilMiss) return untilMissOdds(moveName, hits);
    const total: Odds = new Map();
    let soFar: Odds = new Map([[0, 1]]);
    const counts = new Map(countOdds(hits));
    for (let strike = 0; strike < hits.max; strike++) {
        const next: Odds = new Map();
        const one = strikeOdds(moveName, strikeDamageFactor(hits, strike));
        for (const [a, p] of soFar) for (const [b, q] of one) add(next, a + b, p * q);
        soFar = next;
        const share = counts.get(strike + 1) ?? 0;
        if (share > 0) for (const [damage, p] of soFar) add(total, damage, p * share);
    }
    return total;
}

const dexNames = (): string[] => {
    const names = new Map<string, string>();
    for (let gen = 9; gen >= 3; gen--) {
        for (const move of pmdGenerations.get(gen as 9).moves) if (!names.has(move.id)) names.set(move.id, move.name);
    }
    return [...names.values()].filter(name => !name.startsWith('G-Max'));
};

const family = dexNames().filter(name => getMoveMechanics(name).hits !== null);

/** Every move a Pokémon can come by: level-up, egg or disc. */
async function learnable(): Promise<Set<string>> {
    const names = new Set<string>(
        Object.values(ITEM_REGISTRY).flatMap(item => (item.effect?.kind === 'teach-move' ? [item.effect.move] : [])),
    );
    for (const species of pmdGenerations.get(9).species) {
        for (const move of await relearnableMoves(species.name, 100)) names.add(move);
        for (const move of eggMovesFor(species.name)) names.add(move);
    }
    return names;
}

/** The median average use of the adjacent moves that strike once, by PP band. */
async function plainHits(): Promise<number[]> {
    const known = await learnable();
    const bands: number[][] = PP_BANDS.map(() => []);
    for (const name of dexNames()) {
        if (!known.has(name) || !pmdGenerations.get(9).moves.get(name) || !isMoveImplemented(name)) continue;
        const move = getPMDMove(name);
        const mechanics = getMoveMechanics(name);
        if (move.category === 'Status' || move.basePower <= 0 || move.range !== 'front-1') continue;
        if (mechanics.hits || mechanics.confusesUser || mechanics.damageRule) continue;
        if (mechanics.charge || mechanics.recharge || mechanics.selfKo) continue;
        bands[bandOf(move.pp)]!.push(mean(strikeOdds(name, 1)));
    }
    return bands.map(band => {
        expect(band.length).toBeGreaterThan(15);
        const sorted = [...band].sort((a, b) => a - b);
        const mid = sorted.length >> 1;
        return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
    });
}

describe('every multi-hit move on one scale (owner 2026-12-25)', () => {
    let plain: number[] = [];
    beforeAll(async () => {
        plain = await plainHits();
    });
    afterEach(() => resetGameplayRng());

    it('holds the whole family, the thirteen that counted their strikes twice included', () => {
        expect(family).toEqual(expect.arrayContaining([
            'Bonemerang', 'Double Hit', 'Double Iron Bash', 'Double Kick', 'Dragon Darts', 'Dual Chop', 'Dual Wingbeat',
            'Gear Grind', 'Surging Strikes', 'Tachyon Cutter', 'Triple Dive', 'Twin Beam', 'Twineedle',
            'Outrage', 'Rollout', 'Ice Ball', 'Fury Swipes', 'Triple Kick', 'Population Bomb', ...Object.keys(LIKE_MAINLINE),
        ]));
    });

    it.each(family)('%s: an average use is worth a plain hit of its PP, and none is a burst', name => {
        const odds = useOdds(name);
        const share = mean(odds) / plain[bandOf(getPMDMove(name).pp)]!;
        const { confusesUser } = getMoveMechanics(name);
        const most = LIKE_MAINLINE[name]?.most ?? (confusesUser ? HIGH_CONFUSED : HIGH);
        expect(share, `${mean(odds).toFixed(1)} HP a use`).toBeGreaterThanOrEqual(LOW);
        expect(share, `${mean(odds).toFixed(1)} HP a use`).toBeLessThanOrEqual(most);
        expect(oddsOver(odds, BURST * board().foeHp)).toBeLessThanOrEqual(BURST_ODDS);
    });

    it.each(Object.entries(LIKE_MAINLINE))('%s is over the rule only because it is the main games\' own', (name, { powers }) => {
        const { hits } = getMoveMechanics(name);
        const power = pmdGenerations.get(9).moves.get(name)!.basePower;
        expect(getPMDMove(name).basePower).toBe(power);
        expect(powers.map((_, strike) => power * strikeDamageFactor(hits, strike))).toEqual(powers);
        // Once it fits, it comes off the list.
        expect(mean(useOdds(name)) / plain[bandOf(getPMDMove(name).pp)]!).toBeGreaterThan(HIGH);
    });

    it.each(family)('%s: the combat resolver lands the strikes these odds count', name => {
        // 0.5 on every draw: every strike hits on its middle roll, and only
        // a move that always lands a critical hit does.
        setGameplayRng(() => 0.5);
        const { user, context } = board();
        const results = CombatResolver.resolve(user, { type: 'attack', moveName: name, direction: 'right' }, context);
        const { hits } = getMoveMechanics(name);
        const expected = results.map((_, strike) =>
            strikeRolls(name, moveBaseCritRate(name) > 0.5, strikeDamageFactor(hits, strike))[8]);
        expect(results.map(result => result.damage)).toEqual(expected);
        expect(results.length).toBeGreaterThanOrEqual(hits!.min);
        expect(results.length).toBeLessThanOrEqual(hits!.max);
    });
});
