import type { PmdSaveBlob } from '@singularity/pmd-contracts';
import { normalizeIqSkillsOff } from '../../../shared/lib/pokemon-data';
import { isSpotSeed } from '../../../shared/lib/sprites/spot-seed';
import { ownDexNo } from '../../../shared/lib/roster/roster-dex-no';
import type { PmdRosterEntry } from '../database/database.service';

/**
 * A roster entry from the wire (a save blob's, a server row's) as the local
 * `pmdRoster` collection stores it.
 *
 * One refused row would stop an import halfway, so what the contract takes and
 * this save's schema does not is mended here. A `spotSeed` of 0 (the schema
 * has 1..0xFFFFFFFF) is left off, and the Spinda derives its own
 * (`spotSeedOf`). `iqSkillsOff`, which the contract lets be longer in names
 * and in letters, keeps the names the IQ table has (`normalizeIqSkillsOff`).
 * A dex number of 0, which older builds saved for a species with no sprite,
 * becomes the species' own (`ownDexNo`).
 */
export function rosterEntryDoc(entry: PmdSaveBlob['roster'][number]): PmdRosterEntry {
    const { spotSeed, iqSkillsOff, ...rest } = entry;
    return {
        ...rest,
        dexNo: ownDexNo(entry),
        heldItem: entry.heldItem ?? null,
        ...(isSpotSeed(spotSeed) ? { spotSeed } : {}),
        ...(iqSkillsOff ? { iqSkillsOff: normalizeIqSkillsOff(iqSkillsOff) } : {}),
    } as PmdRosterEntry;
}

/** A moveset and its links, as a document or as a plain entry. */
export interface LinkedMoves {
    readonly moves: readonly string[];
    readonly moveLinks?: readonly boolean[];
}

/**
 * `entry` as the contract takes it. A link list longer than the moves have
 * gaps means nothing past them (`normalizeMoveLinks`), but the contract takes
 * three links at most, and one refused entry refuses the whole save.
 */
export function rosterEntryForWire<Entry extends LinkedMoves>(entry: Entry): Entry {
    const gaps = Math.max(0, entry.moves.length - 1);
    return entry.moveLinks && entry.moveLinks.length > gaps ? { ...entry, moveLinks: entry.moveLinks.slice(0, gaps) } : entry;
}

/**
 * What this device knows of a Pokémon that an entry off the wire may not say.
 *
 * `quizNature` is on no entry: `PmdRosterEntrySchema` does not declare it.
 * Move links and switched-off IQ skills are on the entry since 2026-12-24,
 * and there **absent means unknown**: whoever wrote it was a build from
 * before that, or the player never touched them. A build that knows them says
 * "none" out loud, as links that are all false and as an empty `iqSkillsOff`
 * (`SaveService.setIqSkillOn`).
 */
export type RosterLocalRow = Pick<PmdRosterEntry, 'id' | 'quizNature'> & Partial<Pick<PmdRosterEntry, 'moves' | 'moveLinks' | 'iqSkillsOff'>>;

/** What `entry` holds that no save blob carries, or null when there is none. */
export function rosterLocalRow({ id, quizNature }: PmdRosterEntry): RosterLocalRow | null {
    return quizNature ? { id, quizNature } : null;
}

type FilledFields = Pick<PmdRosterEntry, 'moves' | 'moveLinks' | 'iqSkillsOff' | 'quizNature'>;

/**
 * `doc`, which came off the wire, with what it leaves out and this device
 * knows of the same Pokémon (`local`). Whatever `doc` does say wins. Without
 * this every restore, and every read of this device's own change back from
 * the server, unlinked its moves (player report 2026-12-24).
 *
 * A link joins two moves, and the moves may have changed elsewhere: it stays
 * where the same two still stand one under the other.
 */
export function withRosterLocal<Doc extends FilledFields>(doc: Doc, local: Omit<RosterLocalRow, 'id'> | undefined): Doc {
    if (!local) return doc;
    const { moves = [], moveLinks, iqSkillsOff, quizNature } = local;
    const linked = (first: string, second: string) =>
        moveLinks?.some((on, gap) => on && moves[gap] === first && moves[gap + 1] === second) === true;
    return {
        ...(moveLinks ? { moveLinks: doc.moves.slice(1).map((move, gap) => linked(doc.moves[gap]!, move)) } : {}),
        ...(iqSkillsOff ? { iqSkillsOff: [...iqSkillsOff] } : {}),
        ...(quizNature ? { quizNature } : {}),
        ...doc,
    };
}

/**
 * Did `withRosterLocal` add to `doc` something the contract carries and
 * `arrived` left out? Then the server does not have it, and has to hear it.
 */
export function filledIn(
    arrived: Pick<PmdRosterEntry, 'moveLinks' | 'iqSkillsOff'>,
    doc: Pick<PmdRosterEntry, 'moveLinks' | 'iqSkillsOff'>,
): boolean {
    return (!arrived.moveLinks && !!doc.moveLinks) || (!arrived.iqSkillsOff && !!doc.iqSkillsOff);
}
