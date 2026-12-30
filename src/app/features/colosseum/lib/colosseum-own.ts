import { BALANCE } from '../../../shared/config/balance.config';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { getPMDMove, getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { ALTCOLOR_LOOK_MAX } from '../../../shared/lib/pokemon-data/altcolor-look';
import { isLegendarySpecies } from '../../../shared/lib/pokemon-data/legendary';
import { isSpotSeed, spotSeedOf } from '../../../shared/lib/sprites/spot-seed';
import type { ColosseumRecruitTier } from '../config/colosseum.config';
import { recruitTier, type ArmyMember, type ArmyOffer, type OwnCopy } from './colosseum-army';
import { baseStatTotal } from './colosseum-kit-effects';
import { pitMoveDamages, pitMoveKnown, pitMoveUsable } from './colosseum-pit-moves';

/**
 * One of the player's own Pokémon in the army run (doc 64 §15): who may take
 * a pick, and the copy that joins. Pure: the run service reads the roster,
 * and the receipt asks `ownRefusal` again before it takes the pick.
 *
 * The copy is the whole of what a run keeps. A sealed bout is replayed from
 * the receipt, so a roster entry that evolves, learns a move or is set free
 * mid-run changes nothing about it, and nothing here writes to the roster.
 * Whether the feature is open (`BALANCE.colosseum.ownPokemonOpen`) is the
 * service's question, not asked here.
 */

const C = BALANCE.colosseum;

/** Why one cannot come, in the order they are asked: the first that applies is the one shown. */
export type OwnRefusal =
    /** This run has had its own Pokémon (`ownPerRun`). */
    | 'spent'
    /** A legendary or a mythical (`isLegendarySpecies`, wider than the arena's `COLOSSEUM_LEGENDS`). */
    | 'legend'
    /** Too big for this pick (`ownSizeBelow`). */
    | 'size'
    /** The army has its species. */
    | 'army'
    /** Its species is on this run's card. */
    | 'card'
    /** No PMD sheet, so it would fight as the Substitute. */
    | 'sprite'
    /** No damaging move the pit's AI would ever choose, so it would stand there. */
    | 'moves';

/** Each reason in words, as the roster dialog's row says it. Literal keys, so the key checks see every one. */
export const OWN_REFUSAL_KEYS: Readonly<Record<OwnRefusal, string>> = {
    spent: 'story.colosseum.own.refusal.spent',
    legend: 'story.colosseum.own.refusal.legend',
    size: 'story.colosseum.own.refusal.size',
    army: 'story.colosseum.own.refusal.army',
    card: 'story.colosseum.own.refusal.card',
    sprite: 'story.colosseum.own.refusal.sprite',
    moves: 'story.colosseum.own.refusal.moves',
};

/** What the pick being made looks like to `ownRefusal`. */
export interface OwnPick {
    /** The bout it would join for (0-based). */
    bout: number;
    army: readonly ArmyMember[];
    /** Every species the card's opponents field (`cardSpecies`). */
    card: ReadonlySet<string>;
}

/** The parts of a roster entry the rules and the copy read. */
export type OwnEntry = Pick<PmdRosterEntry, 'id' | 'species' | 'moves' | 'shiny' | 'nickname' | 'arrivedAs' | 'look' | 'spotSeed' | 'gender'>;

/** The most moves a fighter carries. */
const OWN_MOVES_MAX = 4;

/** The base stat total its species must be under to join for bout `bout`; null for any size. */
export function ownSizeLimit(bout: number): number | null {
    const below: Partial<Record<ColosseumRecruitTier, number>> = C.ownSizeBelow;
    return below[recruitTier(bout)] ?? null;
}

/**
 * The entry's moves as the copy carries them: as taught, less a repeat or a
 * name the dex lacks (an edited save), which `isOwnCopy` would refuse to
 * read back.
 */
function copiedMoves(entry: OwnEntry): string[] {
    const ids = new Set<string>();
    const out: string[] = [];
    for (const move of entry.moves) {
        if (!isText(move) || !pitMoveKnown(move)) continue;
        const { id } = getPMDMove(move);
        if (ids.has(id)) continue;
        ids.add(id);
        out.push(move);
    }
    return out.slice(0, OWN_MOVES_MAX);
}

/** Has the run a seat left for one of the player's own (`ownPerRun`)? */
export function ownSeatLeft(army: readonly ArmyMember[]): boolean {
    return army.filter(m => m.from === 'own').length < C.ownPerRun;
}

/** Why this Pokémon cannot take the pick, or null when it can (§15.3). */
export function ownRefusal(entry: OwnEntry, { bout, army, card }: OwnPick): OwnRefusal | null {
    if (!ownSeatLeft(army)) return 'spent';
    if (isLegendarySpecies(entry.species)) return 'legend';
    const limit = ownSizeLimit(bout);
    if (limit !== null && baseStatTotal(entry) >= limit) return 'size';
    if (army.some(m => m.species === entry.species)) return 'army';
    if (card.has(entry.species)) return 'card';
    if (getPMDSpriteInfo(entry.species).isSubstitute) return 'sprite';
    if (!copiedMoves(entry).some(m => pitMoveUsable(m) && pitMoveDamages(m))) return 'moves';
    return null;
}

/**
 * The copy that joins: its species and coat, the moves it was taught, its
 * nickname, and what its looks are read from. A Spinda's seed is the one its
 * spots are painted from today (`spotSeedOf`). A look the receipt could not
 * read back is left off. Level, held item, IQ and vitamins stay home.
 */
export function ownOffer(entry: OwnEntry): ArmyOffer {
    const { nickname, arrivedAs, look, gender } = entry;
    const spotSeed = spotSeedOf(entry);
    const own: OwnCopy = {
        id: entry.id,
        moves: copiedMoves(entry),
        ...(isText(nickname) ? { nickname } : {}),
        ...(isText(arrivedAs?.id) && isText(arrivedAs.name) ? { arrivedAs: { id: arrivedAs.id, name: arrivedAs.name } } : {}),
        ...(isLook(look) ? { look } : {}),
        ...(spotSeed !== null ? { spotSeed } : {}),
        ...(isGender(gender) ? { gender } : {}),
    };
    return { species: entry.species, from: 'own', ...(entry.shiny ? { shiny: true as const } : {}), own };
}

// ─── Reading a copy back (fail closed) ─────────────────────────────────────

/** Far above any id, name or move a save holds: a bound, not a rule. */
const TEXT_MAX = 100;

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= TEXT_MAX;
const isLook = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= ALTCOLOR_LOOK_MAX;
const isGender = (v: unknown): v is 'M' | 'F' => v === 'M' || v === 'F';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const COPY_KEYS: ReadonlySet<string> = new Set<keyof OwnCopy>(['id', 'moves', 'nickname', 'arrivedAs', 'look', 'spotSeed', 'gender']);

function isArrivedAs(v: unknown): boolean {
    return isObj(v) && Object.keys(v).every(k => k === 'id' || k === 'name') && isText(v['id']) && isText(v['name']);
}

/**
 * Is this a copy as `ownOffer` writes one? One to four distinct moves the
 * dex knows, bounded strings, looks in range, and nothing else. It does not
 * ask `ownRefusal`: a rule tuned after the pick must not turn a run in
 * progress into a corrupt receipt.
 */
export function isOwnCopy(v: unknown): v is OwnCopy {
    if (!isObj(v) || !Object.keys(v).every(k => COPY_KEYS.has(k)) || !isText(v['id'])) return false;
    const moves: unknown = v['moves'];
    if (!Array.isArray(moves) || moves.length < 1 || moves.length > OWN_MOVES_MAX) return false;
    if (!moves.every((m): m is string => isText(m) && pitMoveKnown(m))) return false;
    if (new Set(moves.map(m => getPMDMove(m).id)).size !== moves.length) return false;
    if (v['nickname'] !== undefined && !isText(v['nickname'])) return false;
    if (v['arrivedAs'] !== undefined && !isArrivedAs(v['arrivedAs'])) return false;
    if (v['look'] !== undefined && !isLook(v['look'])) return false;
    if (v['gender'] !== undefined && !isGender(v['gender'])) return false;
    return v['spotSeed'] === undefined || isSpotSeed(v['spotSeed']);
}
