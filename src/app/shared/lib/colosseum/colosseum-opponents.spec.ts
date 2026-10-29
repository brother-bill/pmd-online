import { BALANCE } from '../../config/balance.config';
import { shippedBank } from '../../../../testing/colosseum/shipped-bank';
import { parseColosseumBank } from './colosseum-bank';
import {
    FINAL_BOUT,
    cardSpecies,
    drawOpponents,
    ladderRowFor,
    opponentRepeats,
    opponentSide,
    resolveOpponents,
} from './colosseum-opponents';

const C = BALANCE.colosseum;

const fighter = (species: string, level = 10) => ({ species, level, moves: ['Tackle'] });

/** A row of `bout` (the ladder row) with the given sides. */
function row(bout: number, id: string, red: string[], blue: string[], odds = { red: 0.4, blue: 0.58 }) {
    return {
        matchup: { id, bout, archetype: 'swarm', red: red.map(s => fighter(s)), blue: blue.map(s => fighter(s)), pit: { w: 16, h: 10 } },
        odds: { ...odds, draw: 1 - odds.red - odds.blue, sims: 400, medianTurns: 14 },
    };
}

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('the v2 card on the shipped bank', () => {
    const bank = shippedBank();

    it('is 8 bouts on ladder rows 1 and 3–9, the second opener never drawn', () => {
        expect(C.bouts).toBe(8);
        expect(Array.from({ length: C.bouts }, (_, b) => ladderRowFor(b))).toEqual([0, 2, 3, 4, 5, 6, 7, 8]);
        expect(FINAL_BOUT).toBe(7);
        for (let seed = 0; seed < 50; seed++) {
            const opponents = resolveOpponents(bank, drawOpponents(bank, seed)!)!;
            expect(opponents.map(o => o.row.matchup.bout)).toEqual([...C.cardRows]);
        }
    });

    it('is deterministic in the run seed, and different seeds deal different cards', () => {
        expect(drawOpponents(bank, 42)).toEqual(drawOpponents(bank, 42));
        const finals = new Set(Array.from({ length: 40 }, (_, s) => drawOpponents(bank, s)![FINAL_BOUT]!.id));
        expect(finals.size).toBeGreaterThan(5);
    });

    it('fields the larger side of each row against the army', () => {
        const opponents = resolveOpponents(bank, drawOpponents(bank, 9)!)!;
        for (const o of opponents) {
            const { red, blue } = o.row.matchup;
            expect(o.fighters.length).toBe(Math.max(red.length, blue.length));
            expect(o.side).toBe(opponentSide(o.row));
        }
    });

    /**
     * Owner, 2026-10-27: "you cant use the same pokemon in another bout".
     * Measured on the shipped bank (2026-10-28): 0 of 3000 cards repeat an
     * opponent species, because only the opponent's side competes for the
     * card's species.
     */
    it('never fields a species as an opponent in two bouts: 2000 runs', () => {
        for (let seed = 0; seed < 2000; seed++) {
            const opponents = resolveOpponents(bank, drawOpponents(bank, seed)!)!;
            expect(opponentRepeats(opponents), `seed ${seed}`).toBe(0);
        }
    });

    it('stops resolving once the bank no longer holds a row (a new bank mid-run)', () => {
        const card = drawOpponents(bank, 3)!;
        const without = { ...bank, rows: bank.rows.filter(r => r.matchup.id !== card[4]!.id) };
        expect(resolveOpponents(without, card)).toBeNull();
        // A row from the wrong ladder row is not this bout's.
        const swapped = card.map((e, i) => (i === 0 ? card[1]! : e));
        expect(resolveOpponents(bank, swapped)).toBeNull();
    });
});

describe('drawing opponents on a small bank', () => {
    /** One row on each played ladder row (none on the skipped one). */
    function bankWith() {
        const rows = C.cardRows.map((r, i) => row(r, `r${r}`, [`Red${i}`], [`Blue${i}`, `Blue${i}b`]));
        return parseColosseumBank({ simVersion: 'v', rows })!;
    }

    it('takes the larger side, then the favourite on a tie', () => {
        const big = row(0, 'big', ['A', 'B', 'C'], ['D']);
        const tieRed = row(0, 'tieRed', ['A'], ['D'], { red: 0.6, blue: 0.38 });
        const tieBlue = row(0, 'tieBlue', ['A'], ['D'], { red: 0.3, blue: 0.68 });
        const parsed = parseColosseumBank({ simVersion: 'v', rows: [big, tieRed, tieBlue] })!.rows;
        expect(parsed.map(opponentSide)).toEqual(['red', 'red', 'blue']);
    });

    it('needs a row for every played bout, and ignores the skipped one', () => {
        expect(drawOpponents(bankWith(), 1)).not.toBeNull();
        const holed = parseColosseumBank({ simVersion: 'v', rows: bankWith().rows.filter(r => r.matchup.bout !== 8) })!;
        expect(drawOpponents(holed, 1)).toBeNull();
    });

    it('avoids a repeat when the bank allows it, by the opponent side alone', () => {
        // The Final's only row fields Pidgey as its larger side; bout 1 offers a row
        // whose OPPONENT is Pidgey and one whose unused side is. Every card takes the second.
        const clash = row(0, 'clash', ['Pidgey', 'Pidgey'], ['Zubat']);
        const free = row(0, 'free', ['Geodude', 'Geodude'], ['Pidgey']);
        const final = row(8, 'final', ['Pidgey', 'Ekans'], ['Abra']);
        const rows = bankWith().rows.filter(r => r.matchup.bout !== 0 && r.matchup.bout !== 8);
        const small = parseColosseumBank({ simVersion: 'v', rows: [...rows, clash, free, final] })!;
        for (let seed = 0; seed < 40; seed++) {
            const card = drawOpponents(small, seed)!;
            expect(card[0]!.id).toBe('free');
            expect(opponentRepeats(resolveOpponents(small, card)!)).toBe(0);
        }
        // With no way round it, the card still deals, with the fewest repeats.
        const tight = parseColosseumBank({ simVersion: 'v', rows: [...rows, clash, final] })!;
        const opponents = resolveOpponents(tight, drawOpponents(tight, 1)!)!;
        expect(opponentRepeats(opponents)).toBe(1);
        expect(cardSpecies(opponents).has('Pidgey')).toBe(true);
    });
});
