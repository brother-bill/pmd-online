import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, hasStatus } from './status-engine';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { getMoveMechanics } from '../../../../shared/lib/pokemon-data/pmd-move-mechanics';
import { getPMDMove, moveDetails } from '../../../../shared/lib/pokemon-data/pmd-move-adapter';
import { explainPMDDamage } from '../../../../shared/lib/pokemon-data/pmd-damage';
import { BALANCE } from '../../../../shared/config/balance.config';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Doc 83 §3.1 and §4.4 through the real `CombatResolver`: an Explorers of
 * Sky move strikes as many times as Sky's row says, a move Sky never had is
 * held to `BALANCE.moveRules.hitCap`, and a rising move's strikes land 1×,
 * 2× and 3×. The gameplay stream is pinned, so every count and every draw
 * is exact: one draw for a [2, 5] count, none for a fixed one, then
 * accuracy, crit and variance per strike (nothing here has a secondary).
 */

function body(id: string, speciesName: string, x: number, isPlayer: boolean): DungeonEntity {
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position: { x, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: createEntityStats(speciesName, 30),
        moves: ['Tackle'],
        isPlayer,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** `attackerSpecies` one tile left of a 10,000-HP `foeSpecies` (Snorlax), facing it. */
function duel(attackerSpecies: string, foeSpecies = 'Snorlax') {
    const attacker = body('p', attackerSpecies, 1, true);
    const target = body('e', foeSpecies, 2, false);
    target.stats.hp = target.stats.maxHp = 10_000;
    const messages: string[] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => [attacker, target].find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        addDamageTrace: () => undefined,
        applyStatusToEntity: () => true,
    };
    return { attacker, target, context, messages };
}

/**
 * One use of `moveName` on a stream that answers `first` to its first draw
 * and 0.5 after: every strike hits, none crits, and each takes the middle
 * roll, so two strikes of a flat move deal the same.
 */
function use(attackerSpecies: string, moveName: string, first = 0.5) {
    const rng = vi.fn(() => 0.5).mockReturnValueOnce(first);
    setGameplayRng(rng);
    const { attacker, target, context, messages } = duel(attackerSpecies);
    const results = CombatResolver.resolve(attacker, { type: 'attack', moveName }, context);
    return { results, damage: results.map(result => result.damage), draws: rng.mock.calls.length, messages, target };
}

describe('multi-hit moves: Explorers of Sky counts and the hit cap', () => {
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
    });

    it('strikes an EoS [2, 5] move as often as Sky says, on BALANCE.multihitDistribution', () => {
        expect(getMoveMechanics('Fury Swipes').sources.hits).toBe('eos');
        for (const entry of BALANCE.multihitDistribution) {
            // Just under the entry's cumulative chance is that entry's count.
            const { damage, draws, messages } = use('Meowth', 'Fury Swipes', entry.cumulativeChance - 0.01);
            expect(damage).toHaveLength(entry.hits);
            expect(new Set(damage).size).toBe(1);
            expect(draws).toBe(1 + entry.hits * 3);
            expect(messages.join(' ')).toContain(`Hit ${entry.hits} times!`);
        }
    });

    it('strikes an EoS fixed count with no count draw (Double Kick twice)', () => {
        expect(getMoveMechanics('Double Kick').sources.hits).toBe('eos');
        const { damage, draws } = use('Hitmonlee', 'Double Kick');
        expect(damage).toHaveLength(2);
        expect(draws).toBe(2 * 3);
    });

    it('counts each of two strikes once: Gear Grind is two Metal Claws, both 50 power (2026-12-25)', () => {
        // `@smogon/calc` ignores a one-strike request for a fixed count, so
        // each of the two used to land the damage of both.
        const [claw] = use('Klinklang', 'Metal Claw').damage;
        expect(getPMDMove('Gear Grind').basePower).toBe(getPMDMove('Metal Claw').basePower);
        const { damage, target } = use('Klinklang', 'Gear Grind');
        expect(damage).toEqual([claw, claw]);
        expect(target.stats.hp).toBe(10_000 - 2 * claw!);
    });

    it('counts each of three strikes once: Triple Dive\'s 30 power lands under one Aqua Jet (40)', () => {
        // A Ditto shares no type with either Water move, so only the power
        // differs: 30 a strike is under 40, and over half of it.
        const [jet] = use('Ditto', 'Aqua Jet').damage;
        const { damage, target } = use('Ditto', 'Triple Dive');
        expect(damage).toHaveLength(3);
        expect(new Set(damage).size).toBe(1);
        expect(damage[0]).toBeLessThan(jet!);
        expect(damage[0]).toBeGreaterThan(jet! / 2);
        expect(target.stats.hp).toBe(10_000 - 3 * damage[0]!);
    });

    it('strikes Fury Cutter twice at 20 power a strike, the text it carries (Discord 2026-12-10)', () => {
        const mechanics = getMoveMechanics('Fury Cutter');
        expect(mechanics.hits).toEqual({ min: 2, max: 2 });
        expect(mechanics.sources.hits).toBe('eos');
        const details = moveDetails('Fury Cutter');
        expect(details.basePower).toBe(20);
        expect(details.description).toBe('Strikes the target twice in one turn.');
        // The calc strikes with that 20, not the dex's 40.
        expect(explainPMDDamage('Scyther', 'Snorlax', 'Fury Cutter', { hitsOverride: 1 }).trace.power).toBe(20);
        const { damage, draws, messages, target } = use('Scyther', 'Fury Cutter');
        expect(damage).toHaveLength(2);
        expect(new Set(damage).size).toBe(1);
        expect(damage[0]).toBeGreaterThan(0);
        expect(target.stats.hp).toBe(10_000 - 2 * damage[0]);
        expect(draws).toBe(2 * 3);
        expect(messages.join(' ')).toContain('Hit 2 times!');
    });

    it('caps Population Bomb, a move Sky never had, at five strikes with its power unchanged', () => {
        expect(getMoveMechanics('Population Bomb').hits).toEqual({ min: BALANCE.moveRules.hitCap, max: BALANCE.moveRules.hitCap });
        expect(getMoveMechanics('Population Bomb').sources.hits).toBe('rule');
        const { damage, draws, messages } = use('Maushold', 'Population Bomb');
        expect(damage).toHaveLength(5);
        expect(new Set(damage).size).toBe(1);
        expect(damage[0]).toBeGreaterThan(0);
        expect(draws).toBe(5 * 3);
        expect(messages.join(' ')).toContain('Hit 5 times!');
    });

    it('keeps the counts the cap does not reach: Surging Strikes 3, Dragon Darts 2 on its one target', () => {
        const surging = use('Urshifu-Rapid-Strike', 'Surging Strikes');
        expect(surging.damage).toHaveLength(3);
        expect(surging.draws).toBe(3 * 3);
        expect(getMoveMechanics('Surging Strikes').sources.hits).toBe('dex');

        const darts = use('Dragapult', 'Dragon Darts');
        expect(darts.damage).toHaveLength(2);
        expect(darts.results.every(result => result.targetId === 'e')).toBe(true);
    });

    it('rolls a non-EoS [2, 5] move (Scale Shot, Water Shuriken) on the same odds', () => {
        expect(use('Dragonite', 'Scale Shot', 0.9).damage).toHaveLength(5);
        expect(use('Dragonite', 'Scale Shot', 0.2).damage).toHaveLength(2);
        expect(use('Greninja', 'Water Shuriken', 0.5).damage).toHaveLength(3);
    });

    it.each([
        ['Triple Kick', 'Hitmontop', 'eos'],
        ['Triple Axel', 'Weavile', 'rule'],
    ] as const)('%s rises: its second and third strikes deal 2x and 3x, with no extra draw', (move, species, source) => {
        expect(getMoveMechanics(move).sources.hits).toBe(source);
        const { damage, draws, target } = use(species, move);
        expect(damage).toHaveLength(3);
        const [one, two, three] = damage;
        expect(one).toBeGreaterThan(0);
        // The factor lands on the strike's damage before it is floored.
        expect(two).toBeGreaterThanOrEqual(2 * one);
        expect(two).toBeLessThan(2 * (one + 1));
        expect(three).toBeGreaterThanOrEqual(3 * one);
        expect(three).toBeLessThan(3 * (one + 1));
        expect(target.stats.hp).toBe(10_000 - one - two - three);
        expect(draws).toBe(3 * 3);
    });
});

/**
 * One use of a rampage by a Dragonite, with the real `StatusEngine` behind
 * `applyStatusToEntity` (so Own Tempo and a confusion already there are the
 * engine's), on the same stream as `use`. Each status the use asks for is
 * logged as `[<status>]` where it was asked, so its place among the lines
 * shows. `faintAfterStrike` knocks the user out once that strike resolves,
 * as a Rough Skin or a Rocky Helmet would.
 */
function rampage(
    moveName: string,
    options: { first?: number; foe?: string; ability?: string; faintAfterStrike?: number; confused?: boolean } = {},
) {
    const rng = vi.fn(() => 0.5).mockReturnValueOnce(options.first ?? 0.5);
    setGameplayRng(rng);
    const { attacker, target, context, messages } = duel('Dragonite', options.foe);
    if (options.ability) attacker.stats.abilityOverride = options.ability;
    const engine = new StatusEngine();
    if (options.confused) engine.apply(attacker, 'confusion');
    const drawsBefore = rng.mock.calls.length;
    const asked: string[] = [];
    context.applyStatusToEntity = (entity, status, source, data, opts) => {
        asked.push(`${entity.id}:${status}`);
        messages.push(`[${status}]`);
        return engine.apply(entity, status, context.addMessage, source, data, opts);
    };
    const damage: number[] = [];
    let strike = 0;
    for (const resolve of CombatResolver.strikes(attacker, { type: 'attack', moveName }, context)) {
        damage.push(...resolve().map(result => result.damage));
        if (++strike === options.faintAfterStrike) attacker.stats.hp = 0;
    }
    return { attacker, target, damage, asked, messages, draws: rng.mock.calls.length - drawsBefore };
}

describe('rampages: Outrage, Thrash, Petal Dance and Raging Fury (doc 83 §3.1)', () => {
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
    });

    it.each(['Outrage', 'Petal Dance', 'Raging Fury'])(
        '%s draws its strike count once, then confuses its user once, after the last strike',
        moveName => {
            expect(getMoveMechanics(moveName).confusesUser).toBe(true);
            for (const entry of BALANCE.multihitDistribution) {
                const { attacker, damage, asked, messages, draws } = rampage(moveName, {
                    first: entry.cumulativeChance - 0.01,
                });
                expect(damage).toHaveLength(entry.hits);
                expect(damage.every(hit => hit > 0)).toBe(true);
                // The count, accuracy, crit and roll per strike, and the
                // confusion's length: nothing per strike for the confusion.
                expect(draws).toBe(1 + entry.hits * 3 + 1);
                expect(asked).toEqual(['p:confusion']);
                expect(hasStatus(attacker, 'confusion')).toBe(true);
                const hitLine = messages.findIndex(line => line.includes(`Hit ${entry.hits} times!`));
                expect(hitLine).toBeGreaterThanOrEqual(0);
                expect(messages.indexOf('[confusion]')).toBeGreaterThan(hitLine);
            }
        },
    );

    it('Thrash strikes three times with no count draw, as Explorers\' Thrash, then confuses its user once', () => {
        expect(getMoveMechanics('Thrash').confusesUser).toBe(true);
        const { attacker, damage, asked, messages, draws } = rampage('Thrash', { first: 0.01 });
        expect(damage).toHaveLength(3);
        expect(damage.every(hit => hit > 0)).toBe(true);
        // Accuracy, crit and roll per strike, and the confusion's length.
        expect(draws).toBe(3 * 3 + 1);
        expect(asked).toEqual(['p:confusion']);
        expect(hasStatus(attacker, 'confusion')).toBe(true);
        expect(messages.indexOf('[confusion]')).toBeGreaterThan(messages.findIndex(line => line.includes('Hit 3 times!')));
    });

    it('strikes weaker than one plain hit: Outrage\'s three strikes land under two of Dragon Claw\'s (owner 2026-12-21)', () => {
        // 0.5 on every draw: three strikes of Outrage (38 power each, from
        // 120), one of Dragon Claw (80), the same roll and no crit.
        const outrage = rampage('Outrage').damage;
        const claw = rampage('Dragon Claw').damage;
        expect(outrage).toHaveLength(3);
        expect(claw).toHaveLength(1);
        for (const strike of outrage) expect(strike).toBeLessThan(claw[0]!);
        const total = outrage.reduce((sum, hit) => sum + hit, 0);
        expect(total).toBeGreaterThan(claw[0]!);
        expect(total).toBeLessThan(2 * claw[0]!);
    });

    it('confuses nobody when no strike landed damage (Outrage on a Wonder Guard Shedinja)', () => {
        const { attacker, damage, asked } = rampage('Outrage', { foe: 'Shedinja' });
        expect(damage.length).toBeGreaterThanOrEqual(2);
        expect(damage.every(hit => hit === 0)).toBe(true);
        expect(asked).toEqual([]);
        expect(hasStatus(attacker, 'confusion')).toBe(false);
    });

    it('spares a user knocked out mid-use: no more strikes, and no confusion', () => {
        const { damage, asked, draws } = rampage('Outrage', { first: 0.9, faintAfterStrike: 2 });
        expect(damage).toHaveLength(2);
        expect(asked).toEqual([]);
        expect(draws).toBe(1 + 2 * 3);
    });

    it('lets Own Tempo hold: the engine refuses the confusion and says so', () => {
        const { attacker, asked, messages } = rampage('Outrage', { ability: 'Own Tempo' });
        expect(asked).toEqual(['p:confusion']);
        expect(hasStatus(attacker, 'confusion')).toBe(false);
        expect(messages.at(-1)).toContain('is unaffected!');
    });

    it('leaves a confusion already there as it was, with no second line', () => {
        const { attacker, asked } = rampage('Outrage', { confused: true });
        expect(asked).toEqual([]);
        expect(attacker.statuses?.filter(status => status.type === 'confusion')).toHaveLength(1);
    });

    it('locks nothing: the next use is a free choice, and a plain multi-hit confuses nobody', () => {
        const { attacker } = rampage('Outrage');
        expect(attacker.statuses?.map(status => status.type)).toEqual(['confusion']);
        expect(rampage('Fury Attack').asked).toEqual([]);
    });
});
