import { megaEligibility, megaFormeByStone } from '../../../shared/lib/pokemon-data';
import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';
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
 *
 * Only the leader Mega Evolves (owner ruling), so only the leader is read.
 */
export type MegaHintKind = 'ready' | 'wrong-stone';

/** The leader as the hint reads it (a `DungeonEntity` fits). */
export interface MegaHintLeader {
    readonly speciesName: string;
    /** The player's own name for it; the hint's words read `entityName`. */
    readonly nickname?: string;
    readonly heldItem?: string | null;
    readonly moves: readonly string[];
    readonly megaForme?: string;
}

export interface MegaHint {
    readonly kind: MegaHintKind;
    readonly line: LogLine;
}

export const MEGA_HINT_KEYS: Readonly<Record<MegaHintKind, string>> = {
    ready: 'dungeon.log.floor.mega-ready',
    'wrong-stone': 'dungeon.log.floor.mega-wrong-stone',
};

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
    if (megaEligibility(leader.speciesName, leader.heldItem, leader.moves)) {
        return shown.has('ready') ? null : { kind: 'ready', line: logLine(MEGA_HINT_KEYS.ready, { name }) };
    }
    const stoneFor = megaFormeByStone(leader.heldItem);
    if (!stoneFor || shown.has('wrong-stone')) return null;
    return {
        kind: 'wrong-stone',
        line: logLine(MEGA_HINT_KEYS['wrong-stone'], {
            name,
            stone: stoneFor.stoneName,
            species: stoneFor.baseSpecies,
        }),
    };
}
