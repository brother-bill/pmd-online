import { BALANCE } from '../../config/balance.config';
import { COLOSSEUM_DRAFT_POOL, COLOSSEUM_LEGENDS, COLOSSEUM_RECRUIT_POOLS } from '../../config/colosseum.config';
import { pmdGenerations } from '../pokemon-data';
import { shippedBank } from '../../../../testing/colosseum/shipped-bank';
import {
    addSquad,
    applyMuster,
    armyBodies,
    armyCapFor,
    armyFighters,
    armyLevelFor,
    armyMatchup,
    armyMoves,
    bankFields,
    copiesCap,
    defaultMuster,
    defeatedOffers,
    draftOffers,
    musterRoom,
    recruitOffers,
    recruitSquad,
    recruitTier,
    validArmy,
    type ArmySquad,
} from './colosseum-army';
import { cardSpecies, drawOpponents, ladderRowFor, resolveOpponents, type ArmyOpponent } from './colosseum-opponents';

const C = BALANCE.colosseum;
const bank = shippedBank();

const opponentsFor = (seed: number): ArmyOpponent[] => resolveOpponents(bank, drawOpponents(bank, seed)!)!;
const squad = (species: string, count = 1, from: ArmySquad['from'] = 'draft'): ArmySquad => ({ species, count, from });
const primary = (species: string) => pmdGenerations.get(9).species.get(species)!.types[0];

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('the army card (doc 64 v2 §1.1)', () => {
    it('grows from the draft to a full side, a level per bout', () => {
        expect(Array.from({ length: C.bouts }, (_, b) => armyCapFor(b))).toEqual([3, 6, 9, 13, 17, 21, 25, 30]);
        expect(armyCapFor(C.bouts - 1)).toBe(C.maxPerSide);
        // The army level is the midpoint of its ladder row's band, rounded down.
        for (let b = 0; b < C.bouts; b++) {
            const [lo, hi] = C.ladder[ladderRowFor(b)]!.levels;
            expect(armyLevelFor(b)).toBe(Math.floor((lo + hi) / 2));
        }
    });

    it('recruits a squad of min(growth, copies cap), 2, 2, 2, 3, 3, 4, 4 after bouts 1–7, and a legend alone', () => {
        const sizes = Array.from({ length: C.bouts - 1 }, (_, i) => recruitSquad(i + 1, armyCapFor(i), 'Machop'));
        expect(sizes).toEqual([2, 2, 2, 3, 3, 4, 4]);
        expect(recruitSquad(5, armyCapFor(4), COLOSSEUM_LEGENDS[0])).toBe(1);
        // No free slot, no squad.
        expect(recruitSquad(1, armyCapFor(1), 'Machop')).toBe(0);
    });
});

describe('the draft (§1.2 R1)', () => {
    it('is deterministic per seed: the same six species every time', () => {
        for (let seed = 0; seed < 20; seed++) {
            const card = cardSpecies(opponentsFor(seed));
            expect(draftOffers(bank, seed, card)).toEqual(draftOffers(bank, seed, card));
        }
        const firsts = new Set(Array.from({ length: 30 }, (_, s) => draftOffers(bank, s, cardSpecies(opponentsFor(s)))[0]!.species));
        expect(firsts.size).toBeGreaterThan(10);
    });

    it('offers six distinct species of four primary types or more, none on the card, legends never', () => {
        for (let seed = 0; seed < 200; seed++) {
            const card = cardSpecies(opponentsFor(seed));
            const offers = draftOffers(bank, seed, card);
            expect(offers).toHaveLength(C.draftOffers);
            expect(new Set(offers.map(o => o.species)).size).toBe(C.draftOffers);
            expect(new Set(offers.map(o => primary(o.species))).size).toBeGreaterThanOrEqual(C.draftMinTypes);
            for (const o of offers) {
                expect(card.has(o.species), `${o.species} is on the card`).toBe(false);
                expect(COLOSSEUM_DRAFT_POOL).toContain(o.species);
                expect((COLOSSEUM_LEGENDS as readonly string[]).includes(o.species)).toBe(false);
                expect(o).toMatchObject({ count: 1, from: 'draft' });
                expect(armyMoves(bank, o.species, 0)).not.toBeNull();
            }
        }
    });
});

describe('recruit offers (§1.3 R3)', () => {
    it('are deterministic per (seed, bout), distinct, off the card and new to the army', () => {
        const seed = 77;
        const card = cardSpecies(opponentsFor(seed));
        const army = draftOffers(bank, seed, card).slice(0, 3).map(o => squad(o.species));
        for (let bout = 1; bout < C.bouts; bout++) {
            const offers = recruitOffers(bank, seed, bout, army, card);
            expect(offers).toEqual(recruitOffers(bank, seed, bout, army, card));
            expect(offers).toHaveLength(C.recruitOffers);
            expect(new Set(offers.map(o => o.species)).size).toBe(C.recruitOffers);
            for (const o of offers) {
                expect(card.has(o.species)).toBe(false);
                expect(army.some(s => s.species === o.species)).toBe(false);
                expect(COLOSSEUM_RECRUIT_POOLS[recruitTier(bout)]).toContain(o.species);
                expect(o.from).toBe('recruit');
            }
        }
        expect(recruitOffers(bank, seed, 2, army, card)).not.toEqual(recruitOffers(bank, seed + 1, 2, army, card));
    });

    it('move up a tier as the card goes on: small, then mid from bout 2, giants from bout 4', () => {
        expect([0, 1, 2, 3, 7].map(recruitTier)).toEqual(['small', 'mid', 'mid', 'giants', 'giants']);
    });

    it('offer the foes just beaten as plain species, a legend as one, never one the card fields again', () => {
        const beaten: ArmyOpponent = {
            bout: 4,
            row: opponentsFor(1)[4]!.row,
            side: 'blue',
            fighters: [
                { species: 'Zapdos', level: 30, moves: ['Thunder Shock'] },
                { species: 'Geodude', level: 26, moves: ['Tackle'], shiny: true },
                { species: 'Geodude', level: 26, moves: ['Tackle'] },
                { species: 'Gardevoir', level: 26, moves: ['Confusion'], mega: 'Mega' },
                { species: 'Abra', level: 26, moves: ['Teleport'] },
            ],
        };
        const army = [squad('Abra', 2)];
        const offers = defeatedOffers(beaten, 5, army, new Set(['Gardevoir']));
        expect(offers.map(o => o.species)).toEqual(['Zapdos', 'Geodude']);
        expect(offers[0]).toEqual({ species: 'Zapdos', count: 1, from: 'defeated' });
        expect(offers[1]).toEqual({ species: 'Geodude', count: recruitSquad(5, 2, 'Geodude'), from: 'defeated', shiny: true });
    });

    it('never offer a squad the army has no free body for (addSquad would refuse it)', () => {
        const seed = 77;
        const card = cardSpecies(opponentsFor(seed));
        const beaten = opponentsFor(seed)[0]!;
        const bout = 1;
        // Ones of draft species the beaten side lacks: a full army for the bout, under ten species.
        const others = COLOSSEUM_DRAFT_POOL.filter(s => !beaten.fighters.some(f => f.species === s));
        const full = others.slice(0, armyCapFor(bout)).map(s => squad(s));
        expect(full.length).toBeLessThan(C.maxSpeciesPerSide);
        expect(armyBodies(full)).toBe(armyCapFor(bout));
        expect(recruitSquad(bout, armyBodies(full), 'Geodude')).toBe(0);
        expect(recruitOffers(bank, seed, bout, full, card)).toEqual([]);
        expect(defeatedOffers(beaten, bout, full, new Set())).toEqual([]);
        // One body free, every offer is a squad addSquad takes.
        const roomy = full.slice(1);
        const offers = [...recruitOffers(bank, seed, bout, roomy, card), ...defeatedOffers(beaten, bout, roomy, new Set())];
        expect(offers.length).toBeGreaterThan(0);
        for (const o of offers) {
            expect(o.count).toBeGreaterThan(0);
            expect(addSquad(roomy, o, bout)).not.toBeNull();
        }
    });
});

describe('changing the army', () => {
    it('adds a squad sized to the free slots, and needs a release only past ten species', () => {
        const three = [squad('Machop'), squad('Abra'), squad('Pidgey')];
        const added = addSquad(three, { species: 'Geodude', count: 2, from: 'recruit' }, 1)!;
        expect(added.at(-1)).toEqual({ species: 'Geodude', count: 2, from: 'recruit' });
        expect(addSquad(three, { species: 'Abra', count: 2, from: 'recruit' }, 1)).toBeNull();
        expect(addSquad(three, { species: 'Geodude', count: 2, from: 'recruit' }, 1, 0)).toBeNull();
        const ten = Array.from({ length: C.maxSpeciesPerSide }, (_, i) => squad(COLOSSEUM_DRAFT_POOL[i]!, 2));
        const full = { species: 'Onix', count: 2, from: 'recruit' as const };
        expect(addSquad(ten, full, 6)).toBeNull();
        const swapped = addSquad(ten, full, 6, 3)!;
        expect(swapped).toHaveLength(C.maxSpeciesPerSide);
        expect(swapped.some(s => s.species === ten[3]!.species)).toBe(false);
        expect(swapped.at(-1)!.species).toBe('Onix');
    });

    it('musters every free slot a squad has room for, spread evenly by default', () => {
        const army = [squad('Machop', 2), squad('Abra'), squad('Pidgey'), squad('Geodude', 2, 'recruit')];
        // Bout 2: cap 9 and 6 bodies leave 3 free, but at copies cap 2 only Abra and Pidgey have room.
        expect(musterRoom(army, 2)).toBe(2);
        expect(defaultMuster(army, 2)).toEqual([0, 1, 1, 0]);
        const mustered = applyMuster(army, 2, defaultMuster(army, 2))!;
        expect(armyBodies(mustered)).toBe(8);
        expect(applyMuster(army, 2, [1, 1, 0, 0])).toBeNull();
        expect(applyMuster(army, 2, [0, 1, 0, 0])).toBeNull();
        expect(applyMuster(army, 2, [0, 1, 1])).toBeNull();
        // Bout 4: cap 17, copies cap 3.
        const later = applyMuster(army, 4, defaultMuster(army, 4))!;
        expect(later.every(s => s.count <= copiesCap(17))).toBe(true);
        expect(musterRoom(later, 4)).toBe(0);
    });

    it('validates squads: distinct dex species, copies capped, bodies within the cap', () => {
        expect(validArmy([squad('Machop'), squad('Abra')], 0)).toBe(true);
        expect(validArmy([squad('Machop'), squad('Machop')], 0)).toBe(false);
        expect(validArmy([squad('Machop', 3)], 0)).toBe(false);
        expect(validArmy([squad('Missingno')], 0)).toBe(false);
        expect(validArmy([squad('Machop', 2), squad('Abra', 2)], 0)).toBe(false);
        expect(validArmy([squad('Zapdos', 2, 'defeated')], 6)).toBe(false);
        expect(validArmy([{ species: 'Machop', count: 1, from: 'stolen' as never }], 0)).toBe(false);
    });
});

describe('fighters and the matchup (§1.6)', () => {
    it('fields every squad at the bout level, copies sharing one frozen moveset off the bank', () => {
        const army = [squad('Machop', 2), squad('Geodude')];
        expect(bankFields(bank, 'Geodude')).toBe(true);
        const fighters = armyFighters(bank, army, 3);
        expect(fighters).toHaveLength(3);
        expect(fighters.every(f => f.level === armyLevelFor(3))).toBe(true);
        expect(fighters[0]!.moves).toEqual(fighters[1]!.moves);
        expect(fighters[0]!.moves.length).toBeGreaterThan(0);
        // A species the bank cannot arm is left out (and the receipt refuses to seal such a bout).
        expect(armyMoves(bank, 'Missingno', 0)).toBeNull();
        expect(armyFighters(bank, [squad('Missingno')], 0)).toEqual([]);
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

    it('puts the army in Red and the opponent in Blue on the row ladder and pit', () => {
        const opponent = opponentsFor(5)[2]!;
        const m = armyMatchup(bank, [squad('Machop', 2)], opponent);
        expect(m.bout).toBe(ladderRowFor(2));
        expect(m.pit).toEqual(opponent.row.matchup.pit);
        expect(m.red.map(f => f.species)).toEqual(['Machop', 'Machop']);
        expect(m.blue).toEqual(opponent.fighters);
        expect(m.blue).not.toBe(opponent.fighters);
    });
});
