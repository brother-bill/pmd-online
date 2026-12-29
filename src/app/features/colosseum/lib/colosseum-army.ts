import { mulberry32, type ArrivedAs } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    COLOSSEUM_DRAFT_POOL,
    COLOSSEUM_LEGENDS,
    COLOSSEUM_RECRUIT_POOLS,
    type ColosseumRecruitTier,
} from '../config/colosseum.config';
import { mixSeed } from '../../../shared/lib/util/rng';
import { pmdGenerations } from '../../../shared/lib/pokemon-data';
import type { ColosseumBank } from './colosseum-bank';
import { ladderRowFor, type ArmyOpponent } from './colosseum-opponents';
import type { ColosseumFighterSpec, ColosseumLooks, ColosseumMatchup } from './colosseum-types';

/**
 * The v2 army (doc 64 v2 §1.2–§1.6, §7; the v2.1 rules, owner 2026-10-29):
 * the player's team, grown over a run from ONE starter (picked from
 * `starterOffers`, 3) by one Pokémon after every bout, up to `teamCap` (6). One body per species: no
 * squads, no copies, no reinforcements. Pure data and pure maths: the
 * receipt stores the members, and everything a bout needs (levels, moves,
 * the fighter list, the pit) is DERIVED from them, so it is never stored to
 * drift.
 *
 * - The whole army fights at the bout's `armyLevel`.
 * - Moves are frozen data, because a bout must start synchronously from a
 *   receipt and `getDefaultMoveset` is async. Until recalibration ships the
 *   bank's `movesets` table, `armyMoves` reads them off the shipped rows
 *   (§1.6), and the pools are narrowed to species the bank fields. The
 *   player's own Pokémon (§15) carries its moves with it instead.
 * - The starter offers and every recruit offer are drawn from the run seed
 *   on a stream of their own, never the gameplay stream, so a reload shows
 *   the same ones.
 * - No species is ever on both sides of a bout: the starter and the offers
 *   leave out every species the card's opponents field, and a foe just
 *   beaten is offered only when the card never fields it again (§7 V2).
 */

const C = BALANCE.colosseum;

/** `mixSeed` salts for the starter's and the offers' streams. */
const STARTER_SALT = 0xd2af;
const RECRUIT_SALT = 0x2ec2;

/** Where a member came from: the HUD's label, and the receipt's record. */
export type ArmyMemberSource = 'starter' | 'recruit' | 'defeated' | 'own';

export const ARMY_MEMBER_SOURCES: readonly ArmyMemberSource[] = ['starter', 'recruit', 'defeated', 'own'];

/**
 * What a run keeps of one of the player's own Pokémon (doc 64 §15.3): a
 * copy, never a pointer, so a roster entry changed or set free mid-run
 * cannot change a sealed bout. Made and read back by `colosseum-own.ts`.
 */
export interface OwnCopy {
    /** The roster id it was copied from: a record, never looked up to play a bout. */
    id: string;
    /** The moves it was taught, one to four: the same in every bout. */
    moves: string[];
    nickname?: string;
    /** What its looks are read from, as on the roster entry. */
    arrivedAs?: ArrivedAs;
    look?: number;
    spotSeed?: number;
    gender?: 'M' | 'F';
}

/** One Pokémon on the army: one species, one body. */
export interface ArmyMember {
    species: string;
    from: ArmyMemberSource;
    /** A shiny coat, a beaten foe's or the player's own Pokémon's: cosmetic. */
    shiny?: true;
    /** The copy behind `from: 'own'`, and only behind it. */
    own?: OwnCopy;
}

/** A species on offer: the member it would join as. */
export type ArmyOffer = ArmyMember;

/**
 * The most copies of one species a side of `count` fighters may field: the
 * shipped bank's sides and the offline generator. The army itself fields
 * one of each.
 */
export function copiesCap(count: number): number {
    return Math.max(C.speciesCopies.min, Math.ceil(count / C.speciesCopies.perBodies));
}

/** The army's size cap for bout `bout` (0-based): one more each bout, never past `teamCap`. */
export function armyCapFor(bout: number): number {
    return Math.min(C.teamCap, C.armyCap[clampBout(bout)]!);
}

/** The level the army fights at in bout `bout`. */
export function armyLevelFor(bout: number): number {
    return C.armyLevel[clampBout(bout)]!;
}

/** The pit bout `bout` is fought in: sized for six a side (§1.1), not the ladder row's. */
export function armyPitFor(bout: number): { w: number; h: number } {
    const [w, h] = C.pits[clampBout(bout)]!;
    return { w, h };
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

/** What the arena draws an own Pokémon's copy from, sharing nothing with the receipt. */
function looksOf({ id, arrivedAs, look, spotSeed, gender }: OwnCopy): ColosseumLooks {
    return {
        id,
        ...(arrivedAs ? { arrivedAs: { ...arrivedAs } } : {}),
        ...(look !== undefined ? { look } : {}),
        ...(spotSeed !== undefined ? { spotSeed } : {}),
        ...(gender !== undefined ? { gender } : {}),
    };
}

/**
 * The army as fighters for bout `bout`: every member at the bout's level,
 * with the bank's frozen moves, or its own copy's (so a species the bank
 * never fields can fight as the player's own). An own copy brings its looks.
 */
export function armyFighters(bank: ColosseumBank, army: readonly ArmyMember[], bout: number): ColosseumFighterSpec[] {
    const level = armyLevelFor(bout);
    const out: ColosseumFighterSpec[] = [];
    for (const s of army) {
        const moves = s.own ? [...s.own.moves] : armyMoves(bank, s.species, bout);
        if (!moves) continue;
        out.push({
            species: s.species,
            level,
            moves,
            ...(s.shiny ? { shiny: true as const } : {}),
            ...(s.own ? { looks: looksOf(s.own) } : {}),
        });
    }
    return out;
}

/**
 * The bout as the sim plays it: the army as Red (always west), the
 * opponent's cut side as Blue with the bank's own levels and moves, in the
 * bout's own pit (`armyPitFor`). `bout` is the LADDER row, as every
 * matchup's is. `sideCap` holds a kit's reinforcements to `teamCap`.
 */
export function armyMatchup(bank: ColosseumBank, army: readonly ArmyMember[], opponent: ArmyOpponent): ColosseumMatchup {
    const m = opponent.row.matchup;
    return {
        id: `army:${m.id}`,
        bout: ladderRowFor(opponent.bout),
        archetype: m.archetype,
        red: armyFighters(bank, army, opponent.bout),
        blue: opponent.fighters.map(f => ({ ...f, moves: [...f.moves] })),
        pit: armyPitFor(opponent.bout),
        sideCap: C.teamCap,
    };
}

// ─── The starter and the offers ────────────────────────────────────────────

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
 * The run's starter offers (§1.2 R1; owner 2026-10-30, "give an option of 3
 * pokemon to choose from to start so it doesn't feel so random"):
 * `starterOffers` distinct species from the starter pool
 * (`COLOSSEUM_DRAFT_POOL`), never one on the card (`exclude`), never a
 * legend, always one the bank holds moves for. Each has a different primary
 * type where the pool allows, so the pick is a choice rather than three of a
 * kind. Deterministic in the run seed, so a reload shows the same ones.
 * Fewer when the pool runs short; none when it is empty.
 */
export function starterOffers(bank: ColosseumBank, runSeed: number, exclude: ReadonlySet<string>): ArmyOffer[] {
    const pool = shuffled(
        COLOSSEUM_DRAFT_POOL.filter(s => !exclude.has(s) && !isLegend(s) && bankFields(bank, s)),
        mulberry32(mixSeed(runSeed, STARTER_SALT)),
    );
    const picked = new Set<number>();
    const types = new Set<string>();
    // First one species of each primary type, in the shuffle's order...
    for (let i = 0; i < pool.length && picked.size < C.starterOffers; i++) {
        const t = primaryType(pool[i]!);
        if (types.has(t)) continue;
        types.add(t);
        picked.add(i);
    }
    // ...then, if the pool has too few types, the rest in the same order.
    for (let i = 0; i < pool.length && picked.size < C.starterOffers; i++) picked.add(i);
    return [...picked].sort((a, b) => a - b).map(i => ({ species: pool[i]!, from: 'starter' as const }));
}

/** The recruit tier for a recruit joining for bout `bout`. */
export function recruitTier(bout: number): ColosseumRecruitTier {
    if (bout >= C.recruitTierFrom.giants) return 'giants';
    if (bout >= C.recruitTierFrom.mid) return 'mid';
    return 'small';
}

/** Is there room on the army for one more Pokémon in bout `bout`? */
export function armyHasRoom(army: readonly ArmyMember[], bout: number): boolean {
    return army.length < armyCapFor(bout);
}

/**
 * The recruit offers for bout `bout` (the bout the recruit joins for):
 * `recruitOffers` distinct species from the bout's tier, none on the card
 * (`exclude`) or already on the army. None when the army is full.
 * Deterministic in (run seed, bout).
 */
export function recruitOffers(
    bank: ColosseumBank,
    runSeed: number,
    bout: number,
    army: readonly ArmyMember[],
    exclude: ReadonlySet<string>,
): ArmyOffer[] {
    if (!armyHasRoom(army, bout)) return [];
    const have = new Set(army.map(s => s.species));
    const pool = COLOSSEUM_RECRUIT_POOLS[recruitTier(bout)].filter(
        s => !exclude.has(s) && !have.has(s) && !isLegend(s) && bankFields(bank, s),
    );
    const rng = mulberry32(mixSeed(mixSeed(runSeed, RECRUIT_SALT), bout));
    return shuffled(pool, rng)
        .slice(0, C.recruitOffers)
        .map(species => ({ species, from: 'recruit' as const }));
}

/**
 * The foes just beaten, as recruits for bout `bout` (§1.3 R3, §7 V2): each
 * species of the beaten side the army lacks, as its plain species (a mega
 * joins unmega'd), in a shiny coat when one of them wore it. A species the
 * card fields again later (`later`) is left out, so the army never meets
 * itself on the other side of a bout. None when the army is full.
 */
export function defeatedOffers(
    beaten: ArmyOpponent,
    bout: number,
    army: readonly ArmyMember[],
    later: ReadonlySet<string>,
): ArmyOffer[] {
    if (!armyHasRoom(army, bout)) return [];
    const have = new Set(army.map(s => s.species));
    const out: ArmyOffer[] = [];
    for (const f of beaten.fighters) {
        if (have.has(f.species) || later.has(f.species) || out.some(o => o.species === f.species)) continue;
        const shiny = beaten.fighters.some(g => g.species === f.species && g.shiny);
        out.push({ species: f.species, from: 'defeated', ...(shiny ? { shiny: true as const } : {}) });
    }
    return out;
}

// ─── Changing the army ─────────────────────────────────────────────────────

/**
 * Add an offer to the army for bout `bout`: one more Pokémon. Null when it
 * cannot join (a species the army has, or an army at its cap).
 */
export function addMember(army: readonly ArmyMember[], offer: ArmyOffer, bout: number): ArmyMember[] | null {
    if (!armyHasRoom(army, bout) || army.some(s => s.species === offer.species)) return null;
    const member: ArmyMember = {
        species: offer.species,
        from: offer.from,
        ...(offer.shiny ? { shiny: true as const } : {}),
        ...(offer.own ? { own: offer.own } : {}),
    };
    return [...army, member];
}

/**
 * Is this a legal army for bout `bout` (the receipt's fail-closed check)?
 * One to `armyCapFor(bout)` members, distinct species the dex knows, each
 * from a known source, and a copy on the player's own and nobody else.
 */
export function validArmy(army: readonly ArmyMember[], bout: number): boolean {
    if (army.length < 1 || army.length > armyCapFor(bout)) return false;
    const seen = new Set<string>();
    for (const s of army) {
        if (seen.has(s.species) || !pmdGenerations.get(9).species.get(s.species)) return false;
        seen.add(s.species);
        if (!ARMY_MEMBER_SOURCES.includes(s.from) || (s.from === 'own') !== (s.own !== undefined)) return false;
    }
    return true;
}
