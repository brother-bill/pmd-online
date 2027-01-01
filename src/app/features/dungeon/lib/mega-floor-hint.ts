import { heldFormeByItem, heldFormeSpecies, isPrimalForme, megaEligibility, megaFormeByStone, megaOffer, type MegaForme } from '../../../shared/lib/pokemon-data';
import { logLine, type LogLine, type LogParamValue } from '../../../shared/lib/log-line/log-line';
import { entityName } from './turn-system/log-ref';

/**
 * The dungeon log's Mega Evolution hints (player report 2026-12-03: a shiny
 * Sceptile held its Sceptilite and the player never found out how to Mega
 * Evolve, because nothing said the ground menu has a row for it).
 *
 * Read at the start of each floor, at most once of each kind per run:
 *
 * - `ready`: the leader could Mega Evolve and has not. Points at the menu
 *   and its row, by the same name the row carries.
 * - `wrong-stone`: the leader holds another species' stone (a Grovyle with
 *   a Sceptilite). Names the species the stone is for, so the player knows
 *   it is not broken, only early.
 * - `waiting`: the leader holds its own stone and has to be in another forme
 *   first (Zygarde, doc 114 §3.4): says when it turns Complete, and where the
 *   row is then.
 *
 * Only the leader Mega Evolves (owner ruling), so only the leader is read.
 */
export type MegaHintKind = 'ready' | 'wrong-stone' | 'waiting';

/** The leader as the hint reads it (a `DungeonEntity` fits). */
export interface MegaHintLeader {
    readonly speciesName: string;
    /** The player's own name for it; the hint's words read `entityName`. */
    readonly nickname?: string;
    readonly heldItem?: string | null;
    readonly moves: readonly string[];
    readonly megaForme?: string;
    /** The forme it is in now: Mega Zygarde comes from Complete Zygarde only. */
    readonly formeSpecies?: string;
}

export interface MegaHint {
    readonly kind: MegaHintKind;
    readonly line: LogLine;
}

/** The hint of a stone that fits and has to wait. Only Zygarde's does, so the words are its own. */
export const MEGA_WAITING_KEY = 'dungeon.log.floor.mega-waiting';

type HintKeys = Readonly<Record<Exclude<MegaHintKind, 'waiting'>, string>>;

export const MEGA_HINT_KEYS: HintKeys = {
    ready: 'dungeon.log.floor.mega-ready',
    'wrong-stone': 'dungeon.log.floor.mega-wrong-stone',
};

/** The same two hints for Primal Kyogre's and Primal Groudon's orb (doc 109). */
export const PRIMAL_HINT_KEYS: HintKeys = {
    ready: 'dungeon.log.floor.primal-ready',
    'wrong-stone': 'dungeon.log.floor.primal-wrong-orb',
};

const hintKeys = (forme: MegaForme) => (isPrimalForme(forme.forme) ? PRIMAL_HINT_KEYS : MEGA_HINT_KEYS);

/**
 * The lines of a change itself: Mega Evolution's, or Primal Reversion's.
 * `forme` is the suffix (`MegaForme.forme`, presence `mega`).
 */
export function megaChangeKeys(forme: string | undefined): { readonly started: string; readonly ended: string } {
    return isPrimalForme(forme)
        ? { started: 'dungeon.log.combat.primal-reverted', ended: 'dungeon.log.combat.primal-ended' }
        : { started: 'dungeon.log.combat.mega-evolved', ended: 'dungeon.log.combat.mega-ended' };
}

/**
 * The hint this floor start owes, if any. `shown` is what this run already
 * said; a kind said once is not said again (the ready hint goes quiet for
 * good once the leader is Mega, and the stone hint once per run).
 */
export function megaFloorHint(
    leader: MegaHintLeader | null | undefined,
    shown: ReadonlySet<MegaHintKind>,
): MegaHint | null {
    if (!leader || leader.megaForme) return null;
    const name = entityName(leader);
    const forme = megaEligibility(leader.speciesName, leader.heldItem, leader.moves);
    if (forme) {
        const kind = megaOffer(leader) ? 'ready' : 'waiting';
        if (shown.has(kind)) return null;
        return { kind, line: logLine(kind === 'ready' ? hintKeys(forme).ready : MEGA_WAITING_KEY, { name }) };
    }
    const stoneFor = megaFormeByStone(leader.heldItem);
    if (!stoneFor || shown.has('wrong-stone')) return null;
    return {
        kind: 'wrong-stone',
        line: logLine(hintKeys(stoneFor)['wrong-stone'], {
            name,
            stone: stoneFor.stoneName,
            species: stoneFor.baseSpecies,
        }),
    };
}

/**
 * What holding a Mega Stone means for the one now holding it (Discord,
 * 2026-12-04 and 12-06: "holding the stone does nothing"). Holding never
 * Mega Evolves anyone: the dungeon menu's row does. Said when the stone is
 * given, in a dungeon or in town:
 *
 * - `fits`: this holder can Mega Evolve with it, from the dungeon menu.
 * - `other-species`: the stone is another species' (a Grovyle with a
 *   Sceptilite), named so the player knows whose it is.
 *
 * An item that changes its holder by itself (Origin Dialga's Adamant Crystal,
 * Ogerpon's masks, doc 109) has the same two, and `fits` says it already has.
 *
 * Null when the item is none of these.
 */
export type MegaHoldKind = 'fits' | 'other-species';

export interface MegaHoldHint {
    readonly kind: MegaHoldKind;
    /** The stone's name and the species it is for (`megaFormeByStone`). */
    readonly stone: string;
    readonly species: string;
    /** Whose words it is told in: a stone's, an orb's, or an item's that changes its holder by itself (doc 109). */
    readonly words: 'mega' | 'primal' | 'origin' | 'mask' | 'crowned';
    /** It fits and has to wait: this holder is not in the forme it needs yet (Zygarde, which is never Complete in town). */
    readonly waits?: true;
}

/** The holder as the hold hint reads it: a roster entry or a `DungeonEntity` after the give. */
export interface MegaHoldHolder {
    readonly speciesName: string;
    readonly moves?: readonly string[];
    readonly formeSpecies?: string;
}

export function megaHoldHint(holder: MegaHoldHolder, stoneId: string | null | undefined): MegaHoldHint | null {
    const row = heldFormeByItem(stoneId);
    if (row?.how === 'held') {
        const fits = heldFormeSpecies(holder.speciesName, stoneId) !== undefined;
        return { kind: fits ? 'fits' : 'other-species', stone: row.itemName, species: row.species, words: row.mask ? 'mask' : row.crowned ? 'crowned' : 'origin' };
    }
    const forme = megaFormeByStone(stoneId);
    if (!forme) return null;
    const fits = !!megaEligibility(holder.speciesName, stoneId, holder.moves ?? []);
    const { speciesName, moves, formeSpecies } = holder;
    const waits = fits && !megaOffer({ speciesName, heldItem: stoneId, moves, formeSpecies });
    return {
        kind: fits ? 'fits' : 'other-species',
        stone: forme.stoneName,
        species: forme.baseSpecies,
        words: isPrimalForme(forme.forme) ? 'primal' : 'mega',
        ...(waits && { waits }),
    };
}

/**
 * The dungeon log's line for a stone just given (`TurnEngine.giveHeldItem`).
 * Only the leader Mega Evolves (owner ruling), so a teammate that fits is
 * told to lead; the leader is told where the row is, in the floor hint's
 * own words. Null for an item that changes its holder by itself: the change
 * has a line of its own (`TurnEngine.changeForme`).
 */
export function megaHoldLogLine(
    hint: MegaHoldHint,
    holder: { readonly name: LogParamValue; readonly isLeader: boolean },
): LogLine | null {
    const { name } = holder;
    if (hint.words !== 'primal' && hint.words !== 'mega') {
        return hint.kind === 'fits'
            ? null
            : logLine('dungeon.log.item.forme-other', { name, stone: hint.stone, species: hint.species });
    }
    const keys = hint.words === 'primal' ? PRIMAL_HINT_KEYS : MEGA_HINT_KEYS;
    if (hint.kind === 'other-species') {
        return logLine(keys['wrong-stone'], { name, stone: hint.stone, species: hint.species });
    }
    return holder.isLeader
        ? logLine(hint.waits ? MEGA_WAITING_KEY : keys.ready, { name })
        : logLine(
              hint.words === 'primal' ? 'dungeon.log.item.primal-not-leader' : 'dungeon.log.item.mega-not-leader',
              { name, stone: hint.stone },
          );
}

/**
 * The same hint in town, where a stone is given from the Bag or at
 * Chansey's desk: there is no leader yet (one is chosen per run), so a stone
 * that fits says "lead with it in a dungeon and use the menu's row".
 */
export const MEGA_HOLD_TOWN_KEYS: Readonly<Record<MegaHoldKind, string>> = {
    fits: 'story.town_use.mega.fits',
    'other-species': 'story.town_use.mega.other',
};

/** An orb's, in town. */
export const PRIMAL_HOLD_TOWN_KEYS: Readonly<Record<MegaHoldKind, string>> = {
    fits: 'story.town_use.primal.fits',
    'other-species': 'story.town_use.primal.other',
};

/** An item's that changes its holder by itself, in town. */
export const ORIGIN_HOLD_TOWN_KEYS: Readonly<Record<MegaHoldKind, string>> = {
    fits: 'story.town_use.origin.fits',
    'other-species': 'story.town_use.origin.other',
};

/** One of Ogerpon's masks, in town: on anybody else it is told in the Origin items' words. */
export const MASK_HOLD_TOWN_KEYS: Readonly<Record<MegaHoldKind, string>> = {
    fits: 'story.town_use.mask.fits',
    'other-species': ORIGIN_HOLD_TOWN_KEYS['other-species'],
};

/** The Rusted Sword's or Shield's, in town: on anybody else it is told in the Origin items' words too. */
export const CROWNED_HOLD_TOWN_KEYS: Readonly<Record<MegaHoldKind, string>> = {
    fits: 'story.town_use.crowned.fits',
    'other-species': ORIGIN_HOLD_TOWN_KEYS['other-species'],
};

/** A Zygardite's on a Zygarde, in town: the row waits for its Complete Forme. */
export const MEGA_WAITING_TOWN_KEY = 'story.town_use.mega.fits_waiting';

const HOLD_TOWN_KEYS = { mega: MEGA_HOLD_TOWN_KEYS, primal: PRIMAL_HOLD_TOWN_KEYS, origin: ORIGIN_HOLD_TOWN_KEYS, mask: MASK_HOLD_TOWN_KEYS, crowned: CROWNED_HOLD_TOWN_KEYS } as const;

export function megaHoldTownLine(hint: MegaHoldHint, name: string): LogLine {
    return logLine(hint.waits ? MEGA_WAITING_TOWN_KEY : HOLD_TOWN_KEYS[hint.words][hint.kind], { name, stone: hint.stone, species: hint.species });
}

/** A roster entry as the hold hint reads it (`species`, not `speciesName`). */
export function megaHoldHintForEntry(
    entry: { readonly species: string; readonly moves?: readonly string[] } | undefined,
    stoneId: string,
): MegaHoldHint | null {
    return entry ? megaHoldHint({ speciesName: entry.species, moves: entry.moves }, stoneId) : null;
}
