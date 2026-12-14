/**
 * The Team Log's "In your own words" (doc 68 §3.4, doc 70 §14 item 13,
 * doc 71 §15 item 12): what the hero said at each vow, and what they kept,
 * read back off the save in the words the prompt showed.
 *
 * Pure: no Angular. The director hands it the save's choices and beats
 * (`spine.` already stripped, as `StorySnapshot` carries them).
 */
import { VOW_TABLE, type VowTableRow } from '../config/vows.config';

/** What the vow log reads from the save. */
export interface VowLogSave {
    readonly choices: Readonly<Record<string, unknown>>;
    readonly beats: ReadonlySet<string>;
}

/** One row of the section: its heading and the answer's own label, as keys. */
export interface VowLogRow {
    /** The vow's choice id, or `kept`. */
    readonly id: string;
    readonly headingKey: string;
    readonly answerKey: string;
}

function rowFor(row: VowTableRow, save: VowLogSave): VowLogRow | null {
    if (row.kind === 'kept') {
        return save.beats.has(row.beat) ? { id: row.id, headingKey: row.headingKey, answerKey: row.answerKey } : null;
    }
    const answer = save.choices[row.id];
    // A vow never answered is not listed, and neither is an answer the
    // prompt no longer offers: a save is as untrusted as a peer.
    if (typeof answer !== 'string' || !Object.hasOwn(row.answerKeys, answer)) return null;
    return { id: row.id, headingKey: row.headingKey, answerKey: row.answerKeys[answer]! };
}

/** The rows to show, in story order (`VOW_TABLE`); empty when the hero has said nothing yet. */
export function vowLogRows(save: VowLogSave, table: readonly VowTableRow[] = VOW_TABLE): VowLogRow[] {
    return table.flatMap(row => {
        const shown = rowFor(row, save);
        return shown ? [shown] : [];
    });
}

/** The section as the director hands it to the Team Log: the rows, and the Partner's name for `{{partner}}`. */
export interface VowLog {
    readonly rows: readonly VowLogRow[];
    /** The Partner fielded now (`StoryCast.current`), or null on a save with no cast yet. */
    readonly partner: string | null;
}

/** Nothing said yet: what the Team Log shows before the read answers, or when it fails. */
export const EMPTY_VOW_LOG: VowLog = { rows: [], partner: null };
