import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { LibSpinnerComponent } from '@singularity/ngx-ui';

import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../../../shared/config/balance.config';

/** A room that is there at once needs no word about loading, ms. */
const SAY_AFTER = 700;

/**
 * The black a room comes up out of, and goes back into (owner 2026-12-26):
 * the last thing in a place's frame, over all of it until the room is
 * `open`. `drop` is the way out: it answers once all is black, for whoever
 * then closes the place under a curtain of the camp's own (`RoomCurtain`).
 */
@Component({
    selector: 'app-room-cover',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibSpinnerComponent],
    host: { '[class.up]': 'up()', '[style.transition-duration.ms]': 'fadeMs', '[attr.data-covering]': "up() ? null : ''" },
    template: `
        @if (!up() && late() && text()) {
            @if (waiting()) {
                <lib-spinner [diameter]="24" aria-hidden="true" />
            }
            <p>{{ text() }}</p>
        }
        <p class="sr-only" role="status">{{ up() ? '' : text() }}</p>
        <ng-content />
    `,
    styles: `
        :host { position: absolute; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--ui-space-4); background: #000; color: #fff; opacity: 1; visibility: visible; transition-property: opacity, visibility; transition-timing-function: ease-in-out; }
        :host(.up) { opacity: 0; visibility: hidden; pointer-events: none; }
        p { margin: 0; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.35; }
    `,
})
export class RoomCoverComponent {
    /** The room behind can be seen. */
    readonly open = input.required<boolean>();
    /** What is being waited for, in words; without them it is only dark. */
    readonly text = input('');

    /** Something is on its way still: it is not once it failed. */
    readonly waiting = input(true);

    private readonly dropped = signal(false);
    protected readonly late = signal(false);
    protected readonly up = computed(() => this.open() && !this.dropped());
    protected readonly fadeMs = inject(UiSettingsService).reduceMotion() ? 0 : BALANCE.homeRoomFadeMs;
    private readonly timers = new Set<ReturnType<typeof setTimeout>>();

    constructor() {
        inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
        effect(onCleanup => {
            this.late.set(false);
            if (this.up() || this.dropped()) return;
            const timer = setTimeout(() => this.late.set(true), SAY_AFTER);
            onCleanup(() => clearTimeout(timer));
        });
    }

    /** All goes black, and stays so. */
    drop(): Promise<void> {
        const bare = this.up();
        this.dropped.set(true);
        if (!bare || !this.fadeMs) return Promise.resolve();
        return new Promise(done => this.timers.add(setTimeout(done, this.fadeMs)));
    }
}
