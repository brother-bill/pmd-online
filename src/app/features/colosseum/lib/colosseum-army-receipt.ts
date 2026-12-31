import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { mixSeed } from '../../../shared/lib/util/rng';
import type { GridPosition } from '../../../shared/types/grid';
import {
    ARMY_MEMBER_SOURCES,
    addMember,
    armyPitFor,
    armyMatchup,
    defeatedOffers,
    recruitOffers,
    starterOffers,
    validArmy,
    type ArmyMember,
    type ArmyOffer,
} from './colosseum-army';
import {
    ARMY_END_REASONS,
    armyGateOpen,
    armyStallOpen,
    buyArmyPiece,
    buyArmyStack,
    callOffArmy,
    cashOutArmy,
    finalBetStake,
    purseCeiling,
    runCeiling,
    settleArmyRun,
    stallPrice,
    startArmyRun,
    takeArmyPiece,
    takeArmyStack,
    type ArmyEndReason,
    type ArmyRun,
    type BoutOutcome,
} from './colosseum-army-run';
import type { ColosseumBank } from './colosseum-bank';
import {
    addToPouch,
    isPouch,
    isUse,
    pouchCount,
    rollPouch,
    rollStallStacks,
    stackPrice,
    takeFromPouch,
    useCapRefusal,
    type ConsumableStack,
} from './colosseum-consumables';
import {
    dailyBoutSeed,
    dailyCardCode,
    dailyOutcome,
    dailyRunSeed,
    dailyStatus,
    finishDaily,
    giveBackDaily,
    isDailyDayKey,
    isDailyOutcomes,
    playDaily,
    type DailyAttempt,
    type DailyOutcome,
    type DailyRecord,
} from './colosseum-daily';
import {
    MAX_INPUT_TURN,
    boutHopOffer,
    hopFrontier,
    hopInsLeft,
    inputFrontier,
    isHop,
    markBoutHopSeen,
    openBoutHop,
    recordBoutHopOrder,
    type ColosseumHop,
    type HopBoutRecord,
    type HopOrder,
    type HopRunContext,
    type HopStep,
    type InputBoutRecord,
} from './colosseum-hop-in';
import { makePiece, pieceSignature, rollOffer, uniqueSignatures } from './colosseum-kit';
import {
    cardSpecies,
    drawOpponents,
    ladderRowFor,
    resolveOpponents,
    type ArmyCardEntry,
    type ArmyOpponent,
} from './colosseum-opponents';
import { isOwnCopy, ownOffer, ownRefusal, type OwnEntry, type OwnPick } from './colosseum-own';
import { COLOSSEUM_RULES, isColosseumRules, type ColosseumRules } from './colosseum-rules';
import { validFormation } from './colosseum-sim';
import { KIT_RARITIES, type ColosseumSide, type ConsumableUse, type KitPiece, type KitRarity } from './colosseum-types';

/**
 * The v2 run receipt (doc 64 v2 §1.5): `colosseum.run.v3`, a JSON string in
 * `profile.settings` as v1's was (`save-schema.ts` admits only flat scalars
 * and strings), so it needs no schema bump. Pure: the run service wraps
 * each step in ONE `SaveService.mutateProfile`, so the entry fee, the
 * payout, `paid` and the day's counter always commit together.
 *
 * - It stores what cannot be derived: the run seed, the card's row ids, the
 *   army's members, the kit, the pending pick and the open bout. Every
 *   OFFER (the starters, recruit, Spoils, stall) is re-derived from the run
 *   seed, so a reload shows the same ones and cannot reroll them. The one
 *   member no seed deals is the player's own Pokémon (§15), so its copy is
 *   stored whole (`OwnCopy`).
 * - The open bout (`boutRecord`) carries the sealed seed, drawn with
 *   `crypto.getRandomValues` when Start is pressed, the formation (kept,
 *   unpriced), the hop-in orders, the seeds and orbs used, the watermark of
 *   turns watched, and the Final bet. A reload REPLAYS it; it never refunds
 *   or reseals it.
 * - The pouch (`run.items`) is filled from the Spoils and the stall only
 *   (doc 64 §4.3 S8), and a use takes its token out of it in the same save
 *   that writes the use, before the turn it governs is simulated or shown
 *   (S6, `useArmyConsumable`).
 * - `colosseum.day.v1` (`readColosseumDay`) keeps its key and shape: its
 *   `net` is today's payouts less today's entry fees, so it can go below 0.
 *
 * Every step is keyed by the receipt's `id` and `rev`, as v1's, so a stale
 * dialog, a double click or a second tab cannot take a pick twice or pay
 * twice; the settle is keyed by the bout's own seed.
 */

export const COLOSSEUM_ARMY_RUN_KEY = 'colosseum.run.v3';

/** The daily guard, `{ dayKey, net }`: today's payouts (doc 64 §1.5 R11, kept from v1 as it was). */
export const COLOSSEUM_DAY_KEY = 'colosseum.day.v1';

/**
 * The run receipts this one replaces: v1's betting run, and v2's eight-bout
 * army of squads (before the v2.1 rules, 2026-10-29). No player ever held
 * either (`playerOpen` stayed off until v3, 2026-11-04), so the first write
 * drops both, with no refund (doc 64 v2 §9.3).
 */
export const COLOSSEUM_DISCARDED_RUN_KEYS: readonly string[] = ['colosseum.run.v1', 'colosseum.run.v2'];

export interface ColosseumDay {
    dayKey: string;
    net: number;
}

const C = BALANCE.colosseum;

/** The largest entry fee a receipt may record: a sanity bound, far above any tuning. */
const MAX_FEE = 1_000_000;

/** Salts for the receipt's own offer streams (never the gameplay stream). */
const SPOILS_SALT = 0x5b02;
const STALL_SALT = 0x57a2;
/** The consumables' offers have streams of their own, so the piece offers above deal as they did. */
const SPOILS_POUCH_SALT = 0x5b03;
const STALL_STACK_SALT = 0x57a3;

/**
 * The pick the run waits on: the starter, once, before bout 1 (§1.2 R1),
 * then between bouts in the order they come (§1.3).
 */
export type ArmyPick = 'starter' | 'recruit' | 'spoils' | 'stall';

export const ARMY_PICKS: readonly ArmyPick[] = ['starter', 'recruit', 'spoils', 'stall'];

/** The Final bet, sealed with the Final's seed (§6.2): the whole purse. */
export interface ArmyFinalBet {
    stake: number;
}

/** The open bout: what a reload replays (§1.5 R10, R11). */
export interface ArmyBoutRecord extends HopBoutRecord, InputBoutRecord {
    /** The run's bout (0-based). */
    bout: number;
    seed: number;
    /** The rules it was sealed under and is replayed by (`rulesOf`); absent on one sealed before 2026-12-31. */
    rules?: ColosseumRules;
    /** `armyMatchup`'s id: the matchup the seed was sealed against. */
    matchupId: string;
    /** The army's placed tiles, fighter i at `formation[i]`; absent is the default line-up. */
    formation?: GridPosition[];
    hop?: ColosseumHop;
    /** Seeds and orbs used, in turn order, each saved before its turn (§4.3 S6). */
    uses?: ConsumableUse[];
    /**
     * The last turn played with no input saved for it, written before it was
     * shown while a use was still possible: a use is only taken for a later
     * turn (`inputFrontier`).
     */
    seen?: number;
    finalBet?: ArmyFinalBet;
}

export interface ArmySettled {
    bout: number;
    matchupId: string;
    winner: ColosseumSide | null;
    outcome: BoutOutcome;
    /** What the purse gained (0 on a loss, a draw or the Final, which pays at the end). */
    prize: number;
    /** The Final bet rode on it. */
    bet?: true;
}

/**
 * The Daily Card's marker (doc 64 §16.3): the day this run is the attempt
 * of, and each bout's outcome, because the receipt otherwise keeps only the
 * last one and the purse cannot say what was won once the stall has spent
 * from it.
 */
export interface ArmyDaily {
    dayKey: string;
    outcomes: DailyOutcome[];
}

export interface ArmyReceipt {
    /** Run number; a new run is `previous.id + 1`. */
    id: number;
    /** Bumped on every step: the optimistic lock for stale callers. */
    rev: number;
    /** The run's own seed: its card, starter, recruits, Spoils and stall. */
    runSeed: number;
    /** The bank the card was drawn from; a bout is fought on that sim. */
    simVersion: string;
    run: ArmyRun;
    /** One entry per bout: the bank row and the side that fights the army. */
    card: ArmyCardEntry[];
    pick: ArmyPick | null;
    /**
     * Stall offers bought, by index, while the stall is open: the pieces
     * first, then the consumable stacks (`stallPieces + i`).
     */
    stallBought: number[];
    boutRecord: ArmyBoutRecord | null;
    last: ArmySettled | null;
    /** The payout is back in carried Poké (set with the terminal state). */
    paid: boolean;
    /** Bouts hopped into this run (`hopInPerRun`); absent is none. */
    hopIns?: number;
    /** This run is a Daily Card; absent is a normal run. */
    daily?: ArmyDaily;
}

/** What the HUD shows next, derived — never stored, so it cannot disagree. */
export type ArmyPhase = ArmyPick | 'place' | 'bout' | 'over';

export function armyPhase(r: ArmyReceipt): ArmyPhase {
    if (r.run.over) return 'over';
    if (r.boutRecord) return 'bout';
    return r.pick ?? 'place';
}

/** A run that has not paid out yet (a new run is refused until it does). */
export function armyReceiptLive(r: ArmyReceipt | null): boolean {
    return !!r && !r.paid;
}

// ─── The card and the offers (derived from the run seed) ───────────────────

/**
 * The receipt's card against `bank`: null when the bank is not the one the
 * run was drawn from, or the stored card is not the one its seed deals
 * (an edited save). Then Marowak calls the card off (`callOffArmyRun`).
 */
export function armyCard(r: ArmyReceipt, bank: ColosseumBank): ArmyOpponent[] | null {
    if (bank.simVersion !== r.simVersion) return null;
    const dealt = drawOpponents(bank, r.runSeed);
    if (!dealt || dealt.some((e, i) => e.id !== r.card[i]?.id || e.side !== r.card[i]?.side)) return null;
    return resolveOpponents(bank, r.card);
}

/** The next bout's opponent (the scouting card beside every pick, §1.2 R2). */
export function armyNextOpponent(r: ArmyReceipt, bank: ColosseumBank): ArmyOpponent | null {
    return r.run.over ? null : (armyCard(r, bank)?.[r.run.bout] ?? null);
}

/** The starter offers (§1.2 R1): `starterOffers` species, none on the card. */
export function armyStarterOffer(r: ArmyReceipt, bank: ColosseumBank): ArmyOffer[] {
    const card = armyCard(r, bank);
    return card && !r.run.over ? starterOffers(bank, r.runSeed, cardSpecies(card)) : [];
}

/**
 * The recruit offers (§1.3 R3, R4): three species for the next bout, and
 * after a WIN the species just beaten. After a loss or a draw, the three
 * only. None once the army is at its cap.
 */
export function armyRecruitOffer(r: ArmyReceipt, bank: ColosseumBank): { offers: ArmyOffer[]; defeated: ArmyOffer[] } {
    const card = armyCard(r, bank);
    if (!card || r.run.over) return { offers: [], defeated: [] };
    const offers = recruitOffers(bank, r.runSeed, r.run.bout, r.run.army, cardSpecies(card));
    const last = r.last;
    const beaten = last?.outcome === 'win' ? card[last.bout] : undefined;
    if (!beaten) return { offers, defeated: [] };
    const later = cardSpecies(card.slice(beaten.bout + 1));
    return { offers, defeated: defeatedOffers(beaten, r.run.bout, r.run.army, later) };
}

/** The Spoils after a won bout (§4.1 S1): distinct pieces, none a unique effect the kit already has. */
export function armySpoilsOffer(r: ArmyReceipt): KitPiece[] {
    const after = r.last?.bout ?? 0;
    const rng = mulberry32(mixSeed(mixSeed(r.runSeed, SPOILS_SALT), after));
    return rollOffer(rng, C.spoilsPieces, i => `s${after}-${i}`, { exclude: uniqueSignatures(r.run.kit) });
}

/**
 * Kecleon's stall before bout `run.bout` (§4.1 S2): drawn from the seed and
 * the bout alone, so buying one piece does not reshuffle the rest. No
 * legendaries for sale.
 */
export function armyStallOffer(r: ArmyReceipt): KitPiece[] {
    const before = r.run.bout;
    const rng = mulberry32(mixSeed(mixSeed(r.runSeed, STALL_SALT), before));
    return rollOffer(rng, C.stallPieces, i => `k${before}-${i}`, { weights: C.stallRarityWeights });
}

/** The Spoils pouch after a won bout (§4.1 S1): the third choice, `pouchCount` of one token. */
export function armySpoilsPouch(r: ArmyReceipt): ConsumableStack {
    const after = r.last?.bout ?? 0;
    return rollPouch(mulberry32(mixSeed(mixSeed(r.runSeed, SPOILS_POUCH_SALT), after)));
}

/** Kecleon's consumable stacks before bout `run.bout` (§4.1 S2): from the seed and the bout alone. */
export function armyStallStacks(r: ArmyReceipt): ConsumableStack[] {
    const before = r.run.bout;
    return rollStallStacks(mulberry32(mixSeed(mixSeed(r.runSeed, STALL_STACK_SALT), before)));
}

// ─── Parse (fail closed) ───────────────────────────────────────────────────

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
const isNat = (v: unknown): v is number => isInt(v) && v >= 0;
const isSide = (v: unknown): v is ColosseumSide => v === 'red' || v === 'blue';
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200;
const isOutcome = (v: unknown): v is BoutOutcome => v === 'win' || v === 'lose' || v === 'draw';

/**
 * A saved kit piece, REBUILT from its template, rarity, value and param
 * (`makePiece`), so an edited save cannot give a piece an effect or a
 * number its template does not roll. A v2 run only ever holds templated
 * pieces, so v1's pre-template stat piece is not read here.
 */
function readPiece(v: unknown): KitPiece | null {
    if (!isObj(v) || !isStr(v['id']) || !isStr(v['template']) || !Array.isArray(v['affixes'])) return null;
    if (!KIT_RARITIES.includes(v['rarity'] as KitRarity)) return null;
    const first = v['affixes'][0] as unknown;
    const value = isObj(first) && typeof first['value'] === 'number' ? first['value'] : undefined;
    const type = isObj(first) && isStr(first['type']) ? first['type'] : undefined;
    const effects = Array.isArray(v['effects']) ? (v['effects'] as unknown[]) : [];
    const tutor = effects.find(e => isObj(e) && e['kind'] === 'tutor') as Record<string, unknown> | undefined;
    const move = tutor && isStr(tutor['move']) ? tutor['move'] : undefined;
    const piece = makePiece(v['id'], v['template'], v['rarity'] as KitRarity, { value, param: type ?? move });
    // A rebuilt piece must say what the saved one said.
    return piece && (value === undefined || piece.affixes[0]?.value === value) ? piece : null;
}

function isMember(v: unknown): v is ArmyMember {
    if (!isObj(v) || !isStr(v['species']) || !ARMY_MEMBER_SOURCES.includes(v['from'] as ArmyMember['from'])) return false;
    // The player's own Pokémon carries its copy, and nobody else carries one.
    if (v['from'] === 'own' ? !isOwnCopy(v['own']) : 'own' in v) return false;
    // One body per species: nothing else rides on a member.
    return Object.keys(v).every(k => k === 'species' || k === 'from' || k === 'own' || (k === 'shiny' && v['shiny'] === true));
}

function isRun(v: unknown): v is ArmyRun {
    if (!isObj(v)) return false;
    const bout = v['bout'];
    const hearts = v['hearts'];
    const purse = v['purse'];
    const spent = v['stallSpent'];
    const fee = v['fee'];
    const over = v['over'];
    if (!isNat(bout) || bout > C.bouts || !isNat(hearts) || hearts > C.hearts || !isNat(purse) || !isNat(spent)) return false;
    // The fee is the one the run was entered for, which a later deploy may have changed.
    if (!isNat(fee) || fee > MAX_FEE) return false;
    if (typeof over !== 'boolean' || !Array.isArray(v['army']) || !v['army'].every(isMember)) return false;
    if (!Array.isArray(v['kit']) || v['kit'].length > C.kitSlots || !v['kit'].every(p => readPiece(p) !== null)) return false;
    if (v['items'] !== undefined && !isPouch(v['items'])) return false;
    // No more hearts lost than bouts played, and no more Poké than the prizes they could have paid.
    if (C.hearts - hearts > bout || purse + spent > purseCeiling(bout)) return false;
    // A starter, then at most one more Pokémon per bout played; no army only
    // before bout 1 (the starter pick, or a run ended during it).
    const army = v['army'] as ArmyMember[];
    if (army.length === 0 ? bout !== 0 : !validArmy(army, bout) || army.length > bout + 1) return false;
    if (!over) return hearts > 0 && bout < C.bouts && v['endReason'] === undefined && v['payout'] === undefined;
    if (!ARMY_END_REASONS.includes(v['endReason'] as ArmyEndReason) || !isNat(v['payout'])) return false;
    return payoutMatches(v as unknown as ArmyRun);
}

/** Does an ended run's payout follow from its purse and how it ended (`settleArmyRun`'s table)? */
function payoutMatches(run: ArmyRun): boolean {
    const { purse, payout, hearts, bout } = run;
    const playedFinal = bout === C.bouts;
    switch (run.endReason) {
        case 'cashOut':
            return payout === purse;
        case 'calledOff':
            return payout === purse + run.fee;
        case 'finalDrawn':
        case 'finalLost':
            return playedFinal && payout === purse && (run.endReason === 'finalDrawn' || hearts > 0);
        case 'betLost':
            return playedFinal && payout === 0 && purse > 0;
        case 'hearts':
            return hearts === 0 && payout === Math.floor(purse * C.bustKeepShare);
        case 'champion':
            return playedFinal && (payout === purse + C.finalPrize || payout === purse * C.finalBetMultiple + C.finalPrize) && payout <= runCeiling();
        default:
            return false;
    }
}

function isCard(v: unknown): v is ArmyCardEntry[] {
    return Array.isArray(v) && v.length === C.bouts && v.every(e => isObj(e) && isStr(e['id']) && isSide(e['side']));
}

function isFormation(v: unknown): v is GridPosition[] {
    return (
        Array.isArray(v) &&
        v.length > 0 &&
        v.length <= C.maxPerSide &&
        v.every(t => isObj(t) && isNat(t['x']) && isNat(t['y']) && t['x'] < 1000 && t['y'] < 1000)
    );
}

function isBoutRecord(v: unknown, run: ArmyRun, hopIns: number): v is ArmyBoutRecord {
    if (!isObj(v) || v['bout'] !== run.bout || run.over || !isInt(v['seed']) || !isStr(v['matchupId'])) return false;
    // Rules this build does not know came from a newer one, and would replay to another end.
    if (v['rules'] !== undefined && !isColosseumRules(v['rules'])) return false;
    // One tile per fighter: the pit's bounds need the bank, so the seal checks those (`validFormation`).
    const formation = v['formation'];
    if (formation !== undefined && !(isFormation(formation) && formation.length === run.army.length)) return false;
    const hop = v['hop'];
    // The army is Red: no order is ever for the other side.
    if (hop !== undefined && !(isHop(hop) && (hop.id === null || hop.id.startsWith('r')))) return false;
    // A hop with a pilot spent a hop-in (`recordBoutHopOrder`), so the run counts one.
    if (hop !== undefined && hop.id !== null && hopIns === 0) return false;
    const seen = v['seen'];
    if (seen !== undefined && !(isNat(seen) && seen <= MAX_INPUT_TURN)) return false;
    const uses = v['uses'];
    // The bout's own pit (v2.1, `armyPitFor`), not its ladder row's: what an orb's tile must lie inside.
    if (uses !== undefined && !isUses(uses, armyPitFor(run.bout))) return false;
    const bet = v['finalBet'];
    if (bet === undefined) return true;
    return isObj(bet) && Object.keys(bet).length === 1 && bet['stake'] === finalBetStake(run);
}

/** The bout's uses: at most `itemsPerBout`, each read by `isUse`, one a turn and turns only forward. */
function isUses(v: unknown, pit: { w: number; h: number }): v is ConsumableUse[] {
    if (!Array.isArray(v) || v.length > C.itemsPerBout || !v.every(u => isUse(u, pit, MAX_INPUT_TURN))) return false;
    for (let i = 1; i < v.length; i++) if ((v[i] as ConsumableUse).turn <= (v[i - 1] as ConsumableUse).turn) return false;
    return true;
}

function isSettled(v: unknown): v is ArmySettled {
    return (
        isObj(v) &&
        isNat(v['bout']) &&
        v['bout'] < C.bouts &&
        isStr(v['matchupId']) &&
        (v['winner'] === null || isSide(v['winner'])) &&
        isOutcome(v['outcome']) &&
        isNat(v['prize']) &&
        (v['bet'] === undefined || v['bet'] === true)
    );
}

/**
 * A daily run's marker: the run seed is its day's, the open bout's seed is
 * the derived one, and the outcomes are the bouts played, each loss a heart
 * and the last one `last`'s.
 */
function isDailyMarker(v: unknown, r: Record<string, unknown>, run: ArmyRun): v is ArmyDaily {
    if (!isObj(v) || !Object.keys(v).every(k => k === 'dayKey' || k === 'outcomes')) return false;
    const { dayKey, outcomes } = v;
    if (!isDailyDayKey(dayKey) || !isDailyOutcomes(outcomes)) return false;
    if (r['runSeed'] !== dailyRunSeed(dayKey)) return false;
    const record = r['boutRecord'] as ArmyBoutRecord | null;
    if (record && record.seed !== dailyBoutSeed(r['runSeed'], record.bout)) return false;
    if (outcomes.length !== run.bout || outcomes.filter(o => o === 'L').length !== C.hearts - run.hearts) return false;
    const last = r['last'] as ArmySettled | null;
    if (run.bout === 0) return last === null;
    return last?.bout === run.bout - 1 && dailyOutcome(last.outcome) === outcomes[run.bout - 1];
}

function isReceipt(v: unknown): v is ArmyReceipt {
    if (!isObj(v)) return false;
    const run = v['run'];
    if (!isInt(v['id']) || v['id'] <= 0 || !isNat(v['rev']) || !isInt(v['runSeed']) || !isStr(v['simVersion'])) return false;
    if (!isRun(run) || !isCard(v['card']) || typeof v['paid'] !== 'boolean' || (v['paid'] && !run.over)) return false;
    const pick = v['pick'];
    if (pick !== null && (!ARMY_PICKS.includes(pick as ArmyPick) || run.over)) return false;
    // The starter pick opens a run, and only it has no army.
    if ((pick === 'starter') !== (run.army.length === 0 && !run.over)) return false;
    const bought = v['stallBought'];
    const stallOffers = C.stallPieces + C.stallTokens;
    if (!Array.isArray(bought) || !bought.every(i => isNat(i) && i < stallOffers) || new Set(bought).size !== bought.length) return false;
    if (bought.length > 0 && pick !== 'stall') return false;
    const hopIns = v['hopIns'] === undefined ? 0 : v['hopIns'];
    if (!isNat(hopIns) || hopIns > C.hopInPerRun) return false;
    const record = v['boutRecord'];
    if (record !== null && (pick !== null || !isBoutRecord(record, run, hopIns))) return false;
    const last = v['last'];
    if (last !== null && (!isSettled(last) || last.bout >= run.bout)) return false;
    if (v['daily'] !== undefined && !isDailyMarker(v['daily'], v, run)) return false;
    if (pick === 'starter' && last !== null) return false;
    // A pick between bouts follows a settled bout, and the Spoils only a won one.
    if ((pick === 'recruit' || pick === 'spoils') && last === null) return false;
    return pick !== 'spoils' || (last as ArmySettled).outcome === 'win';
}

/**
 * Read the run receipt. Missing is `null`; anything unreadable THROWS — a
 * corrupt receipt for a run is never treated as "no run", which would hand
 * the player a fresh card and a way round a bout going badly.
 */
export function readArmyReceipt(settings: Record<string, unknown> | undefined): ArmyReceipt | null {
    const value = settings?.[COLOSSEUM_ARMY_RUN_KEY];
    if (value === undefined) return null;
    if (typeof value !== 'string') throw new Error('Invalid Colosseum run receipt');
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        throw new Error('Invalid Colosseum run receipt');
    }
    if (!isReceipt(parsed)) throw new Error('Invalid Colosseum run receipt');
    return { ...parsed, run: { ...parsed.run, kit: parsed.run.kit.map(p => readPiece(p)!) } };
}

/** The receipt as `profile.settings[COLOSSEUM_ARMY_RUN_KEY]` stores it. */
export function writeArmyReceipt(r: ArmyReceipt): string {
    return JSON.stringify(r);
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
 * A step's outcome: the receipt to write, the Poké that moves in carried
 * money (the entry fee out at the start, the payout in at the end, nothing
 * between), the day's counter, and the Daily Card's record when the step
 * changes it.
 */
export interface ArmyStep {
    receipt: ArmyReceipt;
    moneyDelta: number;
    day: ColosseumDay;
    /** Only on a daily run's start, settles and end. */
    daily?: DailyRecord;
}

export type ArmyRefusal =
    | 'liveRun'
    | 'gateClosed'
    /** Today's Daily Card has been taken (doc 64 §16.3). */
    | 'dailySpent'
    | 'fee'
    | 'card'
    | 'stale'
    | 'phase'
    | 'pick'
    | 'seed'
    | 'formation'
    | 'bet'
    | 'piece'
    | 'price'
    | 'mismatch'
    /** A seed or an orb not in the pouch or not on offer, or one aimed where it cannot go. */
    | 'item'
    /** `itemsPerBout` used this bout, or one already used this turn. */
    | 'cap';

export type ArmyStepResult = { ok: true; step: ArmyStep } | { ok: false; reason: ArmyRefusal };

export interface ArmyExpect {
    id: number;
    rev: number;
}

const refuse = (reason: ArmyRefusal): ArmyStepResult => ({ ok: false, reason });

const fresh = (r: ArmyReceipt, expect: ArmyExpect): boolean => r.id === expect.id && r.rev === expect.rev;

const bump = (r: ArmyReceipt, patch: Partial<ArmyReceipt>): ArmyReceipt => ({ ...r, ...patch, rev: r.rev + 1 });

const stay = (receipt: ArmyReceipt, day: ColosseumDay): ArmyStepResult => ({ ok: true, step: { receipt, moneyDelta: 0, day } });

/** Pay the run out if it just ended (once: `paid` commits with it). */
function finish(r: ArmyReceipt, day: ColosseumDay): ArmyStep {
    if (!r.run.over || r.paid) return { receipt: r, moneyDelta: 0, day };
    const payout = r.run.payout ?? 0;
    return {
        receipt: { ...r, paid: true, pick: null, stallBought: [], boutRecord: null },
        moneyDelta: payout,
        day: { ...day, net: day.net + payout },
    };
}

/** A daily run's row for the record, as the receipt stands; null for a normal run. */
export function armyDailyAttempt(r: ArmyReceipt): DailyAttempt | null {
    if (!r.daily) return null;
    const attempt: DailyAttempt = { dayKey: r.daily.dayKey, code: dailyCardCode(r.simVersion), outcomes: r.daily.outcomes };
    return r.run.over ? { ...attempt, end: r.run.endReason, paid: r.run.payout } : attempt;
}

/**
 * The step with the Daily Card's record it leaves: the attempt in play, its
 * result once the run has ended, or the attempt given back when the card was
 * called off. A normal run's step is returned as it is.
 */
function withDaily(step: ArmyStep, record: DailyRecord | undefined): ArmyStep {
    const attempt = armyDailyAttempt(step.receipt);
    if (!attempt) return step;
    // Writing over a record nobody read would lose the best day.
    if (!record) throw new Error('A daily run steps with its record');
    const { end, paid } = attempt;
    if (end === undefined || paid === undefined) return { ...step, daily: playDaily(record, attempt) };
    if (end === 'calledOff') return { ...step, daily: giveBackDaily(record, attempt.dayKey) };
    return { ...step, daily: finishDaily(record, { ...attempt, end, paid }) };
}

/** The pick after the recruit: Spoils after a win, then the stall where it opens, then placement. */
function afterRecruit(r: ArmyReceipt): ArmyPick | null {
    if (r.last?.outcome === 'win') return 'spoils';
    return afterSpoils(r);
}

/** Does the purse cover at least one thing on Kecleon's stall before the next bout? */
function canBuyAtStall(r: ArmyReceipt): boolean {
    const prices = [...armyStallOffer(r).map(p => stallPrice(p.rarity)), ...armyStallStacks(r).map(s => stackPrice(s.item))];
    return prices.some(price => price !== null && price <= r.run.purse);
}

/**
 * The stall where it opens, unless every item on it costs more than the
 * purse (owner 2026-12-22): that visit is skipped. Only the way IN is
 * decided here, so a run saved at the stall still opens on it.
 */
function afterSpoils(r: ArmyReceipt): ArmyPick | null {
    return armyStallOpen(r.run) && canBuyAtStall(r) ? 'stall' : null;
}

/** The pick after a settle: the recruit when there is one to make, else straight on (§1.3). */
function afterSettle(r: ArmyReceipt, bank: ColosseumBank): ArmyPick | null {
    const { offers, defeated } = armyRecruitOffer(r, bank);
    return offers.length + defeated.length > 0 ? 'recruit' : afterRecruit(r);
}

/**
 * Start a run: the entry fee leaves carried Poké (`money`) in the same save
 * that writes the receipt, and the run seed deals the card and the starter
 * offers. The run then waits on the starter pick (`chooseArmyStarter`).
 * Refused while the last run is unpaid, once today's net winnings reach the
 * cap, when the player cannot pay the fee, or when the bank cannot deal a
 * whole card or a starter.
 */
export function startArmyRunReceipt(
    previous: ArmyReceipt | null,
    day: ColosseumDay,
    runSeed: number,
    bank: ColosseumBank,
    money: number,
): ArmyStepResult {
    if (armyReceiptLive(previous)) return refuse('liveRun');
    if (!armyGateOpen(day.net)) return refuse('gateClosed');
    if (!Number.isSafeInteger(runSeed)) return refuse('seed');
    const fee = C.entryFee;
    if (!Number.isSafeInteger(money) || money < fee) return refuse('fee');
    const card = drawOpponents(bank, runSeed | 0);
    const opponents = card && resolveOpponents(bank, card);
    if (!card || !opponents) return refuse('card');
    if (!starterOffers(bank, runSeed | 0, cardSpecies(opponents)).length) return refuse('card');
    const receipt: ArmyReceipt = {
        id: (previous?.id ?? 0) + 1,
        rev: 0,
        runSeed: runSeed | 0,
        simVersion: bank.simVersion,
        run: startArmyRun(null, fee),
        card,
        pick: 'starter',
        stallBought: [],
        boutRecord: null,
        last: null,
        paid: false,
    };
    return { ok: true, step: { receipt, moneyDelta: -fee, day: { ...day, net: day.net - fee } } };
}

/**
 * Start the day's Daily Card (doc 64 §16.3): `startArmyRunReceipt` on the
 * seed of `day`, with its checks, its fee and its cap, once a game day. The
 * attempt is spent in the same save; a start refused for any reason spends
 * nothing.
 */
export function startDailyRunReceipt(
    previous: ArmyReceipt | null,
    day: ColosseumDay,
    record: DailyRecord,
    bank: ColosseumBank,
    money: number,
): ArmyStepResult {
    if (!armyReceiptLive(previous) && dailyStatus(record, day.dayKey) !== 'open') return refuse('dailySpent');
    const started = startArmyRunReceipt(previous, day, dailyRunSeed(day.dayKey), bank, money);
    if (!started.ok) return started;
    const receipt: ArmyReceipt = { ...started.step.receipt, daily: { dayKey: day.dayKey, outcomes: [] } };
    return { ok: true, step: withDaily({ ...started.step, receipt }, record) };
}

/** Take starter offer `index` (§1.2 R1): the army's first Pokémon, and on to bout 1's screen. */
export function chooseArmyStarter(
    r: ArmyReceipt,
    expect: ArmyExpect,
    index: number,
    bank: ColosseumBank,
    day: ColosseumDay,
): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (armyPhase(r) !== 'starter') return refuse('phase');
    const offer = Number.isInteger(index) ? armyStarterOffer(r, bank)[index] : undefined;
    const army = offer && addMember(r.run.army, offer, r.run.bout);
    if (!army) return refuse('pick');
    return stay(bump(r, { run: { ...r.run, army }, pick: null }), day);
}

/** What the player recruits after a bout: an offer, or (after a win) a species just beaten. */
export type ArmyRecruitChoice = { kind: 'offer'; index: number } | { kind: 'defeated'; species: string };

/** Take the bout's one new Pokémon (§1.3 R3, R4): there is no skip, and the army only grows. */
export function recruitArmy(
    r: ArmyReceipt,
    expect: ArmyExpect,
    choice: ArmyRecruitChoice,
    bank: ColosseumBank,
    day: ColosseumDay,
): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (armyPhase(r) !== 'recruit') return refuse('phase');
    const { offers, defeated } = armyRecruitOffer(r, bank);
    const offer = choice.kind === 'offer' ? offers[choice.index] : defeated.find(o => o.species === choice.species);
    if (!offer) return refuse('pick');
    const army = addMember(r.run.army, offer, r.run.bout);
    if (!army) return refuse('pick');
    const next = bump(r, { run: { ...r.run, army } });
    return stay({ ...next, pick: afterRecruit(next) }, day);
}

/**
 * The pick one of the player's own Pokémon could take now (doc 64 §15):
 * the starter or a recruit, whichever the run waits on. Null at any other
 * step, with no card to read, and on a Daily Card, which is only a
 * comparison if everyone drafts from the same offers.
 */
export function armyOwnPick(r: ArmyReceipt, bank: ColosseumBank): OwnPick | null {
    const phase = armyPhase(r);
    if (r.daily || (phase !== 'starter' && phase !== 'recruit')) return null;
    const card = armyCard(r, bank);
    return card && { bout: r.run.bout, army: r.run.army, card: cardSpecies(card) };
}

/**
 * One of the player's own Pokémon takes the pick, the starter or a recruit
 * (doc 64 §15.3): a copy of `entry` joins, and the run moves on as
 * `chooseArmyStarter` and `recruitArmy` move it. `ownRefusal` is asked again
 * here, on the entry as the save holds it now; every refusal of it, and a
 * Daily Card, is 'pick'. The launch switch is the service's.
 */
export function chooseArmyOwn(
    r: ArmyReceipt,
    expect: ArmyExpect,
    entry: OwnEntry,
    bank: ColosseumBank,
    day: ColosseumDay,
): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    const phase = armyPhase(r);
    if (phase !== 'starter' && phase !== 'recruit') return refuse('phase');
    const pick = armyOwnPick(r, bank);
    if (!pick || ownRefusal(entry, pick) !== null) return refuse('pick');
    const army = addMember(r.run.army, ownOffer(entry), r.run.bout);
    if (!army) return refuse('pick');
    const next = bump(r, { run: { ...r.run, army } });
    return stay({ ...next, pick: phase === 'starter' ? null : afterRecruit(next) }, day);
}

/** Take Spoils piece `pick` (replacing kit slot `replace` when full), or pass with `pick < 0`. */
export function takeArmySpoils(
    r: ArmyReceipt,
    expect: ArmyExpect,
    pick: number,
    replace: number | undefined,
    day: ColosseumDay,
): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (armyPhase(r) !== 'spoils') return refuse('phase');
    let run = r.run;
    if (pick >= 0) {
        const piece = armySpoilsOffer(r)[pick];
        const taken = piece && takeArmyPiece(r.run, piece, replace);
        if (!taken) return refuse('piece');
        run = taken;
    }
    const next = bump(r, { run });
    return stay({ ...next, pick: afterSpoils(next) }, day);
}

/** Buy stall piece `pick` from the purse; the stall stays open for the other. */
export function buyArmyStallPiece(
    r: ArmyReceipt,
    expect: ArmyExpect,
    pick: number,
    replace: number | undefined,
    day: ColosseumDay,
): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (armyPhase(r) !== 'stall') return refuse('phase');
    const piece = armyStallOffer(r)[pick];
    if (!piece || r.stallBought.includes(pick)) return refuse('piece');
    // The purse first: the card says it is short, so a full kit is not the reason to give.
    if (r.run.purse < (stallPrice(piece.rarity) ?? 0)) return refuse('price');
    if (uniqueSignatures(r.run.kit).has(pieceSignature(piece))) return refuse('piece');
    const run = buyArmyPiece(r.run, piece, replace);
    if (!run) return refuse('piece');
    return stay(bump(r, { run, stallBought: [...r.stallBought, pick] }), day);
}

/** Take the Spoils pouch (§4.1 S1), the third choice, into the pouch (replacing stack `replace` when full). */
export function takeArmySpoilsPouch(r: ArmyReceipt, expect: ArmyExpect, replace: number | undefined, day: ColosseumDay): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (armyPhase(r) !== 'spoils') return refuse('phase');
    const run = takeArmyStack(r.run, armySpoilsPouch(r), replace);
    if (!run) return refuse('item');
    const next = bump(r, { run });
    return stay({ ...next, pick: afterSpoils(next) }, day);
}

/** Buy stall stack `pick` from the purse (§4.4); the stall stays open for the rest. */
export function buyArmyStallStack(
    r: ArmyReceipt,
    expect: ArmyExpect,
    pick: number,
    replace: number | undefined,
    day: ColosseumDay,
): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (armyPhase(r) !== 'stall') return refuse('phase');
    const stack = Number.isInteger(pick) && pick >= 0 ? armyStallStacks(r)[pick] : undefined;
    const index = C.stallPieces + pick;
    if (!stack || r.stallBought.includes(index)) return refuse('item');
    if (r.run.purse < stackPrice(stack.item)) return refuse('price');
    const run = buyArmyStack(r.run, stack, replace);
    if (!run) return refuse('item');
    return stay(bump(r, { run, stallBought: [...r.stallBought, index] }), day);
}

export function closeArmyStall(r: ArmyReceipt, expect: ArmyExpect, day: ColosseumDay): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (armyPhase(r) !== 'stall') return refuse('phase');
    return stay(bump(r, { pick: null, stallBought: [] }), day);
}

/** What Start seals with the bout. */
export interface ArmySeal {
    /** `crypto.getRandomValues` at Start: the bout's whole randomness. A daily run ignores it and derives its own. */
    seed: number;
    /** The army's placed tiles (unpriced, §2.1 C1); absent is the default line-up. */
    formation?: GridPosition[];
    /** Take the Final bet (§6.2): only on the Final, only on a purse above 0. */
    finalBet?: boolean;
}

/**
 * Start the bout: seal its seed, the formation and, on the Final, the bet,
 * in one save. Once sealed a bout cannot be resealed: a reload replays it,
 * and the bet can neither be added nor withdrawn.
 */
export function sealArmyBout(
    r: ArmyReceipt,
    expect: ArmyExpect,
    seal: ArmySeal,
    bank: ColosseumBank,
    day: ColosseumDay,
): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    if (armyPhase(r) !== 'place') return refuse('phase');
    const seed = r.daily ? dailyBoutSeed(r.runSeed, r.run.bout) : seal.seed;
    if (!Number.isSafeInteger(seed)) return refuse('seed');
    const opponent = armyNextOpponent(r, bank);
    if (!opponent) return refuse('card');
    const matchup = armyMatchup(bank, r.run.army, opponent);
    // Every member must have frozen moves in this bank, or the bout would fight a man short.
    if (matchup.red.length !== r.run.army.length) return refuse('card');
    if (seal.formation !== undefined && !validFormation(seal.formation, r.run.army.length, matchup.pit, 'red')) {
        return refuse('formation');
    }
    const stake = finalBetStake(r.run);
    if (seal.finalBet && stake === null) return refuse('bet');
    const boutRecord: ArmyBoutRecord = {
        bout: r.run.bout,
        seed: seed | 0,
        rules: COLOSSEUM_RULES,
        matchupId: matchup.id,
        ...(seal.formation ? { formation: seal.formation.map(t => ({ x: t.x, y: t.y })) } : {}),
        ...(seal.finalBet && stake !== null ? { finalBet: { stake } } : {}),
    };
    return stay(bump(r, { boutRecord }), day);
}

/**
 * Settle the sealed bout on its winner (the army is Red). Keyed by the
 * bout's own seed, not by `rev`: a reload replays the same seed and must
 * settle exactly once, and a second settle finds no open bout. The run then
 * waits on the bout's recruit (win, lose or draw: one more Pokémon). A daily
 * run needs the save's `dailyRecord`, as every step that can end one does.
 */
export function settleArmyBout(
    r: ArmyReceipt,
    sealedSeed: number,
    winner: ColosseumSide | null,
    bank: ColosseumBank,
    day: ColosseumDay,
    dailyRecord?: DailyRecord,
): ArmyStepResult {
    const record = r.boutRecord;
    if (!record || r.run.over) return refuse('phase');
    if (record.seed !== sealedSeed) return refuse('mismatch');
    const outcome: BoutOutcome = winner === null ? 'draw' : winner === 'red' ? 'win' : 'lose';
    const run = settleArmyRun(r.run, outcome, !!record.finalBet);
    const last: ArmySettled = {
        bout: record.bout,
        matchupId: record.matchupId,
        winner,
        outcome,
        prize: run.over ? 0 : run.purse - r.run.purse,
        ...(record.finalBet ? { bet: true as const } : {}),
    };
    const daily = r.daily && { ...r.daily, outcomes: [...r.daily.outcomes, dailyOutcome(outcome)] };
    const next = bump(r, { run, boutRecord: null, last, pick: null, ...(daily ? { daily } : {}) });
    const step = finish(run.over ? next : { ...next, pick: afterSettle(next, bank) }, day);
    return { ok: true, step: withDaily(step, dailyRecord) };
}

/** Walk out with the purse: between any two bouts, never mid-bout (and so never after the Final's seed). */
export function cashOutArmyRun(r: ArmyReceipt, expect: ArmyExpect, day: ColosseumDay, dailyRecord?: DailyRecord): ArmyStepResult {
    if (!fresh(r, expect)) return refuse('stale');
    const phase = armyPhase(r);
    if (phase === 'bout' || phase === 'over') return refuse('phase');
    return { ok: true, step: withDaily(finish(bump(r, { run: cashOutArmy(r.run) }), day), dailyRecord) };
}

/**
 * Marowak calls the card off (§1.5 R12): the bank in hand cannot replay
 * this run's card (a deploy shipped a new one, or the save's card was not
 * its seed's). The purse is paid as a cash out with the entry fee returned,
 * and a sealed bout, the Final bet included, is returned unplayed. Refused
 * while the card still resolves, so it is never a way out of a bout going
 * badly. A Daily Card called off gives the day's attempt back too.
 */
export function callOffArmyRun(r: ArmyReceipt, bank: ColosseumBank, day: ColosseumDay, dailyRecord?: DailyRecord): ArmyStepResult {
    if (r.run.over) return r.paid ? refuse('phase') : { ok: true, step: withDaily(finish(r, day), dailyRecord) };
    if (armyCard(r, bank)) return refuse('phase');
    return { ok: true, step: withDaily(finish(bump(r, { run: callOffArmy(r.run) }), day), dailyRecord) };
}

// ─── Hop-in on the bout record (`colosseum-hop-in.ts`) ─────────────────────

const hopContext = (r: ArmyReceipt, record: ArmyBoutRecord): HopRunContext => ({
    side: 'red',
    row: ladderRowFor(record.bout),
    hopIns: r.hopIns ?? 0,
});

function hopStep(r: ArmyReceipt, day: ColosseumDay, step: HopStep<ArmyBoutRecord>): ArmyStepResult {
    if (!step.ok) return step;
    return stay(bump(r, { boutRecord: step.record, ...(step.spent ? { hopIns: (r.hopIns ?? 0) + 1 } : {}) }), day);
}

/** Hop-ins left this run. */
export function armyHopInsLeft(r: ArmyReceipt): number {
    return hopInsLeft(r);
}

/** Is a hop-in offered on the open bout? The turn the bell rings before, or null. */
export function armyHopInOffer(r: ArmyReceipt): number | null {
    const record = r.boutRecord;
    return record && !r.run.over ? boutHopOffer(record, hopContext(r, record)) : null;
}

/** The bell rang: open control on the open bout (keyed by its seed, once). */
export function openArmyHopIn(r: ArmyReceipt, sealedSeed: number, day: ColosseumDay, testBell?: number): ArmyStepResult {
    const record = r.boutRecord;
    if (!record || r.run.over) return refuse('phase');
    return hopStep(r, day, openBoutHop(record, hopContext(r, record), sealedSeed, testBell));
}

/** The AI is about to play `turn`: saved before it is shown, so a reload cannot reach back. */
export function markArmyHopSeen(r: ArmyReceipt, sealedSeed: number, turn: number, day: ColosseumDay): ArmyStepResult {
    const record = r.boutRecord;
    if (!record || r.run.over) return refuse('phase');
    return hopStep(r, day, markBoutHopSeen(record, sealedSeed, turn));
}

/**
 * Save one turn's order for an army fighter, before that turn is simulated
 * or shown. Never for a turn already watched, nor before a use already
 * saved: a use at a turn and that turn's order are one boundary, the use
 * saved first.
 */
export function recordArmyHopOrder(r: ArmyReceipt, sealedSeed: number, order: HopOrder, day: ColosseumDay): ArmyStepResult {
    const record = r.boutRecord;
    if (!record || r.run.over) return refuse('phase');
    if (record.seed === sealedSeed && (order.turn <= (record.seen ?? -1) || order.turn < lastUseTurn(record))) return refuse('stale');
    return hopStep(r, day, recordBoutHopOrder(record, hopContext(r, record), sealedSeed, order));
}

// ─── Seeds and orbs on the bout record (doc 64 §4.3 S5, S6) ────────────────

function lastUseTurn(record: ArmyBoutRecord): number {
    return record.uses?.[record.uses.length - 1]?.turn ?? -1;
}

/** Can the open bout still take a use: a token in the pouch, and the cap not reached? */
export function armyUsePossible(r: ArmyReceipt): boolean {
    const record = r.boutRecord;
    if (!record || r.run.over) return false;
    return (r.run.items?.length ?? 0) > 0 && (record.uses?.length ?? 0) < C.itemsPerBout;
}

/**
 * Use a seed or an orb on the open bout: the use is appended to the record
 * and its token leaves the pouch, in one save, before the turn it governs
 * (`use.turn`: 0 is the bell, n the boundary before turn n) is simulated or
 * shown. Keyed by the bout's seed like a hop order, and taken only for a
 * turn past `inputFrontier`, so a reload replays it and can never reach back
 * into a turn already watched. The aim is read against the sealed bout's
 * own pit; a seed whose target is down by its turn is spent on nothing, as
 * the sim does it.
 */
export function useArmyConsumable(
    r: ArmyReceipt,
    sealedSeed: number,
    use: ConsumableUse,
    bank: ColosseumBank,
    day: ColosseumDay,
): ArmyStepResult {
    const record = r.boutRecord;
    if (!record || r.run.over) return refuse('phase');
    if (record.seed !== sealedSeed) return refuse('mismatch');
    const opponent = armyCard(r, bank)?.[record.bout];
    const matchup = opponent ? armyMatchup(bank, r.run.army, opponent) : null;
    if (!matchup || matchup.id !== record.matchupId) return refuse('card');
    if (!isUse(use, matchup.pit, MAX_INPUT_TURN) || pouchCount(r.run.items, use.item) < 1) return refuse('item');
    if (use.turn <= inputFrontier(record)) return refuse('stale');
    if (useCapRefusal(record.uses ?? [], use.turn)) return refuse('cap');
    const items = takeFromPouch(r.run.items, use.item)!;
    const saved: ConsumableUse = { turn: use.turn, item: use.item, target: typeof use.target === 'string' ? use.target : { x: use.target.x, y: use.target.y } };
    return stay(bump(r, { run: { ...r.run, items }, boutRecord: { ...record, uses: [...(record.uses ?? []), saved] } }), day);
}

/**
 * The bout is about to show `turn` with no input saved for it: saved first,
 * so a reload cannot reach back and use an item (or, from the hop-in's bell
 * on, give an order) on a turn already watched. One watermark for both: it
 * moves the record's `seen` and, once the hop-in is open, the hop's too.
 */
export function markArmyTurnSeen(r: ArmyReceipt, sealedSeed: number, turn: number, day: ColosseumDay): ArmyStepResult {
    const record = r.boutRecord;
    if (!record || r.run.over) return refuse('phase');
    if (record.seed !== sealedSeed) return refuse('mismatch');
    if (!isNat(turn) || turn < 1 || turn > MAX_INPUT_TURN) return refuse('phase');
    if (turn <= (record.seen ?? -1) || turn < lastUseTurn(record)) return refuse('stale');
    let hop = record.hop;
    if (hop && turn >= hop.at) {
        if (turn <= hopFrontier(hop)) return refuse('stale');
        hop = { ...hop, seen: turn };
    }
    return stay(bump(r, { boutRecord: { ...record, seen: turn, ...(hop ? { hop } : {}) } }), day);
}

/**
 * Tests only (`__pmdTestApi.colosseumGrantItems`): put stacks in the pouch
 * between bouts, as the Spoils would. Refused mid-bout: a use is only
 * possible while the pouch holds a token, and the turns a bout plays with an
 * empty pouch are never marked watched, so a pouch must not fill mid-bout.
 */
export function grantArmyItems(r: ArmyReceipt, stacks: readonly ConsumableStack[], day: ColosseumDay): ArmyStepResult {
    if (r.run.over || r.boutRecord) return refuse('phase');
    let items: ConsumableStack[] | null = r.run.items ?? [];
    for (const stack of stacks) {
        if (!Number.isSafeInteger(stack.count) || stack.count < 1) return refuse('item');
        items = items && addToPouch(items, stack);
    }
    if (!items || !isPouch(items)) return refuse('item');
    return stay(bump(r, { run: { ...r.run, items } }), day);
}

/**
 * Tests only (`__pmdTestApi.colosseumStageLastRecruit`): win every bout up to
 * the Final without playing one, by the same steps a run takes, taking the
 * first offer after each and nothing else, and stop at the recruit before the
 * Final. It is the longest pick there is: three offers, up to five foes just
 * beaten, an army of five and an opponent of six. Refused on a Daily Card,
 * whose outcomes are kept, and unless the run is between bouts with its
 * starter taken. `bout` stops at the recruit before an earlier one (0-based):
 * Kecleon's stall, before bouts 3 and 5, is two picks on from there.
 */
export function stageLastRecruit(from: ArmyReceipt, bank: ColosseumBank, day: ColosseumDay, bout = C.bouts - 1): ArmyStepResult {
    if (from.daily) return refuse('phase');
    let r = from;
    // Seal, settle, recruit, Spoils and stall: five steps a bout at most.
    for (let guard = 0; guard < C.bouts * 5; guard++) {
        const phase = armyPhase(r);
        if (phase === 'recruit' && r.run.bout === bout) return stay(r, day);
        const expect: ArmyExpect = { id: r.id, rev: r.rev };
        let step: ArmyStepResult;
        if (phase === 'place') step = sealArmyBout(r, expect, { seed: r.run.bout }, bank, day);
        else if (phase === 'bout' && r !== from) step = settleArmyBout(r, r.boutRecord!.seed, 'red', bank, day);
        else if (phase === 'recruit') step = recruitArmy(r, expect, { kind: 'offer', index: 0 }, bank, day);
        else if (phase === 'spoils') step = takeArmySpoils(r, expect, -1, undefined, day);
        else if (phase === 'stall') step = closeArmyStall(r, expect, day);
        else return refuse('phase');
        if (!step.ok) return step;
        r = step.step.receipt;
    }
    return refuse('phase');
}
