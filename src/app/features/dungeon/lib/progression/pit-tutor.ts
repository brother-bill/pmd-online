import { MAX_MOVES } from '../../../../shared/types/pokemon';
import type { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import type { DungeonEntity } from '../turn-system/entity-types';
import type { TurnEngine } from '../turn-system/turn-engine';
import { relearnableMoves } from './move-learn';

/**
 * Buying a relearned move DURING a run (doc 97 §3): the rules of the Pit's
 * relearner, with no scene and no dialog.
 *
 * The town's counter (`MoveRelearnerDialogComponent`) reads and writes the
 * saved roster. A Pit body is a copy that is thrown away at the door
 * (`run-copy.ts`), so this one reads and teaches the LIVE body, and the
 * roster never hears of it. Saving the run after a purchase is the caller's.
 */

/** The member at the counter: the live body on the floor, never a snapshot of it. */
export type TutorMember = DungeonEntity;

/** One row of the stock. */
export interface TutorMove {
    move: string;
    /** The member knows it already: shown and marked, never sold. */
    known: boolean;
}

/** Why a purchase was refused. Nothing was taught and nothing was paid. */
export type TutorRefusal =
    /** Not a level-up move the member could know at its current level. */
    | 'not-in-stock'
    | 'already-known'
    /** Four moves, and none of them was named to make room. */
    | 'nothing-to-forget'
    | 'short-of-money'
    /** The engine will not teach this body: a teammate's, or gone from the floor. */
    | 'not-your-member';

export type TutorPurchase =
    | { ok: true; forgot: string | null }
    | { ok: false; reason: TutorRefusal };

export interface TutorOrder {
    member: TutorMember;
    move: string;
    /** The move to give up when the moveset is full; not read when a slot is free. */
    forget: string | null;
    price: number;
}

/**
 * What the keeper teaches this member: every level-up move it could know at
 * its CURRENT level (`relearnableMoves`, the town counter's first page), in
 * the order it learns them. Known ones are marked rather than dropped, so a
 * list a move is missing from never reads as the keeper not having it.
 */
export async function tutorStock(member: TutorMember): Promise<TutorMove[]> {
    const stock = await relearnableMoves(member.speciesName, member.stats.level);
    return stock.map(move => ({ move, known: member.moves.includes(move) }));
}

/**
 * Buy one move, in the order `applyBazaarOffer` uses: check everything again
 * against the live body and purse, teach, then take the money (run money
 * first, then the wallet: `spendCarriedMoney`).
 *
 * The one wait is reading the stock. From there to the payment nothing is
 * awaited, so a second press finds the move known and pays nothing.
 */
export async function buyTutorMove(
    order: TutorOrder,
    purse: Pick<DungeonTurnStore, 'carriedMoney' | 'spendCarriedMoney'>,
    engine: Pick<TurnEngine, 'teachPartyMove'>,
): Promise<TutorPurchase> {
    const { member, move, forget, price } = order;
    const row = (await tutorStock(member)).find(offer => offer.move === move);
    if (!row) return refused('not-in-stock');
    // The live moveset, read after the wait; the row is as old as the wait.
    if (member.moves.includes(move)) return refused('already-known');
    const full = member.moves.length >= MAX_MOVES;
    if (full && (forget === null || !member.moves.includes(forget))) return refused('nothing-to-forget');
    if (purse.carriedMoney() < price) return refused('short-of-money');
    if (!engine.teachPartyMove(member, move, forget)) return refused('not-your-member');
    purse.spendCarriedMoney(price);
    return { ok: true, forgot: full ? forget : null };
}

function refused(reason: TutorRefusal): TutorPurchase {
    return { ok: false, reason };
}
