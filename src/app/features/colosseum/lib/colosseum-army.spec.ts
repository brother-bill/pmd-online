import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_DRAFT_POOL, COLOSSEUM_LEGENDS, COLOSSEUM_RECRUIT_POOLS } from '../config/colosseum.config';
import { shippedBank } from '../../../../testing/colosseum/shipped-bank';
import { pmdGenerations } from '../../../shared/lib/pokemon-data';
import {
    addMember,
    armyCapFor,
    armyFighters,
    armyHasRoom,
    armyLevelFor,
    armyMatchup,
    armyMoves,
    armyPitFor,
    bankFields,
    defeatedOffers,
    isLegend,
    recruitOffers,
    recruitTier,
    starterOffers,
    validArmy,
    type ArmyMember,
} from './colosseum-army';
import { cardSpecies, drawOpponents, ladderRowFor, resolveOpponents, type ArmyOpponent } from './colosseum-opponents';
import { formationArea, spawnTiles } from './colosseum-sim';
import { kittedMatchup } from './colosseum-kit-effects';
import { makePiece } from './colosseum-kit';

const C = BALANCE.colosseum;
const bank = shippedBank();

const opponentsFor = (seed: number): ArmyOpponent[] => resolveOpponents(bank, drawOpponents(bank, seed)!)!;
const member = (species: string, from: ArmyMember['from'] = 'starter'): ArmyMember => ({ species, from });

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('the army card (doc 64 v2.1 §1.1)', () => {
    it('is six bouts: one starter, one more Pokémon a bout, capped at six', () => {
        expect(C.bouts).toBe(6);
        expect(Array.from({ length: C.bouts }, (_, b) => armyCapFor(b))).toEqual([1, 2, 3, 4, 5, 6]);
        expect(armyCapFor(C.bouts - 1)).toBe(C.teamCap);
        expect(armyCapFor(99)).toBe(C.teamCap);
        // The army level climbs every bout, so the team visibly grows; how
        // hard a bout is comes from the opponent's level shift.
        for (let b = 1; b < C.bouts; b++) expect(armyLevelFor(b)).toBeGreaterThan(armyLevelFor(b - 1));
    });

    it('fights every bout in a pit cut for six a side: even width, room for the formation and the gap', () => {
        for (let b = 0; b < C.bouts; b++) {
            const pit = armyPitFor(b);
            expect(pit.w % 2, `bout ${b}`).toBe(0);
            expect(pit.w).toBeLessThanOrEqual(C.ladder[ladderRowFor(b)]!.pit[0]);
            const red = formationArea(pit, 'red');
            const blue = formationArea(pit, 'blue');
            expect(red.x0).toBeGreaterThanOrEqual(0);
            expect(blue.x1).toBeLessThan(pit.w);
            expect(blue.x0 - red.x1).toBe(C.frontGap);
            // Six a side stand on their default tiles, inside their own area.
            for (const side of ['red', 'blue'] as const) {
                const area = formationArea(pit, side);
                const tiles = spawnTiles(C.teamCap, pit, side);
                expect(new Set(tiles.map(t => `${t.x},${t.y}`)).size).toBe(C.teamCap);
                for (const t of tiles) {
                    expect(t.x >= area.x0 && t.x <= area.x1 && t.y >= 0 && t.y < pit.h).toBe(true);
                }
            }
        }
    });
});

describe('the starter offers (§1.2 R1: pick 1 of 3)', () => {
    const primary = (species: string) => pmdGenerations.get(9).species.get(species)!.types[0];

    it('are deterministic per seed, distinct, off the card, never a legend, always fielded by the bank', () => {
        const species = new Set<string>();
        for (let seed = 0; seed < 300; seed++) {
            const card = cardSpecies(opponentsFor(seed));
            const offers = starterOffers(bank, seed, card);
            expect(offers).toEqual(starterOffers(bank, seed, card));
            expect(offers).toHaveLength(C.starterOffers);
            expect(new Set(offers.map(o => o.species)).size).toBe(C.starterOffers);
            for (const o of offers) {
                expect(o).toEqual({ species: o.species, from: 'starter' });
                expect(card.has(o.species), `${o.species} is on the card`).toBe(false);
                expect(COLOSSEUM_DRAFT_POOL).toContain(o.species);
                expect((COLOSSEUM_LEGENDS as readonly string[]).includes(o.species)).toBe(false);
                expect(armyMoves(bank, o.species, 0)).not.toBeNull();
                species.add(o.species);
            }
        }
        expect(species.size).toBeGreaterThan(30);
        expect(starterOffers(bank, 1, new Set())).not.toEqual(starterOffers(bank, 2, new Set()));
    });

    it('each have a different primary type when the pool has that many', () => {
        for (let seed = 0; seed < 100; seed++) {
            const offers = starterOffers(bank, seed, cardSpecies(opponentsFor(seed)));
            expect(new Set(offers.map(o => primary(o.species))).size).toBe(C.starterOffers);
        }
    });

    it('fall back to repeats of a type when the pool runs short of types', () => {
        const pool = COLOSSEUM_DRAFT_POOL.filter(s => bankFields(bank, s) && !isLegend(s));
        const water = pool.filter(s => primary(s) === 'Water');
        const keep = new Set([...water.slice(0, 4), pool.find(s => primary(s) === 'Fire')!]);
        const offers = starterOffers(bank, 5, new Set(pool.filter(s => !keep.has(s))));
        expect(offers).toHaveLength(C.starterOffers);
        expect(offers.some(o => primary(o.species) === 'Fire')).toBe(true);
        expect(offers.filter(o => primary(o.species) === 'Water')).toHaveLength(C.starterOffers - 1);
    });

    it('are fewer when the pool runs short, and none when the whole pool is on the card', () => {
        const pool = COLOSSEUM_DRAFT_POOL.filter(s => bankFields(bank, s) && !isLegend(s));
        expect(starterOffers(bank, 1, new Set(pool.slice(1)))).toEqual([{ species: pool[0], from: 'starter' }]);
        expect(starterOffers(bank, 1, new Set(COLOSSEUM_DRAFT_POOL))).toEqual([]);
    });
});

describe('recruit offers (§1.3 R3)', () => {
    it('are deterministic per (seed, bout), distinct, off the card and new to the army', () => {
        const seed = 77;
        const card = cardSpecies(opponentsFor(seed));
        const army = [starterOffers(bank, seed, card)[0]!];
        for (let bout = 1; bout < C.bouts; bout++) {
            const offers = recruitOffers(bank, seed, bout, army, card);
            expect(offers).toEqual(recruitOffers(bank, seed, bout, army, card));
            expect(offers).toHaveLength(C.recruitOffers);
            expect(new Set(offers.map(o => o.species)).size).toBe(C.recruitOffers);
            for (const o of offers) {
                expect(card.has(o.species)).toBe(false);
                expect(army.some(s => s.species === o.species)).toBe(false);
                expect(COLOSSEUM_RECRUIT_POOLS[recruitTier(bout)]).toContain(o.species);
                expect(o).toEqual({ species: o.species, from: 'recruit' });
            }
        }
        expect(recruitOffers(bank, seed, 2, army, card)).not.toEqual(recruitOffers(bank, seed + 1, 2, army, card));
    });

    it('move up a tier as the card goes on: small, then mid from bout 2, giants from bout 4', () => {
        expect([0, 1, 2, 3, 5].map(recruitTier)).toEqual(['small', 'mid', 'mid', 'giants', 'giants']);
    });

    it('offer the foes just beaten as plain species, one each, never one the card fields again', () => {
        const beaten: ArmyOpponent = {
            bout: 3,
            row: opponentsFor(1)[3]!.row,
            side: 'blue',
            fighters: [
                { species: 'Zapdos', level: 30, moves: ['Thunder Shock'] },
                { species: 'Geodude', level: 26, moves: ['Tackle'], shiny: true },
                { species: 'Geodude', level: 26, moves: ['Tackle'] },
                { species: 'Gardevoir', level: 26, moves: ['Confusion'], mega: 'Mega' },
                { species: 'Abra', level: 26, moves: ['Teleport'] },
            ],
        };
        const army = [member('Abra'), member('Machop', 'recruit')];
        const offers = defeatedOffers(beaten, 4, army, new Set(['Gardevoir']));
        expect(offers).toEqual([
            { species: 'Zapdos', from: 'defeated' },
            { species: 'Geodude', from: 'defeated', shiny: true },
        ]);
    });

    it('offer nobody once the army is at its cap', () => {
        const seed = 77;
        const card = cardSpecies(opponentsFor(seed));
        const beaten = opponentsFor(seed)[0]!;
        const others = COLOSSEUM_DRAFT_POOL.filter(s => !beaten.fighters.some(f => f.species === s));
        const full = others.slice(0, armyCapFor(2)).map(s => member(s));
        expect(armyHasRoom(full, 2)).toBe(false);
        expect(recruitOffers(bank, seed, 2, full, card)).toEqual([]);
        expect(defeatedOffers(beaten, 2, full, new Set())).toEqual([]);
        // One short of the cap, every offer is one addMember takes.
        const roomy = full.slice(1);
        const offers = [...recruitOffers(bank, seed, 2, roomy, card), ...defeatedOffers(beaten, 2, roomy, new Set())];
        expect(offers.length).toBeGreaterThan(0);
        for (const o of offers) expect(addMember(roomy, o, 2)).toHaveLength(full.length);
    });
});

describe('changing the army', () => {
    it('adds one Pokémon, never a species it has, never past the cap', () => {
        const two = [member('Machop'), member('Abra', 'recruit')];
        expect(addMember(two, { species: 'Geodude', from: 'recruit' }, 2)!.at(-1)).toEqual({ species: 'Geodude', from: 'recruit' });
        expect(addMember(two, { species: 'Abra', from: 'recruit' }, 2)).toBeNull();
        expect(addMember(two, { species: 'Geodude', from: 'recruit' }, 1)).toBeNull();
        const six = COLOSSEUM_DRAFT_POOL.slice(0, C.teamCap).map(s => member(s));
        expect(addMember(six, { species: 'Onix', from: 'recruit' }, C.bouts - 1)).toBeNull();
    });

    it('validates members: one to the cap, distinct dex species, a known source, nothing else on them', () => {
        expect(validArmy([member('Machop')], 0)).toBe(true);
        expect(validArmy([member('Machop'), member('Abra')], 1)).toBe(true);
        expect(validArmy([], 0)).toBe(false);
        expect(validArmy([member('Machop'), member('Abra')], 0)).toBe(false);
        expect(validArmy([member('Machop'), member('Machop')], 1)).toBe(false);
        expect(validArmy([member('Missingno')], 0)).toBe(false);
        expect(validArmy([{ species: 'Machop', from: 'stolen' as never }], 0)).toBe(false);
        const seven = COLOSSEUM_DRAFT_POOL.slice(0, C.teamCap + 1).map(s => member(s));
        expect(validArmy(seven, C.bouts)).toBe(false);
        expect(validArmy(seven.slice(0, C.teamCap), C.bouts)).toBe(true);
    });
});

describe('fighters and the matchup (§1.6)', () => {
    it('fields one body per member at the bout level, with frozen moves off the bank', () => {
        const army = [member('Machop'), member('Poliwag', 'recruit')];
        expect(bankFields(bank, 'Poliwag')).toBe(true);
        const fighters = armyFighters(bank, army, 3);
        expect(fighters.map(f => f.species)).toEqual(['Machop', 'Poliwag']);
        expect(fighters.every(f => f.level === armyLevelFor(3))).toBe(true);
        expect(fighters[0]!.moves.length).toBeGreaterThan(0);
        // A species the bank cannot arm is left out (and the receipt refuses to seal such a bout).
        expect(armyMoves(bank, 'Missingno', 0)).toBeNull();
        expect(armyFighters(bank, [member('Missingno')], 0)).toEqual([]);
    });

    it('reads moves from the latest bank row at or before the bout, else the earliest after', () => {
        const rows = new Map<number, string[]>();
        for (const r of bank.rows) {
            const f = [...r.matchup.red, ...r.matchup.blue].find(x => x.species === 'Machop');
            if (f && !rows.has(r.matchup.bout)) rows.set(r.matchup.bout, f.moves);
        }
        const seen = [...rows.keys()].sort((a, b) => a - b);
        expect(seen.length).toBeGreaterThan(0);
        for (let bout = 0; bout < C.bouts; bout++) {
            const row = ladderRowFor(bout);
            const at = seen.filter(r => r <= row).at(-1) ?? seen[0]!;
            expect(armyMoves(bank, 'Machop', bout)).toEqual(rows.get(at));
        }
    });

    it('puts the army in Red and the cut opponent in Blue, in the bout\'s own pit, six a side at most', () => {
        const opponent = opponentsFor(5)[2]!;
        const m = armyMatchup(bank, [member('Machop'), member('Poliwag', 'recruit')], opponent);
        expect(m.bout).toBe(ladderRowFor(2));
        expect(m.pit).toEqual(armyPitFor(2));
        expect(m.red.map(f => f.species)).toEqual(['Machop', 'Poliwag']);
        expect(m.blue).toEqual(opponent.fighters);
        expect(m.blue).not.toBe(opponent.fighters);
        expect(m.sideCap).toBe(C.teamCap);
    });

    it('holds a kit\'s reinforcements to the six cap (Call for Backup, the Rescue Team)', () => {
        const backup = makePiece('kb', 'rescueTeam', 'legendary')!;
        expect(backup).not.toBeNull();
        const opponent = opponentsFor(9)[C.bouts - 1]!;
        const six = COLOSSEUM_DRAFT_POOL.filter(s => bankFields(bank, s)).slice(0, C.teamCap).map(s => member(s));
        const full = kittedMatchup(armyMatchup(bank, six, opponent), { red: [backup] });
        expect(full.red).toHaveLength(C.teamCap);
        const four = kittedMatchup(armyMatchup(bank, six.slice(0, 4), opponent), { red: [backup] });
        expect(four.red.length).toBeGreaterThan(4);
        expect(four.red.length).toBeLessThanOrEqual(C.teamCap);
    });
});
