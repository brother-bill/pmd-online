import { Move } from '@smogon/calc/dist/adaptable.js';
import { Dex } from '@pkmn/dex';

import { calculatePMDDamage, unlistedMoveRow } from './pmd-damage';
import { dexMove, getPMDMove } from './pmd-move-adapter';
import { moveDamageRule } from './pmd-move-power';
import { pmdGenerations } from './pmd-generations';
import type { PMDDamageContext } from './pmd-types';

/**
 * Every damaging move deals damage. The calculator answers a move it has no
 * data for with a 0, which the roll's floor turned into a hit of 1: Cut, Hold
 * Back, Burn Up and V-create did that to everything until 2027-01-01.
 */

/** Everything a variable or fixed move can ask for, so any move resolves. */
const CONTEXT: Partial<PMDDamageContext> = {
    attackerLevel: 50, defenderLevel: 50, attackerHp: 150, defenderHp: 150, attackerHpFraction: 1, defenderHpFraction: 1,
    magnitudeLevel: 7, stockpileCount: 1, presentPower: 40, psywaveRatio: 256, movePpFraction: 1, attackerIq: 0, dungeonId: 'tiny-woods',
};
/** Four ordinary bodies, and Pidgey: between them no type, weight or shared type spares them all. */
const TARGETS = ['Golem', 'Mew', 'Gengar', 'Snorlax', 'Pidgey'];

const hits = (move: string, more: Partial<PMDDamageContext> = {}) =>
    TARGETS.map(target => calculatePMDDamage('Mew', target, move, { ...CONTEXT, ...more }).damage);
const feeble = (move: string, more?: Partial<PMDDamageContext>) => hits(move, more).every(([, max]) => max <= 1);

/** In the dex's lists, and the ones it keeps out of them that are still moves of a main-series game. */
const EVERY_MOVE = Dex.forGen(9).moves.all().filter(move => {
    if (!dexMove(move.name) || move.isZ || move.isMax) return false;
    const { id, category } = getPMDMove(move.name);
    // A Struggle is out of PP, which nobody here can be: nothing casts it.
    return category !== 'Status' && moveDamageRule(id) !== 'resolver' && id !== 'struggle';
}).map(move => move.name);

/** The moves the calculator's generation has no row for. */
const UNLISTED = EVERY_MOVE.filter(name => !pmdGenerations.get(9).moves.get(name));

/** What its own rule asks for before it is damage at all, and the strike that has it. */
const NEEDS: Readonly<Record<string, Partial<PMDDamageContext>>> = {
    // The user's HP below the target's.
    'Endeavor': { attackerHp: 50 },
};

describe('every damaging move', () => {
    it('deals more than 1 to somebody ordinary, unless its own rule stops it', () => {
        expect(EVERY_MOVE.length).toBeGreaterThan(550);
        expect(EVERY_MOVE.filter(move => feeble(move))).toEqual(Object.keys(NEEDS));
    });

    it.each(Object.entries(NEEDS))('%s is damage where its rule is met', (move, met) => {
        expect(Math.min(...hits(move, met).map(([min]) => min))).toBeGreaterThan(20);
    });
});

/**
 * The calculator has conditions of its own, by move name, and answers 0 where
 * one is not met: a Synchronoise into a Golem, a Sky Drop on a Snorlax. The
 * turn system owns those conditions and fails the move itself, so a strong
 * move that deals 1 to anybody here is one it has to be taught.
 */
it('no move of 60 power or more deals 1 to any one of them', () => {
    const met = (move: string) => NEEDS[move] ?? {};
    const strong = EVERY_MOVE.filter(move => getPMDMove(move).basePower >= 60);
    expect(strong.length).toBeGreaterThan(400);
    expect(strong.filter(move => hits(move, met(move)).some(([, max]) => max <= 1))).toEqual([]);
});

describe('the moves the calculator has no data for', () => {
    it('are these', () => {
        expect(UNLISTED.sort()).toEqual([
            'Baddy Bad', 'Blazing Torque', 'Bouncy Bubble', 'Burn Up', 'Buzzy Buzz', 'Combat Torque', 'Cut', 'Floaty Fall',
            'Freezy Frost', 'Glitzy Glow', 'Hold Back', 'Magical Torque', 'Nihil Light', 'Noxious Torque', 'Pika Papow',
            'Sappy Seed', 'Sizzly Slide', 'Sparkly Swirl', 'Splishy Splash', 'V-create', 'Veevee Volley', 'Wicked Torque', 'Zippy Zap',
        ]);
    });

    it.each(UNLISTED)('%s has the dex’s own power, type and category', name => {
        const dex = Dex.forGen(9).moves.get(name);
        // The dex works the partner moves' power out from friendship, and says 0.
        expect(getPMDMove(name)).toMatchObject({ name, basePower: dex.basePower || 102, type: dex.type, category: dex.category });
    });

    it.each([
        ['Cut', 'Strength', 50 / 80], ['Hold Back', 'Tackle', 1], ['Burn Up', 'Overheat', 1], ['V-create', 'Flare Blitz', 180 / 120],
        ['Splishy Splash', 'Surf', 1], ['Blazing Torque', 'Fire Punch', 80 / 75], ['Veevee Volley', 'Strength', 102 / 80],
    ])('%s hits as %s does, by its power', (move, like, ratio) => {
        const like50 = hits(like);
        hits(move).forEach(([, max], i) => expect(Math.abs(max - like50[i][1] * ratio)).toBeLessThanOrEqual(2));
    });

    it('a known move reads the same off our row as off the calculator’s own', () => {
        const gen = pmdGenerations.get(9);
        const different = [...gen.moves].filter(move => move.category !== 'Status' && !move.isZ && !move.isMax).filter(move => {
            const { basePower, category, type } = move;
            const own = new Move(gen, move.name);
            const row = { ...unlistedMoveRow(getPMDMove(move.name)), basePower, category, type };
            const ours = new Move({ ...gen, num: gen.num, moves: { get: () => undefined } } as never, move.name, { overrides: row });
            const read = (m: Move) => JSON.stringify({ ...m, gen: null, overrides: null, flags: { ...m.flags } });
            return read(own) !== read(ours);
        }).map(move => move.name);
        expect(different).toEqual([]);
    });

    it('a name no game has is the Tackle its card shows', () => {
        expect(hits('Not A Move')).toEqual(hits('Tackle'));
    });

    it('an old Colosseum bout still deals its 1', () => {
        for (const move of ['Cut', 'Hold Back', 'Burn Up', 'V-create']) expect(feeble(move, { oldMoveTypes: true }), move).toBe(true);
        for (const move of ['Steel Roller', 'Poltergeist']) expect(feeble(move, { terrain: 'grassyTerrain', oldMoveTypes: true }), move).toBe(true);
    });
});
