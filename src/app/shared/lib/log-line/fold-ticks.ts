import type { TurnMessage } from '../../types/turn-message';
import type { LogLine } from './log-line-model';

/**
 * Folding a wild Pokémon's repeated damage ticks (doc 69 §5.3, owner
 * 2026-12-24): while nothing but such ticks is logged, each beat of the same
 * burn or poison on the same foe adds to that foe's first row ("×3") rather
 * than taking a row of its own. Which lines may fold is the engine's call
 * (`foe-tick-lines.ts` sets `tickOf`); every other line ends the run.
 *
 * The store keeps every line as it was logged. Only what shows or keeps a
 * bounded number of them folds: the log panel, the defeat page and the last
 * expedition's log, and the reader that says new lines aloud.
 */
export interface FoldedLine {
    /** The run's first line: its place in the log, and its turn. */
    readonly message: TurnMessage;
    /** How many lines this row stands for, itself included. */
    readonly times: number;
}

/** What two ticks share to be one row: the foe, the sentence and its numbers. Null for a line that never folds. */
function tickRow(line: LogLine): string | null {
    return line.tickOf === undefined ? null : JSON.stringify([line.tickOf, line.key, line.params]);
}

/** The log's rows, oldest first. */
export function foldTicks(messages: readonly TurnMessage[]): FoldedLine[] {
    const rows: FoldedLine[] = [];
    /** Where each tick of the run being read has its row. */
    const run = new Map<string, number>();
    for (const message of messages) {
        const row = tickRow(message);
        if (row === null) {
            run.clear();
        } else {
            const at = run.get(row);
            if (at !== undefined) {
                rows[at] = { message: rows[at].message, times: rows[at].times + 1 };
                continue;
            }
            run.set(row, rows.length);
        }
        rows.push({ message, times: 1 });
    }
    return rows;
}

/** True when the line at `index` only adds to the count of an earlier row. */
export function repeatsTick(messages: readonly TurnMessage[], index: number): boolean {
    const row = tickRow(messages[index]);
    if (row === null) return false;
    for (let i = index - 1; i >= 0; i--) {
        const earlier = tickRow(messages[i]);
        if (earlier === null) return false;
        if (earlier === row) return true;
    }
    return false;
}

/** Copies of the rows as lines of their own, for a log kept after its run. */
export function foldedMessages(messages: readonly TurnMessage[]): TurnMessage[] {
    return foldTicks(messages).map(({ message, times }) => (times > 1 ? { ...message, times } : { ...message }));
}

/** What follows a folded row's sentence, as the log already counts items ("Apple ×2"); empty for one line. */
export function timesSuffix(times: number | undefined): string {
    return times !== undefined && times > 1 ? ` ×${times}` : '';
}
