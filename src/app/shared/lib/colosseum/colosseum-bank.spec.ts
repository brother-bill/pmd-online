import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BALANCE } from '../../config/balance.config';
import { bankFileName, bankMatchesSim, bankRowsFor, drawBankRow, parseColosseumBank } from './colosseum-bank';
import { favouriteShare, priceIsHonest } from './colosseum-book';
import { colosseumSimVersion } from './colosseum-fingerprint';

const C = BALANCE.colosseum;

/**
 * The pinned fingerprint (doc 64 §9.3). If a combat change moves it, the
 * shipped bank was measured on other code: regenerate it in the same PR
 * with `pnpm sim:colosseum bank` and pin the new value here.
 */
const SIM_VERSION = 'f6e97cb2';

const row = (bout: number, id: string) => ({
    matchup: {
        id,
        bout,
        archetype: 'swarm',
        red: [{ species: 'Rattata', level: 10, moves: ['Tackle'] }],
        blue: [{ species: 'Onix', level: 14, moves: ['Tackle', 'Rock Throw'] }],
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
                expect(priceIsHonest(r.odds, bout)).toBe(true);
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
            if (bout === C.ladder.length - 1) {
                expect(archetype).toBe('spectacle');
                expect([...red, ...blue].some(f => f.mega)).toBe(true);
            }
        }
    });
});
