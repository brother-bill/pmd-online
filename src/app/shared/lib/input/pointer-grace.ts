import { BALANCE } from '../../config/balance.config';

/**
 * `ConfirmGrace`'s two rules for the mouse and the finger: when a click may
 * answer a question that came up by itself.
 *
 * - Nothing answers for `BALANCE.confirmGraceMs` after it opens.
 * - The press has to be made after that. A click is judged by where its
 *   pointer went DOWN: a tap's click lands on whatever is under the finger
 *   when it lifts, which may be an answer that was not there when it landed.
 *
 * Only a save question asks for this (`saveQuestion`). A yes/no prompt's
 * click is aimed at the button it lands on, and losing one costs more there
 * than it saves.
 *
 * DOM-free and clock-free, as `ConfirmGrace` is.
 */
export class PointerGrace {
    /** Pointers whose latest press was made too early to answer. */
    private readonly early: Set<number>;

    constructor(
        private readonly openedAt: number,
        /** The pointers that are down at the moment the question opens. */
        down: Iterable<number>,
        private readonly graceMs: number = BALANCE.confirmGraceMs,
    ) {
        this.early = new Set(down);
    }

    /** A pointer went down. */
    down(pointerId: number, now: number): void {
        if (this.settled(now)) this.early.delete(pointerId);
        else this.early.add(pointerId);
    }

    /** A click, by the pointer that made it (null: none was seen). True = let it answer. */
    click(pointerId: number | null, now: number): boolean {
        return this.settled(now) && (pointerId === null || !this.early.has(pointerId));
    }

    private settled(now: number): boolean {
        return now - this.openedAt >= this.graceMs;
    }
}
