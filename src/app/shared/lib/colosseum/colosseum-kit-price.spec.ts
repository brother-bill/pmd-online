import { BALANCE } from '../../config/balance.config';
import { COLOSSEUM_KIT_POWER } from '../../config/colosseum-kit-power.generated';
import { colosseumSimVersion } from './colosseum-fingerprint';
import { makePiece } from './colosseum-kit';
import { kitLift, pieceLift, plainKey, pricedKitLift, referenceValue, typeReach, type KitPowerTable } from './colosseum-kit-price';
import type { ColosseumFighterSpec, ColosseumMatchup, KitPiece, KitRarity } from './colosseum-types';

const C = BALANCE.colosseum;

const f = (species: string): ColosseumFighterSpec => ({ species, level: 20, moves: ['Tackle'] });
const many = (n: number, species: string) => Array.from({ length: n }, () => f(species));

function matchup(red: ColosseumFighterSpec[], blue: ColosseumFighterSpec[]): ColosseumMatchup {
    return { id: 'spec', bout: 1, archetype: 'spec', red, blue, pit: { w: 18, h: 12 } };
}

const piece = (template: string, rarity: KitRarity, roll: { value?: number; param?: string } = {}): KitPiece =>
    makePiece(template, template, rarity, roll)!;

const TABLE: KitPowerTable = {
    simVersion: 'spec',
    lift: [
        {},
        {
            [plainKey('muscleBand', 'rare')]: 0.1,
            [plainKey('typeBoost', 'uncommon')]: 0.08,
            [plainKey('giantsBelt', 'rare')]: 0.2,
            [plainKey('rallyFlag', 'rare')]: 0.12,
            focusSash: 0.06,
            callForBackup: 0.15,
            heatRock: -0.04,
        },
    ],
    typical: [0, 0.1],
    swarmRef: [1, 4],
};

describe('pricing the kit into the line', () => {
    it('scales a plain piece by its roll against the value it was measured at', () => {
        const m = matchup(many(3, 'Machop'), many(3, 'Geodude'));
        const ref = referenceValue('muscleBand', 'rare')!;
        expect(pieceLift(piece('muscleBand', 'rare', { value: ref }), m, 'red', TABLE)).toBeCloseTo(0.1, 9);
        const top = C.pieceRolls.stat.rare[1];
        expect(pieceLift(piece('muscleBand', 'rare', { value: top }), m, 'red', TABLE)).toBeCloseTo((0.1 * top) / ref, 9);
    });

    it('prices a type piece by the share of the side it reaches', () => {
        const m = matchup([f('Charmander'), f('Vulpix'), f('Machop'), f('Rattata')], many(2, 'Geodude'));
        expect(typeReach(m, 'red', 'Fire')).toBe(0.5);
        const ref = referenceValue('typeBoost', 'uncommon')!;
        expect(pieceLift(piece('typeBoost', 'uncommon', { value: ref, param: 'Fire' }), m, 'red', TABLE)).toBeCloseTo(0.04, 9);
        expect(pieceLift(piece('typeBoost', 'uncommon', { value: ref, param: 'Ice' }), m, 'red', TABLE)).toBe(0);
    });

    it('prices a titan piece only for a side that is outnumbered, a swarm piece by its bodies', () => {
        const ref = referenceValue('giantsBelt', 'rare')!;
        const belt = piece('giantsBelt', 'rare', { value: ref });
        expect(pieceLift(belt, matchup([f('Onix')], many(6, 'Rattata')), 'red', TABLE)).toBeCloseTo(0.2, 9);
        expect(pieceLift(belt, matchup(many(6, 'Onix'), many(6, 'Rattata')), 'red', TABLE)).toBe(0);
        const flag = piece('rallyFlag', 'rare', { value: referenceValue('rallyFlag', 'rare')! });
        // Measured on 4 bodies past `swarmFrom`: 8 past it is twice the lift, none past it is nothing.
        expect(pieceLift(flag, matchup(many(C.swarmFrom + 8, 'Rattata'), many(2, 'Onix')), 'red', TABLE)).toBeCloseTo(0.24, 9);
        expect(pieceLift(flag, matchup(many(C.swarmFrom, 'Rattata'), many(2, 'Onix')), 'red', TABLE)).toBe(0);
    });

    it('never pays MORE for a kit than for none, and counts a unique effect once', () => {
        const m = matchup(many(3, 'Charmander'), many(3, 'Squirtle'));
        expect(pieceLift(piece('heatRock', 'rare'), m, 'red', TABLE)).toBe(0);
        const sash = piece('focusSash', 'uncommon');
        expect(kitLift([sash, { ...sash, id: 'k2' }], m, 'red', TABLE)).toBeCloseTo(0.06, 9);
        // Reinforcements stack: two calls bring two bodies.
        const call = piece('callForBackup', 'rare');
        expect(kitLift([call, { ...call, id: 'k2' }], m, 'red', TABLE)).toBeCloseTo(0.3, 9);
        expect(kitLift([], m, 'red', TABLE)).toBe(0);
    });

    it('charges a typical kit in full and a lucky one in part', () => {
        expect(pricedKitLift(0.05, 1, TABLE)).toBe(0.05);
        expect(pricedKitLift(0.1, 1, TABLE)).toBe(0.1);
        expect(pricedKitLift(0.3, 1, TABLE)).toBeCloseTo(0.1 + C.kitPriceShare * 0.2, 9);
    });

    it('ships a power table measured on this sim', () => {
        expect(COLOSSEUM_KIT_POWER.simVersion).toBe(colosseumSimVersion());
        expect(COLOSSEUM_KIT_POWER.lift).toHaveLength(C.ladder.length);
        expect(COLOSSEUM_KIT_POWER.typical).toHaveLength(C.ladder.length);
        for (const t of COLOSSEUM_KIT_POWER.typical) expect(t).toBeGreaterThanOrEqual(0);
    });
});
