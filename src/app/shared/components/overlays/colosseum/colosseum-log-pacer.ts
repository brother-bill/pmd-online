import type { ColosseumEvent } from '../../../lib/colosseum/colosseum-types';
import { TURN_START_CUE, logCue, type ColosseumLogLine, type CuedLogLine, type LogCue } from './colosseum-log.model';

/**
 * Lets a turn's log lines out as the field shows them (owner 2026-10-27:
 * "the battle log isn't updating all that quickly in real time"). Before,
 * the whole turn landed in the log when the turn finished playing, so at 1x
 * a line could trail its hit by seconds.
 *
 * The scene hands it each turn's cued lines (`LogWriter.turnCued`) as the
 * turn starts, and the presenter's own timeline says when each piece of
 * that turn is on screen (`PlayHooks.onShown`: a strike's hit frame, each
 * target's hit, a faint, a tick). So a line keeps pace with its blow at
 * every speed, and a paused bout holds its lines too, with no clock here.
 *
 * Lines go out in the order their moments come, which inside one wave is
 * the order the blows land (a punch before a projectile thrown alongside
 * it). Whatever no moment claimed (a fighter the presenter never staged)
 * goes out, in written order, when the turn ends.
 */
export class LogPacer {
    private held: CuedLogLine[] = [];
    private readonly index = new Map<ColosseumEvent, number>();

    constructor(private readonly release: (lines: readonly ColosseumLogLine[]) => void) {}

    /** A turn starts playing: hold its lines, and let its header out now. */
    begin(events: readonly ColosseumEvent[], lines: readonly CuedLogLine[]): void {
        this.end();
        this.index.clear();
        events.forEach((e, i) => this.index.set(e, i));
        this.held = [...lines];
        this.cue(TURN_START_CUE);
    }

    /** The presenter showed `event` of this turn, or hit `hit` of that strike. */
    shown(event: ColosseumEvent, hit?: number): void {
        const i = this.index.get(event);
        if (i !== undefined) this.cue(logCue(i, hit));
    }

    /** The turn has played (or the bout stopped): out with the rest. */
    end(): void {
        if (this.held.length === 0) return;
        const rest = this.held.map(c => c.line);
        this.held = [];
        this.release(rest);
    }

    /** Lines still waiting for their moment. */
    get pending(): number {
        return this.held.length;
    }

    private cue(key: LogCue): void {
        const out = this.held.filter(c => c.cue === key);
        if (out.length === 0) return;
        this.held = this.held.filter(c => c.cue !== key);
        this.release(out.map(c => c.line));
    }
}
