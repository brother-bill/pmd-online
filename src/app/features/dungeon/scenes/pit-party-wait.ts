import { BALANCE } from '../../../shared/config/balance.config';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import { MoveWaitClock } from '../../multiplayer/lib/move-wait-clock';
import { ownNoteLine, partyNoteLine, partyWaitLine } from '../../multiplayer/lib/party-wait-lines';
import { NOTE_AWAY, NOTE_WAITING, type MoveWaitNote } from '../../multiplayer/lib/protocol';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';

/** What the wait needs of the scene. */
export interface PitPartyWaitHost {
    readonly sync: Pick<
        FloorSyncService,
        'partyExit' | 'peerRestocks' | 'partyLeavesTogether' | 'dropsActions' | 'setMoveDecision' | 'askToLeave' | 'noteMoveWait'
    >;
    /** A Pit run with the party's session live: the only place the rule holds. */
    applies(): boolean;
    selfId(): string;
    /** A teammate's team name, or a stand-in for one with no presence. */
    nameOf(peerId: string): string | LogLine;
    say(line: LogLine): void;
    /** The same, in the dialog a move is being chosen in; null once nobody waits for us. */
    showChooser(line: LogLine | null): void;
    /** How long ago this player last pressed or touched anything. */
    idleMs(): number;
    /** The whole party goes now, by the stairs `secret` names (0 the exit, else a `DETOUR_WIRE_CODE`). */
    leave(secret: number): void;
}

/**
 * The party cannot leave a Pit floor while one of its players has a move
 * decision open (doc 97 §5.1 to §5.3): the scene's half. `FloorSyncService`
 * owns the shared flags and the host's word; this one knows which decisions
 * are open on THIS screen, says who is being waited on, and tells the scene
 * when to go.
 *
 * - `decide` wraps every such decision: Electivire's counter, the question
 *   of which move to forget, and Kangaskhan's restock (doc 104 §8), which is
 *   no move but holds the party the same way in words of its own.
 * - `hold` takes over from the stairs vote once its countdown is over (or
 *   everybody is ready). From there the party leaves on the host's one
 *   ordered word, given the moment nobody is deciding, so everybody goes or
 *   nobody does, with no second countdown.
 *
 * A player who is there has no time limit. One who is away does (owner
 * 2026-12-22): with the party waiting and no input from them for
 * `BALANCE.partyLeave.idleCloseMs`, their own client takes the question away
 * unanswered, which costs nothing. `MoveWaitClock` counts it and says when
 * everybody is told.
 *
 * The other clock is for a host that has stopped answering while NOBODY is
 * deciding (`BALANCE.partyLeave.wordTimeoutMs`): this client then leaves by itself,
 * as every client did before the wait existed. A host on such an older build
 * never gives the word, so `hold` declines and the vote ends as it used to.
 */
export class PitPartyWait {
    /** The decisions open on this screen, and how to take each away. */
    private readonly open = new Map<symbol, { readonly withdraw: () => void; readonly restock: boolean }>();
    /** Players this wait has named already: once each, never on a timer. */
    private readonly named = new Set<string>();
    /** The stairs our own finished vote was for, while we wait for the word. */
    private asked: number | null = null;
    /** Since when nobody has been deciding, for `wordTimeoutMs`. */
    private quietSince = 0;
    private gone = false;
    private poll: ReturnType<typeof setInterval> | undefined;
    private settling: ReturnType<typeof setTimeout> | undefined;

    /** Our own time away, while the party waits for us. */
    private readonly clock: MoveWaitClock;
    /** When our choice was closed for us, until the decision it belonged to is over. */
    private closedAt: number | null = null;

    constructor(private readonly host: PitPartyWaitHost) {
        this.clock = new MoveWaitClock(() => host.idleMs());
    }

    /**
     * A move decision, from its first moment to its answer. `withdraw` takes
     * it away unanswered, which must cost nothing: the party has left.
     * `restock`: what is being decided is Kangaskhan's restock.
     */
    async decide<T>(ask: () => Promise<T>, withdraw: () => void, restock = false): Promise<T> {
        const decision = Symbol('move decision');
        this.open.set(decision, { withdraw, restock });
        clearTimeout(this.settling);
        this.settling = undefined;
        this.host.sync.setMoveDecision(true, this.restocking());
        this.review();
        try {
            const answer = ask();
            // The next question of one level-up, and still nobody there.
            if (this.closedAt !== null && this.host.idleMs() > Date.now() - this.closedAt) withdraw();
            return await answer;
        } finally {
            this.open.delete(decision);
            if (this.open.size === 0) {
                this.host.showChooser(null);
                this.settle();
            }
        }
    }

    /** Is all that is open here Kangaskhan's restock? */
    private restocking(): boolean {
        return this.open.size > 0 && [...this.open.values()].every(({ restock }) => restock);
    }

    /** Is the party's vote over here, and the word not in yet? */
    holding(): boolean {
        return this.asked !== null;
    }

    /** Whose open choices the party waits for now, a line for each kind: none until the vote is over. */
    waitingFor(): LogLine[] {
        if (!this.holding()) return [];
        const self = this.host.selfId();
        return this.lines(this.host.sync.partyExit().deciding.filter(peerId => peerId !== self));
    }

    /**
     * Our copy of the stairs vote is over. True: the wait owns the
     * departure and calls `leave`. False: the rule does not hold here, or
     * the host is a build that knows nothing of it, and the caller leaves.
     */
    hold(secret: number): boolean {
        if (this.asked !== null) return true;
        if (!this.host.applies() || !this.host.sync.partyLeavesTogether()) return false;
        this.asked = secret;
        this.quietSince = Date.now();
        this.host.sync.askToLeave(secret);
        this.review();
        return true;
    }

    /** Something about the party's departure changed, or may have: say who we wait for, or go. */
    review(): void {
        if (this.gone || !this.host.applies()) {
            this.clock.stop();
            // The session ended under the wait: nobody is left to ask.
            if (!this.gone && this.asked !== null && this.open.size === 0) this.go(this.asked);
            return;
        }
        const { deciding, leave } = this.host.sync.partyExit();
        if (leave?.go) return this.go(leave.secret);
        if (this.asked === null && !leave) return;
        this.poll ??= setInterval(() => this.review(), BALANCE.partyLeave.decisionSettleMs);

        const others = deciding.filter(peerId => peerId !== this.host.selfId());
        const own = this.open.size > 0;
        this.name(others, own);
        if (own) this.watchSelf();
        else this.clock.stop();
        if (this.asked === null) return;
        // A host that turned out to be an older build (it took over mid-wait)
        // gives no word, and a floor out of step hears none.
        if (!this.host.sync.partyLeavesTogether()) return this.go(this.asked);
        const now = Date.now();
        if (own || others.length > 0 || this.settling !== undefined || this.host.sync.dropsActions()) {
            this.quietSince = now;
        } else if (now - this.quietSince >= BALANCE.partyLeave.wordTimeoutMs) {
            this.go(this.asked);
        }
    }

    /** A teammate's note about the decision the party waits for (`MoveWaitClock`). */
    hear(peerId: string, note: MoveWaitNote): void {
        if (this.gone || !this.host.applies()) return;
        this.named.add(peerId);
        this.host.say(partyNoteLine(note, this.host.nameOf(peerId), this.host.sync.peerRestocks(peerId)));
    }

    /** The party waits for us: tell everybody how it stands, and close the choice if nobody is here. */
    private watchSelf(): void {
        const now = Date.now();
        this.clock.start(now);
        const note = this.clock.tick(now);
        if (note === null) return;
        this.sayOwn(note);
        this.host.sync.noteMoveWait(note);
        if (note !== NOTE_AWAY) return;
        this.closedAt = now;
        this.withdrawAll();
    }

    private sayOwn(note: MoveWaitNote): void {
        const line = ownNoteLine(note, this.restocking());
        this.host.say(line);
        this.host.showChooser(line);
    }

    /** The party left: whatever is still being asked here goes, unanswered. */
    withdrawAll(): void {
        for (const { withdraw } of [...this.open.values()]) withdraw();
    }

    /** A floor's shared state was started: it knows nothing of a decision already open. */
    floorStarted(): void {
        if (this.open.size > 0) this.host.sync.setMoveDecision(true, this.restocking());
    }

    /** The floor is going, or this build of it (`sameFloor`: a decision open on it stays open). */
    stop(sameFloor = false): void {
        clearInterval(this.poll);
        clearTimeout(this.settling);
        this.poll = undefined;
        this.settling = undefined;
        this.asked = null;
        this.gone = false;
        this.closedAt = null;
        this.clock.stop();
        this.host.showChooser(null);
        this.named.clear();
        if (!sameFloor) this.open.clear();
    }

    private settle(): void {
        clearTimeout(this.settling);
        this.settling = setTimeout(() => {
            this.settling = undefined;
            this.closedAt = null;
            this.host.sync.setMoveDecision(false);
            this.review();
        }, BALANCE.partyLeave.decisionSettleMs);
    }

    private go(secret: number): void {
        this.gone = true;
        clearInterval(this.poll);
        this.poll = undefined;
        this.host.leave(secret);
    }

    private name(others: readonly string[], own: boolean): void {
        const news = others.filter(peerId => !this.named.has(peerId));
        const self = this.host.selfId();
        const ownNews = own && !this.named.has(self);
        for (const peerId of news) this.named.add(peerId);
        if (ownNews) this.named.add(self);
        if (ownNews) this.sayOwn(NOTE_WAITING);
        for (const line of this.lines(news)) this.host.say(line);
    }

    /** "Waiting for ...", with those choosing a move and those restocking in a line each. */
    private lines(peerIds: readonly string[]): LogLine[] {
        return [false, true].flatMap(restock => {
            const [first, ...rest] = peerIds
                .filter(peerId => this.host.sync.peerRestocks(peerId) === restock)
                .map(peerId => this.host.nameOf(peerId));
            return first === undefined ? [] : [partyWaitLine([first, ...rest], restock)];
        });
    }
}
