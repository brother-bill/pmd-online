import { BALANCE } from '../../../shared/config/balance.config';
import { mulberry32 } from '@singularity/pmd-contracts';
import { mixSeed } from '../../../shared/lib/util/rng';
import type { ColosseumOdds } from './colosseum-odds';
import { isColosseumRules, type ColosseumRules } from './colosseum-rules';
import type { ColosseumFighterSpec, ColosseumMatchup, ColosseumSide } from './colosseum-types';

/**
 * The matchup bank (doc 64 §2.2): rows the harness generated and measured
 * offline, shipped as `public/colosseum/bank.v<simVersion>.json`. A row is
 * a matchup plus its measured odds; the card draws from it by run seed.
 *
 * The file comes over the network, so it is parsed, not cast. A bank whose
 * `simVersion` is not this build's fingerprint is stale (the combat code
 * moved under it), and the arena stays closed until one ships (§11.6).
 *
 * The army run reads one side of a row (`colosseum-opponents.ts`); the
 * exhibitions play whole rows. A row's `odds` are what the generator
 * measured for its two sides, and nothing prices a bet from them.
 */

export interface ColosseumBankRow {
    matchup: ColosseumMatchup;
    odds: ColosseumOdds;
    /**
     * The side that fights an army, where it is not the one the odds would
     * name (`opponentSide`): a row measured again keeps the side it dealt, so
     * the runs already holding it keep their card.
     */
    opponent?: ColosseumSide;
}

export interface ColosseumBank {
    simVersion: string;
    /** The rules its odds were measured by (`colosseum-rules.ts`); absent is before they were numbered. */
    rules?: ColosseumRules;
    rows: ColosseumBankRow[];
}

export function bankFileName(simVersion: string): string {
    return `bank.v${simVersion}.json`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function parseFighter(v: unknown): ColosseumFighterSpec | null {
    if (!isObj(v) || !isStr(v['species']) || !isNum(v['level']) || !Array.isArray(v['moves'])) return null;
    const moves = v['moves'];
    if (moves.length < 1 || moves.length > 4 || !moves.every(isStr)) return null;
    if (v['level'] < 1 || v['level'] > 100) return null;
    const out: ColosseumFighterSpec = { species: v['species'], level: Math.floor(v['level']), moves: [...moves] };
    if (isStr(v['heldItem'])) out.heldItem = v['heldItem'];
    // The Finale's coats: a mega changes the fight, so dropping it would
    // play a different bout from the one the bank priced.
    if (isStr(v['mega'])) out.mega = v['mega'];
    if (v['shiny'] === true) out.shiny = true;
    return out;
}

function parseSide(v: unknown): ColosseumFighterSpec[] | null {
    if (!Array.isArray(v) || v.length < 1 || v.length > BALANCE.colosseum.maxPerSide) return null;
    const out = v.map(parseFighter);
    return out.every(Boolean) ? (out as ColosseumFighterSpec[]) : null;
}

function parseRow(v: unknown): ColosseumBankRow | null {
    if (!isObj(v) || !isObj(v['matchup']) || !isObj(v['odds'])) return null;
    const m = v['matchup'];
    const o = v['odds'];
    const red = parseSide(m['red']);
    const blue = parseSide(m['blue']);
    const pit = m['pit'];
    if (!red || !blue || !isStr(m['id']) || !isStr(m['archetype']) || !isNum(m['bout'])) return null;
    if (m['bout'] < 0 || m['bout'] >= BALANCE.colosseum.ladder.length) return null;
    if (!isObj(pit) || !isNum(pit['w']) || !isNum(pit['h']) || pit['w'] < 4 || pit['h'] < 4) return null;
    if (red.length + blue.length > BALANCE.colosseum.maxBodies) return null;
    if (![o['red'], o['blue'], o['draw'], o['sims'], o['medianTurns']].every(isNum)) return null;
    const odds = o as unknown as ColosseumOdds;
    if (Math.abs(odds.red + odds.blue + odds.draw - 1) > 1e-6 || odds.sims < 1) return null;
    return {
        matchup: { id: m['id'], bout: m['bout'], archetype: m['archetype'], red, blue, pit: { w: pit['w'], h: pit['h'] } },
        odds: { red: odds.red, blue: odds.blue, draw: odds.draw, sims: odds.sims, medianTurns: odds.medianTurns },
        ...(v['opponent'] === 'red' || v['opponent'] === 'blue' ? { opponent: v['opponent'] } : {}),
    };
}

/** Parse a fetched bank; rows that fail validation are dropped, not trusted. */
export function parseColosseumBank(v: unknown): ColosseumBank | null {
    if (!isObj(v) || !isStr(v['simVersion']) || !Array.isArray(v['rows'])) return null;
    const rows = v['rows'].map(parseRow).filter((r): r is ColosseumBankRow => r !== null);
    // Not a reason to refuse it: the odds say who the favorite is, never how a bout is fought.
    return { simVersion: v['simVersion'], ...(isColosseumRules(v['rules']) ? { rules: v['rules'] } : {}), rows };
}

/** The rows for one bout. */
export function bankRowsFor(bank: ColosseumBank, bout: number): ColosseumBankRow[] {
    return bank.rows.filter(r => r.matchup.bout === bout);
}

/** Every species a row fields, both sides (a mega is its base species). */
export function rowSpecies(row: ColosseumBankRow): Set<string> {
    return new Set([...row.matchup.red, ...row.matchup.blue].map(f => f.species));
}

/** `mixSeed` salt for the card's shuffles. */
const CARD_SALT = 0xca2d;
/** Shuffles tried per card; the one with the fewest repeated species wins. */
const CARD_TRIES = 8;

/**
 * A run's whole card, one row per bout: deterministic in the run seed.
 *
 * Owner, 2026-10-27: "you cant use the same pokemon in another bout". So
 * the card is drawn as a whole, and a species fights in one bout of a run
 * at most. The most constrained bouts are drawn first (fewest rows, then
 * the biggest bout), each taking the first row of a seeded shuffle that
 * shares no species with the bouts already drawn. Where no row of a bout
 * fits (the bank is finite, and a late bout fields 20 species), it takes
 * the row that repeats the fewest; the card is drawn `CARD_TRIES` times and
 * the one with the fewest repeats kept, so a repeat is rare and never a
 * whole side.
 */
export function drawCard(bank: ColosseumBank, runSeed: number): (ColosseumBankRow | null)[] {
    const bouts = BALANCE.colosseum.ladder.length;
    return drawDistinctRows(bank, runSeed, {
        salt: CARD_SALT,
        bouts: Array.from({ length: bouts }, (_, b) => b),
        species: rowSpecies,
    }).card;
}

/** What `drawDistinctRows` draws: which bouts, and what a row's species are. */
export interface DistinctDraw {
    /** `mixSeed` salt for the shuffles (each caller its own stream). */
    salt: number;
    /** The ladder rows to draw a bank row for; the others stay null. */
    bouts: readonly number[];
    /** The species a row brings to the card (both sides for v1; the opponent's side for v2). */
    species: (row: ColosseumBankRow) => Iterable<string>;
}

/**
 * `drawCard`'s draw, for any set of ladder rows and any reading of a row's
 * species: the most constrained bouts first, a seeded shuffle each, the
 * first row sharing no species with the bouts already drawn (else the one
 * repeating the fewest), and the best of `CARD_TRIES` cards. Indexed by
 * ladder row; `repeats` counts species already on the card when a row was
 * taken.
 */
export function drawDistinctRows(
    bank: ColosseumBank,
    runSeed: number,
    draw: DistinctDraw,
): { card: (ColosseumBankRow | null)[]; repeats: number } {
    const bouts = BALANCE.colosseum.ladder.length;
    const byBout = Array.from({ length: bouts }, (_, b) => (draw.bouts.includes(b) ? bankRowsFor(bank, b) : []));
    const order = draw.bouts
        .map(bout => ({ bout, n: byBout[bout]?.length ?? 0 }))
        .sort((a, b) => a.n - b.n || b.bout - a.bout)
        .map(o => o.bout);
    let best: { card: (ColosseumBankRow | null)[]; repeats: number } | null = null;
    for (let attempt = 0; attempt < CARD_TRIES; attempt++) {
        const rng = mulberry32(mixSeed(mixSeed(runSeed, draw.salt), attempt));
        const used = new Set<string>();
        const card: (ColosseumBankRow | null)[] = Array.from({ length: bouts }, () => null);
        let repeats = 0;
        for (const bout of order) {
            const rows = [...(byBout[bout] ?? [])];
            // Fisher–Yates on the run's stream.
            for (let i = rows.length - 1; i > 0; i--) {
                const j = Math.floor(rng() * (i + 1));
                [rows[i], rows[j]] = [rows[j]!, rows[i]!];
            }
            let pick: ColosseumBankRow | null = null;
            let pickOverlap = Infinity;
            for (const row of rows) {
                let overlap = 0;
                for (const sp of draw.species(row)) if (used.has(sp)) overlap++;
                if (overlap < pickOverlap) {
                    pick = row;
                    pickOverlap = overlap;
                    if (overlap === 0) break;
                }
            }
            if (!pick) continue;
            card[bout] = pick;
            repeats += pickOverlap;
            for (const sp of draw.species(pick)) used.add(sp);
        }
        if (!best || repeats < best.repeats) best = { card, repeats };
        if (repeats === 0) break;
    }
    return best!;
}

/** Species fielded in more than one bout of a card (the harness's and the spec's measure). */
export function cardRepeats(card: readonly (ColosseumBankRow | null)[]): number {
    const seen = new Map<string, number>();
    for (const row of card) if (row) for (const sp of rowSpecies(row)) seen.set(sp, (seen.get(sp) ?? 0) + 1);
    return [...seen.values()].reduce((n, c) => n + (c - 1), 0);
}

/** Draw bout `bout` of a run's card (`drawCard`): deterministic in (runSeed, bout). */
export function drawBankRow(bank: ColosseumBank, bout: number, runSeed: number): ColosseumBankRow | null {
    let cards = cardCache.get(bank);
    if (!cards) cardCache.set(bank, (cards = new Map()));
    let card = cards.get(runSeed);
    if (!card) {
        // A handful of seeds at once (the run's, a preview's): keep the last few.
        if (cards.size >= 8) cards.delete(cards.keys().next().value!);
        cards.set(runSeed, (card = drawCard(bank, runSeed)));
    }
    return card[bout] ?? null;
}

const cardCache = new WeakMap<ColosseumBank, Map<number, (ColosseumBankRow | null)[]>>();

/** A bank is usable only if the combat code it was measured on is this one. */
export function bankMatchesSim(bank: ColosseumBank, simVersion: string): boolean {
    return bank.simVersion === simVersion;
}
