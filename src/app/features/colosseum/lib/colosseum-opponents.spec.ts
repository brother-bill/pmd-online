import { BALANCE } from '../../../shared/config/balance.config';
import { shippedBank } from '../../../../testing/colosseum/shipped-bank';
import { parseColosseumBank } from './colosseum-bank';
import { COLOSSEUM_LEGENDS } from '../config/colosseum.config';
import { armyLevelFor } from './colosseum-army';
import {
    FINAL_BOUT,
    cardSpecies,
    cutSide,
    drawOpponents,
    ladderRowFor,
    opponentCapFor,
    opponentFighters,
    opponentLevelFor,
    opponentLevelGapFor,
    opponentRepeats,
    opponentSide,
    resolveOpponents,
} from './colosseum-opponents';

const C = BALANCE.colosseum;

const fighter = (species: string, level = 10) => ({ species, level, moves: ['Tackle'] });

const meanLevel = (fighters: readonly { level: number }[]) => fighters.reduce((sum, f) => sum + f.level, 0) / fighters.length;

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

    it('is 6 bouts on ladder rows 1, 3, 4, 6, 7 and 9, the Final on the big night\'s row', () => {
        expect(C.bouts).toBe(6);
        expect(Array.from({ length: C.bouts }, (_, b) => ladderRowFor(b))).toEqual([0, 2, 3, 5, 6, 8]);
        expect(FINAL_BOUT).toBe(5);
        expect(ladderRowFor(FINAL_BOUT)).toBe(C.ladder.length - 1);
        for (let seed = 0; seed < 50; seed++) {
            const opponents = resolveOpponents(bank, drawOpponents(bank, seed)!)!;
            expect(opponents.map(o => o.row.matchup.bout)).toEqual([...C.cardRows]);
        }
    });

    it('deals the side a row names over the one its odds would: a row measured again keeps its opponent', () => {
        const even = row(0, 'even', ['Pidgey'], ['Zubat'], { red: 0.49, blue: 0.51 });
        expect(opponentSide(even)).toBe('blue');
        expect(opponentSide({ ...even, opponent: 'red' })).toBe('red');
    });

    it('is deterministic in the run seed, and different seeds deal different cards', () => {
        expect(drawOpponents(bank, 42)).toEqual(drawOpponents(bank, 42));
        const finals = new Set(Array.from({ length: 40 }, (_, s) => drawOpponents(bank, s)![FINAL_BOUT]!.id));
        expect(finals.size).toBeGreaterThan(5);
    });

    it('fields the larger side of each row against the army, cut to N v N and never past six', () => {
        expect(Array.from({ length: C.bouts }, (_, b) => opponentCapFor(b))).toEqual([1, 2, 3, 4, 5, 6]);
        for (let seed = 0; seed < 200; seed++) {
            const opponents = resolveOpponents(bank, drawOpponents(bank, seed)!)!;
            for (const o of opponents) {
                const side = o.row.matchup[o.side];
                expect(o.side).toBe(opponentSide(o.row));
                expect(o.fighters.length).toBe(Math.min(opponentCapFor(o.bout), side.length));
                expect(o.fighters.length).toBeLessThanOrEqual(C.teamCap);
                // Every fighter is the bank's own (moves, coat), in the side's
                // order, all moved by one shift: the one that puts the cut
                // side's mean on the army's level plus the bout's gap.
                const cut = cutSide(side, opponentCapFor(o.bout));
                const shift = opponentLevelFor(o.bout) - Math.round(meanLevel(cut));
                expect(Math.round(meanLevel(o.fighters))).toBe(armyLevelFor(o.bout) + opponentLevelGapFor(o.bout));
                const unshifted = o.fighters.map(f => side.find(g => g.species === f.species && g.moves.join() === f.moves.join() && g.level + shift === f.level));
                expect(unshifted.every(Boolean)).toBe(true);
                expect(unshifted.map(f => side.indexOf(f!))).toEqual([...unshifted.map(f => side.indexOf(f!))].sort((x, y) => x - y));
                // Variety first: as many species as the cut has room for.
                const species = new Set(side.map(f => f.species)).size;
                expect(new Set(o.fighters.map(f => f.species)).size).toBe(Math.min(species, o.fighters.length));
            }
        }
    });

    it('fights at the army\'s level plus the bout\'s gap, never the bank\'s own (owner, 2026-10-30)', () => {
        expect(Array.from({ length: C.bouts }, (_, b) => opponentLevelGapFor(b))).toEqual([...C.opponentLevelGap]);
        for (let b = 0; b < C.bouts; b++) expect(opponentLevelFor(b)).toBe(armyLevelFor(b) + C.opponentLevelGap[b]!);
        // "My army is much higher levels in the beginning than the enemy": the
        // opener stands within a few levels of the starter (a Lv 16 starter met
        // a Lv 9 opener before), and the Final is never fought below the army.
        expect(Math.abs(opponentLevelGapFor(0))).toBeLessThanOrEqual(3);
        expect(opponentLevelGapFor(FINAL_BOUT)).toBeGreaterThanOrEqual(0);
    });

    it('moves every opponent fighter by one shift, keeping the side\'s own spread, and nothing else', () => {
        const row = { matchup: { id: 'x', bout: 0, archetype: 'x', pit: { w: 16, h: 10 }, red: [], blue: [
            { species: 'Charizard', level: 40, moves: ['Ember'], mega: 'Mega-X', shiny: true as const },
            { species: 'Pidgey', level: 1, moves: ['Tackle'] },
        ] }, odds: { red: 0.5, blue: 0.5, draw: 0, sims: 1, medianTurns: 1 } };
        for (let b = 0; b < C.bouts; b++) {
            const [zard, pidgey] = opponentFighters(row, 'blue', b);
            // The opener's cut is the Mega alone (Lv 40); after it, both, whose mean of 20.5 rounds to 21.
            const shift = opponentLevelFor(b) - (opponentCapFor(b) === 1 ? 40 : 21);
            expect(zard).toEqual({ species: 'Charizard', level: 40 + shift, moves: ['Ember'], mega: 'Mega-X', shiny: true });
            expect(pidgey?.level ?? 1).toBe(Math.max(1, 1 + shift));
        }
    });

    it('keeps the Final\'s legends and megas through the cut', () => {
        let spectacle = 0;
        for (let seed = 0; seed < 100; seed++) {
            const final = resolveOpponents(bank, drawOpponents(bank, seed)!)![FINAL_BOUT]!;
            const side = final.row.matchup[final.side];
            const special = side.filter(f => f.mega || (COLOSSEUM_LEGENDS as readonly string[]).includes(f.species));
            const kept = final.fighters.filter(f => f.mega || (COLOSSEUM_LEGENDS as readonly string[]).includes(f.species));
            expect(new Set(kept.map(f => f.species)).size).toBe(Math.min(new Set(special.map(f => f.species)).size, C.teamCap));
            if (special.length) spectacle++;
        }
        expect(spectacle).toBeGreaterThan(0);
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

describe('cutting a side (cutSide)', () => {
    it('takes one of each species in order, the spectacle first, then copies round by round', () => {
        const side = [
            fighter('Geodude'), fighter('Geodude'), fighter('Geodude'),
            fighter('Zubat'), fighter('Zubat'),
            { species: 'Charizard', level: 20, moves: ['Ember'], mega: 'Mega-X' },
            fighter('Abra'),
        ];
        const names = (n: number) => cutSide(side, n).map(f => f.species);
        // The side's own order survives the cut; the mega's species is always in.
        expect(names(1)).toEqual(['Charizard']);
        expect(names(3)).toEqual(['Geodude', 'Zubat', 'Charizard']);
        expect(names(4)).toEqual(['Geodude', 'Zubat', 'Charizard', 'Abra']);
        expect(names(6)).toEqual(['Geodude', 'Geodude', 'Zubat', 'Zubat', 'Charizard', 'Abra']);
        expect(names(99)).toHaveLength(side.length);
        expect(cutSide(side, 0)).toEqual([]);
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
