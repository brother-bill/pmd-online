import { BALANCE } from '../../config/balance.config';
import { InteractEdge } from './interact-edge';

/** Keys a focused button answers: Enter on keydown, Space on keyup. */
const ACTIVATING_KEYS: ReadonlySet<string> = new Set(['Enter', ' ']);

/**
 * When a yes/no prompt (`DialogService.confirm`) may be answered.
 *
 * Why this exists (owner 2026-09-23): the partner fainted, the game asked
 * whether to spend a Reviver Seed, and the seed was gone before the player
 * had read the question. The prompt opens on the beat the ally falls, in the
 * middle of a fight, and the button that attacks is also the button that
 * confirms. A pad's A held through the KO auto-repeats (`LibGamepadService`
 * re-emits "down" while a button is held), a held Enter auto-repeats as
 * keydown, and a Space let go after the panel appeared clicks the focused
 * button on keyup. Every one of those answered a question nobody had seen.
 *
 * Two rules, both for the confirm input only:
 *
 * - **A grace window** (`BALANCE.confirmGraceMs`) after the prompt opens,
 *   during which nothing answers it — a mash that lands just after the panel
 *   does was aimed at the fight.
 * - **A fresh press.** The input must be seen UP after the prompt opened
 *   before a press counts: the same rule the district stations use for the
 *   door the player just walked out of, and the same `InteractEdge`, so the
 *   two cannot drift. A key auto-repeat is a key held from before; the pad
 *   is seeded with whether A is down at the moment the prompt opens, so a
 *   held A has to be let go first and a pad at rest answers on its first
 *   press. A key whose keydown was refused cannot answer on its keyup either
 *   (Space), because its keydown is the press.
 *
 * Pointer input is deliberately not gated: a click or tap is aimed at the
 * button it lands on, and nothing in play holds one down. A question about
 * the save is the exception, and has `PointerGrace` beside this.
 *
 * DOM-free and clock-free on purpose (the caller passes `now`), so the spec
 * can drive it press by press.
 */
export class ConfirmGrace {
    private readonly edge = new InteractEdge();
    /** Activating keys whose keydown this prompt accepted. */
    private readonly pressedHere = new Set<string>();

    constructor(
        private readonly openedAt: number,
        /** Is the pad's confirm button down at the moment the prompt opens? */
        padHeld: boolean,
        private readonly graceMs: number = BALANCE.confirmGraceMs,
    ) {
        // The edge starts out believing the button is held; tell it what the
        // pad is actually doing, so a pad at rest does not lose its first press.
        this.edge.pad(padHeld);
    }

    /** Is this a key that activates a focused button at all? */
    static activates(key: string): boolean {
        return ACTIVATING_KEYS.has(key);
    }

    /** The pad's confirm button went down (true) or up (false). True = answer. */
    pad(pressed: boolean, now: number): boolean {
        return this.edge.pad(pressed) && this.settled(now);
    }

    /** An activating keydown. True = let it answer. */
    keydown(event: { key: string; repeat?: boolean }, now: number): boolean {
        const accepted = this.edge.key(event) && this.settled(now);
        if (accepted) this.pressedHere.add(event.key);
        return accepted;
    }

    /** An activating keyup. True only for a key whose keydown was accepted. */
    keyup(event: { key: string }): boolean {
        return this.pressedHere.delete(event.key);
    }

    private settled(now: number): boolean {
        return now - this.openedAt >= this.graceMs;
    }
}
