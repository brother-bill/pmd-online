/**
 * How often our presence goes on the wire (launch-day connection reports,
 * 2026-12-02).
 *
 * Presence is replaceable state: only the latest record means anything. The
 * scenes push it every tick (50 ms in town, 100 ms on a floor), and every
 * push used to be a send, unchanged or not, into the party's ONE ordered,
 * reliable data channel per peer (Trystero 0.26 opens exactly one, and its
 * options cannot make it unordered). An intent or a snapshot sent after them
 * waited behind every one: a report with a 44 ms ICE round trip measured a
 * 385 ms game ping, and the peer's presences arrived eight at once together
 * with the intents queued behind them.
 *
 * So a change asks for a send, and the pacer sends the LATEST record at
 * most once per `minGapMs`: at once when the gap has passed, else once at
 * its end. An unchanged record asks for nothing; the slow heartbeat
 * (`partyPresenceIntervalMs`) keeps it alive. `retry` is for a send that
 * had to skip a backed-up peer: one more send at the end of the gap.
 */
export interface PresencePacerClock {
    now(): number;
    setTimeout(run: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
}

const SYSTEM_CLOCK: PresencePacerClock = {
    now: () => Date.now(),
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class PresencePacer {
    private lastSentAt = Number.NEGATIVE_INFINITY;
    private trailing: unknown = null;

    constructor(
        private readonly minGapMs: number,
        private readonly send: () => void,
        private readonly clock: PresencePacerClock = SYSTEM_CLOCK,
    ) {}

    /** Our record changed: send it now, or once when the gap ends. */
    request(): void {
        if (this.trailing !== null) return;
        const wait = this.lastSentAt + this.minGapMs - this.clock.now();
        if (wait <= 0) {
            this.fire();
            return;
        }
        this.trailing = this.clock.setTimeout(() => {
            this.trailing = null;
            this.fire();
        }, wait);
    }

    /** A send went out on its own (the heartbeat, a newcomer's welcome): restart the gap. */
    noteSent(): void {
        this.lastSentAt = this.clock.now();
    }

    /** Some peer was skipped as backed up: try once more when the gap ends. */
    retry(): void {
        this.request();
    }

    /** Is a trailing send waiting? */
    pending(): boolean {
        return this.trailing !== null;
    }

    stop(): void {
        if (this.trailing !== null) this.clock.clearTimeout(this.trailing);
        this.trailing = null;
        this.lastSentAt = Number.NEGATIVE_INFINITY;
    }

    private fire(): void {
        this.lastSentAt = this.clock.now();
        this.send();
    }
}

/**
 * Which peers can take a replaceable send now: those whose data channel's
 * unsent backlog is at or under `maxBytes`. A peer whose backlog cannot be
 * read (no channel recorded yet, a test transport) counts as clear, so
 * nothing is ever withheld on a guess. `skipped` counts the rest.
 */
export function peersWithRoom(
    peers: Readonly<Record<string, unknown>>,
    backlogOf: (connection: unknown) => number | null,
    maxBytes: number,
): { clear: string[]; skipped: string[] } {
    const clear: string[] = [];
    const skipped: string[] = [];
    for (const [peerId, connection] of Object.entries(peers)) {
        const backlog = backlogOf(connection);
        if (backlog !== null && backlog > maxBytes) skipped.push(peerId);
        else clear.push(peerId);
    }
    return { clear, skipped };
}
