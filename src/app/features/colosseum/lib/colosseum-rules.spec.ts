import type { EntityStatus } from '../../dungeon/lib/turn-system/entity-types';
import { heldAim } from '../../dungeon/lib/turn-system/held-aim';
import type { PPTracker } from '../../dungeon/lib/turn-system/pp-tracker';
import { COLOSSEUM_RULES, isColosseumRules, rulesOf, type ColosseumRules } from './colosseum-rules';
import { ColosseumSim } from './colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';

/**
 * Two-turn moves in the pit, by the rules a bout was sealed under (owner
 * 2026-12-31, doc 64 §11.7): a new bout plays them as the dungeon does, and
 * one sealed before plays them as it always did.
 */

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });

const MATCHUP: ColosseumMatchup = {
    id: 'rules',
    bout: 0,
    archetype: 'spec',
    red: [f('Venusaur', 30, ['Solar Beam'])],
    blue: [f('Snorlax', 30, ['Tackle'])],
    pit: { w: 16, h: 10 },
};

const OLD: ColosseumRules = 1;

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

function pit(rules?: ColosseumRules) {
    const sim = new ColosseumSim(MATCHUP, { seed: 1, record: true, ...(rules ? { rules } : {}) });
    const venusaur = sim.entities.find(e => e.speciesName === 'Venusaur')!;
    return { sim, venusaur };
}

/** Venusaur in the middle of its Solar Beam, the way it stands. */
function charging(rules?: ColosseumRules) {
    const { sim, venusaur } = pit(rules);
    venusaur.stats.charging = { moveName: 'Solar Beam', direction: 'right' };
    return { sim, venusaur };
}

const beams = (events: readonly ColosseumEvent[]) =>
    events.filter((e): e is Extract<ColosseumEvent, { k: 'strike' }> => e.k === 'strike' && e.move === 'Solar Beam');

/** A turn on which Venusaur cannot act, then one on which it can. */
function frozenTurn(rules?: ColosseumRules) {
    const { sim, venusaur } = charging(rules);
    venusaur.statuses = [{ type: 'freeze', turnsLeft: 9 }];
    sim.step();
    const kept = heldAim(venusaur);
    venusaur.statuses = [];
    return { kept, fired: beams(sim.step()).length };
}

/** The release turn of a Solar Beam that `shut` has closed since it charged. */
function shutRelease(shut: EntityStatus, rules?: ColosseumRules) {
    const { sim, venusaur } = charging(rules);
    venusaur.stats.lastMoveUsed = 'Solar Beam';
    venusaur.statuses = [shut];
    const events = sim.step();
    return { fired: beams(events).length, held: heldAim(venusaur) };
}

const SHUT: [string, EntityStatus][] = [
    ['Disable', { type: 'disable', turnsLeft: 9, data: { moveName: 'Solar Beam' } }],
    ['Torment', { type: 'torment', turnsLeft: 9 }],
];

describe('a new bout: two-turn moves as in the dungeon', () => {
    it('is what a sim plays by when nobody says otherwise', () => {
        expect(COLOSSEUM_RULES).toBe(3);
        expect(frozenTurn()).toEqual(frozenTurn(COLOSSEUM_RULES));
    });

    it('a fighter at double speed releases what it charged', () => {
        const { sim, venusaur } = pit();
        venusaur.stats.travelSpeed = 2;
        const casts: number[] = [];
        while (!sim.result) for (const e of beams(sim.step())) casts.push(e.hits.length);
        expect(casts.length).toBeGreaterThan(2);
        // Every other cast is the release, and it reaches Snorlax.
        expect(casts.map(n => n > 0)).toEqual(casts.map((_, i) => i % 2 === 1));
    });

    it('a fighter that cannot act on its turn loses the charge: nothing goes off, then or later', () => {
        expect(frozenTurn()).toEqual({ kept: null, fired: 0 });
    });

    it.each(SHUT)('a move %s shut since it charged does not go off, and its charge is spent', (_, shut) => {
        expect(shutRelease(shut)).toEqual({ fired: 0, held: null });
    });

    it('a release whose last PP paid for the charge still goes off', () => {
        const { sim, venusaur } = charging();
        const { pp } = sim as never as { pp: PPTracker };
        while (pp.canUseMove(venusaur.id, 'Solar Beam')) pp.deductPP(venusaur.id, 'Solar Beam');
        expect(beams(sim.step())).toHaveLength(1);
    });
});

describe('a bout sealed before the rules had a number', () => {
    it('is read as the old rules, and a numbered one as its own', () => {
        expect(rulesOf({})).toBe(OLD);
        expect(rulesOf({ rules: 2 })).toBe(2);
        expect([1, 2, 3, 0, 4, '2', null, undefined].map(isColosseumRules)).toEqual([true, true, true, false, false, false, false, false]);
    });

    it('a fighter at double speed still throws every charge away', () => {
        const { sim, venusaur } = pit(OLD);
        venusaur.stats.travelSpeed = 2;
        const casts: number[] = [];
        while (!sim.result) for (const e of beams(sim.step())) casts.push(e.hits.length);
        expect(casts.length).toBeGreaterThan(2);
        expect(casts.every(n => n === 0)).toBe(true);
    });

    it('a fighter that cannot act keeps its charge, and it goes off once it can', () => {
        expect(frozenTurn(OLD)).toEqual({ kept: 'right', fired: 1 });
    });

    it.each(SHUT)('a move %s shut since it charged goes off anyway', (_, shut) => {
        expect(shutRelease(shut, OLD)).toEqual({ fired: 1, held: null });
    });
});

/** Rules 3: a strike has one type. A bout sealed before rolled these as one type and read them as another. */
describe('a strike’s type, by the rules the bout was sealed under', () => {
    const damage = (rules: ColosseumRules | undefined, [species, move, foe]: [string, string, string]) => {
        const matchup: ColosseumMatchup = { ...MATCHUP, red: [f(species, 30, [move])], blue: [f(foe, 30, ['Splash'])] };
        const sim = new ColosseumSim(matchup, { seed: 1, record: true, ...(rules ? { rules } : {}) });
        const hits: number[] = [];
        while (!sim.result) for (const e of sim.step()) if (e.k === 'strike' && e.id === 'r0') hits.push(...e.hits.map(h => h.dmg ?? 0));
        return hits;
    };
    const SPLIT: [string, string, string][] = [['Tauros-Paldea-Aqua', 'Raging Bull', 'Golem'], ['Oricorio', 'Revelation Dance', 'Ferrothorn']];

    it.each(SPLIT)('%s’s %s on %s: rules 1 and 2 play alike, and rules 3 does not', (...bout) => {
        expect(damage(2, bout)).toEqual(damage(1, bout));
        expect(damage(3, bout)).not.toEqual(damage(2, bout));
        expect(damage(undefined, bout)).toEqual(damage(3, bout));
    });

    it.each(['Cut', 'Hold Back', 'Burn Up', 'V-create'])('%s has its power by rules 3, and deals 1 a hit by rules 1 and 2', move => {
        const bout: [string, string, string] = ['Mew', move, 'Snorlax'];
        const landed = (rules?: ColosseumRules) => damage(rules, bout).filter(dmg => dmg > 0);
        expect(damage(2, bout)).toEqual(damage(1, bout));
        expect(new Set(landed(2))).toEqual(new Set([1]));
        // The most, since the last hit is only as big as the HP left.
        expect(Math.max(...landed())).toBeGreaterThan(5);
    });

    it.each([
        ['Steel Roller', 'Golduck'], ['Poltergeist', 'Golduck'], ['Synchronoise', 'Snorlax'], ['Sky Drop', 'Pidgeot'],
    ])('%s on a %s: 1 a hit by rules 1 and 2, and never used by rules 3, where it would fail', (move, foe) => {
        const used = (rules: ColosseumRules) => {
            const sim = new ColosseumSim({ ...MATCHUP, red: [f('Mew', 30, [move])], blue: [f(foe, 30, ['Splash'])] }, { seed: 1, record: true, rules });
            const hits: (number | undefined)[] = [];
            while (!sim.result) for (const e of sim.step()) if (e.k === 'strike' && e.id === 'r0' && e.move === move) hits.push(...e.hits.map(h => h.dmg));
            return hits;
        };
        expect(used(2)).toEqual(used(1));
        expect(new Set(used(2).filter(dmg => dmg))).toEqual(new Set([1]));
        expect(used(3)).toEqual([]);
    });

    it('a move that always had one type plays alike under 2 and 3', () => {
        expect(damage(3, ['Tauros', 'Raging Bull', 'Snorlax'])).toEqual(damage(2, ['Tauros', 'Raging Bull', 'Snorlax']));
    });
});
