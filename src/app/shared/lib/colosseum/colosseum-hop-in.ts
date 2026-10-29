import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { chebyshev, deltaToDir, DIRECTION_OFFSETS, DIR_ORDER } from '../dungeon/grid-util';
import type { Direction8 } from '../dungeon/dungeon-player/pmd-animation-driver';
import { mixSeed } from '../dungeon/rng';
import { RangeResolver } from '../dungeon/turn-system/range-resolver';
import type { DungeonEntity, EntityAction, GridPosition, TurnEngineContext } from '../dungeon/turn-system/entity-types';
import { getPMDMove } from '../pokemon-data';
import type { ColosseumBet, ColosseumDay, ColosseumReceipt, ColosseumStepResult } from './colosseum-receipt';
import type { ColosseumSide, ConsumableUse } from './colosseum-types';

/**
 * Hop-in, solo (doc 64 §3.6): once the bell rings the player may take
 * control of any fighter on the side they backed, at any turn boundary, and
 * the bout waits for their order on each of its turns. They may switch to
 * another fighter or hand control back to the AI whenever they like, and
 * take it again later.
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
 * - **Every order** (which fighter, what it does; or "the AI from here")
 *   is written into the open bet (`ColosseumBet.hop`) in one save
 *   transaction BEFORE the turn it governs is simulated or shown. A replay,
 *   a reload and the settle all run `ColosseumSim` from the same seed with
 *   the same orders (`planBout`), so they agree, and the payout is still
 *   the run service's own re-run, settled once by the bet's seed.
 * - **Turns the AI played** after the bell are saved too, as a watermark
 *   (`seen`), before each is shown. An order is only taken for a turn
 *   after both the last order and the watermark, so a reload mid-bout
 *   replays everything already shown and cannot reach back to take control
 *   of a turn whose outcome the player has seen.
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
    /**
     * The fighter it is for. Absent on an order saved before the player
     * could switch fighters: that was the hop's one fighter (`hop.id`).
     */
    id?: string;
    /** The player handed control back to the AI from this turn on. */
    release?: true;
    /** The AI acts this turn, the player keeps control (`id` is taken). */
    auto?: true;
    type?: 'attack' | 'move' | 'wait';
    move?: string;
    dir?: Direction8;
    to?: GridPosition;
}

/** The hop-in of one bet: the bell's turn, the first fighter, the orders so far. */
export interface ColosseumHop {
    /** The turn the bell rang before: control is open from it to the end. */
    at: number;
    /**
     * The first fighter the player took (that spent the run's hop-in), or
     * null while they have not taken one (or, on an older save, declined).
     */
    id: string | null;
    orders: HopOrder[];
    /**
     * The last turn after the bell that played with no order (the AI's),
     * saved before it was shown. Absent on a save from before control could
     * be taken at any turn: that hop's fighter was under control throughout.
     */
    seen?: number;
}

/**
 * Who the player controls going into the next unsaved turn, from what is
 * saved: the last order's fighter, or null after a release (or before the
 * first order).
 */
export function hopPilot(hop: ColosseumHop | null | undefined): string | null {
    if (!hop) return null;
    let pilot = hop.seen === undefined ? hop.id : null;
    for (const o of hop.orders) pilot = o.release ? null : (o.id ?? hop.id);
    return pilot;
}

/** The fighter an order moves, or null (a release, or the AI's turn). */
export function orderFighter(hop: ColosseumHop, order: HopOrder | undefined): string | null {
    if (!order || order.release) return null;
    return order.id ?? hop.id;
}

/** The last turn the player can no longer order (saved, or already played by the AI). */
export function hopFrontier(hop: ColosseumHop): number {
    const last = hop.orders[hop.orders.length - 1]?.turn ?? -1;
    return Math.max(last, hop.seen ?? hop.at - 1);
}

/**
 * A bout record that also takes seeds and orbs (doc 64 §4.3 S6): the uses
 * saved so far, and the last turn the player watched with no input saved
 * for it (`seen`, the bout's own watermark, kept from the bell on as
 * `hop.seen` is from the hop-in's bell).
 */
export interface InputBoutRecord extends HopBoutRecord {
    uses?: readonly ConsumableUse[];
    seen?: number;
}

/**
 * `hopFrontier` generalised to every saved input: the last turn the player
 * can no longer use an item on. A use is accepted only for a later turn
 * than the last hop-in order, the last use and every turn already watched,
 * so a reload cannot reach back into a turn whose outcome was on screen.
 * Nothing saved and nothing watched is -1: the bell (turn 0) is open.
 */
export function inputFrontier(record: InputBoutRecord): number {
    const lastUse = record.uses?.[record.uses.length - 1]?.turn ?? -1;
    return Math.max(lastUse, record.seen ?? -1, record.hop ? hopFrontier(record.hop) : -1);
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
    return bet ? boutHopOffer(bet, v1Context(r, bet)) : null;
}

/**
 * The open bout a hop-in is saved on: v1's sealed bet and v2's bout record
 * (`colosseum-army-receipt.ts`) are both one. The seed is the key every
 * step is checked against, so a stale bout can never take an order.
 */
export interface HopBoutRecord {
    /** The sealed bout seed: `crypto.getRandomValues` when the bout was sealed. */
    seed: number;
    hop?: ColosseumHop;
}

/** What hop-in needs from the run around a bout record. */
export interface HopRunContext {
    /** The side whose fighters the player may take (v1: the side backed; v2: the army, red). */
    side: ColosseumSide;
    /** The ladder row the bout is fought on: the bell's chance is that row's. */
    row: number;
    /** Hop-ins spent this run so far. */
    hopIns: number;
}

export type HopRefusal = 'phase' | 'mismatch' | 'stale';

/** A hop step on a bout record: the record to save, and whether it spent the run's hop-in. */
export type HopStep<B extends HopBoutRecord> = { ok: true; record: B; spent: boolean } | { ok: false; reason: HopRefusal };

const v1Context = (r: ColosseumReceipt, bet: ColosseumBet): HopRunContext => ({ side: bet.side, row: bet.bout, hopIns: r.hopIns ?? 0 });

/** Is a hop-in offered on this bout record? (`hopInOffer`'s rule, on any record.) */
export function boutHopOffer(record: HopBoutRecord, ctx: HopRunContext): number | null {
    const bell = hopInBell(record.seed, ctx.row);
    if (bell === null) return null;
    return record.hop || ctx.hopIns < C.hopInPerRun ? bell : null;
}

// ─── Orders → the sim's actions ────────────────────────────────────────────

/** The sim's action for a saved order; null leaves the turn to the AI. */
export function orderAction(order: HopOrder | undefined): EntityAction | null {
    if (!order || order.auto || order.release) return null;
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

/**
 * The fighters `move` would reach if the pilot faced `dir` (the order's
 * aim, turned with the dungeon's face-in-place control). The resolver's own
 * range rule, on the sim's context; draws nothing.
 */
export function hopAimHits(entity: DungeonEntity, move: string, dir: Direction8, context: TurnEngineContext): string[] {
    const facing = entity.direction;
    entity.direction = dir;
    try {
        return RangeResolver.findTargetsInRange(entity, move, context)
            .filter(t => t.id !== entity.id && t.stats.hp > 0)
            .map(t => t.id);
    } catch {
        return [];
    } finally {
        entity.direction = facing;
    }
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

// ─── The bout record's steps (v1's bet and v2's bout record) ──────────────

const refuseHop = <B extends HopBoutRecord>(reason: HopRefusal): HopStep<B> => ({ ok: false, reason });

/**
 * The bell rang: open control on this bout record (nothing is spent until
 * the player takes a fighter). Keyed by the record's seed, once.
 */
export function openBoutHop<B extends HopBoutRecord>(
    record: B,
    ctx: HopRunContext,
    sealedSeed: number,
    /** A test's bell (`ColosseumRunService.useTestHopBell`); the run's hop-ins still count. */
    testBell?: number,
): HopStep<B> {
    if (record.seed !== sealedSeed) return refuseHop('mismatch');
    if (record.hop) return refuseHop('stale');
    const at = testBell !== undefined && ctx.hopIns < C.hopInPerRun ? testBell : boutHopOffer(record, ctx);
    if (at === null) return refuseHop('phase');
    return { ok: true, record: { ...record, hop: { at, id: null, orders: [], seen: at - 1 } }, spent: false };
}

/** The AI is about to play `turn`: saved on the record before it is shown. */
export function markBoutHopSeen<B extends HopBoutRecord>(record: B, sealedSeed: number, turn: number): HopStep<B> {
    if (record.seed !== sealedSeed) return refuseHop('mismatch');
    const hop = record.hop;
    if (!hop || !isNat(turn) || turn < hop.at || turn > MAX_ORDERS + 1) return refuseHop('phase');
    if (turn <= hopFrontier(hop)) return refuseHop('stale');
    return { ok: true, record: { ...record, hop: { ...hop, seen: turn } }, spent: false };
}

/**
 * Save the order for one turn on the record (turns only go forward, past
 * anything the AI already played). The first fighter taken on a record
 * spends the run's hop-in (`spent`); a release hands control back.
 */
export function recordBoutHopOrder<B extends HopBoutRecord>(
    record: B,
    ctx: HopRunContext,
    sealedSeed: number,
    order: HopOrder,
): HopStep<B> {
    if (record.seed !== sealedSeed) return refuseHop('mismatch');
    const hop = record.hop;
    if (!hop || order.turn < hop.at) return refuseHop('phase');
    if (order.turn <= hopFrontier(hop)) return refuseHop('stale');
    if (!isOrder(order) || hop.orders.length >= MAX_ORDERS) return refuseHop('phase');
    const pilot = hopPilot(hop);
    if (order.release) {
        if (!pilot) return refuseHop('phase');
        return { ok: true, record: { ...record, hop: { ...hop, orders: [...hop.orders, order] } }, spent: false };
    }
    const id = order.id ?? pilot;
    if (!id || !id.startsWith(ctx.side === 'red' ? 'r' : 'b')) return refuseHop('phase');
    const first = hop.id === null;
    if (first && ctx.hopIns >= C.hopInPerRun) return refuseHop('phase');
    return { ok: true, record: { ...record, hop: { ...hop, id: hop.id ?? id, orders: [...hop.orders, { ...order, id }] } }, spent: first };
}

// ─── v1's receipt steps (the bet is the bout record) ───────────────────────

const refuse = (reason: 'phase'): ColosseumStepResult => ({ ok: false, reason });

/** A hop step on v1's open bet, as a receipt step. */
function v1Step(r: ColosseumReceipt, day: ColosseumDay, step: HopStep<ColosseumBet>): ColosseumStepResult {
    if (!step.ok) return step;
    return {
        ok: true,
        step: {
            receipt: { ...r, rev: r.rev + 1, bet: step.record, ...(step.spent ? { hopIns: (r.hopIns ?? 0) + 1 } : {}) },
            moneyDelta: 0,
            day,
        },
    };
}

/**
 * The bell rang: open control for this bet (nothing is spent until the
 * player takes a fighter). Keyed by the bet's seed like the settle, once.
 */
export function openHopIn(
    r: ColosseumReceipt,
    sealedSeed: number,
    day: ColosseumDay,
    /** A test's bell (`ColosseumRunService.useTestHopBell`); the run's hop-ins still count. */
    testBell?: number,
): ColosseumStepResult {
    const bet = r.bet;
    if (!bet || r.run.over) return refuse('phase');
    return v1Step(r, day, openBoutHop(bet, v1Context(r, bet), sealedSeed, testBell));
}

/**
 * The AI is about to play `turn` (nobody under control, or the fighter
 * sits it out): saved before it is shown, so a reload cannot reach back.
 */
export function markHopSeen(r: ColosseumReceipt, sealedSeed: number, turn: number, day: ColosseumDay): ColosseumStepResult {
    const bet = r.bet;
    if (!bet || r.run.over) return refuse('phase');
    return v1Step(r, day, markBoutHopSeen(bet, sealedSeed, turn));
}

/**
 * Save the order for one turn (turns only go forward, past anything the AI
 * already played). An order for a fighter takes control of it (the first
 * one this bet spends the run's hop-in); a release hands it back.
 */
export function recordHopOrder(
    r: ColosseumReceipt,
    sealedSeed: number,
    order: HopOrder,
    day: ColosseumDay,
): ColosseumStepResult {
    const bet = r.bet;
    if (!bet || r.run.over) return refuse('phase');
    return v1Step(r, day, recordBoutHopOrder(bet, v1Context(r, bet), sealedSeed, order));
}

// ─── Parse (the receipt reads these fail-closed) ───────────────────────────

/** No bout runs longer than its turn limit; nothing saves more orders than that. */
const MAX_ORDERS = Math.max(C.turnLimit, C.turnLimitLarge);

/** The latest turn any saved input may govern: one past the longest bout. */
export const MAX_INPUT_TURN = MAX_ORDERS + 1;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNat = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isTile = (v: unknown): v is GridPosition =>
    isObj(v) && Number.isSafeInteger(v['x']) && Number.isSafeInteger(v['y']) && Math.abs(v['x'] as number) < 1000 && Math.abs(v['y'] as number) < 1000;

const FIGHTER_ID = /^[rb]\d{1,2}$/;
const isFighterId = (v: unknown): v is string => typeof v === 'string' && FIGHTER_ID.test(v);

function isOrder(v: unknown): v is HopOrder {
    if (!isObj(v) || !isNat(v['turn']) || (v['turn'] as number) > MAX_ORDERS + 1) return false;
    if (v['release'] !== undefined) {
        return v['release'] === true && v['type'] === undefined && v['auto'] === undefined && v['id'] === undefined;
    }
    if (v['id'] !== undefined && !isFighterId(v['id'])) return false;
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
    if (id !== null && !isFighterId(id)) return false;
    const seen = v['seen'];
    if (seen !== undefined && !(Number.isSafeInteger(seen) && (seen as number) >= (v['at'] as number) - 1 && (seen as number) <= MAX_ORDERS + 1)) return false;
    const orders = v['orders'];
    if (!Array.isArray(orders) || orders.length > MAX_ORDERS || !orders.every(isOrder)) return false;
    if (id === null && orders.length > 0) return false;
    // Every fighter ordered is on the first one's side (the side backed).
    if (id !== null && orders.some(o => o.id !== undefined && o.id[0] !== id[0])) return false;
    for (let i = 1; i < orders.length; i++) if (orders[i].turn <= orders[i - 1].turn) return false;
    return true;
}
