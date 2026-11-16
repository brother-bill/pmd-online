import { BALANCE } from '../../../shared/config/balance.config';
import type { ArmyMember } from './colosseum-army';
import { addToPouch, stackPrice, type ConsumableStack } from './colosseum-consumables';
import { FINAL_BOUT } from './colosseum-opponents';
import type { KitPiece, KitRarity } from './colosseum-types';

/**
 * A v2 Colosseum run (doc 64 v2 §1.4, §5, §6; the v2.1 rules, owner
 * 2026-10-29): an army climbs a card of `bouts` (6) bouts for prizes.
 * Pure: the receipt (`colosseum-army-receipt.ts`) and the harness's army
 * bots drive the same reducer, so what the bots measure is what players get.
 *
 * - Entry costs `entryFee` from carried Poké (the receipt takes it at the
 *   start, and the run remembers what it took, `fee`). The purse starts at
 *   0, so a run that wins too little loses Poké.
 * - A won bout adds its prize to the purse; the Final pays `finalPrize`.
 * - `hearts` (2, owner 2026-10-30; it was 3): a lost bout costs one, a draw none. The run ends
 *   at 0 hearts or after the Final, which is played once whatever the
 *   hearts.
 * - One optional bet, on the Final only: the whole purse, double or
 *   nothing, sealed with the Final's seed. A flat stake with one fixed
 *   payout, never priced from odds.
 * - You may cash out between any two bouts.
 *
 * How a run ends, and what it pays (§1.4 R9):
 *
 * | End          | Pays                                                         |
 * |--------------|--------------------------------------------------------------|
 * | `champion`   | purse + the Final's prize; with the bet, 2 × purse + prize    |
 * | `cashOut`    | the purse                                                    |
 * | `finalDrawn` | the purse (a bet is a push), no Final prize                  |
 * | `betLost`    | nothing: the bet took the purse, whatever the hearts         |
 * | `finalLost`  | the purse (lost without the bet, a heart left)               |
 * | `hearts`     | `bustKeepShare` of the purse, rounded down                   |
 * | `calledOff`  | the purse AND the fee back (the bank changed mid-run, §1.5 R12) |
 */

const C = BALANCE.colosseum;

/** How a bout ended for the army (the army is Red). */
export type BoutOutcome = 'win' | 'lose' | 'draw';

export type ArmyEndReason = 'champion' | 'cashOut' | 'finalDrawn' | 'betLost' | 'finalLost' | 'hearts' | 'calledOff';

export const ARMY_END_REASONS: readonly ArmyEndReason[] = [
    'champion', 'cashOut', 'finalDrawn', 'betLost', 'finalLost', 'hearts', 'calledOff',
];

export interface ArmyRun {
    /** The bout to be played next (0-based); `bouts` once the Final is played. */
    bout: number;
    hearts: number;
    /** Prizes won so far, less the stall's takings. */
    purse: number;
    /** The entry fee this run took from carried Poké (returned only when the card is called off). */
    fee: number;
    army: ArmyMember[];
    kit: KitPiece[];
    /**
     * The pouch of seeds and orbs (doc 64 §4.3): run tokens, never bag
     * items, from the Spoils and the stall only. Absent is empty.
     */
    items?: ConsumableStack[];
    over: boolean;
    endReason?: ArmyEndReason;
    /** What the run returns to carried Poké, set with `over`. */
    payout?: number;
    /** Spent at the stall, for the receipt. */
    stallSpent: number;
}

/**
 * A new run: its starter, and the fee it was entered for. A null starter is
 * a run waiting on the player's pick of one (the receipt's `starter` pick):
 * its army is empty until then.
 */
export function startArmyRun(starter: ArmyMember | null, fee: number = C.entryFee): ArmyRun {
    return { bout: 0, hearts: C.hearts, purse: 0, fee, army: starter ? [{ ...starter }] : [], kit: [], over: false, stallSpent: 0 };
}

export function isFinalBout(bout: number): boolean {
    return bout === FINAL_BOUT;
}

/** What winning bout `bout` pays: its prize, or the Final's bonus. */
export function prizeFor(bout: number): number {
    return isFinalBout(bout) ? C.finalPrize : (C.prizes[bout] ?? 0);
}

/** The most the purse can hold going into bout `bout`: every earlier prize won. */
export function purseCeiling(bout: number): number {
    let sum = 0;
    for (let b = 0; b < Math.min(bout, FINAL_BOUT); b++) sum += C.prizes[b] ?? 0;
    return sum;
}

/**
 * The most any played run pays (§5.3): every prize, the whole purse doubled
 * on the Final, and the Final's prize. A called-off card also returns its fee.
 */
export function runCeiling(): number {
    return purseCeiling(FINAL_BOUT) * C.finalBetMultiple + C.finalPrize;
}

/** The Final bet's stake: the whole purse, offered only on the Final and only on a purse above 0. */
export function finalBetStake(run: ArmyRun): number | null {
    return !run.over && isFinalBout(run.bout) && run.purse > 0 ? run.purse : null;
}

const end = (run: ArmyRun, endReason: ArmyEndReason, payout: number): ArmyRun => ({
    ...run,
    over: true,
    endReason,
    payout: Math.max(0, Math.floor(payout)),
});

const bust = (run: ArmyRun): ArmyRun => end(run, 'hearts', run.purse * C.bustKeepShare);

/**
 * Settle the bout being played: the army's outcome, and whether the Final
 * bet was sealed with it. A run that is over is returned as it is.
 */
export function settleArmyRun(run: ArmyRun, outcome: BoutOutcome, bet: boolean): ArmyRun {
    if (run.over) return run;
    const final = isFinalBout(run.bout);
    const hearts = outcome === 'lose' ? run.hearts - 1 : run.hearts;
    const next: ArmyRun = { ...run, bout: run.bout + 1, hearts };
    if (!final) {
        if (outcome === 'win') return { ...next, purse: run.purse + prizeFor(run.bout) };
        return hearts <= 0 ? bust(next) : next;
    }
    const staked = bet && run.purse > 0;
    if (outcome === 'win') return end(next, 'champion', (staked ? run.purse * C.finalBetMultiple : run.purse) + C.finalPrize);
    if (outcome === 'draw') return end(next, 'finalDrawn', run.purse);
    if (staked) return end(next, 'betLost', 0);
    return hearts <= 0 ? bust(next) : end(next, 'finalLost', run.purse);
}

/** Walk out with the purse (between bouts: the receipt keeps it out of a sealed one). */
export function cashOutArmy(run: ArmyRun): ArmyRun {
    return run.over ? run : end(run, 'cashOut', run.purse);
}

/**
 * Marowak calls the card off (§1.5 R12): the purse is paid as a cash out,
 * a sealed Final bet unplayed, and the entry fee is returned, because the
 * run never got to finish through no doing of the player's.
 */
export function callOffArmy(run: ArmyRun): ArmyRun {
    return run.over ? run : end(run, 'calledOff', run.purse + run.fee);
}

/**
 * The daily cap (§5.1 E2): once today's net winnings (payouts less entry
 * fees) reach `dailyNetWinCap`, no run starts until the next UTC day. A run
 * in progress finishes, so a day mints at most the cap plus one run's
 * ceiling.
 */
export function armyGateOpen(paidToday: number): boolean {
    return paidToday < C.dailyNetWinCap;
}

// ─── The kit: Spoils and Kecleon's stall ───────────────────────────────────

/** Take a piece into the kit, replacing slot `replace` when it is full. Null when it cannot go in. */
export function takeArmyPiece(run: ArmyRun, piece: KitPiece, replace?: number): ArmyRun | null {
    if (run.kit.length < C.kitSlots) return replace === undefined ? { ...run, kit: [...run.kit, piece] } : null;
    if (replace === undefined || !Number.isInteger(replace) || replace < 0 || replace >= run.kit.length) return null;
    const kit = [...run.kit];
    kit[replace] = piece;
    return { ...run, kit };
}

/** Is Kecleon's stall open before the next bout (before bouts 3 and 5, `armyStallBefore`)? */
export function armyStallOpen(run: ArmyRun): boolean {
    return !run.over && (C.armyStallBefore as readonly number[]).includes(run.bout);
}

/** A stall piece's price in Poké; null for a rarity that is never for sale. */
export function stallPrice(rarity: KitRarity): number | null {
    return rarity === 'legendary' ? null : C.stallPrices[rarity];
}

/** Buy a stall piece from the purse. Null when the stall is shut, the purse short, or the piece will not go in. */
export function buyArmyPiece(run: ArmyRun, piece: KitPiece, replace?: number): ArmyRun | null {
    const price = stallPrice(piece.rarity);
    if (price === null || !armyStallOpen(run) || run.purse < price) return null;
    const taken = takeArmyPiece(run, piece, replace);
    return taken && { ...taken, purse: taken.purse - price, stallSpent: taken.stallSpent + price };
}

/** Take a stack into the pouch (onto its own token's stack, or in place of stack `replace` when full). Null when it cannot go in. */
export function takeArmyStack(run: ArmyRun, stack: ConsumableStack, replace?: number): ArmyRun | null {
    const items = addToPouch(run.items, stack, replace);
    return items && { ...run, items };
}

/** Buy a stall stack from the purse (§4.4). Null when the stall is shut, the purse short, or the stack will not go in. */
export function buyArmyStack(run: ArmyRun, stack: ConsumableStack, replace?: number): ArmyRun | null {
    const price = stackPrice(stack.item);
    if (!armyStallOpen(run) || run.purse < price) return null;
    const taken = takeArmyStack(run, stack, replace);
    return taken && { ...taken, purse: taken.purse - price, stallSpent: taken.stallSpent + price };
}
