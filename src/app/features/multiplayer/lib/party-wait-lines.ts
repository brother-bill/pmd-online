import { logLine, type LogLine } from '../../../shared/lib/log-line/log-line';

/**
 * What the chat says while a Pit party waits for a move decision (doc 97
 * §5.2), on a floor and at the gate alike: the players waited on in one line,
 * and a line of its own for the player who is one of them. Each client writes
 * it for itself, in its own language, so none of it is sent.
 */
export function partyWaitLines(names: readonly (string | LogLine)[], own: boolean): LogLine[] {
    const lines: LogLine[] = [];
    if (own) lines.push(logLine('dungeon.log.party.move-wait-self'));
    if (names.length > 0) {
        const name = names.reduce((a, b) => logLine('dungeon.log.party.move-wait-names', { a, b }));
        lines.push(logLine('dungeon.log.party.move-wait', { name }));
    }
    return lines;
}
