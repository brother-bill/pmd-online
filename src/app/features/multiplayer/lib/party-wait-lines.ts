import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { NOTE_AWAY, NOTE_WAITING, type MoveWaitNote } from './protocol';

/**
 * What the chat says while a Pit party waits for a move decision (doc 97
 * §5.2), on a floor and at the gate alike, or for an open restock (doc 104
 * §8). Each client writes it for itself, in its own language, so none of it
 * is sent as text.
 */
const MOVE_WAIT_KEY = 'dungeon.log.party.move-wait';
const RESTOCK_WAIT_KEY = 'dungeon.log.party.restock-wait';

/** Is this one of the wait's lines? The log reads them all aloud (`logLineSpoken`). */
export function isPartyWaitLine(line: LogLine): boolean {
    return line.key.startsWith(MOVE_WAIT_KEY) || line.key.startsWith(RESTOCK_WAIT_KEY);
}

const waitKey = (restock: boolean): string => (restock ? RESTOCK_WAIT_KEY : MOVE_WAIT_KEY);

/** The party waits for these players: all of them in one line. */
export function partyWaitLine(names: readonly [string | LogLine, ...(string | LogLine)[]], restock = false): LogLine {
    return logLine(waitKey(restock), { name: names.reduce((a, b) => logLine(`${MOVE_WAIT_KEY}-names`, { a, b })) });
}

/** A choosing player's note, as the others read it. */
export function partyNoteLine(note: MoveWaitNote, name: string | LogLine, restock = false): LogLine {
    if (note === NOTE_WAITING) return partyWaitLine([name], restock);
    return note === NOTE_AWAY
        ? logLine(`${waitKey(restock)}-closed`, { name })
        : logLine(`${waitKey(restock)}-left`, { name, seconds: note });
}

/** The same note, as the choosing player reads it. */
export function ownNoteLine(note: MoveWaitNote, restock = false): LogLine {
    if (note === NOTE_WAITING) return logLine(`${waitKey(restock)}-self`);
    return note === NOTE_AWAY
        ? logLine(`${waitKey(restock)}-closed-self`)
        : logLine(`${waitKey(restock)}-left-self`, { seconds: note });
}
