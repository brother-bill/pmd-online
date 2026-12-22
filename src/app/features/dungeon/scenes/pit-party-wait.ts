import { BALANCE } from '../../../shared/config/balance.config';
import type { LogLine } from '../../../shared/lib/log-line/log-line';
import { partyWaitLines } from '../../multiplayer/lib/party-wait-lines';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';

/** What the wait needs of the scene. */
export interface PitPartyWaitHost {
    readonly sync: Pick<
        FloorSyncService,
        'partyExit' | 'partyLeavesTogether' | 'dropsActions' | 'setMoveDecision' | 'askToLeave'
    >;
    /** A Pit run with the party's session live: the only place the rule holds. */
    applies(): boolean;
    selfId(): string;
    /** A teammate's team name, or a stand-in for one with no presence. */
    nameOf(peerId: string): string | LogLine;
    say(line: LogLine): void;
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
 * - `decide` wraps every such decision: Electivire's counter and the
 *   question of which move to forget.
 * - `hold` takes over from the stairs vote once its countdown is over (or
 *   everybody is ready). From there the party leaves on the host's one
 *   ordered word, given the moment nobody is deciding, so everybody goes or
 *   nobody does, with no second countdown.
 *
 * There is no time limit on a decision. The only clock here is for a host
 * that has stopped answering while NOBODY is deciding
 * (`BALANCE.partyLeave.wordTimeoutMs`): this client then leaves by itself,
 * as every client did before the wait existed. A host on such an older build
 * never gives the word, so `hold` declines and the vote ends as it used to.
 */
export class PitPartyWait {
    /** The decisions open on this screen, and how to take each away. */
    private readonly open = new Map<symbol, () => void>();
    /** Players this wait has named already: once each, never on a timer. */
    private readonly named = new Set<string>();
    /** The stairs our own finished vote was for, while we wait for the word. */
    private asked: number | null = null;
    /** Since when nobody has been deciding, for `wordTimeoutMs`. */
    private quietSince = 0;
    private gone = false;
    private poll: ReturnType<typeof setInterval> | undefined;
    private settling: ReturnType<typeof setTimeout> | undefined;

    constructor(private readonly host: PitPartyWaitHost) {}

    /**
     * A move decision, from its first moment to its answer. `withdraw` takes
     * it away unanswered, which must cost nothing: the party has left.
     */
    async decide<T>(ask: () => Promise<T>, withdraw: () => void): Promise<T> {
        const decision = Symbol('move decision');
        this.open.set(decision, withdraw);
        clearTimeout(this.settling);
        this.settling = undefined;
        this.host.sync.setMoveDecision(true);
        this.review();
        try {
            return await ask();
        } finally {
            this.open.delete(decision);
            if (this.open.size === 0) this.settle();
        }
    }

    /** Is the party's vote over here, and the word not in yet? */
    holding(): boolean {
        return this.asked !== null;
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
        this.poll = setInterval(() => this.review(), BALANCE.partyLeave.decisionSettleMs);
        this.host.sync.askToLeave(secret);
        this.review();
        return true;
    }

    /** Something about the party's departure changed, or may have: say who we wait for, or go. */
    review(): void {
        if (this.gone || !this.host.applies()) {
            // The session ended under the wait: nobody is left to ask.
            if (!this.gone && this.asked !== null && this.open.size === 0) this.go(this.asked);
            return;
        }
        const { deciding, leave } = this.host.sync.partyExit();
        if (leave?.go) return this.go(leave.secret);
        if (this.asked === null && !leave) return;

        const others = deciding.filter(peerId => peerId !== this.host.selfId());
        const own = this.open.size > 0;
        this.name(others, own);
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

    /** The party left: whatever is still being asked here goes, unanswered. */
    withdrawAll(): void {
        for (const withdraw of [...this.open.values()]) withdraw();
    }

    /** A floor's shared state was started: it knows nothing of a decision already open. */
    floorStarted(): void {
        if (this.open.size > 0) this.host.sync.setMoveDecision(true);
    }

    /** The floor is going, or this build of it (`sameFloor`: a decision open on it stays open). */
    stop(sameFloor = false): void {
        clearInterval(this.poll);
        clearTimeout(this.settling);
        this.poll = undefined;
        this.settling = undefined;
        this.asked = null;
        this.gone = false;
        this.named.clear();
        if (!sameFloor) this.open.clear();
    }

    private settle(): void {
        clearTimeout(this.settling);
        this.settling = setTimeout(() => {
            this.settling = undefined;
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
        for (const line of partyWaitLines(news.map(peerId => this.host.nameOf(peerId)), ownNews)) this.host.say(line);
    }
}
