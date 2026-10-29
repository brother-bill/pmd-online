import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../config/balance.config';
import {
    COLOSSEUM_DRAFT_POOL,
    COLOSSEUM_LEGENDS,
    COLOSSEUM_RECRUIT_POOLS,
    type ColosseumRecruitTier,
} from '../../config/colosseum.config';
import { mixSeed } from '../dungeon/rng';
import { pmdGenerations } from '../pokemon-data';
import type { ColosseumBank } from './colosseum-bank';
import { ladderRowFor, type ArmyOpponent } from './colosseum-opponents';
import type { ColosseumFighterSpec, ColosseumMatchup } from './colosseum-types';

/**
 * The v2 army (doc 64 v2 §1.2–§1.6, §7): the player's side, built over a
 * run from a draft, recruits and reinforcements. Pure data and pure maths:
 * the receipt stores squads, and everything a bout needs (levels, moves,
 * the fighter list) is DERIVED from them, so it is never stored to drift.
 *
 * - A squad is one species and a head count. Its copies share one moveset
 *   (on your own side, identical squads read more clearly, §1.6).
 * - The whole army fights at the bout's `armyLevel`.
 * - Moves are frozen data, because a bout must start synchronously from a
 *   receipt and `getDefaultMoveset` is async. Until recalibration ships the
 *   bank's `movesets` table, `armyMoves` reads them off the shipped rows
 *   (§1.6), and the pools are narrowed to species the bank fields.
 * - Every offer is drawn from the run seed on a stream of its own, never
 *   the gameplay stream, so a reload shows the same offers.
 */

const C = BALANCE.colosseum;

/** `mixSeed` salts for the offers' streams. */
const DRAFT_SALT = 0xd2af;
const RECRUIT_SALT = 0x2ec2;

/** Where a squad came from: the HUD's label, and the receipt's record. */
export type ArmySquadSource = 'draft' | 'recruit' | 'defeated';

export const ARMY_SQUAD_SOURCES: readonly ArmySquadSource[] = ['draft', 'recruit', 'defeated'];

export interface ArmySquad {
    species: string;
    count: number;
    from: ArmySquadSource;
    /** A shiny coat, carried over from a foe beaten in one: cosmetic. */
    shiny?: true;
}

/** A species on offer, and the squad it would join as. */
export interface ArmyOffer {
    species: string;
    /** Bodies it joins with (the squad size the bout allows; 1 for a legend). */
    count: number;
    from: ArmySquadSource;
    shiny?: true;
}

/** The most copies of one species a side of `count` fighters may field (both the bank's sides and the army, §7 V3). */
export function copiesCap(count: number): number {
    return Math.max(C.speciesCopies.min, Math.ceil(count / C.speciesCopies.perBodies));
}

/** The army cap for bout `bout` (0-based). */
export function armyCapFor(bout: number): number {
    return C.armyCap[clampBout(bout)]!;
}

/** The level the army fights at in bout `bout`. */
export function armyLevelFor(bout: number): number {
    return C.armyLevel[clampBout(bout)]!;
}

export function armyBodies(army: readonly ArmySquad[]): number {
    return army.reduce((n, s) => n + s.count, 0);
}

export function isLegend(species: string): boolean {
    return (COLOSSEUM_LEGENDS as readonly string[]).includes(species);
}

const clampBout = (bout: number): number => Math.max(0, Math.min(C.bouts - 1, Math.floor(bout)));

// ─── Frozen moves (the interim lookup, §1.6) ───────────────────────────────

/** A species' moves in each ladder row it appears in, earliest row first. */
type MovesIndex = Map<string, { row: number; moves: readonly string[] }[]>;

const movesCache = new WeakMap<ColosseumBank, MovesIndex>();

function movesIndex(bank: ColosseumBank): MovesIndex {
    let index = movesCache.get(bank);
    if (index) return index;
    index = new Map();
    for (const r of bank.rows) {
        for (const f of [...r.matchup.red, ...r.matchup.blue]) {
            let list = index.get(f.species);
            if (!list) index.set(f.species, (list = []));
            // The first fighter of a species in a row speaks for it: later copies swap a move for variety.
            if (!list.some(e => e.row === r.matchup.bout)) list.push({ row: r.matchup.bout, moves: f.moves });
        }
    }
    for (const list of index.values()) list.sort((a, b) => a.row - b.row);
    movesCache.set(bank, index);
    return index;
}

/** Does the bank hold a moveset for this species (every pool is narrowed to these)? */
export function bankFields(bank: ColosseumBank, species: string): boolean {
    return movesIndex(bank).has(species);
}

/**
 * A squad's moves in bout `bout`: the species' latest appearance in a bank
 * row at or before the bout's ladder row, else its earliest after. Null for
 * a species the bank never fields (no pool offers one).
 */
export function armyMoves(bank: ColosseumBank, species: string, bout: number): string[] | null {
    const list = movesIndex(bank).get(species);
    if (!list?.length) return null;
    const row = ladderRowFor(bout);
    let pick = list[0]!;
    for (const e of list) if (e.row <= row) pick = e;
    return [...pick.moves];
}

/** The army as fighters for bout `bout`: every squad at the bout's level, copies alike. */
export function armyFighters(bank: ColosseumBank, army: readonly ArmySquad[], bout: number): ColosseumFighterSpec[] {
    const level = armyLevelFor(bout);
    const out: ColosseumFighterSpec[] = [];
    for (const s of army) {
        const moves = armyMoves(bank, s.species, bout);
        if (!moves) continue;
        for (let i = 0; i < s.count; i++) out.push({ species: s.species, level, moves: [...moves], ...(s.shiny ? { shiny: true as const } : {}) });
    }
    return out;
}

/**
 * The bout as the sim plays it: the army as Red (always west), the
 * opponent as Blue with the bank's own levels and moves, in the row's pit.
 * `bout` is the LADDER row, as every matchup's is.
 */
export function armyMatchup(bank: ColosseumBank, army: readonly ArmySquad[], opponent: ArmyOpponent): ColosseumMatchup {
    const m = opponent.row.matchup;
    return {
        id: `army:${m.id}`,
        bout: ladderRowFor(opponent.bout),
        archetype: m.archetype,
        red: armyFighters(bank, army, opponent.bout),
        blue: opponent.fighters.map(f => ({ ...f, moves: [...f.moves] })),
        pit: { ...m.pit },
    };
}

// ─── Offers ────────────────────────────────────────────────────────────────

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
}

function primaryType(species: string): string {
    return pmdGenerations.get(9).species.get(species)?.types[0] ?? '';
}

/**
 * The draft (§1.2 R1): `draftOffers` distinct species from the draft pool,
 * none of them on the card (`exclude`), covering at least `draftMinTypes`
 * primary types where the pool allows, so a draft is a choice and not a
 * lottery. Each joins as one fighter. Deterministic in the run seed.
 */
export function draftOffers(bank: ColosseumBank, runSeed: number, exclude: ReadonlySet<string>): ArmyOffer[] {
    const pool = shuffled(
        COLOSSEUM_DRAFT_POOL.filter(s => !exclude.has(s) && !isLegend(s) && bankFields(bank, s)),
        mulberry32(mixSeed(runSeed, DRAFT_SALT)),
    );
    const picked = new Set<number>();
    const types = new Set<string>();
    // First the type spread: the next species of a type not yet offered...
    for (let i = 0; i < pool.length && picked.size < C.draftOffers && types.size < C.draftMinTypes; i++) {
        const t = primaryType(pool[i]!);
        if (types.has(t)) continue;
        types.add(t);
        picked.add(i);
    }
    // ...then the rest in the shuffle's order.
    for (let i = 0; i < pool.length && picked.size < C.draftOffers; i++) picked.add(i);
    return [...picked].sort((a, b) => a - b).map(i => ({ species: pool[i]!, count: 1, from: 'draft' as const }));
}

/** The recruit tier for a recruit joining for bout `bout`. */
export function recruitTier(bout: number): ColosseumRecruitTier {
    if (bout >= C.recruitTierFrom.giants) return 'giants';
    if (bout >= C.recruitTierFrom.mid) return 'mid';
    return 'small';
}

/** Bodies a new squad of `species` joins with for bout `bout`, beside an army of `bodies` (§1.3 R3). */
export function recruitSquad(bout: number, bodies: number, species: string): number {
    const cap = armyCapFor(bout);
    const free = Math.max(0, cap - bodies);
    return Math.min(free, isLegend(species) ? 1 : copiesCap(cap));
}

/**
 * The recruit offers for bout `bout` (the bout the recruit joins for):
 * `recruitOffers` distinct species from the bout's tier, none on the card
 * (`exclude`) or already in the army, each a squad of `recruitSquad`.
 * None when the army has no free body (`addSquad` would refuse a squad of
 * 0). Deterministic in (run seed, bout).
 */
export function recruitOffers(
    bank: ColosseumBank,
    runSeed: number,
    bout: number,
    army: readonly ArmySquad[],
    exclude: ReadonlySet<string>,
): ArmyOffer[] {
    const have = new Set(army.map(s => s.species));
    const pool = COLOSSEUM_RECRUIT_POOLS[recruitTier(bout)].filter(
        s => !exclude.has(s) && !have.has(s) && !isLegend(s) && bankFields(bank, s),
    );
    const rng = mulberry32(mixSeed(mixSeed(runSeed, RECRUIT_SALT), bout));
    const bodies = armyBodies(army);
    return shuffled(pool, rng)
        .slice(0, C.recruitOffers)
        .map(species => ({ species, count: recruitSquad(bout, bodies, species), from: 'recruit' as const }))
        .filter(o => o.count > 0);
}

/**
 * The foes just beaten, as recruits for bout `bout` (§1.3 R3, §7 V2): each
 * species of the beaten side the army lacks, as a plain species (a mega
 * joins as itself unmega'd), a legend as one body. A species the card
 * fields again later (`later`) is left out, so the army never meets itself,
 * and so is one with no free body to join with (`addSquad` would refuse it).
 */
export function defeatedOffers(
    beaten: ArmyOpponent,
    bout: number,
    army: readonly ArmySquad[],
    later: ReadonlySet<string>,
): ArmyOffer[] {
    const have = new Set(army.map(s => s.species));
    const bodies = armyBodies(army);
    const out: ArmyOffer[] = [];
    for (const f of beaten.fighters) {
        if (have.has(f.species) || later.has(f.species) || out.some(o => o.species === f.species)) continue;
        const count = recruitSquad(bout, bodies, f.species);
        if (count <= 0) continue;
        const shiny = beaten.fighters.some(g => g.species === f.species && g.shiny);
        out.push({ species: f.species, count, from: 'defeated', ...(shiny ? { shiny: true as const } : {}) });
    }
    return out;
}

// ─── Changing the army ─────────────────────────────────────────────────────

/**
 * Add an offer as a new squad for bout `bout`, releasing squad `release`
 * first when the army already has `maxSpeciesPerSide` species. The squad's
 * size is re-derived after the release (`recruitSquad`). Null when the
 * offer cannot join (a species the army has, no free body, a release that
 * is missing or not needed).
 */
export function addSquad(army: readonly ArmySquad[], offer: ArmyOffer, bout: number, release?: number): ArmySquad[] | null {
    let next = [...army];
    if (next.length >= C.maxSpeciesPerSide) {
        if (release === undefined || !Number.isInteger(release) || release < 0 || release >= next.length) return null;
        next.splice(release, 1);
    } else if (release !== undefined) {
        return null;
    }
    if (next.some(s => s.species === offer.species)) return null;
    const count = recruitSquad(bout, armyBodies(next), offer.species);
    if (count <= 0) return null;
    next = [...next, { species: offer.species, count, from: offer.from, ...(offer.shiny ? { shiny: true as const } : {}) }];
    return next;
}

/** Bodies the muster still places for bout `bout`: the cap's free slots, as far as the squads have room. */
export function musterRoom(army: readonly ArmySquad[], bout: number): number {
    const cap = armyCapFor(bout);
    const per = copiesCap(cap);
    const room = army.reduce((n, s) => n + Math.max(0, per - s.count), 0);
    return Math.max(0, Math.min(cap - armyBodies(army), room));
}

/**
 * The muster's default (§1.3 R5, "spread evenly"): each reinforcement to
 * the smallest squad with room, the earlier squad on a tie. Continue on
 * this alone is always valid.
 */
export function defaultMuster(army: readonly ArmySquad[], bout: number): number[] {
    const per = copiesCap(armyCapFor(bout));
    const adds = army.map(() => 0);
    for (let left = musterRoom(army, bout); left > 0; left--) {
        let best = -1;
        for (let i = 0; i < army.length; i++) {
            const size = army[i]!.count + adds[i]!;
            if (size >= per) continue;
            if (best < 0 || size < army[best]!.count + adds[best]!) best = i;
        }
        if (best < 0) break;
        adds[best]!++;
    }
    return adds;
}

/**
 * Place the reinforcements: `adds[i]` more bodies for squad `i`. Every free
 * slot that a squad has room for must be placed, no squad past
 * `copiesCap(cap)`. Null when the allocation breaks either rule.
 */
export function applyMuster(army: readonly ArmySquad[], bout: number, adds: readonly number[]): ArmySquad[] | null {
    if (adds.length !== army.length || !adds.every(n => Number.isSafeInteger(n) && n >= 0)) return null;
    const per = copiesCap(armyCapFor(bout));
    if (army.some((s, i) => s.count + adds[i]! > per)) return null;
    if (adds.reduce((n, a) => n + a, 0) !== musterRoom(army, bout)) return null;
    return army.map((s, i) => (adds[i] ? { ...s, count: s.count + adds[i]! } : s));
}

/**
 * Is this a legal army for bout `bout` (the receipt's fail-closed check)?
 * Distinct species the dex knows, at most `maxSpeciesPerSide`, each squad 1
 * to `copiesCap(cap)` bodies (a legend 1), and no more bodies than the cap.
 */
export function validArmy(army: readonly ArmySquad[], bout: number): boolean {
    const cap = armyCapFor(bout);
    const per = copiesCap(cap);
    const seen = new Set<string>();
    for (const s of army) {
        if (seen.has(s.species) || !pmdGenerations.get(9).species.get(s.species)) return false;
        seen.add(s.species);
        if (!Number.isSafeInteger(s.count) || s.count < 1 || s.count > (isLegend(s.species) ? 1 : per)) return false;
        if (!ARMY_SQUAD_SOURCES.includes(s.from)) return false;
    }
    return army.length <= C.maxSpeciesPerSide && armyBodies(army) <= cap;
}
