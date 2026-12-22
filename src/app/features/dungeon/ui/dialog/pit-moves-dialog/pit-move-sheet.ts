import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import { PIT_ENTRY_LEVEL } from '../../../../../shared/config/pit-config';
import { MAX_MOVES } from '../../../../../shared/types/pokemon';
import { relearnableMoves } from '../../../lib/progression';
import { readPitMovePick } from '../../../lib/progression/pit-move-picks';
import { moveId, pickedPitMoves, pitCopyOf } from '../../../lib/progression/run-copy';
import { getDefaultMoveset } from '../../../lib/turn-system/entity-stats-factory';

/**
 * What the Pit move picker (doc 97 §4) shows for one team member. Read
 * through `pitCopyOf`, the rule the run itself enters by, so the screen
 * cannot promise a set the copy does not get.
 */
export interface PitMoveSheet {
    /** What the species can know by `PIT_ENTRY_LEVEL`, in learn order: the moves on offer. */
    readonly learnable: readonly string[];
    /** The moves the copy enters with when nothing is picked. */
    readonly usual: readonly string[];
    /** The pick on this device, or null when there is none the copy could use. */
    readonly pick: readonly string[] | null;
}

export async function pitMoveSheet(
    entry: PmdRosterEntry,
    stored: readonly string[] | null = readPitMovePick(entry.id),
): Promise<PitMoveSheet> {
    const [learnable, copy] = await Promise.all([
        relearnableMoves(entry.species, PIT_ENTRY_LEVEL),
        pitCopyOf(entry, undefined, getDefaultMoveset, PIT_ENTRY_LEVEL, relearnableMoves, () => null),
    ]);
    return { learnable, usual: copy.moves, pick: pickedPitMoves(stored, learnable) };
}

/** Four or fewer moves to know: there is nothing to choose between. */
export function hasPitMoveChoice(sheet: PitMoveSheet): boolean {
    return sheet.learnable.length > MAX_MOVES;
}

/** The moves the copy enters the Pit with as things stand. */
export function enteringPitMoves(sheet: PitMoveSheet): readonly string[] {
    return sheet.pick ?? sheet.usual;
}

/** What the list opens with chosen: those moves, as the list spells them. */
export function openingPitDraft(sheet: PitMoveSheet): readonly string[] {
    const byId = new Map(sheet.learnable.map(move => [moveId(move), move]));
    return enteringPitMoves(sheet).flatMap(move => byId.get(moveId(move)) ?? []);
}

/**
 * One press on a move: off when it was chosen, else on in the next slot.
 * Null when that would be a fifth move, so the caller can say why not.
 */
export function togglePitMove(draft: readonly string[], move: string): readonly string[] | null {
    if (draft.includes(move)) return draft.filter(chosen => chosen !== move);
    return draft.length >= MAX_MOVES ? null : [...draft, move];
}
