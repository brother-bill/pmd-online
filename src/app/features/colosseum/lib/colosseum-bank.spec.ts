import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../../../shared/config/balance.config';
import { bankFileName, bankMatchesSim, bankRowsFor, cardRepeats, drawBankRow, drawCard, parseColosseumBank } from './colosseum-bank';
import { favouriteShare } from './colosseum-odds';
import { colosseumSimVersion } from './colosseum-fingerprint';
import { copiesCap } from './colosseum-generator';
import { COLOSSEUM_RULES } from './colosseum-rules';

const C = BALANCE.colosseum;

/**
 * The pinned fingerprint (doc 64 §9.3). If a combat change moves it, the
 * shipped bank was measured on other code: regenerate it in the same PR
 * with `pnpm sim:colosseum bank` and pin the new value here. Then check the
 * opponent levels on it (`colosseum-levels-checked.spec.ts` says how).
 */
const SIM_VERSION = 'ff55c1c2';
/**
 * Share of runs whose card repeats no species, and the most any card repeats
 * (the shipped bank, measured, less a margin). 0.97 until bank e88997e1, which
 * measures 96.3% over these 2000 seeds (the harness's own 5000 exhibition
 * cards: 95.7%, never more than one repeat), because the status ticket's
 * combat change moved which matchups land in each bout's band. The army
 * run's cards still repeat no opponent species at all. 0.95 until bank
 * 25b14937, which measures 93.4% over these 2000 seeds (the harness's 5000
 * exhibition cards: 92.8%, still never more than one repeat), because a
 * Pokémon taking both of its abilities (Explorers of Sky) moved which
 * matchups land in each bout's band again. The army run is unchanged.
 * 0.97 again from bank bf060ee5, which measures 99.05% over these 2000 seeds
 * (the harness's 5000 exhibition cards: 99.4%, never more than one repeat):
 * the charge, out-of-view, recharge and Set Damage rules (doc 83 §3.8 and
 * §3.17) moved the bands back toward a clean card. 0.95 again from bank
 * ecd95fd8, which measures 95.6% over these 2000 seeds (the harness's 5000
 * exhibition cards: 95.9%, still never more than one repeat), because a
 * move's own critical-hit ratio counting (Slash 30%, Wicked Blow always)
 * moved which matchups land in each bout's band. The army run is unchanged.
 * 0.97 again from bank f69027f0, which measures 99.0% over these 2000 seeds
 * (the harness's 5000 exhibition cards: 99.3%, never more than one repeat):
 * Normal and Fighting moves halved on a Ghost, not blocked, and fixed damage
 * reading no type (#5647) moved the bands back toward a clean card.
 * 0.92 from the 1d763771 bank regenerated with modern level-up moves
 * (#6785; `simVersion` did not move), which measures 92.65% over these 2000
 * seeds (the harness's 5000 exhibition cards: 92.2%, never more than one
 * repeat): new movesets moved which species are usable and which matchups
 * land in each bout's band. The army run's cards still repeat no opponent
 * species at all. 0.97 again from bank 0dc84b44, which measures 99.05% over
 * these 2000 seeds (the harness's 5000 exhibition cards: 99.5%, never more
 * than one repeat): a line stopping at the first body in the way, as in
 * Explorers of Sky, moved the bands back toward a clean card.
 */
const CARD_CLEAN_SHARE = 0.97;
const CARD_WORST_REPEATS = 2;

const row = (bout: number, id: string, red = 'Rattata', blue = 'Onix') => ({
    matchup: {
        id,
        bout,
        archetype: 'swarm',
        red: [{ species: red, level: 10, moves: ['Tackle'] }],
        blue: [{ species: blue, level: 14, moves: ['Tackle', 'Rock Throw'] }],
        pit: { w: 16, h: 10 },
    },
    odds: { red: 0.4, blue: 0.58, draw: 0.02, sims: 400, medianTurns: 14 },
});

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('parseColosseumBank', () => {
    it('keeps valid rows and drops malformed ones', () => {
        const bank = parseColosseumBank({
            simVersion: 'abc',
            rows: [
                row(0, 'ok'),
                { ...row(0, 'bad-odds'), odds: { red: 0.9, blue: 0.9, draw: 0, sims: 1, medianTurns: 1 } },
                { ...row(0, 'bad-bout'), matchup: { ...row(0, 'x').matchup, bout: 99 } },
                { ...row(0, 'no-moves'), matchup: { ...row(0, 'x').matchup, red: [{ species: 'Rattata', level: 10, moves: [] }] } },
                'junk',
            ],
        });
        expect(bank?.rows.map(r => r.matchup.id)).toEqual(['ok']);
    });

    it('keeps the rules its odds were measured by, and a side a row names; what it cannot read it leaves out', () => {
        const read = parseColosseumBank({ simVersion: 'abc', rules: 2, rows: [{ ...row(0, 'a'), opponent: 'red' }, { ...row(0, 'b'), opponent: 'green' }] });
        expect(read?.rules).toBe(2);
        expect(read?.rows.map(r => r.opponent)).toEqual(['red', undefined]);
        for (const rules of [undefined, 99, '2']) expect(parseColosseumBank({ simVersion: 'abc', rules, rows: [] })).toEqual({ simVersion: 'abc', rows: [] });
    });

    it('refuses a file that is not a bank', () => {
        expect(parseColosseumBank(null)).toBeNull();
        expect(parseColosseumBank({ rows: [] })).toBeNull();
    });
});

describe('drawing the card', () => {
    const bank = parseColosseumBank({ simVersion: 'v', rows: [row(0, 'a'), row(0, 'b'), row(0, 'c'), row(1, 'd')] })!;

    it('is deterministic in (run seed, bout)', () => {
        expect(drawBankRow(bank, 0, 42)).toBe(drawBankRow(bank, 0, 42));
        expect(drawBankRow(bank, 1, 42)?.matchup.id).toBe('d');
        expect(drawBankRow(bank, 5, 42)).toBeNull();
        const ids = new Set(Array.from({ length: 50 }, (_, s) => drawBankRow(bank, 0, s)!.matchup.id));
        expect(ids.size).toBe(3);
    });

    it('fields a species in one bout of a run at most, whenever the bank allows it', () => {
        // Bout 0 offers two rows; one of them clashes with bout 1's only row, so every card takes the other.
        const small = parseColosseumBank({
            simVersion: 'v',
            rows: [row(0, 'clash', 'Pidgey', 'Zubat'), row(0, 'free', 'Geodude', 'Abra'), row(1, 'only', 'Pidgey', 'Ekans')],
        })!;
        for (let seed = 0; seed < 40; seed++) {
            const card = drawCard(small, seed);
            expect(card[0]?.matchup.id).toBe('free');
            expect(card[1]?.matchup.id).toBe('only');
            expect(cardRepeats(card)).toBe(0);
            expect(drawBankRow(small, 0, seed)).toBe(card[0]);
        }
        // With no way round it, the card still deals a row, and counts the repeat.
        const tight = parseColosseumBank({ simVersion: 'v', rows: [row(0, 'a', 'Pidgey', 'Zubat'), row(1, 'b', 'Pidgey', 'Ekans')] })!;
        expect(cardRepeats(drawCard(tight, 1))).toBe(1);
    });

    it('trusts a bank only on the code it was measured on', () => {
        expect(bankMatchesSim(bank, 'v')).toBe(true);
        expect(bankMatchesSim(bank, 'w')).toBe(false);
    });
});

describe('the shipped bank and the sim fingerprint', () => {
    const version = colosseumSimVersion();

    it('is pinned: a combat change that moves it must regenerate the bank', () => {
        expect(version).toBe(SIM_VERSION);
    });

    it('ships odds measured by the rules a new bout is fought by: new rules mean `pnpm sim:colosseum odds`', () => {
        const file = join(process.cwd(), 'public/colosseum', bankFileName(version));
        expect(parseColosseumBank(JSON.parse(readFileSync(file, 'utf8')))?.rules).toBe(COLOSSEUM_RULES);
    });

    it('ships a bank for this fingerprint, every bout inside its band', () => {
        const file = join(process.cwd(), 'public/colosseum', bankFileName(version));
        expect(existsSync(file)).toBe(true);
        const bank = parseColosseumBank(JSON.parse(readFileSync(file, 'utf8')));
        expect(bank?.simVersion).toBe(version);
        for (let bout = 0; bout < C.ladder.length; bout++) {
            const rows = bankRowsFor(bank!, bout);
            expect(rows.length).toBeGreaterThan(0);
            for (const r of rows) {
                const fav = favouriteShare(r.odds);
                expect(fav).toBeGreaterThanOrEqual(C.ladder[bout]!.band[0]);
                expect(fav).toBeLessThanOrEqual(C.ladder[bout]!.band[1]);
            }
        }
    });

    /**
     * Roster variety (owner, 2026-10-26): no bout puts the same species on
     * both sides (a Finale of Arbok and Furret against Arbok and Furret), a
     * side brings at least the bout's `minSpeciesPerSide`, and the Finale is
     * always the spectacle: legendaries, a mega, more species a side.
     */
    it('ships no mirror: the two sides never share a species, and late bouts bring variety', () => {
        const file = join(process.cwd(), 'public/colosseum', bankFileName(version));
        const bank = parseColosseumBank(JSON.parse(readFileSync(file, 'utf8')))!;
        const speciesOf = (side: readonly { species: string }[]) => new Set(side.map(f => f.species));
        for (const r of bank.rows) {
            const { red, blue, bout, archetype } = r.matchup;
            const reds = speciesOf(red);
            const blues = speciesOf(blue);
            expect([...reds].filter(s => blues.has(s)), `${r.matchup.id}`).toEqual([]);
            const min = C.minSpeciesPerSide[bout]!;
            // A side of fewer bodies than the floor fields what it has (a 1v2).
            expect(reds.size).toBeGreaterThanOrEqual(Math.min(min, red.length));
            expect(blues.size).toBeGreaterThanOrEqual(Math.min(min, blue.length));
            // Copies of one species scale with the side (owner, 2026-10-27): two up to 16 bodies, then one per 8.
            for (const side of [red, blue]) {
                const counts = new Map<string, number>();
                for (const f of side) counts.set(f.species, (counts.get(f.species) ?? 0) + 1);
                expect(Math.max(...counts.values()), `${r.matchup.id}`).toBeLessThanOrEqual(copiesCap(side.length));
            }
            if (bout === C.ladder.length - 1) {
                expect(archetype).toBe('spectacle');
                expect([...red, ...blue].some(f => f.mega)).toBe(true);
            }
        }
    });

    it('deals runs with almost no species seen twice: a whole card, 2000 runs', () => {
        const file = join(process.cwd(), 'public/colosseum', bankFileName(version));
        const bank = parseColosseumBank(JSON.parse(readFileSync(file, 'utf8')))!;
        let clean = 0;
        let worst = 0;
        for (let seed = 0; seed < 2000; seed++) {
            const repeats = cardRepeats(drawCard(bank, seed));
            if (repeats === 0) clean++;
            worst = Math.max(worst, repeats);
        }
        // Measured on the shipped bank (doc 64 §2.6): the floor here is the measure less a margin.
        expect(clean / 2000).toBeGreaterThanOrEqual(CARD_CLEAN_SHARE);
        expect(worst).toBeLessThanOrEqual(CARD_WORST_REPEATS);
    });
});
