import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    signal,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../../lib/dungeon/turn-system';
import { BALANCE } from '../../../config/balance.config';

/**
 * The floor's clock, said out loud (doc 30 §1.3).
 *
 * The three wind warnings and the eject already land in the message log, but
 * the log is a scrolling five-line strip at the bottom of the screen and a
 * player mid-fight reads none of it. This is the same line held briefly
 * across the top, where the floor label is — and it is deliberately the SAME
 * chrome as that label (`--hud-panel-*`, `--ui-font-scale`), because a wind
 * warning is a fact about the floor, not a new kind of UI.
 *
 * Design space (inside `.overlay-wrapper`): raw 1920×1080 px, and only font
 * sizes take `--ui-font-scale` — see `ui-scale.config.ts`.
 *
 * The store carries the i18n KEY; the lookup happens here, so the banner
 * speaks the player's language even though the engine that raised it is
 * Angular-free. `role="status"` (not `alert`): a screen reader should hear
 * "It's getting windy…" at the next polite opportunity, not have the current
 * announcement cut off mid-word by a countdown warning.
 */
@Component({
    selector: 'app-dungeon-floor-banner',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (shown()) {
        <div class="floor-banner" role="status" [attr.aria-label]="label()">
            {{ text() }}
        </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                position: absolute;
                top: 16px;
                left: 0;
                right: 0;
                pointer-events: none;
                text-align: center;
            }

            .floor-banner {
                display: inline-block;
                background: var(--hud-panel-bg);
                border: var(--hud-panel-border);
                border-radius: 4px;
                padding: 8px 20px;
                font-family: var(--font-family-base, 'Pokemon-MD', sans-serif);
                /* Screen-space line-height rules don't bind in design space
                   (constant font size + a wrapper transform), but an explicit
                   one still keeps the box the same height in every language */
                line-height: 1.2;
                font-size: calc(18px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
                text-shadow: var(--hud-text-shadow);
                image-rendering: pixelated;
                -webkit-font-smoothing: none;
                animation: banner-in 180ms ease-out;
            }

            @keyframes banner-in {
                from {
                    opacity: 0;
                    transform: translateY(-6px);
                }
                to {
                    opacity: 1;
                    transform: none;
                }
            }

            @media (prefers-reduced-motion: reduce) {
                .floor-banner {
                    animation: none;
                }
            }
        `,
    ],
})
export class DungeonFloorBannerComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly trans = inject(TranslationService);

    /** The banner currently held on screen (null once it has timed out). */
    protected readonly shown = signal<{ key: string; seq: number } | null>(null);
    protected readonly text = computed(() => this.t(this.shown()?.key));
    protected readonly label = computed(() => this.t('story.dungeon.wind.banner-label'));

    private timer?: ReturnType<typeof setTimeout>;

    constructor() {
        // One live timer at a time: a second warning inside the hold window
        // replaces the first rather than letting the older timeout blank the
        // newer line early.
        effect(() => {
            const banner = this.store.floorBanner();
            clearTimeout(this.timer);
            this.shown.set(banner);
            if (!banner) return;
            this.timer = setTimeout(
                () => this.shown.set(null),
                BALANCE.floorWindBannerMs,
            );
        });
        inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
    }

    private t(key: string | undefined): string {
        if (!key) return '';
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
