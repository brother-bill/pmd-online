import type { GridPos } from './protocol';

/**
 * When a party member's own upkeep runs (Belly, status clocks, the weather's
 * chip, natural recovery), so that one turn of theirs runs it once, as it
 * does alone (doc 10 §3.2):
 *
 *  - an action the floor charges to a round is aged by that round's tick;
 *  - a free step, which no round charges, is aged as it is taken. A member
 *    with two actions a round takes two free steps a turn.
 *
 * Which of the two an action is gets settled BEFORE it is sent. Asking
 * afterwards ("am I in combat now?") aged a member twice whenever the action
 * itself had closed the round (2026-12-27).
 *
 * A guest judges its step on its own copy of the floor, and the host's order
 * can differ (a foe stepped into range, or fell, while the step was on the
 * wire). `landed` compares the two and evens the count out. Nothing here is
 * on the wire: each client ages only its own member.
 */
export class OwnUpkeep {
    /** Our steps the floor has not ordered yet, oldest first. */
    private steps: { to: GridPos; free: boolean; aged: boolean }[] = [];
    /** Free steps taken toward the current turn (below the allowance). */
    private walked = 0;
    /** Actions charged to the open round whose upkeep already ran at the step. */
    private prepaid = 0;
    /** Turns of free steps that no upkeep has run for yet. */
    private owed = 0;

    /** We are about to report a step. True: run the upkeep now. */
    step(to: GridPos, charged: boolean, allowance: number): boolean {
        const aged = !charged && this.walk(allowance);
        this.steps.push({ to: { ...to }, free: !charged, aged });
        return aged;
    }

    /**
     * The floor ordered our move to `to`, and did or did not charge the open
     * round for it. `swap`: a mutual swap, a step of ours that no `step`
     * announced. Any other move we did not announce (a warp) is no turn.
     */
    landed(to: GridPos, charged: boolean, allowance: number, swap: boolean): void {
        const at = this.steps.findIndex(step => step.to.x === to.x && step.to.y === to.y);
        // A collapsed walk is ordered as one move: the steps before it are settled too.
        const step = at < 0 ? undefined : this.steps.splice(0, at + 1)[at];
        if (step?.free && charged) {
            if (step.aged) this.prepaid++;
            else this.walked = Math.max(0, this.walked - 1);
        } else if (!charged && (step ? !step.free : swap) && this.walk(allowance)) {
            this.owed++;
        }
    }

    /** A step of ours was refused: what is still on its way starts from another tile. */
    refused(): void {
        this.steps = [];
    }

    /**
     * A round closed with `spent` of our actions charged to it. True: its
     * tick runs our upkeep. `inPlay` is false while we are down or waiting
     * on the stairs.
     */
    roundClosed(spent: number, inPlay: boolean): boolean {
        const prepaid = this.prepaid;
        this.prepaid = 0;
        if (!inPlay) return false;
        if (spent > prepaid) return true;
        if (this.owed === 0) return false;
        this.owed--;
        return true;
    }

    /** A new floor, or one adopted whole from its host. */
    reset(): void {
        this.steps = [];
        this.walked = 0;
        this.prepaid = 0;
        this.owed = 0;
    }

    /** One free step more; true when it completes a turn of them. */
    private walk(allowance: number): boolean {
        if (++this.walked < allowance) return false;
        this.walked = 0;
        return true;
    }
}
