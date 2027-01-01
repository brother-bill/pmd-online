import { BALANCE } from '../../../../shared/config/balance.config';
import { bodyMoveUser, getMoveMechanics, getPMDMove, moveInForme, totalStrikeFactor, type MoveUser } from '../../../../shared/lib/pokemon-data';
import { entityName } from '../turn-system/log-ref';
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
 *
 * The Pit is meant to be hard, so what he sells is limited (owner
 * 2026-12-22, `BALANCE.pitRest`): `movesPerRun` moves in the whole run, for
 * a player and not for each Pokémon, and no attack over `maxMovePower`.
 * `pnpm sim:pit` measured both.
 */

/** The member at the counter: the live body on the floor, never a snapshot of it. */
export type TutorMember = DungeonEntity;

/** One row of the stock. */
export interface TutorMove {
    move: string;
    /** The member knows it already: shown and marked, never sold. */
    known: boolean;
    /** Over the counter's power limit (`tutorTeaches`): shown and marked, never sold. */
    tooStrong: boolean;
}

/** Why a purchase was refused. Nothing was taught and nothing was paid. */
export type TutorRefusal =
    /** Not a level-up move the member could know at its current level. */
    | 'not-in-stock'
    | 'already-known'
    /** An attack over the counter's power limit. */
    | 'too-strong'
    /** The run has had every move he sells. */
    | 'none-left'
    /** Four moves, and none of them was named to make room. */
    | 'nothing-to-forget'
    | 'short-of-money'
    /** The engine will not teach this body: a teammate's, or gone from the floor. */
    | 'not-your-member'
    /** The floor was left while the order was on its way. */
    | 'counter-closed';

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

/** The run's side of a purchase: how many moves it may still buy, and whether it still stands at the counter. */
export interface TutorLedger {
    movesLeft(): number;
    /** False once the floor is being left: the order is dropped, free. */
    open(): boolean;
    /** One was bought. */
    note(): void;
}

/**
 * The most one use of an attack can add up to by its listed power: every
 * strike of a move that hits more than once, a rising move's second and
 * third at their 2× and 3×, and a Rollout's at its own factors. Infinity for an attack with no power of its own
 * (a one-hit KO, a fixed or measured damage), which no limit can weigh.
 */
export function tutorMovePower(name: string): number {
    const move = getPMDMove(name);
    if (move.category === 'Status') return 0;
    if (!(move.basePower > 0)) return Infinity;
    const hits = getMoveMechanics(name).hits;
    if (!hits) return move.basePower;
    return move.basePower * totalStrikeFactor(hits, hits.max);
}

/** Whether the keeper sells this move at all: a status move, or an attack within `BALANCE.pitRest.maxMovePower`. */
export function tutorTeaches(name: string): boolean {
    return tutorMovePower(name) <= BALANCE.pitRest.maxMovePower;
}

/**
 * What the keeper teaches this member: every level-up move it could know at
 * its CURRENT level (`relearnableMoves`, the town counter's first page), in
 * the order it learns them. Known ones are marked rather than dropped, so a
 * list a move is missing from never reads as the keeper not having it, and
 * so are the ones too strong for him to teach here. A fused member is offered
 * each under the name its form has it by (`moveInForme`, doc 113 §2).
 */
export async function tutorStock(member: TutorMember): Promise<TutorMove[]> {
    const stock = (await relearnableMoves(member.speciesName, member.stats.level))
        .map(move => moveInForme(move, member.formeSpecies));
    return stock.map(move => ({ move, known: member.moves.includes(move), tooStrong: !tutorTeaches(move) }));
}

/**
 * Buy one move, in the order `applyBazaarOffer` uses: check everything again
 * against the live body and purse, teach, then take the money (run money
 * first, then the wallet: `spendCarriedMoney`).
 *
 * The one wait is reading the stock. From there to the payment nothing is
 * awaited, so a second press finds the move known (or the run's moves spent)
 * and pays nothing, and a floor left during the wait is seen (`open`).
 */
export async function buyTutorMove(
    order: TutorOrder,
    purse: Pick<DungeonTurnStore, 'carriedMoney' | 'spendCarriedMoney'>,
    engine: Pick<TurnEngine, 'teachPartyMove'>,
    ledger: TutorLedger,
): Promise<TutorPurchase> {
    const { member, move, forget, price } = order;
    const row = (await tutorStock(member)).find(offer => offer.move === move);
    if (!ledger.open()) return refused('counter-closed');
    if (!row) return refused('not-in-stock');
    // The live moveset, read after the wait; the row is as old as the wait.
    if (member.moves.includes(move)) return refused('already-known');
    if (row.tooStrong) return refused('too-strong');
    if (ledger.movesLeft() <= 0) return refused('none-left');
    const full = member.moves.length >= MAX_MOVES;
    if (full && (forget === null || !member.moves.includes(forget))) return refused('nothing-to-forget');
    if (purse.carriedMoney() < price) return refused('short-of-money');
    if (!engine.teachPartyMove(member, move, forget)) return refused('not-your-member');
    purse.spendCarriedMoney(price);
    ledger.note();
    return { ok: true, forgot: full ? forget : null };
}

/** One team member as the counter's sheet lists them. */
export interface PitTutorMember {
    id: string;
    /** Its nickname, else its species. */
    name: string;
    level: number;
    moves: readonly string[];
    stock: readonly TutorMove[];
    /** The member as its moves' user, for the type its forme gives one. */
    user?: MoveUser;
}

/** The counter as it stood when it was opened: everything its dialog draws. */
export interface PitTutorSheet {
    members: readonly PitTutorMember[];
    /** Carried Poké: this run's, then the wallet. */
    money: number;
    price: number;
    movesLeft: number;
    maxPower: number;
}

/** What the dialog closes with: the order the player confirmed. */
export type PitTutorChoice = Pick<TutorOrder, 'move' | 'forget'> & { memberId: string };

export async function pitTutorSheet(
    members: readonly TutorMember[],
    money: number,
    movesLeft: number,
): Promise<PitTutorSheet> {
    const stocks = await Promise.all(members.map(tutorStock));
    return {
        members: members.map((member, i) => ({
            id: member.id,
            name: entityName(member),
            level: member.stats.level,
            moves: [...member.moves],
            stock: stocks[i],
            user: bodyMoveUser(member),
        })),
        money,
        price: BALANCE.pitRest.relearnCost,
        movesLeft,
        maxPower: BALANCE.pitRest.maxMovePower,
    };
}

function refused(reason: TutorRefusal): TutorPurchase {
    return { ok: false, reason };
}
