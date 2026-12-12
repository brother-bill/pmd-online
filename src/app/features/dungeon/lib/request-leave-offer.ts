/**
 * "Leave the dungeon?" after a finished request (owner, Discord 2026-12-09
 * and 2026-12-10). When a rescue, escort, delivery or outlaw request
 * completes, the player is asked whether to go home. In a party every member
 * is asked, and each answer is that member's alone: whoever leaves goes home
 * with the run complete for them (a live exit, so the bag comes home), and
 * whoever stays keeps playing. No vote, and no timer forces anyone out.
 *
 * This is the scene-free half: which question is waiting and when it may
 * open. The scene owns the dialog and the exit (`DungeonScene.
 * pollRequestLeaveOffer`).
 *
 * - `done`: a request completed on the floor. Its reward is already
 *   written, so it is safe whatever the answer.
 * - `found`: a find-item request's item is in the bag. That request only
 *   completes when the item leaves the dungeon alive (a collapse loses it,
 *   doc 05 §1), so its question says so rather than promising the reward.
 *
 * Two completions before the question opens make ONE question, and a
 * `found` one wins, because its condition is the one the player has to
 * hear. A completion while the question is open is answered by that same
 * question; the next completion after it is answered asks again.
 */
export type RequestLeaveKind = 'done' | 'found';

/** What the scene reads off itself on each poll. */
export interface RequestLeaveMoment {
    /** Nothing has ended the run on this client yet. */
    runOpen: boolean;
    /**
     * The player could act right now: their phase, or lying down in a party
     * waiting on a revive, with no dialog, menu, card or cutscene holding
     * input.
     */
    canAsk: boolean;
}

export class RequestLeaveOffer {
    private waiting: RequestLeaveKind | null = null;
    private open = false;

    /** A request finished: ask at the next moment the player is free. */
    queue(kind: RequestLeaveKind): void {
        if (this.open) return;
        if (this.waiting === 'found') return;
        this.waiting = kind;
    }

    /** True while a question is waiting to open. */
    get pending(): boolean {
        return this.waiting !== null;
    }

    /** True while the question is on screen. */
    get asking(): boolean {
        return this.open;
    }

    /**
     * The question to open now, or null. A run that ended drops it: there is
     * nothing left to leave.
     */
    take(moment: RequestLeaveMoment): RequestLeaveKind | null {
        if (!moment.runOpen) {
            this.waiting = null;
            return null;
        }
        if (this.open || this.waiting === null || !moment.canAsk) return null;
        const kind = this.waiting;
        this.waiting = null;
        this.open = true;
        return kind;
    }

    /** The question closed, whatever the answer. */
    closed(): void {
        this.open = false;
    }

    /** A new run, or the scene going away. */
    reset(): void {
        this.waiting = null;
        this.open = false;
    }
}
