import { BALANCE } from '../../config/balance.config';
import { mixSeed } from '../dungeon/rng';
import type { ColosseumOdds } from './colosseum-book';
import type { ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';

/**
 * The matchup bank (doc 64 §2.2): rows the harness generated and measured
 * offline, shipped as `public/colosseum/bank.v<simVersion>.json`. A row is
 * a matchup plus its measured odds; the card draws from it by run seed.
 *
 * The file comes over the network, so it is parsed, not cast. A bank whose
 * `simVersion` is not this build's fingerprint is stale — the combat code
 * moved under it — and the client estimates on the fly instead (§9.4).
 */

export interface ColosseumBankRow {
    matchup: ColosseumMatchup;
    odds: ColosseumOdds;
}

export interface ColosseumBank {
    simVersion: string;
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
    };
}

/** Parse a fetched bank; rows that fail validation are dropped, not trusted. */
export function parseColosseumBank(v: unknown): ColosseumBank | null {
    if (!isObj(v) || !isStr(v['simVersion']) || !Array.isArray(v['rows'])) return null;
    const rows = v['rows'].map(parseRow).filter((r): r is ColosseumBankRow => r !== null);
    return { simVersion: v['simVersion'], rows };
}

/** The rows for one bout. */
export function bankRowsFor(bank: ColosseumBank, bout: number): ColosseumBankRow[] {
    return bank.rows.filter(r => r.matchup.bout === bout);
}

/** Draw bout `bout` of a run's card: deterministic in (runSeed, bout). */
export function drawBankRow(bank: ColosseumBank, bout: number, runSeed: number): ColosseumBankRow | null {
    const rows = bankRowsFor(bank, bout);
    if (rows.length === 0) return null;
    return rows[(mixSeed(runSeed, bout) >>> 0) % rows.length]!;
}

/** A bank is usable only if the combat code it was measured on is this one. */
export function bankMatchesSim(bank: ColosseumBank, simVersion: string): boolean {
    return bank.simVersion === simVersion;
}
