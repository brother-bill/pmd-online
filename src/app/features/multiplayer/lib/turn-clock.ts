import { BALANCE } from '../../../shared/config/balance.config';
import type { OverheadPoint } from './chat/bubble-anchor';

/**
 * The co-op turn clock over a player's sprite (owner report 2026-09-30:
 * "make sure the timer has some UI for it. Maybe a clock ticking above the
 * player").
 *
 * `FloorSyncService.turnClocks` says WHEN each waited-on player's turn times
 * out. This file decides what is drawn: nothing for the first
 * `BALANCE.coopTurnClockGraceMs` of a turn (an ordinary turn never shows a
 * countdown), then an hourglass and the whole seconds left, in a speech
 * bubble anchored where chat bubbles hang. The number carries the meaning,
 * so the clock is never colour-only (WCAG 1.4.1), and the bubble is the crisp
 * world-text one, so it stays sharp at every dungeon zoom. The sidebar's
 * `waiting-on` / `your-clock` lines are the text equivalent for screen
 * readers, spoken at the start and at the final warning
 * (`TurnClockAnnouncer`), never once a second.
 *
 * No Phaser here: the layer takes a bubble factory, so a spec can stub it.
 */

export interface TurnClockView {
    peerId: string;
    /** Whole seconds left, rounded up; 0 once the host is due to act. */
    seconds: number;
}

/** Clocks past their grace, soonest first. `clocks`: peer id → deadline ms. */
export function visibleTurnClocks(
    clocks: ReadonlyMap<string, number>,
    now: number,
    timeoutMs: number = BALANCE.coopTurnTimeoutMs,
    graceMs: number = BALANCE.coopTurnClockGraceMs,
): TurnClockView[] {
    const views: TurnClockView[] = [];
    for (const [peerId, deadline] of clocks) {
        if (now - (deadline - timeoutMs) < graceMs) continue;
        views.push({ peerId, seconds: Math.max(0, Math.ceil((deadline - now) / 1000)) });
    }
    return views.sort((a, b) => a.seconds - b.seconds);
}

/** What the bubble says. A glyph and digits: nothing here to translate. */
export function turnClockLabel(seconds: number): string {
    return `⏳ ${seconds}`;
}

/** What the screen reader is told about a countdown right now. */
export interface TurnClockCue {
    /** The seconds left when this cue was struck — not the live count. */
    seconds: number;
    /** The closing warning, rather than the clock's first appearance. */
    final: boolean;
}

/**
 * The spoken half of a countdown (owner report 2026-10-05). The sidebar's
 * visible line changes every second; a live region bound to it read every
 * one of those seconds aloud. This latches the line instead: a cue is
 * struck when a clock appears, struck again once it is down to
 * `BALANCE.coopTurnClockWarnMs`, and otherwise held word for word, so the
 * region's text changes twice per clock and is announced twice.
 *
 * `id` names the clock being shown (whose turn, and which deadline): a new
 * id is a new clock and starts over, null is no clock.
 */
export class TurnClockAnnouncer {
    private cue: (TurnClockCue & { id: string }) | null = null;

    constructor(
        private readonly warnSeconds: number = Math.ceil(BALANCE.coopTurnClockWarnMs / 1000),
    ) {}

    update(id: string | null, seconds: number): TurnClockCue | null {
        if (id === null) return (this.cue = null);
        const final = seconds <= this.warnSeconds;
        if (this.cue?.id !== id || (final && !this.cue.final)) {
            this.cue = { id, seconds, final };
        }
        return { seconds: this.cue.seconds, final: this.cue.final };
    }
}

/** The slice of a speech bubble the layer drives. */
export interface TurnClockBubble {
    /** `rotation` only under a turned view (`OverheadPoint`). */
    setPosition(x: number, y: number, rotation?: number): void;
    destroy(): void;
}

/**
 * One clock bubble per speaker key ('self' or a peer id), rebuilt when its
 * number changes — once a second — and gone the moment its player acts.
 */
export class TurnClockLayer {
    private readonly clocks = new Map<string, { bubble: TurnClockBubble; label: string }>();

    constructor(private readonly createBubble: (text: string) => TurnClockBubble) {}

    /**
     * Show exactly `views` (keyed the way the scene keys speakers), each at
     * `anchor(key)`. A speaker with no anchor — not drawn on this floor —
     * gets no clock.
     */
    sync(
        views: readonly { key: string; seconds: number }[],
        anchor: (key: string) => OverheadPoint | null,
    ): void {
        const wanted = new Set<string>();
        for (const view of views) {
            const at = anchor(view.key);
            if (!at) continue;
            wanted.add(view.key);
            const label = turnClockLabel(view.seconds);
            let clock = this.clocks.get(view.key);
            if (clock && clock.label !== label) {
                clock.bubble.destroy();
                clock = undefined;
            }
            if (!clock) {
                clock = { bubble: this.createBubble(label), label };
                this.clocks.set(view.key, clock);
            }
            if (at.rotation) clock.bubble.setPosition(at.x, at.y, at.rotation);
            else clock.bubble.setPosition(at.x, at.y);
        }
        for (const [key, clock] of this.clocks) {
            if (wanted.has(key)) continue;
            clock.bubble.destroy();
            this.clocks.delete(key);
        }
    }

    /** What is up right now, for `__pmdTestApi` and specs. */
    describe(): { key: string; label: string }[] {
        return [...this.clocks].map(([key, clock]) => ({ key, label: clock.label }));
    }

    destroyAll(): void {
        for (const clock of this.clocks.values()) clock.bubble.destroy();
        this.clocks.clear();
    }
}
