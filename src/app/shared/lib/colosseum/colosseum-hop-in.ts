import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { chebyshev, deltaToDir, DIRECTION_OFFSETS, DIR_ORDER } from '../dungeon/grid-util';
import type { Direction8 } from '../dungeon/dungeon-player/pmd-animation-driver';
import { mixSeed } from '../dungeon/rng';
import { RangeResolver } from '../dungeon/turn-system/range-resolver';
import type { DungeonEntity, EntityAction, GridPosition, TurnEngineContext } from '../dungeon/turn-system/entity-types';
import { getPMDMove } from '../pokemon-data';
import type { ColosseumDay, ColosseumReceipt, ColosseumStepResult } from './colosseum-receipt';

/**
 * Hop-in, solo (doc 64 §3.6): the player takes one fighter on the side they
 * backed, and the bout waits for their order on each of its turns.
 *
 * ## What it does to the seed
 *
 * Nothing. The bout seed is still drawn (crypto) when the bet locks and is
 * saved with it, and everything here is either derived from that seed or is
 * a player INPUT saved beside it:
 *
 * - **The bell** (whether a hop-in is offered this bout, and on which turn)
 *   comes from `mixSeed(seed, HOP_SALT)`, a stream of its own. The battle's
 *   stream never sees it, so a bout nobody hops into plays exactly the
 *   draws the bank measured.
 * - **The claim** (which fighter, or "no thanks") and **every order** are
 *   written into the open bet (`ColosseumBet.hop`) in one save transaction
 *   BEFORE the turn they govern is simulated or shown. A replay, a reload
 *   and the settle all run `ColosseumSim` from the same seed with the same
 *   orders (`planBout`), so they agree, and the payout is still the run
 *   service's own re-run, settled once by the bet's seed.
 * - **A reload mid-bout** replays every saved order and asks only for the
 *   next unsaved one. A turn is never shown before its order is saved, so
 *   reloading cannot take an order back once its outcome is known.
 * - An order the sim finds illegal when it runs (a tile taken by a fighter
 *   that moved first, a move out of PP) falls back to the AI for that turn,
 *   the same way every time, so it is still deterministic.
 */

const C = BALANCE.colosseum;

/** `mixSeed` salt for the bell's stream (never the battle's). */
const HOP_SALT = 0x4b0b;

/** One saved order: the turn it governs, and what the fighter does. */
export interface HopOrder {
    turn: number;
    /** The player let the AI act this turn. */
    auto?: true;
    type?: 'attack' | 'move' | 'wait';
    move?: string;
    dir?: Direction8;
    to?: GridPosition;
}

/** The hop-in of one bet: the bell's turn, the claim, the orders so far. */
export interface ColosseumHop {
    /** The turn the bell rang before. */
    at: number;
    /** The fighter claimed, or null when the player declined. */
    id: string | null;
    orders: HopOrder[];
}

/**
 * The bell for a bout: the turn before which a hop-in is offered, or null
 * when it does not ring. Seeded from the bout's own sealed seed.
 */
export function hopInBell(seed: number, bout: number): number | null {
    const chance = C.hopInChance[Math.min(bout, C.hopInChance.length - 1)] ?? 0;
    if (chance <= 0) return null;
    const rng = mulberry32(mixSeed(seed | 0, HOP_SALT));
    if (rng() >= chance) return null;
    const [lo, hi] = C.hopInBellTurns;
    return lo + Math.floor(rng() * (hi - lo + 1));
}

/** Hop-ins left this run. */
export function hopInsLeft(r: Pick<ColosseumReceipt, 'hopIns'>): number {
    return Math.max(0, C.hopInPerRun - (r.hopIns ?? 0));
}

/**
 * Is a hop-in offered on the open bet? The bell must ring, and either the
 * offer was already answered (a reload replays it) or the run still has a
 * hop-in left.
 */
export function hopInOffer(r: ColosseumReceipt): number | null {
    const bet = r.bet;
    if (!bet) return null;
    const bell = hopInBell(bet.seed, bet.bout);
    if (bell === null) return null;
    return bet.hop || hopInsLeft(r) > 0 ? bell : null;
}

// ─── Orders → the sim's actions ────────────────────────────────────────────

/** The sim's action for a saved order; null leaves the turn to the AI. */
export function orderAction(order: HopOrder | undefined): EntityAction | null {
    if (!order || order.auto) return null;
    if (order.type === 'wait') return { type: 'wait' };
    if (order.type === 'move' && order.to && order.dir) {
        return { type: 'move', direction: order.dir, targetPosition: { ...order.to } };
    }
    if (order.type === 'attack' && order.move && order.dir) {
        return { type: 'attack', moveName: order.move, direction: order.dir };
    }
    return null;
}

/** A saved order for an action (the HUD's choice, the turn it governs). */
export function orderFor(turn: number, action: EntityAction | null): HopOrder {
    if (!action) return { turn, auto: true };
    if (action.type === 'move' && action.targetPosition && action.direction) {
        return { turn, type: 'move', dir: action.direction, to: { ...action.targetPosition } };
    }
    if (action.type === 'attack' && action.moveName && action.direction) {
        return { turn, type: 'attack', move: action.moveName, dir: action.direction };
    }
    return { turn, type: 'wait' };
}

// ─── What the player can choose ────────────────────────────────────────────

export type HopReach = 'hit' | 'step' | 'blocked';

export interface HopTarget {
    id: string;
    /** `hit`: the move reaches it from here. `step`: one step toward it. */
    reach: HopReach;
    action: EntityAction;
    /** Tiles away (chessboard). */
    distance: number;
}

export interface HopMoveChoice {
    move: string;
    usable: boolean;
    /** PP left as a share of max (undefined when unknown). */
    pp?: number;
    /** `self`: no target to pick (a buff), the move is used where it stands. */
    self: boolean;
    targets: HopTarget[];
}

/**
 * The four moves and, for each, every standing foe with what choosing it
 * does from where the fighter stands: strike it (the move reaches), or take
 * one step toward it (it does not), or wait (boxed in). Reads the board
 * through the sim's own `TurnEngineContext`, so "reaches" is the resolver's
 * own range rule, and draws nothing from any stream.
 */
export function hopMoveChoices(
    entity: DungeonEntity,
    foes: readonly DungeonEntity[],
    context: TurnEngineContext,
): HopMoveChoice[] {
    const out: HopMoveChoice[] = [];
    const facing = entity.direction;
    for (const move of entity.moves) {
        let range: string | undefined;
        try {
            range = getPMDMove(move).range;
        } catch {
            range = undefined;
        }
        const usable = context.canEntityUseMove?.(entity.id, move) !== false;
        const pp = context.movePpFraction?.(entity, move);
        const self = range === 'self';
        const targets: HopTarget[] = [];
        if (!self) {
            for (const foe of foes) {
                if (foe.stats.hp <= 0) continue;
                const dir = deltaToDir(foe.position.x - entity.position.x, foe.position.y - entity.position.y);
                entity.direction = dir;
                let hits = false;
                try {
                    hits = RangeResolver.findTargetsInRange(entity, move, context).some(t => t.id === foe.id);
                } finally {
                    entity.direction = facing;
                }
                const distance = chebyshev(entity.position, foe.position);
                if (hits) {
                    targets.push({ id: foe.id, reach: 'hit', action: { type: 'attack', moveName: move, direction: dir }, distance });
                    continue;
                }
                const step = stepToward(entity, foe.position, context);
                targets.push(
                    step
                        ? { id: foe.id, reach: 'step', action: step, distance }
                        : { id: foe.id, reach: 'blocked', action: { type: 'wait' }, distance },
                );
            }
            targets.sort((a, b) => reachRank(a.reach) - reachRank(b.reach) || a.distance - b.distance || a.id.localeCompare(b.id));
        }
        out.push({ move, usable, ...(pp !== undefined ? { pp } : {}), self, targets });
    }
    return out;
}

function reachRank(reach: HopReach): number {
    return reach === 'hit' ? 0 : reach === 'step' ? 1 : 2;
}

/**
 * One step closer to `goal`: straight at it first, then the two directions
 * either side, never a step that does not close the distance.
 */
function stepToward(entity: DungeonEntity, goal: GridPosition, context: TurnEngineContext): EntityAction | null {
    const here = entity.position;
    const straight = deltaToDir(goal.x - here.x, goal.y - here.y);
    const i = DIR_ORDER.indexOf(straight);
    const tries: Direction8[] = [straight, DIR_ORDER[(i + 1) % 8]!, DIR_ORDER[(i + 7) % 8]!];
    const now = chebyshev(here, goal);
    for (const dir of tries) {
        const d = DIRECTION_OFFSETS[dir];
        const to = { x: here.x + d.x, y: here.y + d.y };
        if (chebyshev(to, goal) >= now) continue;
        if (!context.canMoveTo(entity, to)) continue;
        return { type: 'move', direction: dir, targetPosition: to };
    }
    return null;
}

// ─── The receipt's steps ───────────────────────────────────────────────────

const refuse = (reason: 'phase' | 'mismatch' | 'stale'): ColosseumStepResult => ({ ok: false, reason });

/**
 * Answer the bell: claim fighter `id` (on the backed side; the caller
 * checked it stands) or decline with null. Keyed by the bet's seed like the
 * settle, and answered once.
 */
export function decideHopIn(
    r: ColosseumReceipt,
    sealedSeed: number,
    id: string | null,
    day: ColosseumDay,
    /** A test's bell (`ColosseumRunService.useTestHopBell`); the run's hop-ins still count. */
    testBell?: number,
): ColosseumStepResult {
    const bet = r.bet;
    if (!bet || r.run.over) return refuse('phase');
    if (bet.seed !== sealedSeed) return refuse('mismatch');
    if (bet.hop) return refuse('stale');
    const at = testBell !== undefined && hopInsLeft(r) > 0 ? testBell : hopInOffer(r);
    if (at === null) return refuse('phase');
    if (id !== null && !id.startsWith(bet.side === 'red' ? 'r' : 'b')) return refuse('phase');
    const hop: ColosseumHop = { at, id, orders: [] };
    return {
        ok: true,
        step: {
            receipt: { ...r, rev: r.rev + 1, bet: { ...bet, hop }, hopIns: (r.hopIns ?? 0) + (id ? 1 : 0) },
            moneyDelta: 0,
            day,
        },
    };
}

/** Save the order for one turn of the claimed fighter (turns only go forward). */
export function recordHopOrder(
    r: ColosseumReceipt,
    sealedSeed: number,
    order: HopOrder,
    day: ColosseumDay,
): ColosseumStepResult {
    const bet = r.bet;
    if (!bet || r.run.over) return refuse('phase');
    if (bet.seed !== sealedSeed) return refuse('mismatch');
    const hop = bet.hop;
    if (!hop?.id || order.turn < hop.at) return refuse('phase');
    const last = hop.orders[hop.orders.length - 1];
    if (last && order.turn <= last.turn) return refuse('stale');
    if (!isOrder(order) || hop.orders.length >= MAX_ORDERS) return refuse('phase');
    return {
        ok: true,
        step: {
            receipt: { ...r, rev: r.rev + 1, bet: { ...bet, hop: { ...hop, orders: [...hop.orders, order] } } },
            moneyDelta: 0,
            day,
        },
    };
}

// ─── Parse (the receipt reads these fail-closed) ───────────────────────────

/** No bout runs longer than its turn limit; nothing saves more orders than that. */
const MAX_ORDERS = Math.max(C.turnLimit, C.turnLimitLarge);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNat = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isTile = (v: unknown): v is GridPosition =>
    isObj(v) && Number.isSafeInteger(v['x']) && Number.isSafeInteger(v['y']) && Math.abs(v['x'] as number) < 1000 && Math.abs(v['y'] as number) < 1000;

function isOrder(v: unknown): v is HopOrder {
    if (!isObj(v) || !isNat(v['turn']) || (v['turn'] as number) > MAX_ORDERS + 1) return false;
    if (v['auto'] !== undefined) return v['auto'] === true && v['type'] === undefined;
    const dir = v['dir'];
    const dirOk = dir === undefined || DIR_ORDER.includes(dir as Direction8);
    switch (v['type']) {
        case 'wait':
            return true;
        case 'move':
            return dirOk && dir !== undefined && isTile(v['to']);
        case 'attack':
            return dirOk && dir !== undefined && typeof v['move'] === 'string' && (v['move'] as string).length > 0 && (v['move'] as string).length < 60;
        default:
            return false;
    }
}

/** A saved hop-in, read fail-closed (the receipt's parser calls this). */
export function isHop(v: unknown): v is ColosseumHop {
    if (!isObj(v) || !isNat(v['at'])) return false;
    const id = v['id'];
    if (id !== null && !(typeof id === 'string' && /^[rb]\d{1,2}$/.test(id))) return false;
    const orders = v['orders'];
    if (!Array.isArray(orders) || orders.length > MAX_ORDERS || !orders.every(isOrder)) return false;
    if (id === null && orders.length > 0) return false;
    for (let i = 1; i < orders.length; i++) if (orders[i].turn <= orders[i - 1].turn) return false;
    return true;
}
