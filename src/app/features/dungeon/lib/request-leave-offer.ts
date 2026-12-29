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
 * - `reward-gone`: not a finished request but news about one. A stairs
 *   re-read of the run's claimed rescue found that another rescuer already
 *   took its reward item (a shared SOS, #6019): the rescue now pays rescue
 *   points only, so Continue or Leave (`DungeonScene.recheckRescueReward`).
 *
 * Two completions before the question opens make ONE question, and a
 * `found` one wins, because its condition is the one the player has to
 * hear. A completion while the question is open is answered by that same
 * question; the next completion after it is answered asks again.
 *
 * `reward-gone` waits beside them rather than in their place, since a
 * completion's question does not tell the player the reward is gone: it
 * opens after them (`found` > `done` > `reward-gone`), and once for every
 * rescue waiting on it. A `done` for that same rescue drops it, because the
 * finished rescue makes the news moot.
 */
export type RequestLeaveKind = 'done' | 'found' | 'reward-gone';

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
    /** A finished request's question (`found` or `done`). */
    private waiting: Exclude<RequestLeaveKind, 'reward-gone'> | null = null;
    /** Mission ids whose rescue reward was found gone, not yet asked about. */
    private readonly rewardGone = new Set<string>();
    private open: RequestLeaveKind | null = null;

    /** `onFinished` hears every finished request, whatever the player answers. */
    constructor(private readonly onFinished: () => void = () => undefined) {}

    /**
     * A request finished (`done`, `found`): ask at the next moment the
     * player is free. `missionId` names the request, which a `done` uses to
     * drop that rescue's waiting `reward-gone`.
     */
    queue(kind: 'done' | 'found', missionId?: string): void;
    /** A rescue's reward item was found gone: say so once (see the type). */
    queue(kind: 'reward-gone', missionId: string): void;
    queue(kind: RequestLeaveKind, missionId?: string): void {
        if (kind === 'reward-gone') {
            if (missionId !== undefined) this.rewardGone.add(missionId);
            return;
        }
        this.onFinished();
        if (kind === 'done' && missionId !== undefined) this.rewardGone.delete(missionId);
        if (this.open === 'done' || this.open === 'found') return;
        if (this.waiting === 'found') return;
        this.waiting = kind;
    }

    /** True while a question is waiting to open. */
    get pending(): boolean {
        return this.waiting !== null || this.rewardGone.size > 0;
    }

    /** True while the question is on screen. */
    get asking(): boolean {
        return this.open !== null;
    }

    /**
     * The question to open now, or null. A run that ended drops it: there is
     * nothing left to leave.
     */
    take(moment: RequestLeaveMoment): RequestLeaveKind | null {
        if (!moment.runOpen) {
            this.waiting = null;
            this.rewardGone.clear();
            return null;
        }
        if (this.open !== null || !this.pending || !moment.canAsk) return null;
        let kind: RequestLeaveKind;
        if (this.waiting !== null) {
            kind = this.waiting;
            this.waiting = null;
        } else {
            // One line answers every rescue found gone so far.
            kind = 'reward-gone';
            this.rewardGone.clear();
        }
        this.open = kind;
        return kind;
    }

    /** The question closed, whatever the answer. */
    closed(): void {
        this.open = null;
    }

    /** A new run, or the scene going away. */
    reset(): void {
        this.waiting = null;
        this.rewardGone.clear();
        this.open = null;
    }
}
