import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';
import { NOTE_AWAY, NOTE_WAITING, type MoveWaitNote } from './protocol';

/**
 * What the chat says while a Pit party waits for a move decision (doc 97
 * §5.2), on a floor and at the gate alike. Each client writes it for itself,
 * in its own language, so none of it is sent as text.
 */

/** Every key here starts with this: the log reads them aloud (`logLineSpoken`). */
export const MOVE_WAIT_KEY = 'dungeon.log.party.move-wait';

/** The party waits for these players: all of them in one line. */
export function partyWaitLine(names: readonly [string | LogLine, ...(string | LogLine)[]]): LogLine {
    return logLine(MOVE_WAIT_KEY, { name: names.reduce((a, b) => logLine(`${MOVE_WAIT_KEY}-names`, { a, b })) });
}

/** A choosing player's note, as the others read it. */
export function partyNoteLine(note: MoveWaitNote, name: string | LogLine): LogLine {
    if (note === NOTE_WAITING) return partyWaitLine([name]);
    return note === NOTE_AWAY
        ? logLine(`${MOVE_WAIT_KEY}-closed`, { name })
        : logLine(`${MOVE_WAIT_KEY}-left`, { name, seconds: note });
}

/** The same note, as the choosing player reads it. */
export function ownNoteLine(note: MoveWaitNote): LogLine {
    if (note === NOTE_WAITING) return logLine(`${MOVE_WAIT_KEY}-self`);
    return note === NOTE_AWAY
        ? logLine(`${MOVE_WAIT_KEY}-closed-self`)
        : logLine(`${MOVE_WAIT_KEY}-left-self`, { seconds: note });
}
