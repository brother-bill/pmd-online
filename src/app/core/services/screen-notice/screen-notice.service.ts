import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { BALANCE } from '../../../shared/config/balance.config';

/** What a caller asks to show. */
export interface ScreenNoticeRequest {
    /** The line, already translated. */
    readonly text: string;
    /** The dismiss button's words, already translated ("OK"). */
    readonly dismissLabel: string;
    /** How long it stays up on its own; `BALANCE.screenNotice.showMs` by default. */
    readonly durationMs?: number;
    /**
     * Stays until the player or its caller takes it down. A passing notice
     * stands in front of it for its own time and then this one is back, so
     * neither costs the other its reading.
     */
    readonly stands?: boolean;
}

/** The notice on screen. */
export interface ScreenNotice extends ScreenNoticeRequest {
    /** Grows with every `show`, so a view can tell its own notice from a later one. */
    readonly id: number;
    /** A standing notice that is back after a passing one: it was already read out. */
    readonly returned?: boolean;
}

/** The caller's handle on what it showed. */
export interface ScreenNoticeRef {
    readonly id: number;
    /** Takes the notice down, if it is still this one. */
    dismiss(): void;
}

/** Why the countdown is held (`hold`). */
export type ScreenNoticeHold = 'pointer' | 'focus' | 'dialog';

/**
 * THE one place a short, non-modal line is shown over the game (owner
 * 2026-11-30: Auto's "lowered the video quality" notice was drawn by each
 * 3D view in its own bottom-left corner, under the chat). `app-screen-notice`
 * draws it, once, as a canvas sibling (`phaser-game.component.html`), placed
 * clear of the chat, the HUD dock, the touch deck and each view's HUD
 * (`screen-notice-placement.ts`).
 *
 * One at a time: a new notice replaces the one up, except one that `stands`,
 * which only waits behind it. A passing notice goes by itself after
 * `durationMs`, a count that stops while the pointer is over it, focus is in
 * it or a dialog (a story box) holds the screen, and starts again in full
 * once all have gone (WCAG 2.2.1). Not for anything a player must answer:
 * that is a dialog.
 */
@Injectable({ providedIn: 'root' })
export class ScreenNoticeService {
    private nextId = 1;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private readonly holds = new Set<ScreenNoticeHold>();
    private readonly passing = signal<ScreenNotice | null>(null);
    private readonly standing = signal<ScreenNotice | null>(null);

    /** The notice up, or null. */
    readonly current = computed(() => this.passing() ?? this.standing());
    /** True while a notice is up that a new one would cut short (a standing one only waits). */
    readonly shown = computed(() => this.passing() !== null);

    constructor() {
        inject(DestroyRef).onDestroy(() => this.clearTimer());
    }

    show(request: ScreenNoticeRequest): ScreenNoticeRef {
        const id = this.nextId++;
        if (request.stands) {
            this.standing.set({ ...request, id });
        } else {
            const covered = this.passing() ? null : this.standing();
            if (covered) this.standing.set({ ...covered, returned: true });
            this.passing.set({ ...request, id });
            this.holds.delete('pointer');
            this.holds.delete('focus');
            this.arm();
        }
        return { id, dismiss: () => this.dismiss(id) };
    }

    /** Takes the notice down: `id`'s only, or whichever is up with none. */
    dismiss(id?: number): void {
        const gone = id ?? this.current()?.id;
        if (gone === undefined) return;
        if (this.standing()?.id === gone) this.standing.set(null);
        if (this.passing()?.id !== gone) return;
        this.clearTimer();
        this.holds.delete('pointer');
        this.holds.delete('focus');
        this.passing.set(null);
    }

    /** Stops (`held` true) or restarts in full (false) the countdown, for one reason. */
    hold(reason: ScreenNoticeHold, held: boolean): void {
        if (this.holds.has(reason) === held) return;
        if (held) this.holds.add(reason);
        else this.holds.delete(reason);
        this.arm();
    }

    private arm(): void {
        this.clearTimer();
        const current = this.passing();
        if (!current || this.holds.size > 0) return;
        const ms = current.durationMs ?? BALANCE.screenNotice.showMs;
        if (ms <= 0) return;
        this.timer = setTimeout(() => this.dismiss(current.id), ms);
    }

    private clearTimer(): void {
        if (this.timer === undefined) return;
        clearTimeout(this.timer);
        this.timer = undefined;
    }
}
