import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import { mixSeed } from '../dungeon/rng';
import { makePiece, pieceSignature, rollOffer, uniqueSignatures } from './colosseum-kit';
import {
    FINALE_BOUT,
    buyPiece,
    canPlay,
    cashOut,
    gateOpenToday,
    runNet,
    settleBout,
    stakeLimits,
    stallOpen,
    startRun,
    takePiece,
    validBuyIn,
    type BoutOutcome,
    type ColosseumRun,
} from './colosseum-run';
import type { GridPosition } from '../dungeon/turn-system/entity-types';
import { KIT_RARITIES, type ColosseumSide, type KitAffixKind, type KitPiece, type KitRarity } from './colosseum-types';
import { isHop, type ColosseumHop } from './colosseum-hop-in';

/**
 * The Colosseum's save receipts (doc 64 §1.4). Pure: `ColosseumRunService`
 * wraps each step in ONE `SaveService.mutateProfile`, so the money and the
 * receipt always commit together.
 *
 * - `colosseum.run.v1` is the run: buy-in, purse, bout, kit, the open bet
 *   WITH ITS SEALED SEED, the pending Spoils and stall offers, and whether
 *   the purse has been paid back. A JSON string, as the casino stores its
 *   round (`save-schema.ts` admits only flat scalars and strings).
 * - `colosseum.day.v1` is the daily guard: `{ dayKey, net }`.
 *
 * A reload REPLAYS a sealed bet; it never refunds one. With real Poké and a
 * solo seed, a refund would let a player reload every bout going badly.
 *
 * Every step is keyed by the receipt's `id` and `rev`, so a stale dialog,
 * a double click or a second tab cannot settle a bout twice or pay twice.
 */

export const COLOSSEUM_RUN_KEY = 'colosseum.run.v1';
export const COLOSSEUM_DAY_KEY = 'colosseum.day.v1';

const C = BALANCE.colosseum;

/** Salts for the run's own streams (never the gameplay stream). */
const SPOILS_SALT = 0x5b01;
const STALL_SALT = 0x57a1;

export interface ColosseumBet {
    bout: number;
    side: ColosseumSide;
    stake: number;
    /** The payout multiple at lock (stake included), frozen with the bet. */
    multiple: number;
    /** The sealed bout seed: `crypto.getRandomValues` at lock. */
    seed: number;
    matchupId: string;
    /**
     * Hop-in (doc 64 §3.6): the bell's answer and the claimed fighter's
     * orders, saved before the turn each one governs is played. Absent
     * until the bell is answered (and on every bout it does not ring).
     */
    hop?: ColosseumHop;
    /**
     * Where the player placed the backed side, sealed with the bet so a
     * reload replays the same bout. Absent means the default layout; a
     * placement the sim finds invalid for the pit also falls back to it.
     */
    formation?: GridPosition[];
}

export interface ColosseumSettled {
    bout: number;
    side: ColosseumSide;
    stake: number;
    multiple: number;
    winner: ColosseumSide | null;
    outcome: BoutOutcome;
    /** What the purse moved by. */
    delta: number;
    matchupId: string;
}

export interface ColosseumReceipt {
    /** Run number; a new run is `previous.id + 1`. */
    id: number;
    /** Bumped on every step: the optimistic lock for stale callers. */
    rev: number;
    /** The run's own seed: its card draw, Spoils and stall. */
    runSeed: number;
    /** The bank the card was drawn from; a bet is settled on that sim. */
    simVersion: string;
    run: ColosseumRun;
    bet: ColosseumBet | null;
    last: ColosseumSettled | null;
    /** The Spoils on offer after the last bout, until one is taken or passed. */
    spoils: KitPiece[] | null;
    /** Kecleon's pieces while the stall is open before `run.bout`. */
    stall: KitPiece[] | null;
    /** The Finale's "walk out, or one bout?" is still to be answered. */
    finaleOffer: boolean;
    /** The purse is back in carried Poké (set with the terminal state). */
    paid: boolean;
    /** Bouts hopped into this run (`hopInPerRun`); absent is none. */
    hopIns?: number;
}

export interface ColosseumDay {
    dayKey: string;
    net: number;
}

/** What the HUD shows next, derived — never stored, so it cannot disagree. */
export type ColosseumPhase = 'bout' | 'spoils' | 'stall' | 'finaleOffer' | 'bet' | 'over';

export function receiptPhase(r: ColosseumReceipt): ColosseumPhase {
    if (r.run.over) return 'over';
    if (r.bet) return 'bout';
    if (r.spoils) return 'spoils';
    if (r.stall) return 'stall';
    if (r.finaleOffer) return 'finaleOffer';
    return 'bet';
}

/** A run that still holds Poké (a new buy-in is refused until it pays out). */
export function receiptLive(r: ColosseumReceipt | null): boolean {
    return !!r && !r.paid;
}

// ─── Offers (seeded by the run, so a reload shows the same pieces) ─────────

/**
 * The Spoils after bout `afterBout`: `spoilsChoices` pieces, all different
 * from each other (owner, 2026-10-27: two "Max HP +0.9% when outnumbered"
 * in one offer) and from any effect already in `kit` that does nothing
 * twice (a second Focus Sash).
 */
export function spoilsOffer(runSeed: number, afterBout: number, kit: readonly KitPiece[] = []): KitPiece[] {
    const rng = mulberry32(mixSeed(mixSeed(runSeed, SPOILS_SALT), afterBout));
    return rollOffer(rng, C.spoilsChoices, i => `s${afterBout}-${i}`, { exclude: uniqueSignatures(kit) });
}

/**
 * Kecleon's stall before bout `beforeBout`, on show beside the Spoils it
 * follows: distinct from each other, from those Spoils (`beside`) and from
 * the kit's unique effects. No legendaries for sale.
 */
export function stallOffer(
    runSeed: number,
    beforeBout: number,
    kit: readonly KitPiece[] = [],
    beside: readonly KitPiece[] = [],
): KitPiece[] {
    const rng = mulberry32(mixSeed(mixSeed(runSeed, STALL_SALT), beforeBout));
    const exclude = uniqueSignatures(kit);
    for (const p of beside) exclude.add(pieceSignature(p));
    return rollOffer(rng, C.stallSize, i => `k${beforeBout}-${i}`, { exclude, weights: C.stallRarityWeights });
}

// ─── Parse (fail closed) ───────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
const isNat = (v: unknown): v is number => isInt(v) && (v as number) >= 0;
const isSide = (v: unknown): v is ColosseumSide => v === 'red' || v === 'blue';
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200;

const AFFIX_KINDS: readonly KitAffixKind[] = [
    'atkPct', 'spAtkPct', 'defPct', 'spDefPct', 'hpPct', 'regenPct', 'swarmPct', 'titanPct', 'typePct',
];
/**
 * A saved piece. A piece with a `template` is REBUILT from its template,
 * rarity, value and param (`makePiece`), so an edited save cannot give a
 * piece an effect or a number its template does not roll; one saved before
 * 2026-10-27 (no template) is a plain stat piece, read as it was.
 */
function readPiece(v: unknown): KitPiece | null {
    if (!isObj(v) || !isStr(v['id']) || !KIT_RARITIES.includes(v['rarity'] as KitRarity)) return null;
    if (v['template'] !== undefined) {
        if (!isStr(v['template']) || !Array.isArray(v['affixes'])) return null;
        const first = v['affixes'][0] as unknown;
        const value = isObj(first) && typeof first['value'] === 'number' ? first['value'] : undefined;
        const type = isObj(first) && isStr(first['type']) ? first['type'] : undefined;
        const effects = Array.isArray(v['effects']) ? (v['effects'] as unknown[]) : [];
        const tutor = effects.find(e => isObj(e) && e['kind'] === 'tutor') as Record<string, unknown> | undefined;
        const move = tutor && isStr(tutor['move']) ? tutor['move'] : undefined;
        const piece = makePiece(v['id'], v['template'], v['rarity'] as KitRarity, { value, param: type ?? move });
        if (!piece) return null;
        // A rebuilt piece must say what the saved one said.
        return value === undefined || piece.affixes[0]?.value === value ? piece : null;
    }
    return isLegacyPiece(v) ? { id: v.id, rarity: v.rarity, affixes: v.affixes.map(a => ({ ...a })) } : null;
}

function isLegacyPiece(v: Record<string, unknown>): v is Record<string, unknown> & KitPiece {
    if (v['rarity'] === 'legendary') return false;
    const affixes = v['affixes'];
    return (
        Array.isArray(affixes) &&
        affixes.length >= 1 &&
        affixes.length <= 3 &&
        affixes.every(
            a =>
                isObj(a) &&
                AFFIX_KINDS.includes(a['kind'] as KitAffixKind) &&
                typeof a['value'] === 'number' &&
                Number.isFinite(a['value']) &&
                a['value'] >= 0 &&
                a['value'] <= 10 &&
                (a['type'] === undefined || isStr(a['type'])),
        )
    );
}

const isPieces = (v: unknown, max: number): v is KitPiece[] =>
    Array.isArray(v) && v.length <= max && v.every(p => readPiece(p) !== null);

/** The pieces as rebuilt by `readPiece` (call only on what `isPieces` passed). */
const readPieces = (v: readonly KitPiece[]): KitPiece[] => v.map(p => readPiece(p)!);

function isRun(v: unknown): v is ColosseumRun {
    if (!isObj(v)) return false;
    return (
        isNat(v['buyIn']) &&
        (v['buyIn'] as number) >= C.minBuyIn &&
        (v['buyIn'] as number) <= C.maxBuyIn &&
        isNat(v['purse']) &&
        isNat(v['bout']) &&
        (v['bout'] as number) <= FINALE_BOUT + 1 &&
        typeof v['over'] === 'boolean' &&
        isNat(v['stallSpent']) &&
        isPieces(v['kit'], C.kitSlots) &&
        (v['endReason'] === undefined || ['cashOut', 'bust', 'finale'].includes(v['endReason'] as string))
    );
}

function isBet(v: unknown): v is ColosseumBet {
    return (
        isObj(v) &&
        isNat(v['bout']) &&
        isSide(v['side']) &&
        isInt(v['stake']) &&
        (v['stake'] as number) > 0 &&
        (v['stake'] as number) <= C.maxStake &&
        typeof v['multiple'] === 'number' &&
        (v['multiple'] as number) >= 1 &&
        (v['multiple'] as number) <= C.multipleMax &&
        isInt(v['seed']) &&
        isStr(v['matchupId']) &&
        (v['hop'] === undefined || isHop(v['hop'])) &&
        (v['formation'] === undefined || isFormation(v['formation']))
    );
}

function isFormation(v: unknown): v is GridPosition[] {
    return (
        Array.isArray(v) &&
        v.length > 0 &&
        v.length <= C.maxPerSide &&
        v.every(t => isObj(t) && isNat(t['x']) && isNat(t['y']))
    );
}

function isSettled(v: unknown): v is ColosseumSettled {
    return (
        isObj(v) &&
        isNat(v['bout']) &&
        isSide(v['side']) &&
        isNat(v['stake']) &&
        typeof v['multiple'] === 'number' &&
        (v['winner'] === null || isSide(v['winner'])) &&
        ['win', 'lose', 'draw'].includes(v['outcome'] as string) &&
        isInt(v['delta']) &&
        isStr(v['matchupId'])
    );
}

function isReceipt(v: unknown): v is ColosseumReceipt {
    if (!isObj(v)) return false;
    const r = v as unknown as ColosseumReceipt;
    return (
        isInt(r.id) &&
        r.id > 0 &&
        isNat(r.rev) &&
        isInt(r.runSeed) &&
        isStr(r.simVersion) &&
        isRun(r.run) &&
        (r.bet === null || (isBet(r.bet) && r.bet.bout === r.run.bout && !r.run.over)) &&
        (r.last === null || isSettled(r.last)) &&
        (r.spoils === null || isPieces(r.spoils, C.spoilsChoices)) &&
        (r.stall === null || isPieces(r.stall, C.stallSize)) &&
        typeof r.finaleOffer === 'boolean' &&
        typeof r.paid === 'boolean' &&
        (!r.paid || r.run.over) &&
        (r.hopIns === undefined || (isNat(r.hopIns) && r.hopIns <= C.hopInPerRun))
    );
}

/**
 * Read the run receipt. Missing is `null`; anything unreadable THROWS — a
 * corrupt receipt for a paid buy-in is never treated as "no run", which
 * would hand the player a fresh one (the casino's rule).
 */
export function readColosseumReceipt(settings: Record<string, unknown> | undefined): ColosseumReceipt | null {
    const value = settings?.[COLOSSEUM_RUN_KEY];
    if (value === undefined) return null;
    if (typeof value !== 'string') throw new Error('Invalid Colosseum receipt');
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        throw new Error('Invalid Colosseum receipt');
    }
    if (!isReceipt(parsed)) throw new Error('Invalid Colosseum receipt');
    return {
        ...parsed,
        run: { ...parsed.run, kit: readPieces(parsed.run.kit) },
        spoils: parsed.spoils ? readPieces(parsed.spoils) : null,
        stall: parsed.stall ? readPieces(parsed.stall) : null,
    };
}

/** The daily counter for `dayKey`: another day's (or a corrupt one) reads as zero. */
export function readColosseumDay(settings: Record<string, unknown> | undefined, dayKey: string): ColosseumDay {
    const value = settings?.[COLOSSEUM_DAY_KEY];
    if (typeof value === 'string') {
        try {
            const parsed: unknown = JSON.parse(value);
            if (isObj(parsed) && parsed['dayKey'] === dayKey && isInt(parsed['net'])) {
                return { dayKey, net: parsed['net'] };
            }
        } catch {
            // A corrupt counter reads as a fresh day: it only ever closes the
            // gate, so failing open costs at most one day's cap.
        }
    }
    return { dayKey, net: 0 };
}

// ─── Steps ─────────────────────────────────────────────────────────────────

/**
 * A step's outcome: the receipt to write, the Poké that moves into carried
 * money (positive pays out, negative is the buy-in), and the day's net.
 */
export interface ColosseumStep {
    receipt: ColosseumReceipt;
    moneyDelta: number;
    day: ColosseumDay;
}

export type ColosseumRefusal =
    | 'liveRun'
    | 'gateClosed'
    | 'buyIn'
    | 'stale'
    | 'phase'
    | 'stake'
    | 'piece'
    | 'price'
    | 'mismatch';

export type ColosseumStepResult = { ok: true; step: ColosseumStep } | { ok: false; reason: ColosseumRefusal };

const refuse = (reason: ColosseumRefusal): ColosseumStepResult => ({ ok: false, reason });

/** Pay the purse out if the run just ended (once: `paid` commits with it). */
function finish(r: ColosseumReceipt, day: ColosseumDay): ColosseumStep {
    if (!r.run.over || r.paid) return { receipt: r, moneyDelta: 0, day };
    return {
        receipt: { ...r, paid: true, bet: null, spoils: null, stall: null, finaleOffer: false },
        moneyDelta: r.run.purse,
        day: { ...day, net: day.net + runNet(r.run) },
    };
}

const bump = (r: ColosseumReceipt, patch: Partial<ColosseumReceipt>): ColosseumReceipt => ({
    ...r,
    ...patch,
    rev: r.rev + 1,
});

const fresh = (r: ColosseumReceipt, expect: { id: number; rev: number }): boolean =>
    r.id === expect.id && r.rev === expect.rev;

export function buyIn(
    previous: ColosseumReceipt | null,
    carried: number,
    amount: number,
    day: ColosseumDay,
    runSeed: number,
    simVersion: string,
): ColosseumStepResult {
    if (receiptLive(previous)) return refuse('liveRun');
    if (!gateOpenToday(day.net)) return refuse('gateClosed');
    if (!validBuyIn(amount, carried)) return refuse('buyIn');
    const receipt: ColosseumReceipt = {
        id: (previous?.id ?? 0) + 1,
        rev: 0,
        runSeed: runSeed | 0,
        simVersion,
        run: startRun(amount),
        bet: null,
        last: null,
        spoils: null,
        stall: null,
        finaleOffer: false,
        paid: false,
    };
    return { ok: true, step: { receipt, moneyDelta: -amount, day } };
}

export function placeBet(
    r: ColosseumReceipt,
    expect: { id: number; rev: number },
    bet: Omit<ColosseumBet, 'bout'>,
    day: ColosseumDay,
): ColosseumStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (receiptPhase(r) !== 'bet' || !canPlay(r.run)) return refuse('phase');
    const { min, max } = stakeLimits(r.run);
    if (!Number.isSafeInteger(bet.stake) || bet.stake < min || bet.stake > max) return refuse('stake');
    if (!(bet.multiple >= 1) || !Number.isSafeInteger(bet.seed)) return refuse('stake');
    return { ok: true, step: { receipt: bump(r, { bet: { ...bet, bout: r.run.bout } }), moneyDelta: 0, day } };
}

/**
 * Settle the sealed bet on the bout's winner. Keyed by the bet's own seed,
 * not by `rev`: a reload replays the same seed and must settle exactly once,
 * and a second settle of the same seed finds no open bet and is refused.
 */
export function settleBet(
    r: ColosseumReceipt,
    sealedSeed: number,
    winner: ColosseumSide | null,
    day: ColosseumDay,
): ColosseumStepResult {
    const bet = r.bet;
    if (!bet || r.run.over) return refuse('phase');
    if (bet.seed !== sealedSeed) return refuse('mismatch');
    const outcome: BoutOutcome = winner === null ? 'draw' : winner === bet.side ? 'win' : 'lose';
    const run = settleBout(r.run, bet.stake, bet.multiple, outcome);
    const last: ColosseumSettled = {
        bout: bet.bout,
        side: bet.side,
        stake: bet.stake,
        multiple: bet.multiple,
        winner,
        outcome,
        delta: run.purse - r.run.purse,
        matchupId: bet.matchupId,
    };
    const spoils = run.over ? null : spoilsOffer(r.runSeed, bet.bout, run.kit);
    const next = bump(r, {
        run,
        bet: null,
        last,
        // Spoils follow every bout, win or lose (§1.1) — not the last one.
        spoils,
        stall: !run.over && stallOpen(run) ? stallOffer(r.runSeed, run.bout, run.kit, spoils ?? []) : null,
        finaleOffer: !run.over && run.bout === FINALE_BOUT,
    });
    return { ok: true, step: finish(next, day) };
}

/** Take Spoils piece `pick` (replacing kit slot `replace` when full), or pass with `pick < 0`. */
export function resolveSpoils(
    r: ColosseumReceipt,
    expect: { id: number; rev: number },
    pick: number,
    replace: number | undefined,
    day: ColosseumDay,
): ColosseumStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (receiptPhase(r) !== 'spoils' || !r.spoils) return refuse('phase');
    if (pick < 0) return { ok: true, step: { receipt: bump(r, { spoils: null }), moneyDelta: 0, day } };
    const piece = r.spoils[pick];
    if (!piece) return refuse('piece');
    const run = takePiece(r.run, piece, replace);
    if (run === r.run) return refuse('piece');
    return { ok: true, step: { receipt: bump(r, { run, spoils: null }), moneyDelta: 0, day } };
}

/** Buy stall piece `pick` from the purse (the stall stays open for more). */
export function buyStallPiece(
    r: ColosseumReceipt,
    expect: { id: number; rev: number },
    pick: number,
    replace: number | undefined,
    day: ColosseumDay,
): ColosseumStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (receiptPhase(r) !== 'stall' || !r.stall) return refuse('phase');
    const piece = r.stall[pick];
    if (!piece) return refuse('piece');
    const run = buyPiece(r.run, piece, replace);
    if (run === r.run) return refuse(run.kit.length >= C.kitSlots && replace === undefined ? 'piece' : 'price');
    const stall = r.stall.filter((_, i) => i !== pick);
    return { ok: true, step: { receipt: bump(r, { run, stall }), moneyDelta: 0, day } };
}

export function closeStall(
    r: ColosseumReceipt,
    expect: { id: number; rev: number },
    day: ColosseumDay,
): ColosseumStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (receiptPhase(r) !== 'stall') return refuse('phase');
    return { ok: true, step: { receipt: bump(r, { stall: null }), moneyDelta: 0, day } };
}

/** "One bout": the Finale offer accepted. */
export function acceptFinale(
    r: ColosseumReceipt,
    expect: { id: number; rev: number },
    day: ColosseumDay,
): ColosseumStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (receiptPhase(r) !== 'finaleOffer') return refuse('phase');
    return { ok: true, step: { receipt: bump(r, { finaleOffer: false }), moneyDelta: 0, day } };
}

/** Walk out with the purse: any time but mid-bout. */
export function cashOutRun(
    r: ColosseumReceipt,
    expect: { id: number; rev: number },
    day: ColosseumDay,
): ColosseumStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    const phase = receiptPhase(r);
    if (phase === 'bout' || phase === 'over') return refuse('phase');
    return { ok: true, step: finish(bump(r, { run: cashOut(r.run) }), day) };
}

/**
 * A run whose purse ended up short of the next ante with no bout to play
 * (a stall buy cannot cause it — `buyPiece` refuses — but an edited save or
 * a balance change between versions could) is paid out on read.
 */
export function settleStranded(r: ColosseumReceipt, day: ColosseumDay): ColosseumStepResult {
    if (r.paid || r.bet) return refuse('phase');
    if (r.run.over) return { ok: true, step: finish(r, day) };
    const phase = receiptPhase(r);
    if (phase === 'bet' && !canPlay(r.run)) {
        return { ok: true, step: finish(bump(r, { run: { ...r.run, over: true, endReason: 'bust' } }), day) };
    }
    return refuse('phase');
}
