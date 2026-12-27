import { BALANCE } from '../../../shared/config/balance.config';
import { PartyVoteCancelledError, type PartyVoteService } from '../../multiplayer/services/party-vote.service';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';

const YES = 'yes';
const NO = 'no';

/** This member's own reading of the shortcut at these stairs, by the rule every member shares. */
export interface OwnShortcut {
    /** False: this member may have none on this run at all (a dungeon never cleared, the switch off). */
    readonly mayHave: boolean;
    /** The floor it comes out on by our own rule, or null for no shortcut here. */
    readonly landing: number | null;
}

/** The question as this player sees it, held so it can be taken away. */
export interface ShortcutPartyQuestion {
    readonly ref: { close(): void };
    /** True is the only yes: a question closed any other way is a no. */
    readonly answer: Promise<boolean>;
}

/** What the question needs of the scene. */
export interface ShortcutPartyHost {
    readonly vote: Pick<PartyVoteService, 'run'>;
    readonly sync: Pick<FloorSyncService, 'partyExit' | 'partyLeavesTogether' | 'askToLeave' | 'currentHostId'>;
    /** The party's session is live. */
    active(): boolean;
    selfId(): string;
    runId(): string;
    floor(): number;
    /** The other members in this dungeon, on whichever floor. */
    members(): readonly string[];
    /** This player is down: asked nothing, and carried along (doc 105 §7). */
    down(): boolean;
    /** The ordinary stairs vote is open on this floor. */
    stairsVoteOpen(): boolean;
    own(): Promise<OwnShortcut>;
    ask(byPeerId: string, landing: number): ShortcutPartyQuestion;
    say(key: 'dungeon.log.party.shortcut-asked' | 'dungeon.log.party.shortcut-refused', params?: { seconds: number }): void;
    /** Not everybody wants it: the ordinary stairs vote opens. */
    takeStairs(): void;
    /** The whole party goes now, and comes out on `landing`. */
    leave(landing: number): void;
    /** This member's rule says something else than the party's. */
    disagrees(detail: { floor: number; landing: number; own: number | null }): void;
}

interface OpenQuestion {
    readonly floor: number;
    readonly landing: number;
    readonly abort: AbortController;
    /** Our ballot. The first one counts. */
    readonly choose: (yes: boolean) => void;
    /** Our own rule agrees, and the question is on this screen. */
    asking: ShortcutPartyQuestion | null;
}

/**
 * A shortcut in a party (doc 105 §7): everybody says yes, or the party takes
 * the ordinary stairs. The scene's half.
 *
 * - The player on the stairs `propose`s it. The question is a vote with
 *   `unanimous` set (`PartyVoteService`), its id naming the run, the floor and
 *   the landing floor, so the first yes tells every member what is asked
 *   (`hear`). No answer in time is a no.
 * - Each member holds the landing floor to its own rule first. One that works
 *   out another floor says no by itself, so nobody jumps, and it is reported.
 * - A member who is down says yes by itself: it is not asked, and it is
 *   carried along as by any stairs.
 * - All yes: the party leaves on the floor host's one ordered word with the
 *   landing floor on it, as it leaves a Pit floor (doc 97 §5.3), but waits for
 *   nobody's open move decision. A host that says nothing for
 *   `BALANCE.partyLeave.wordTimeoutMs` does not hold it: everybody has the
 *   same yes, so each then goes alone to the same floor.
 * - Any no: the ordinary stairs vote opens, and the party is not asked again
 *   on this floor.
 */
export class ShortcutParty {
    private question: OpenQuestion | null = null;
    /** Everybody said yes, and the word to leave is not in yet. */
    private agreed: { readonly landing: number; readonly since: number } | null = null;
    /** The run and floor where somebody said no. */
    private refusedOn: string | null = null;
    private gone = false;
    private poll: ReturnType<typeof setInterval> | undefined;

    constructor(private readonly host: ShortcutPartyHost) {}

    /** Is the party being asked, or leaving by its yes? */
    deciding(): boolean {
        return this.question !== null || this.agreed !== null;
    }

    /** May the party still be asked on this floor? */
    mayAsk(): boolean {
        return !this.deciding() && !this.gone && this.refusedOn !== this.here();
    }

    /** This player picked the shortcut at the stairs. */
    propose(landing: number): void {
        if (!this.mayAsk()) return;
        this.host.say('dungeon.log.party.shortcut-asked', { seconds: Math.round(BALANCE.partyVoteTimeoutMs / 1000) });
        this.open(landing, true).choose(true);
    }

    /** A teammate's yes to a question we do not have open: ours too, when it is about this floor. */
    hear(voteId: string, byPeerId: string): void {
        if (!this.host.active() || this.deciding() || this.gone) return;
        const landing = landingIn(voteId, this.here());
        if (landing === null || !this.host.members().includes(byPeerId)) return;
        void this.consider(this.open(landing, false), byPeerId);
    }

    /** Our leader went down: the question goes, and we go where the party goes. */
    wentDown(): void {
        const question = this.question;
        if (!question?.asking) return;
        question.choose(true);
        this.closeDialog(question);
    }

    /** Somebody opened the ordinary stairs vote: the party goes that way. */
    stairsTaken(): void {
        const question = this.question;
        if (!question) return;
        question.choose(false);
        this.closeDialog(question);
    }

    /** The party's word on leaving may have changed: go, if it is a shortcut's. */
    review(): void {
        if (this.gone) return;
        const { leave } = this.host.sync.partyExit();
        if (leave?.go && leave.landing !== undefined) return this.go(leave.landing);
        if (!this.agreed) return;
        const { landing, since } = this.agreed;
        const nobodyToSayIt = !this.host.active() || !this.host.sync.partyLeavesTogether();
        if (nobodyToSayIt || Date.now() - since >= BALANCE.partyLeave.wordTimeoutMs) return this.go(landing);
        this.poll ??= setInterval(() => this.review(), BALANCE.partyLeave.decisionSettleMs);
    }

    /** A floor's shared state was started, on the same floor too: it knows nothing of a yes already given. */
    floorStarted(): void {
        if (this.agreed) this.host.sync.askToLeave(0, this.agreed.landing);
    }

    /** The floor is going, or this build of it (`sameFloor`: what is asked on it stays asked). */
    stop(sameFloor = false): void {
        if (sameFloor) return;
        clearInterval(this.poll);
        this.poll = undefined;
        this.agreed = null;
        this.gone = false;
        const question = this.question;
        this.question = null;
        if (!question) return;
        question.abort.abort();
        this.closeDialog(question);
    }

    private here(): string {
        return `shortcut:${this.host.runId()}:${this.host.floor()}:`;
    }

    private open(landing: number, own: boolean): OpenQuestion {
        let choose!: (option: string) => void;
        const ballot = new Promise<string>(resolve => (choose = resolve));
        const question: OpenQuestion = {
            floor: this.host.floor(),
            landing,
            abort: new AbortController(),
            choose: yes => choose(yes ? YES : NO),
            asking: null,
        };
        this.question = question;
        this.host.vote.run({
            voteId: `${this.here()}${landing}`,
            options: [YES, NO],
            unanimous: YES,
            tieBreak: NO,
            // Whoever is in the dungeon, on another floor too: nobody is left behind.
            voters: () => [this.host.selfId(), ...this.host.members()],
            hostId: () => this.host.sync.currentHostId() ?? this.host.selfId(),
            choose: ballot,
            signal: question.abort.signal,
        }).then(
            ({ option }) => this.settle(question, option === YES),
            (error: unknown) => {
                // Our own session ended: only the player on the stairs is still
                // leaving. Anything else (a build that cannot vote) is a no.
                if (error instanceof PartyVoteCancelledError && !own) this.drop(question);
                else this.settle(question, false);
            },
        );
        return question;
    }

    private async consider(question: OpenQuestion, byPeerId: string): Promise<void> {
        const own = await this.host.own();
        if (this.question !== question) return;
        if (own.landing !== question.landing || this.host.stairsVoteOpen()) {
            if (own.mayHave && own.landing !== question.landing) {
                this.host.disagrees({ floor: question.floor, landing: question.landing, own: own.landing });
            }
            question.choose(false);
            return;
        }
        if (this.host.down()) {
            question.choose(true);
            return;
        }
        const asking = this.host.ask(byPeerId, question.landing);
        question.asking = asking;
        const yes = await asking.answer;
        if (question.asking !== asking) return;
        question.asking = null;
        question.choose(yes);
    }

    private settle(question: OpenQuestion, yes: boolean): void {
        if (!this.drop(question)) return;
        if (yes) {
            this.agreed = { landing: question.landing, since: Date.now() };
            this.host.sync.askToLeave(0, question.landing);
            this.review();
            return;
        }
        this.refusedOn = this.here();
        // Alone by now, the player on the stairs has nobody to hear it of
        if (this.host.active()) this.host.say('dungeon.log.party.shortcut-refused');
        this.host.takeStairs();
    }

    /** The question is over here. False when the floor took it away before. */
    private drop(question: OpenQuestion): boolean {
        if (this.question !== question) return false;
        this.question = null;
        this.closeDialog(question);
        return true;
    }

    private closeDialog(question: OpenQuestion): void {
        const asking = question.asking;
        question.asking = null;
        asking?.ref.close();
    }

    private go(landing: number): void {
        this.gone = true;
        clearInterval(this.poll);
        this.poll = undefined;
        const question = this.question;
        if (question) this.drop(question);
        this.host.leave(landing);
    }
}

/** The landing floor a question about this very floor names, or null for any other vote. */
function landingIn(voteId: string, here: string): number | null {
    if (!voteId.startsWith(here)) return null;
    const landing = Number(voteId.slice(here.length));
    return Number.isInteger(landing) && landing > 0 ? landing : null;
}
