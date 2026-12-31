import { BALANCE } from '../../../shared/config/balance.config';
import { COLOSSEUM_LEGENDS } from '../config/colosseum.config';
import { drawDistinctRows, type ColosseumBank, type ColosseumBankRow } from './colosseum-bank';
import type { ColosseumFighterSpec, ColosseumSide } from './colosseum-types';

/**
 * The v2 run's opponents (doc 64 v2 §3.2, §7): one side of a bank row per
 * bout, the army always on the other end of the pit. Pure, and seeded by
 * the run seed alone, so a reload deals the same card.
 *
 * Until recalibration ships a v2 bank of single sides (§3.3), the card is
 * drawn from the shipped v1 bank:
 *
 * - bout `k` of the run is fought on ladder row `cardRows[k]` (6 bouts from
 *   9 rows, owner 2026-10-29), and the skipped rows are never drawn;
 * - the opponent is the row's LARGER side, ties to the favourite, CUT DOWN
 *   to the bout's `opponentCap` (N v N, never more than `teamCap`):
 *   `opponentFighters` keeps one of each species first, so the cut keeps
 *   the side's variety and its legends and megas, and fills with copies only
 *   where the side has fewer species than the cap;
 * - its levels follow the ARMY's: the cut side is moved as one so its mean
 *   level is the bout's `armyLevel` plus its `opponentLevelGap` (the
 *   per-bout difficulty knob the army bots tune, doc 64 v2 §9.4), keeping
 *   the side's own spread (an elite stays above its horde). The bank's rows
 *   were sized for other levels, so its own levels said nothing a player
 *   could read: a Lv 16 starter met a Lv 9 opener (owner, 2026-10-30);
 * - no species is an opponent twice in a run (§7 V1). That is `drawCard`'s
 *   draw (`drawDistinctRows`) reading only the opponent's CUT side, so
 *   fighters that never fight cannot crowd a row out; where the bank leaves
 *   no way round a repeat, the fewest-repeats fallback keeps it to the least.
 */

const C = BALANCE.colosseum;

/** `mixSeed` salt for the v2 card's shuffles (v1's card has its own). */
const OPPONENT_SALT = 0x0a2c;

/** One bout of the card as the receipt stores it: the bank row, and which of its sides fights the army. */
export interface ArmyCardEntry {
    id: string;
    side: ColosseumSide;
}

/** One bout's opponent, resolved against the bank. */
export interface ArmyOpponent {
    /** The run's bout (0-based; `bouts - 1` is the Final). */
    bout: number;
    row: ColosseumBankRow;
    side: ColosseumSide;
    /** The side as it fights the army: cut to the bout's `opponentCap` (`opponentFighters`). */
    fighters: readonly ColosseumFighterSpec[];
}

/** The run's last bout. */
export const FINAL_BOUT = C.bouts - 1;

const clampBout = (bout: number): number => Math.max(0, Math.min(FINAL_BOUT, Math.floor(bout)));

/** The ladder row bout `bout` of a v2 run is fought on. */
export function ladderRowFor(bout: number): number {
    return C.cardRows[Math.max(0, Math.min(FINAL_BOUT, bout))]!;
}

/** The side of a row that fights the army: the row's own word, else the larger, ties to the favourite (and to red on even odds). */
export function opponentSide(row: ColosseumBankRow): ColosseumSide {
    if (row.opponent) return row.opponent;
    const { red, blue } = row.matchup;
    if (red.length !== blue.length) return red.length > blue.length ? 'red' : 'blue';
    return row.odds.blue > row.odds.red ? 'blue' : 'red';
}

/** The most fighters the opponent fields in bout `bout` (0-based). */
export function opponentCapFor(bout: number): number {
    return Math.min(C.teamCap, C.opponentCap[clampBout(bout)]!);
}

const isSpectacle = (f: ColosseumFighterSpec): boolean => !!f.mega || (COLOSSEUM_LEGENDS as readonly string[]).includes(f.species);

/**
 * A bank side cut down to `cap` fighters, in the side's own order: a round
 * of one fighter per species (the species with a legend or a mega first,
 * so the Final keeps its spectacle), then a second round, and so on. Pure
 * and draw-free, so the cut is the same on every reload.
 */
export function cutSide(fighters: readonly ColosseumFighterSpec[], cap: number): ColosseumFighterSpec[] {
    const groups = new Map<string, ColosseumFighterSpec[]>();
    for (const f of fighters) {
        const group = groups.get(f.species);
        if (group) group.push(f);
        else groups.set(f.species, [f]);
    }
    const ordered = [...groups.values()].sort((a, b) => Number(b.some(isSpectacle)) - Number(a.some(isSpectacle)));
    const picked = new Set<ColosseumFighterSpec>();
    for (let round = 0; picked.size < cap && picked.size < fighters.length; round++) {
        for (const group of ordered) {
            if (picked.size >= cap) break;
            const f = group[round];
            if (f) picked.add(f);
        }
    }
    return fighters.filter(f => picked.has(f));
}

/** The levels bout `bout`'s opponent fights at above the army (`opponentLevelGap`; below it when negative). */
export function opponentLevelGapFor(bout: number): number {
    return C.opponentLevelGap[clampBout(bout)] ?? 0;
}

/**
 * The mean level bout `bout`'s opponent fights at: the army's
 * (`armyLevel`) plus the bout's gap, 1 to 100.
 */
export function opponentLevelFor(bout: number): number {
    const b = clampBout(bout);
    return Math.max(1, Math.min(100, C.armyLevel[b]! + opponentLevelGapFor(b)));
}

/**
 * The fighters a row's side fields against the army in bout `bout`: the
 * side cut to the bout's cap, every fighter moved by the same number of
 * levels so the cut side's mean (rounded) is `opponentLevelFor(bout)`,
 * each 1 to 100. Moves stay the bank's.
 */
export function opponentFighters(row: ColosseumBankRow, side: ColosseumSide, bout: number): ColosseumFighterSpec[] {
    const cut = cutSide(row.matchup[side], opponentCapFor(bout));
    if (!cut.length) return cut;
    const mean = cut.reduce((s, f) => s + f.level, 0) / cut.length;
    const shift = opponentLevelFor(bout) - Math.round(mean);
    return shift === 0 ? cut : cut.map(f => ({ ...f, level: Math.max(1, Math.min(100, f.level + shift)) }));
}

/** The run's bout a ladder row is fought in (-1: a row the run never plays). */
const boutOfRow = (row: number): number => (C.cardRows as readonly number[]).indexOf(row);

/** The species the opponent side fields once cut (a mega is its base species). */
export function opponentSpecies(row: ColosseumBankRow, side: ColosseumSide = opponentSide(row)): Set<string> {
    const bout = boutOfRow(row.matchup.bout);
    const fighters = bout < 0 ? row.matchup[side] : opponentFighters(row, side, bout);
    return new Set(fighters.map(f => f.species));
}

/**
 * The run's card: an opponent for each of the `bouts` bouts, deterministic in
 * the run seed. Null when the bank has no row for some bout (a run cannot
 * start on a card with a hole in it).
 */
export function drawOpponents(bank: ColosseumBank, runSeed: number): ArmyCardEntry[] | null {
    let cards = dealtCache.get(bank);
    if (!cards) dealtCache.set(bank, (cards = new Map()));
    if (!cards.has(runSeed)) {
        // A handful of seeds at once (the run's, a preview's): keep the last few.
        if (cards.size >= 8) cards.delete(cards.keys().next().value!);
        cards.set(runSeed, dealOpponents(bank, runSeed));
    }
    const card = cards.get(runSeed);
    return card ? card.map(e => ({ ...e })) : null;
}

const dealtCache = new WeakMap<ColosseumBank, Map<number, ArmyCardEntry[] | null>>();

function dealOpponents(bank: ColosseumBank, runSeed: number): ArmyCardEntry[] | null {
    const { card } = drawDistinctRows(bank, runSeed, {
        salt: OPPONENT_SALT,
        bouts: C.cardRows,
        species: row => opponentSpecies(row),
    });
    const out: ArmyCardEntry[] = [];
    for (let bout = 0; bout < C.bouts; bout++) {
        const row = card[ladderRowFor(bout)];
        if (!row) return null;
        out.push({ id: row.matchup.id, side: opponentSide(row) });
    }
    return out;
}

/**
 * Resolve a stored card against a bank. Null when any entry no longer
 * resolves (a deploy shipped a new bank mid-run: Marowak calls the card
 * off, §1.5 R12) or names a row from the wrong ladder row.
 */
export function resolveOpponents(bank: ColosseumBank, card: readonly ArmyCardEntry[]): ArmyOpponent[] | null {
    if (card.length !== C.bouts) return null;
    const byId = rowIndex(bank);
    const out: ArmyOpponent[] = [];
    for (let bout = 0; bout < card.length; bout++) {
        const entry = card[bout]!;
        const row = byId.get(entry.id);
        if (!row || row.matchup.bout !== ladderRowFor(bout)) return null;
        out.push({ bout, row, side: entry.side, fighters: opponentFighters(row, entry.side, bout) });
    }
    return out;
}

/** Every species the card's opponents field: what the draft and recruit offers leave out (§7 V2). */
export function cardSpecies(opponents: readonly ArmyOpponent[]): Set<string> {
    const out = new Set<string>();
    for (const o of opponents) for (const f of o.fighters) out.add(f.species);
    return out;
}

/** Species that are an opponent in more than one bout (the spec's measure; 0 on almost every card). */
export function opponentRepeats(opponents: readonly ArmyOpponent[]): number {
    const seen = new Map<string, number>();
    for (const o of opponents) for (const sp of new Set(o.fighters.map(f => f.species))) seen.set(sp, (seen.get(sp) ?? 0) + 1);
    return [...seen.values()].reduce((n, c) => n + (c - 1), 0);
}

const rowIndexCache = new WeakMap<ColosseumBank, Map<string, ColosseumBankRow>>();

function rowIndex(bank: ColosseumBank): Map<string, ColosseumBankRow> {
    let index = rowIndexCache.get(bank);
    if (!index) rowIndexCache.set(bank, (index = new Map(bank.rows.map(r => [r.matchup.id, r]))));
    return index;
}
