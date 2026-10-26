import { BALANCE } from '../../config/balance.config';
import type { KitPiece, KitRarity } from './colosseum-types';

/**
 * A Colosseum run in Poké (doc 64 §1.4, owner 2026-10-26: real Poké
 * buy-in, capped at 10,000). Pure: the scene and the harness's strategy
 * bots drive the same reducer, so what the bots measure is what players get.
 *
 * - The buy-in leaves carried Poké and becomes the PURSE.
 * - Every bout before the Finale takes an ANTE (a share of the buy-in) on
 *   the side you back; you may stake more, up to the table limit (a share
 *   of the purse) and never past `maxStake`.
 * - The Finale is double or nothing on the purse, less the house: the whole
 *   purse up to `maxStake` rides at the Finale's book multiple.
 * - You may cash out between any two bouts; a purse that cannot cover the
 *   next ante is cashed out for you.
 * - Kit pieces come from Spoils (free) and the stall (bought from the purse).
 */

const C = BALANCE.colosseum;
export const FINALE_BOUT = C.ladder.length - 1;

export interface ColosseumRun {
    buyIn: number;
    purse: number;
    /** The bout to be played next (0-based); `FINALE_BOUT + 1` when done. */
    bout: number;
    kit: KitPiece[];
    over: boolean;
    endReason?: 'cashOut' | 'bust' | 'finale';
    /** Spent at the stall, for the receipt. */
    stallSpent: number;
}

export type BoutOutcome = 'win' | 'lose' | 'draw';

/** Is this a buy-in Marowak accepts? */
export function validBuyIn(buyIn: number, carried: number): boolean {
    return (
        Number.isInteger(buyIn) &&
        buyIn >= C.minBuyIn &&
        buyIn <= C.maxBuyIn &&
        buyIn % C.buyInStep === 0 &&
        buyIn <= carried
    );
}

export function startRun(buyIn: number): ColosseumRun {
    return { buyIn, purse: buyIn, bout: 0, kit: [], over: false, stallSpent: 0 };
}

/** The ante for the bout about to be played. */
export function anteFor(run: ColosseumRun): number {
    const share = C.anteShare[Math.min(run.bout, C.anteShare.length - 1)] ?? 0;
    return Math.max(1, Math.round(run.buyIn * share));
}

/** The stake range for the next bout: the ante up to the table limit. */
export function stakeLimits(run: ColosseumRun): { min: number; max: number } {
    if (run.bout >= FINALE_BOUT) {
        const all = Math.min(run.purse, C.maxStake);
        return { min: all, max: all };
    }
    const min = anteFor(run);
    const max = Math.max(min, Math.min(C.maxStake, Math.floor(run.purse * C.tableLimitShare)));
    return { min, max: Math.min(max, run.purse) };
}

/** Can the run play its next bout? (A purse short of the ante cannot.) */
export function canPlay(run: ColosseumRun): boolean {
    return !run.over && run.purse >= stakeLimits(run).min && run.purse > 0;
}

/**
 * Settle one bout. `multiple` includes the stake (2.0 returns double); a
 * draw is a push. The stake is clamped into the legal range, so a caller
 * can never move more Poké than the rules allow.
 */
export function settleBout(run: ColosseumRun, stake: number, multiple: number, outcome: BoutOutcome): ColosseumRun {
    if (!canPlay(run)) return run;
    const { min, max } = stakeLimits(run);
    const s = Math.max(min, Math.min(max, Math.floor(stake)));
    const delta = outcome === 'win' ? Math.floor(s * multiple) - s : outcome === 'lose' ? -s : 0;
    const next: ColosseumRun = { ...run, purse: run.purse + delta, bout: run.bout + 1 };
    if (run.bout >= FINALE_BOUT) return { ...next, over: true, endReason: 'finale' };
    if (!canPlay(next)) return { ...next, over: true, endReason: 'bust' };
    return next;
}

export function cashOut(run: ColosseumRun): ColosseumRun {
    return run.over ? run : { ...run, over: true, endReason: 'cashOut' };
}

/** Net Poké the run returned (negative is a loss to the player). */
export function runNet(run: ColosseumRun): number {
    return run.purse - run.buyIn;
}

/** Take a Spoils piece into the kit, replacing slot `replace` when full. */
export function takePiece(run: ColosseumRun, piece: KitPiece, replace?: number): ColosseumRun {
    if (run.kit.length < C.kitSlots) return { ...run, kit: [...run.kit, piece] };
    if (replace === undefined || replace < 0 || replace >= run.kit.length) return run;
    const kit = [...run.kit];
    kit[replace] = piece;
    return { ...run, kit };
}

/** The stall's price for a piece of `rarity` on this run. */
export function piecePrice(run: Pick<ColosseumRun, 'buyIn'>, rarity: KitRarity): number {
    return Math.max(1, Math.round(run.buyIn * C.piecePriceShare[rarity]));
}

/** Is the stall open before this bout? */
export function stallOpen(run: ColosseumRun): boolean {
    return (C.stallAfter as readonly number[]).includes(run.bout);
}

/** Buy a stall piece (refused if the purse cannot cover the price AND the next ante). */
export function buyPiece(run: ColosseumRun, piece: KitPiece, replace?: number): ColosseumRun {
    const price = piecePrice(run, piece.rarity);
    if (!stallOpen(run) || run.purse - price < anteFor(run)) return run;
    const taken = takePiece(run, piece, replace);
    if (taken === run) return run;
    return { ...taken, purse: taken.purse - price, stallSpent: taken.stallSpent + price };
}

/**
 * The daily guard (doc 64 §1.4): once a player's net Colosseum winnings
 * today reach the cap, the gate closes until the next UTC day. A run in
 * progress finishes; the bound on what one day can mint is the cap plus
 * one run's best case.
 */
export function gateOpenToday(netWonToday: number): boolean {
    return netWonToday < C.dailyNetWinCap;
}
